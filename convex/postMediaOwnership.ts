import type { Id } from "./_generated/dataModel";
import type { QueryCtx, MutationCtx } from "./_generated/server";

/** A client storage ID grants no access. Check every historical attachment class before reading bytes. */
export async function assertUnownedMediaFile(
  ctx: QueryCtx | MutationCtx,
  storageId: Id<"_storage">,
) {
  const indexed = await Promise.all([
    ctx.db
      .query("postMedia")
      .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
      .first(),
    ctx.db
      .query("v2StorageUploads")
      .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
      .first(),
    ctx.db
      .query("v2VisualReferences")
      .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
      .first(),
    ctx.db
      .query("v2VisualVersions")
      .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
      .first(),
    ctx.db
      .query("v2VisualVersions")
      .withIndex("by_exportStorageId", (q) =>
        q.eq("exportStorageId", storageId),
      )
      .first(),
  ]);
  if (indexed.some(Boolean)) throw new Error("Storage file is already owned");
  // Historical tables have no global storage index. These reads also participate in OCC.
  if (
    (await ctx.db
      .query("v2Posts")
      .filter((q) => q.eq(q.field("heroImageStorageId"), storageId))
      .first()) ||
    (await ctx.db.query("posts").collect()).some(
      (p) => p.heroImageId === storageId || p.fileIds?.includes(storageId),
    ) ||
    (await ctx.db.query("v2VisualAttempts").collect()).some(
      (a) =>
        a.pendingOutputStorageId === storageId ||
        a.lateOutputStorageId === storageId,
    ) ||
    (await ctx.db.query("v2VisualReflections").collect()).some(
      (r) => r.approvedExportStorageId === storageId,
    )
  )
    throw new Error("Storage file is already owned");
}
export async function deletePostMedia(ctx: MutationCtx, postId: Id<"v2Posts">) {
  for (const row of await ctx.db
    .query("postMedia")
    .withIndex("by_post", (q) => q.eq("postId", postId))
    .collect()) {
    await ctx.storage.delete(row.storageId);
    await ctx.db.delete(row._id);
  }
  // Keep claimed upload tombstones: replay must never revive deleted media IDs.
}
