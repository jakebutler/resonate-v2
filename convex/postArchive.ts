import { ConvexError, v } from "convex/values";
import { dispatchClass } from "../lib/postDispatchState";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { scheduleHold } from "./bufferAttempts";
import { audit, requireUserId } from "./campaignAccess";
import { getOwnedPost } from "./ownedPost";
import { loadDispatchEvidence } from "./postDispatchEvidence";
import { bringPostBack } from "./seriesArchive";

type Post = Doc<"v2Posts">;
type Evidence = Awaited<ReturnType<typeof loadDispatchEvidence>>;

const linksOf = (ctx: QueryCtx, postId: Id<"v2Posts">) =>
  ctx.db.query("seriesPostLinks").withIndex("by_post", (q) => q.eq("postId", postId)).collect();

/** One part of a numbered series or of a set of drafts. Without it, the others no longer add up. */
async function partOfSet(ctx: QueryCtx, post: Post) {
  if (post.sourceSlotId) return true;
  const series = await Promise.all((await linksOf(ctx, post._id)).map((link) => ctx.db.get(link.seriesId)));
  return series.some((row) => row?.kind === "sequence");
}

/** Anything that says this post was out, also when it was taken down again. */
async function wentOut(ctx: QueryCtx, post: Post, { providerStates, attempts, manualReceipt }: Evidence) {
  return Boolean(manualReceipt) ||
    providerStates.some((state) => !state.simulated && (state.status === "removed" || state.publishedAt || state.publishedUrl ||
      // Taken back only after its time: Buffer may have been quicker.
      (state.status === "cancelled" && Date.parse(state.dueAt ?? "") <= state.updatedAt))) ||
    attempts.some((attempt) => attempt.providerId === "buffer" && attempt.observedDeliveryStatus === "published") ||
    (await ctx.db.query("linkedInPosts").withIndex("by_post", (q) => q.eq("postId", post._id)).first()) !== null;
}

/**
 * Why this post cannot be put away, or null. One that went out, or may have,
 * stays where it can be seen. A failed one did not go out, and neither did one
 * that Buffer confirmed as taken back before its time.
 */
export async function archiveProblem(ctx: QueryCtx, post: Post, evidence: Evidence) {
  if (post.channelId !== "linkedin") return "Only LinkedIn posts can be archived.";
  if (evidence.reservations.some((row) => row.status === "reserved")) return "This post holds a place in the queue. Give that back first.";
  if (await partOfSet(ctx, post)) return "This post is one part of a set, so it cannot be archived by itself. Archive its whole series instead.";
  const [state] = evidence.providerStates;
  // The first sends did not keep Buffer's id with the try, only with what became of it.
  const attempts = evidence.attempts.map((attempt) => (attempt.status === "success" && !attempt.providerPostId && attempt._id === state?.lastAttemptId
    ? { ...attempt, providerPostId: state.providerPostId } : attempt));
  const rows = attempts.filter((attempt) => attempt.providerId === "buffer").reverse();
  // Buffer took it and says now that it could not send it. For this, that is as final as taking it back.
  const providerStates = evidence.providerStates.map((row) => (row.status === "failed" && !row.simulated && row.providerPostId ? { ...row, status: "cancelled" as const } : row));
  const over = ["unsent", "failed", "simulated", "withdrawn"].includes(dispatchClass({ ...evidence, attempts, providerStates })) &&
    !scheduleHold(providerStates[0] ?? null, { rows, overflow: false });
  return over && !(await wentOut(ctx, post, evidence)) ? null : "This post went out, or may still go out, so it cannot be archived.";
}

/** A review of its series no longer asks about it. One that was already prepared has to be made again. */
async function leaveReviews(ctx: MutationCtx, { _id, userId }: Post, now: number) {
  for (const { seriesId } of await linksOf(ctx, _id)) {
    const chosen = await ctx.db.query("seriesReviewSelections").withIndex("by_user_and_series", (q) => q.eq("userId", userId).eq("seriesId", seriesId)).first();
    if (chosen?.postIds.includes(_id))
      await ctx.db.patch(chosen._id, { postIds: chosen.postIds.filter((id) => id !== _id), revision: chosen.revision + 1, updatedAt: now });
  }
}

/** Puts one post away, or brings it back as it was. Nothing is deleted. */
const change = (archive: boolean) => mutation({
  args: { postId: v.id("v2Posts") },
  returns: v.null(),
  handler: async (ctx, { postId }) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, postId, "editor-read");
    if ((post.archivedAt !== undefined) === archive) return null;
    const problem = archive ? await archiveProblem(ctx, post, await loadDispatchEvidence(ctx, post)) : null;
    if (problem) throw new ConvexError({ code: "FEED_REFUSED", message: problem, postId });
    const now = Date.now();
    if (archive) {
      await ctx.db.patch(postId, { archivedAt: now, updatedAt: now });
      await leaveReviews(ctx, post, now);
    } else await bringPostBack(ctx, post, now);
    await audit(ctx, {
      userId, brandId: post.brandId, postId, action: archive ? "post.archive" : "post.restore",
      summary: archive ? "Archived the post and kept everything about it." : "Restored the post.",
    });
    return null;
  },
});
export const archive = change(true);
export const restore = change(false);
