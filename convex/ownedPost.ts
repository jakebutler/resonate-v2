import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireBrandAccess } from "./campaignAccess";
export async function getOwnedPost(
  ctx: QueryCtx | MutationCtx,
  userId: string,
  postId: Id<"v2Posts">,
  requireWrite = false,
) {
  const post = await ctx.db.get(postId);
  if (!post || post.userId !== userId) throw new Error("Post not found");
  const membership = await requireBrandAccess(ctx, userId, post.brandId);
  if (
    requireWrite &&
    membership.role !== "owner" &&
    membership.role !== "editor"
  )
    throw new Error("Publishing requires an owner or editor");
  return post;
}
