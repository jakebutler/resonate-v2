import { destinationIdentity } from "../lib/bufferContracts";
import { verifyBufferReceipt } from "../lib/bufferReceipt";
import type { PublishRecovery } from "../lib/publishRecovery";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { sha256 } from "./queueDispatch";

type Attempt = Doc<"v2PublishAttempts">;
type Claim = Doc<"queueDispatchClaims">;
type Intent = Doc<"v2PublishingIntents">;

// Pin the immutable parts of the actual claim, including both row ids. A later
// edit to the post or a change of connected account cannot replace this record.
export function claimBinding(a: Attempt, c: Claim) {
  return sha256(
    JSON.stringify([
      a._id,
      a.userId,
      a.postId,
      a.intentId,
      a.idempotencyKey,
      a.createdAt,
      a.reviewed,
      a.retryCount,
      a.submissionSnapshot,
      c._id,
      c.identity,
      c.reviewVersion,
      c.snapshotId,
      c.destination,
      c.dueAt,
    ]),
  );
}

export async function originalClaim(ctx: QueryCtx, a: Attempt, post: Doc<"v2Posts">) {
  const [c, extra] = await ctx.db
    .query("queueDispatchClaims")
    .withIndex("by_attempt", (q) => q.eq("attemptId", a._id))
    .take(2);
  const s = a.submissionSnapshot;
  if (
    !c ||
    extra ||
    c.reviewRowId ||
    !c.destination ||
    !c.dueAt ||
    !a.reviewed ||
    post.channelId !== "linkedin" ||
    a.providerId !== "buffer" ||
    a.postId !== post._id ||
    a.userId !== post.userId ||
    s.postId !== post._id ||
    s.channelId !== post.channelId ||
    s.brandId !== post.brandId ||
    c.postId !== post._id ||
    c.intentId !== a.intentId ||
    c.userId !== post.userId ||
    c.identity !== destinationIdentity(c) ||
    c.identity !== destinationIdentity(c.destination) ||
    !a.claimBinding ||
    a.claimBinding !== (await claimBinding(a, c))
  )
    return null;
  return c;
}

function hasId(a: Attempt) {
  return Boolean(
    a.providerPostId || a.bufferReceipt?.id || a.sanitizedResponse?.providerPostId || a.sanitizedResponse?.id,
  );
}

export function provenStop(a: Attempt) {
  return (
    a.status === "permanent-failure" &&
    !hasId(a) &&
    !a.bufferReceipt &&
    (!a.observedDeliveryStatus || a.observedDeliveryStatus === "failed") &&
    ((a.outcome === "cancelled-before-send" && a.dispatchProof === "preflight") ||
      (a.outcome === "rejected" && a.dispatchProof === "definitive-rejection"))
  );
}

// The allocation, attempt, active key and service row must tell the same story.
// Scan all four by post so a second intent or an orphan cannot hide a send.
export async function reviewedHistory(
  ctx: QueryCtx,
  postId: Id<"v2Posts">,
  intent: Intent | null,
  rows: Attempt[],
) {
  const a = rows[0];
  const post = await ctx.db.get(postId);
  if (
    !a?.reviewed ||
    !post ||
    !intent ||
    intent._id !== a.intentId ||
    intent.postId !== postId ||
    intent.userId !== post.userId ||
    intent.brandId !== post.brandId ||
    intent.channelId !== post.channelId ||
    rows.length > 100 ||
    a.retryCount !== rows.length - 1
  )
    return null;
  const claim = await originalClaim(ctx, a, post);
  if (!claim || claim.providerPostId !== a.providerPostId) return null;
  if (
    !a.providerPostId &&
    (hasId(a) ||
      [
        "submitted",
        "queued",
        "publishing",
        "published",
        "provider-draft",
        "cancel-requested",
        "removed",
        "cancelled",
      ].includes(post.status) ||
      (a.observedDeliveryStatus && !["failed", "needs-review"].includes(a.observedDeliveryStatus)))
  )
    return null;
  const [claims, intents, states, bookings] = await Promise.all([
    ctx.db
      .query("queueDispatchClaims")
      .withIndex("by_post", (q) => q.eq("postId", postId))
      .take(101),
    ctx.db
      .query("v2PublishingIntents")
      .withIndex("by_post", (q) => q.eq("postId", postId))
      .take(101),
    ctx.db
      .query("v2ProviderStates")
      .withIndex("by_post", (q) => q.eq("postId", postId))
      .take(101),
    ctx.db
      .query("queueReservations")
      .withIndex("by_post_and_identity", (q) => q.eq("postId", postId))
      .take(101),
  ]);
  if (
    [claims, intents, states, bookings].some((list) => list.length > 100) ||
    intents.some((i) => i._id !== intent._id && i.activeBufferClaimKey) ||
    claims.some((c) => c._id !== claim._id && (c.status !== "released" || c.providerPostId)) ||
    bookings.some((r) => r.status === "reserved" || !!r.providerPostId)
  )
    return null;
  for (const [index, prior] of rows.entries()) {
    if (!index) continue;
    if (
      !prior.reviewed ||
      !provenStop(prior) ||
      prior.retryCount !== rows.length - index - 1 ||
      (await originalClaim(ctx, prior, post))?.status !== "released"
    )
      return null;
  }
  const state = states.find((s) => s.intentId === a.intentId);
  if (
    !state ||
    states.some(
      (s) => s !== state && (s.providerPostId || s.status !== "not-submitted" || s.lastAttemptId),
    ) ||
    (!a.providerPostId &&
      states.some(
        (s) => s.publishedAt || s.publishedUrl || s.lastReceipt?.providerPostId || s.lastReceipt?.id,
      )) ||
    state.simulated ||
    state.providerId !== "buffer" ||
    state.providerPostId !== a.providerPostId ||
    (state.lastAttemptId === a._id &&
      (!state.destination || destinationIdentity(state.destination) !== claim.identity)) ||
    (state.lastAttemptId !== a._id &&
      !(state.status === "not-submitted" && !state.lastAttemptId) &&
      !(state.status === "failed" && rows.slice(1).some((p) => p._id === state.lastAttemptId))) ||
    (!a.providerPostId && !["not-submitted", "failed", "needs-review"].includes(state.status))
  )
    return null;
  const open = a.status === "pending" || a.status === "ambiguous";
  if (open ? intent.activeBufferClaimKey !== a.idempotencyKey : !!intent.activeBufferClaimKey) return null;
  if (
    (a.status === "pending" && claim.status !== "active") ||
    (a.status === "ambiguous" && claim.status !== "uncertain") ||
    (provenStop(a) && claim.status !== "released")
  )
    return null;
  return { claim, state };
}

type Evidence = Awaited<ReturnType<typeof reviewedHistory>>;
export function sendRecovery(a: Attempt, evidence: Evidence, canEdit: boolean): PublishRecovery {
  const serverTime = Date.now();
  const deadline = a.createdAt + 600_000;
  const snapshot = a.submissionSnapshot;
  const c = evidence?.claim;
  const state = evidence?.state;
  const base = {
    attemptId: a._id,
    serverTime,
    accountLabel: c?.destination?.displayName ?? "Buffer",
    organizationId: c?.organizationId ?? "",
    channelId: c?.channelId ?? "",
    date: snapshot.scheduledDate ?? "",
    time: snapshot.scheduledTime ?? "",
    timezone: snapshot.timezone,
    providerPostId: a.providerPostId,
    checkedAt: a.manualCheck?.checkedAt,
  };
  const hold: PublishRecovery = {
    ...base,
    outcome: "unknown",
    nextAction: "hold",
    sentence:
      "We could not verify the earlier send. Check the original account and the attempt details before sending again.",
  };
  if (!c || !state || !canEdit) return hold;
  if (provenStop(a))
    return {
      ...base,
      outcome: a.outcome!,
      nextAction: "review",
      sentence:
        a.outcome === "rejected"
          ? "Buffer did not accept this post. " + (a.stopGuidance ?? "Review it again.")
          : "Nothing was sent. " + (a.stopGuidance ?? "Review the post again."),
    };
  if (a.status === "pending" && serverTime < deadline)
    return {
      ...base,
      outcome: "pending",
      nextAction: "wait",
      deadline,
      sentence: "Checking whether Buffer accepted this post.",
    };
  if (a.providerPostId) {
    if (state.lastAttemptId !== a._id || !a.providerPostId.trim() || a.providerPostId.startsWith("mock-"))
      return hold;
    if (["cancelled", "removed", "failed"].includes(state.status) && c.status === "released")
      return {
        ...base,
        outcome: "unknown",
        nextAction: "inspect",
        sentence: "Check the original post in Buffer. It cannot be sent again.",
      };
    const verified = verifyBufferReceipt(a.bufferReceipt, { ...c, id: a.providerPostId });
    if (a.status === "success" && verified === a.outcome && verified !== "unknown") {
      return {
        ...base,
        outcome: verified,
        nextAction: "inspect",
        sentence:
          verified === "held-as-draft"
            ? "Buffer holds this as a draft. It is not scheduled."
            : "Check the existing post in Buffer.",
      };
    }
    return {
      ...base,
      outcome: "unknown",
      nextAction: "refresh",
      sentence: "Check the status of this post in Buffer.",
    };
  }
  if (a.manualCheck)
    return {
      ...hold,
      sentence:
        "You checked the account, but Buffer has not confirmed whether it accepted this post. Sending again is blocked.",
    };
  if (!hasId(a) && (a.status === "pending" || a.status === "ambiguous") && !a.dispatchProof)
    return {
      ...base,
      outcome: "unknown",
      nextAction: "settle",
      sentence:
        "We could not confirm this went out. Check the original account, including drafts, scheduled and published posts.",
    };
  return hold;
}
