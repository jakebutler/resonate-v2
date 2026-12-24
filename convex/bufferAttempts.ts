import { provenStop, reviewedHistory, sendRecovery } from "./sendRecovery";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id, Doc } from "./_generated/dataModel";
export async function priorBufferAttempts(ctx: QueryCtx | MutationCtx, postId: Id<"v2Posts">) {
  const rows = await ctx.db
    .query("v2PublishAttempts")
    .withIndex("by_post", (q) => q.eq("postId", postId))
    .order("desc")
    .filter((q) => q.eq(q.field("providerId"), "buffer"))
    .take(101);
  return {
    rows,
    overflow: rows.length > 100,
  };
}
export async function priorDispatchHold(ctx: QueryCtx | MutationCtx, postId: Id<"v2Posts">) {
  return dispatchHistoryHold(await priorBufferAttempts(ctx, postId));
}

type AttemptHistory = Awaited<ReturnType<typeof priorBufferAttempts>>;
function dispatchHistoryHold({ rows, overflow }: AttemptHistory) {
  if (overflow) return "Attempt history exceeds this bounded dispatch review; reconcile first.";
  if (
    rows.some(
      (r) =>
        r.status === "pending" ||
        r.status === "ambiguous" ||
        (r.reviewed && !r.providerPostId && !provenStop(r)),
    )
  )
    return "A prior attempt is pending or uncertain; reconcile before retrying.";
  if (rows.some((r) => r.status === "success" || r.providerPostId))
    return "An accepted provider receipt already exists for this post; inspect delivery history instead of resubmitting.";
  return null;
}

// A retry reuses today's eligibility rules. A new review alone never grants
// permission to replay a previous send.
export async function earlierSend(
  ctx: QueryCtx | MutationCtx,
  postId: Id<"v2Posts">,
  intent: Doc<"v2PublishingIntents"> | null,
  retry = false,
  options: { reviewed?: boolean; current?: Id<"v2PublishAttempts">; viewer?: boolean } = {},
) {
  const history = await priorBufferAttempts(ctx, postId);
  let prior = dispatchHistoryHold(history);
  const retryCount = history.rows.length;
  const latest = history.rows.some((a) => a.reviewed)
    ? history.rows[0]
    : [...history.rows].sort((a, b) => b.createdAt - a.createdAt)[0];
  if (latest?.reviewed) {
    const evidence = await reviewedHistory(ctx, postId, intent, history.rows);
    const recovery = sendRecovery(latest, evidence, !options.viewer);
    const attempt = {
      id: latest._id,
      status: latest.status,
      updatedAt: latest.updatedAt,
      outcome: latest.outcome,
      proof: latest.dispatchProof,
      checked: latest.manualCheck,
      receipt: latest.bufferReceipt,
      allocation: evidence?.claim.status,
      service: evidence?.state.status,
      binding: latest.claimBinding,
    };
    // Only an intact pending claim can exclude itself. reviewedHistory checked
    // every other attempt and allocation, including sends made before edits.
    const current =
      options.current === latest._id && latest.status === "pending" && recovery.nextAction === "wait";
    const retryAllowed = !options.current && options.reviewed && !retry && recovery.nextAction === "review";
    const idempotencyKey = current ? latest.idempotencyKey : `${intent?._id}:review:${latest._id}`;
    const collision =
      retryAllowed &&
      (await ctx.db
        .query("v2PublishAttempts")
        .withIndex("by_idempotency_key", (q) => q.eq("idempotencyKey", idempotencyKey))
        .first());
    if (current) prior = null;
    else if (!retryAllowed || collision)
      prior ??= "A fresh review with evidence of non-dispatch is required.";
    return {
      prior,
      duplicate: null,
      active: null,
      retryCount,
      idempotencyKey,
      attempt,
      overflow: history.overflow,
      recovery,
      claim: evidence?.claim,
    };
  }
  // Old sends did not bind their claims to a reviewed payload. Refuse
  // before pinning an account or approving a new version, even after edits.
  if (options.reviewed && history.rows.length)
    prior ??= "Check the earlier send in delivery details. Its result cannot be verified for a new schedule.";
  if (options.current || history.rows.some((a) => a.reviewed || a.claimBinding))
    prior ??= "The earlier submission history could not be verified.";
  const attempt = latest ? { id: latest._id, status: latest.status, updatedAt: latest.updatedAt } : null;
  const base = intent ? `${intent._id}:${intent.contentFingerprint}` : "";
  const idempotencyKey = retry ? `${base}:retry:${retryCount}` : base;
  const existing =
    intent && !prior
      ? await ctx.db
          .query("v2PublishAttempts")
          .withIndex("by_idempotency_key", (q) => q.eq("idempotencyKey", base))
          .first()
      : null;
  let duplicate: string | null = null;
  if (existing && !(retry && latest?.status === "retryable-failure"))
    duplicate = retry ? "Previous attempt is not retryable." : "Duplicate submission prevented.";
  else if (retry && !existing) duplicate = "No previous attempt exists to retry.";
  const active = activeClaimHold(intent, idempotencyKey, retry);
  return {
    prior,
    duplicate,
    active,
    retryCount,
    idempotencyKey,
    attempt,
    overflow: history.overflow,
    recovery: undefined,
    claim: undefined,
  };
}

export function activeClaimHold(intent: Doc<"v2PublishingIntents"> | null, key: string, retry = false) {
  const active = intent?.activeBufferClaimKey;
  return active && (!retry || active === key) ? "Duplicate submission prevented." : null;
}

export async function providerScheduleHold(ctx: QueryCtx | MutationCtx, postId: Id<"v2Posts">) {
  const state = await ctx.db
    .query("v2ProviderStates")
    .withIndex("by_post", (q) => q.eq("postId", postId))
    .order("desc")
    .first();
  return scheduleHold(state, await priorBufferAttempts(ctx, postId));
}

/**
 * The same rule for records that are already loaded: the newest provider state,
 * and the Buffer attempts, newest first. A confirmed deletion permits date
 * planning, while submission still retains the original no-replay guard. An
 * uncertain or unrelated attempt never does.
 */
export function scheduleHold(state: Doc<"v2ProviderStates"> | null, history: AttemptHistory) {
  if (state?.providerId === "buffer" && ["cancelled", "removed"].includes(state.status)) {
    const { rows, overflow } = history;
    if (
      !overflow &&
      rows.every(
        (r) =>
          !["pending", "ambiguous"].includes(r.status) &&
          (!(r.status === "success" || r.providerPostId) ||
            Boolean(state.providerPostId && r.providerPostId === state.providerPostId)),
      )
    )
      return null;
  }
  const hold = dispatchHistoryHold(history);
  if (hold) return hold;
  if (
    state?.providerId === "buffer" &&
    !["cancelled", "removed", "not-submitted"].includes(state.status) &&
    (state.providerPostId ||
      ["submitted", "cancel-requested", "cancel-intent-recorded", "needs-review"].includes(state.status))
  ) {
    return "A provider receipt or uncertain dispatch requires reconciliation before changing dates.";
  }
  return null;
}
