import { samePost, sameWriting, textPrint } from "../lib/feed/alreadyPosted";
import type { QueueObservation } from "../lib/queueCapacity";
import { linkedInPayload } from "../lib/socialPayload";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { brandTarget, readPublishRoute } from "./bufferDestinations";
import type { BrandId } from "./campaignAccess";

type Reader = QueryCtx | MutationCtx;

/** The last time Buffer's queue was read to its end, for the account these posts go to now. */
export async function lastCount(ctx: Reader, userId: string, brandId: BrandId) {
  const [counts, { route, row }] = await Promise.all([
    ctx.db.query("queueObservations").withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId)).order("desc").take(10),
    readPublishRoute(ctx, brandTarget(userId, brandId)),
  ]);
  const now = route.kind === "brand-route" ? route.destinationIdentity : undefined;
  return { destination: row, count: counts.find(({ identity, observation }) => observation.complete && identity === now)?.observation };
}

/**
 * What waits in Buffer on this account, as it reads there now. `ours` came from
 * Resonate. One that was not changed in Buffer is compared with the other posts
 * already, with what the owner said about it, so that is not done again here.
 * Another link or hashtag is a change too: two posts can differ in nothing else.
 */
async function queuedNow(ctx: Reader, row: QueueObservation["providerPosts"][number]) {
  const state = await ctx.db.query("v2ProviderStates").withIndex("by_provider_post", (q) =>
    q.eq("providerId", "buffer").eq("providerPostId", row.id)).first();
  const attempt = state?.lastAttemptId ? await ctx.db.get(state.lastAttemptId) : null;
  return {
    dueAt: row.dueAt, ours: state !== null, print: row.text === undefined ? null : textPrint(row.text),
    compared: attempt !== null && sameWriting(row.text, attempt.submissionSnapshot.content),
  };
}
export type Queued = Awaited<ReturnType<typeof queuedNow>>;
export const queuedIn = (ctx: Reader, count: QueueObservation | undefined, channelId: string | undefined) =>
  Promise.all((count?.providerPosts ?? []).filter((row) => row.channelId === channelId).map((row) => queuedNow(ctx, row)));

/** The sentence about a post in Buffer that says the same, or null. */
export function twinIn(post: Pick<Doc<"v2Posts">, "content" | "platformSettings">, queued: readonly Queued[]) {
  const print = textPrint(linkedInPayload(post.content, post.platformSettings));
  const twin = queued.find((row) => !row.compared && row.print && samePost(print, row.print));
  return twin ? `Buffer already has a post that looks like this one, which ${twin.ours ? "was changed there" : "did not come from Resonate"}.` : null;
}
