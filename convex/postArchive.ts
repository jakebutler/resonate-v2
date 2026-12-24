import { ConvexError, v } from "convex/values";
import { dispatchClass } from "../lib/postDispatchState";
import type { Doc } from "./_generated/dataModel";
import { mutation, type QueryCtx } from "./_generated/server";
import { scheduleHold } from "./bufferAttempts";
import { audit, requireUserId } from "./campaignAccess";
import { getOwnedPost } from "./ownedPost";
import { loadDispatchEvidence } from "./postDispatchEvidence";

/**
 * Why this post cannot be put away, or null. One that went out, or may have,
 * stays where it can be seen. A failed one did not go out, and neither did one
 * that Buffer confirmed as taken back.
 */
export function archiveProblem(post: Doc<"v2Posts">, evidence: Awaited<ReturnType<typeof loadDispatchEvidence>>) {
  if (post.channelId !== "linkedin") return "Only LinkedIn posts can be archived.";
  const state = dispatchClass(evidence);
  if (state === "reserved") return "This post holds a place in the queue. Give that back first.";
  const rows = evidence.attempts.filter((attempt) => attempt.providerId === "buffer").reverse();
  return ["unsent", "failed", "simulated", "withdrawn"].includes(state) && !scheduleHold(evidence.providerStates[0] ?? null, { rows, overflow: false })
    ? null : "This post went out, or may still go out, so it cannot be archived.";
}

/** Puts one post away, or brings it back as it was. Nothing is deleted. */
const change = (archive: boolean) => mutation({
  args: { postId: v.id("v2Posts") },
  returns: v.null(),
  handler: async (ctx, { postId }) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, postId, "editor-read");
    if ((post.archivedAt !== undefined) === archive) return null;
    const problem = archive ? archiveProblem(post, await loadDispatchEvidence(ctx, post)) : null;
    if (problem) throw new ConvexError({ code: "FEED_REFUSED", message: problem, postId });
    const now = Date.now();
    await ctx.db.patch(postId, { archivedAt: archive ? now : undefined, updatedAt: now });
    await audit(ctx, {
      userId, brandId: post.brandId, postId, action: archive ? "post.archive" : "post.restore",
      summary: archive ? "Archived the post and kept everything about it." : "Restored the post.",
    });
    return null;
  },
});
export const archive = change(true);
export const restore = change(false);
