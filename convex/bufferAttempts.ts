import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id, Doc } from "./_generated/dataModel";
export async function priorBufferAttempts(
  ctx: QueryCtx | MutationCtx,
  postId: Id<"v2Posts">,
) {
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
export async function priorDispatchHold(
  ctx: QueryCtx | MutationCtx,
  postId: Id<"v2Posts">,
) {
  return dispatchHistoryHold(await priorBufferAttempts(ctx, postId));
}

function dispatchHistoryHold({ rows, overflow }: Awaited<ReturnType<typeof priorBufferAttempts>>) {
  if (overflow)
    return "Attempt history exceeds this bounded dispatch review; reconcile first.";
  if (rows.some((r) => r.status === "pending" || r.status === "ambiguous"))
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
) {
  const history = await priorBufferAttempts(ctx, postId);
  const prior = dispatchHistoryHold(history);
  const retryCount = history.rows.length;
  const latest = [...history.rows].sort((a, b) => b.createdAt - a.createdAt)[0];
  const attempt = latest ? { id: latest._id, status: latest.status, updatedAt: latest.updatedAt } : null;
  const base = intent ? `${intent._id}:${intent.contentFingerprint}` : "";
  const idempotencyKey = retry ? `${base}:retry:${retryCount}` : base;
  const existing = intent && !prior ? await ctx.db
    .query("v2PublishAttempts")
    .withIndex("by_idempotency_key", q => q.eq("idempotencyKey", base))
    .first() : null;
  let duplicate: string | null = null;
  if (existing && !(retry && latest?.status === "retryable-failure"))
    duplicate = retry ? "Previous attempt is not retryable." : "Duplicate submission prevented.";
  else if (retry && !existing)
    duplicate = "No previous attempt exists to retry.";
  const active = activeClaimHold(intent, idempotencyKey, retry);
  return { prior, duplicate, active, retryCount, idempotencyKey, attempt, overflow: history.overflow };
}

export function activeClaimHold(
  intent: Doc<"v2PublishingIntents"> | null,
  key: string,
  retry = false,
) {
  const active = intent?.activeBufferClaimKey;
  return active && (!retry || active === key) ? "Duplicate submission prevented." : null;
}

// A confirmed deletion permits date planning, while submission still retains
// the original no-replay guard. An uncertain or unrelated attempt never does.
export async function providerScheduleHold(
  ctx: QueryCtx | MutationCtx,
  postId: Id<"v2Posts">,
) {
  const state = await ctx.db
    .query("v2ProviderStates")
    .withIndex("by_post", (q) => q.eq("postId", postId))
    .order("desc")
    .first();
  if (
    state?.providerId === "buffer" &&
    ["cancelled", "removed"].includes(state.status)
  ) {
    const { rows, overflow } = await priorBufferAttempts(ctx, postId);
    if (
      !overflow &&
      rows.every(
        (r) =>
          !["pending", "ambiguous"].includes(r.status) &&
          (!(r.status === "success" || r.providerPostId) ||
            Boolean(
              state.providerPostId && r.providerPostId === state.providerPostId,
            )),
      )
    )
      return null;
  }
  const hold = await priorDispatchHold(ctx, postId);
  if (hold) return hold;
  if (
    state?.providerId === "buffer" &&
    !["cancelled", "removed", "not-submitted"].includes(state.status) &&
    (state.providerPostId ||
      [
        "submitted",
        "cancel-requested",
        "cancel-intent-recorded",
        "needs-review",
      ].includes(state.status))
  ) {
    return "A provider receipt or uncertain dispatch requires reconciliation before changing dates.";
  }
  return null;
}
