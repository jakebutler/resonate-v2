import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireBrandAccess, requireUserId } from "./campaignAccess";
export async function getOwnedPost(
  ctx: QueryCtx | MutationCtx,
  userId: string,
  postId: Id<"v2Posts">,
  requireWrite = false,
) {
  const post = await ctx.db.get(postId);
  if (!post || post.userId !== userId) throw new ConvexError({ code: "POST_ACCESS_DENIED", message: "Post not found or access denied." });
  const membership = await requireBrandAccess(ctx, userId, post.brandId).catch(error => {
    if (error instanceof Error && ["Brand access denied", "Ambiguous brand membership"].includes(error.message))
      throw new ConvexError({ code: "BRAND_ACCESS_DENIED", message: `${error.message}.` });
    throw error;
  });
  if (
    requireWrite &&
    membership.role !== "owner" &&
    membership.role !== "editor"
  )
    throw new ConvexError({ code: "POST_EDITOR_REQUIRED", message: "Publishing requires an owner or editor." });
  return post;
}

/** Media refusals must remain readable after production error redaction. */
export async function requireMediaUserId(ctx: Parameters<typeof requireUserId>[0]) {
  try { return await requireUserId(ctx); }
  catch { throw new ConvexError({ code: "UNAUTHORIZED", message: "Unauthorized. Sign in to continue." }); }
}
