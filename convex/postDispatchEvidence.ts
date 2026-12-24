import { ConvexError } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import type { DispatchEvidence } from "../lib/postDispatchState";

/** Read every record by post, including any claims left on older intents. */
export async function loadDispatchEvidence(
  ctx: Pick<QueryCtx, "db">,
  post: Doc<"v2Posts">,
  maxRows?: number,
) {
  const postId = post._id;
  async function history<T>(query: { collect(): Promise<T[]>; take(n: number): Promise<T[]> }) {
    if (maxRows === undefined) return query.collect();
    const rows = await query.take(maxRows + 1);
    if (rows.length > maxRows)
      throw new ConvexError(
        "Cannot archive this series because the publishing history is too large to verify safely.",
      );
    return rows;
  }
  const [intents, providerStates, attempts, reservations, claims, manualReceipt] = await Promise.all([
    history(
      ctx.db
        .query("v2PublishingIntents")
        .withIndex("by_post_and_updated_at", (q) => q.eq("postId", postId))
        .order("desc"),
    ),
    history(
      ctx.db
        .query("v2ProviderStates")
        .withIndex("by_post", (q) => q.eq("postId", postId))
        .order("desc"),
    ),
    history(ctx.db.query("v2PublishAttempts").withIndex("by_post", (q) => q.eq("postId", postId))),
    history(
      ctx.db.query("queueReservations").withIndex("by_post_and_identity", (q) => q.eq("postId", postId)),
    ),
    history(ctx.db.query("queueDispatchClaims").withIndex("by_post", (q) => q.eq("postId", postId))),
    ctx.db.query("manualPublications").withIndex("by_post", (q) => q.eq("postId", postId)).first(),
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
