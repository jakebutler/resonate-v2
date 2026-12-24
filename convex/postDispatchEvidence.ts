import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import type { DispatchEvidence } from "../lib/postDispatchState";

/** Read every record by post, including any claims left on older intents. */
export async function loadDispatchEvidence(
  ctx: Pick<QueryCtx, "db">,
  post: Doc<"v2Posts">,
) {
  const postId = post._id;
  const [intents, providerStates, attempts, reservations, claims, manualReceipt] =
    await Promise.all([
      ctx.db
        .query("v2PublishingIntents")
        .withIndex("by_post_and_updated_at", (q) => q.eq("postId", postId))
        .order("desc")
        .collect(),
      ctx.db
        .query("v2ProviderStates")
        .withIndex("by_post", (q) => q.eq("postId", postId))
        .order("desc")
        .collect(),
      ctx.db
        .query("v2PublishAttempts")
        .withIndex("by_post", (q) => q.eq("postId", postId))
        .collect(),
      ctx.db
        .query("queueReservations")
        .withIndex("by_post_and_identity", (q) => q.eq("postId", postId))
        .collect(),
      ctx.db
        .query("queueDispatchClaims")
        .withIndex("by_post", (q) => q.eq("postId", postId))
        .collect(),
      ctx.db
        .query("manualPublications")
        .withIndex("by_post", (q) => q.eq("postId", postId))
        .first(),
    ]);
  return {
    post,
    intents,
    latestIntent: intents[0] ?? null,
    providerStates,
    attempts,
    reservations,
    claims,
    manualReceipt,
  } satisfies DispatchEvidence;
}
