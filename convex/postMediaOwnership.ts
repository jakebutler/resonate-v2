import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

export async function deletePostMedia(ctx: MutationCtx, postId: Id<"v2Posts">) {
  for (const row of await ctx.db
    .query("postMedia")
    .withIndex("by_post", (q) => q.eq("postId", postId))
    .collect()) {
    await ctx.storage.delete(row.storageId);
    await ctx.db.delete(row._id);
  }
}
