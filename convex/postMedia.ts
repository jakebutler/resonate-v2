import { v } from "convex/values";
import {
  mutation,
  query,
  internalMutation,
  type MutationCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireUserId } from "./campaignAccess";
import { getOwnedPost } from "./ownedPost";
import {
  assertCurrentSave,
  assertPostTransition,
  editorialSaveArgs,
  saved,
  saveResult,
} from "./postSave";
import { latestIntent } from "./intentPlacement";
import { assertUnownedMediaFile } from "./postMediaOwnership";
import {
  postMediaVersion,
  POST_MEDIA_MAX_IMAGES,
  POST_MEDIA_MAX_BYTES,
} from "../lib/postMedia";

const postArgs = { postId: v.id("v2Posts") };
const saveArgs = { ...postArgs, ...editorialSaveArgs };
const itemArgs = { ...saveArgs, mediaId: v.id("postMedia") };
export const imageMetadata = {
  sha256: v.string(),
  bytes: v.number(),
  contentType: v.string(),
  fileName: v.string(),
  width: v.number(),
  height: v.number(),
};
async function editable(ctx: MutationCtx, postId: Id<"v2Posts">) {
  const userId = await requireUserId(ctx),
    post = await getOwnedPost(ctx, userId, postId, true);
  if (post.channelId !== "linkedin")
    throw new Error("Media is only available for LinkedIn posts");
  const intent = await latestIntent(ctx, postId);
  if (!intent) throw new Error("Publishing intent not found");
  return { userId, post, intent };
}
async function changed(
  ctx: MutationCtx,
  post: Doc<"v2Posts">,
  intent: Doc<"v2PublishingIntents">,
) {
  const rows = await ctx.db
      .query("postMedia")
      .withIndex("by_post", (q) => q.eq("postId", post._id))
      .collect(),
    now = Date.now();
  await ctx.db.patch(post._id, {
    mediaVersion: postMediaVersion(rows),
    approvalState: "unapproved",
    status: "draft",
    updatedAt: now,
    ...(post.sourceSlotId ? { editedAt: now } : {}),
  });
  await ctx.db.patch(intent._id, {
    approvalState: "unapproved",
    updatedAt: now,
  });
  await ctx.db.insert("v2AuditEvents", {
    userId: post.userId,
    brandId: post.brandId,
    postId: post._id,
    intentId: intent._id,
    action: "post.media_change",
    summary: "Media change cleared approval.",
    createdAt: now,
  });
  return saved(ctx, post);
}
export const list = query({
  args: postArgs,
  handler: async (ctx, { postId }) => {
    await getOwnedPost(ctx, await requireUserId(ctx), postId, true);
    const rows = await ctx.db
      .query("postMedia")
      .withIndex("by_post", (q) => q.eq("postId", postId))
      .collect();
    return Promise.all(
      rows
        .sort((a, b) => a.order - b.order)
        .map(async (row) => ({
          ...row,
          url: await ctx.storage.getUrl(row.storageId),
        })),
    );
  },
});
export const generateUploadUrl = mutation({
  args: postArgs,
  returns: v.object({
    uploadId: v.id("postMediaUploads"),
    uploadUrl: v.string(),
  }),
  handler: async (ctx, { postId }) => {
    const { userId, post } = await editable(ctx, postId);
    await assertPostTransition(ctx, post);
    const uploadId = await ctx.db.insert("postMediaUploads", {
      userId,
      postId,
      createdAt: Date.now(),
    });
    return { uploadId, uploadUrl: await ctx.storage.generateUploadUrl() };
  },
});
export const beginUpload = internalMutation({
  args: {
    ...saveArgs,
    uploadId: v.id("postMediaUploads"),
    storageId: v.id("_storage"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { userId, post, intent } = await editable(ctx, args.postId);
    await assertCurrentSave(ctx, post, intent, args);
    const ticket = await ctx.db.get(args.uploadId),
      metadata = await ctx.db.system.get(args.storageId);
    if (
      !ticket ||
      ticket.userId !== userId ||
      ticket.postId !== post._id ||
      ticket.storageId ||
      !metadata ||
      metadata._creationTime < ticket.createdAt ||
      Date.now() - ticket.createdAt > 60 * 60 * 1000
    )
      throw new Error("Upload is missing, expired or already used");
    await assertUnownedMediaFile(ctx, args.storageId);
    if (metadata.size > POST_MEDIA_MAX_BYTES)
      throw new Error("Images must be at most 10 MB (10,000,000 bytes)");
    if (
      await ctx.db
        .query("postMediaUploads")
        .withIndex("by_storageId", (q) => q.eq("storageId", args.storageId))
        .first()
    )
      throw new Error("Storage upload is already claimed");
    await ctx.db.patch(ticket._id, { storageId: args.storageId });
    return null;
  },
});
export const attach = internalMutation({
  args: {
    ...saveArgs,
    uploadId: v.id("postMediaUploads"),
    storageId: v.id("_storage"),
    ...imageMetadata,
  },
  returns: v.object({ mediaId: v.id("postMedia"), ...saveResult.fields }),
  handler: async (ctx, args) => {
    const { userId, post, intent } = await editable(ctx, args.postId);
    await assertCurrentSave(ctx, post, intent, args);
    const ticket = await ctx.db.get(args.uploadId);
    if (
      !ticket ||
      ticket.userId !== userId ||
      ticket.postId !== post._id ||
      ticket.storageId !== args.storageId
    )
      throw new Error("Upload not found");
    await assertUnownedMediaFile(ctx, args.storageId);
    const rows = await ctx.db
      .query("postMedia")
      .withIndex("by_post", (q) => q.eq("postId", post._id))
      .collect();
    if (rows.length >= POST_MEDIA_MAX_IMAGES)
      throw new Error("At most 20 images per post");
    const { sha256, bytes, contentType, fileName, width, height } = args,
      now = Date.now();
    const mediaId = await ctx.db.insert("postMedia", {
      userId,
      brandId: post.brandId,
      postId: post._id,
      storageId: args.storageId,
      sha256,
      bytes,
      contentType,
      fileName,
      width,
      height,
      order: rows.length,
      kind: "image",
      decorative: false,
      createdAt: now,
      updatedAt: now,
    });
    return { mediaId, ...(await changed(ctx, post, intent)) };
  },
});
export const reorder = mutation({
  args: { ...saveArgs, mediaIds: v.array(v.id("postMedia")) },
  returns: saveResult,
  handler: async (ctx, args) => {
    const { post, intent } = await editable(ctx, args.postId);
    await assertCurrentSave(ctx, post, intent, args);
    const rows = await ctx.db
      .query("postMedia")
      .withIndex("by_post", (q) => q.eq("postId", post._id))
      .collect();
    if (
      args.mediaIds.length !== rows.length ||
      new Set(args.mediaIds).size !== rows.length ||
      args.mediaIds.some((id) => !rows.some((r) => r._id === id))
    )
      throw new Error("Reorder requires every media ID exactly once");
    for (const [order, id] of args.mediaIds.entries())
      await ctx.db.patch(id, { order, updatedAt: Date.now() });
    return changed(ctx, post, intent);
  },
});
export const remove = mutation({
  args: itemArgs,
  returns: saveResult,
  handler: async (ctx, args) => {
    const { post, intent } = await editable(ctx, args.postId);
    await assertCurrentSave(ctx, post, intent, args);
    const row = await ctx.db.get(args.mediaId);
    if (!row || row.postId !== post._id) throw new Error("Media not found");
    await ctx.storage.delete(row.storageId);
    await ctx.db.delete(row._id);
    const rows = await ctx.db
      .query("postMedia")
      .withIndex("by_post", (q) => q.eq("postId", post._id))
      .collect();
    for (const [order, item] of rows
      .sort((a, b) => a.order - b.order)
      .entries())
      await ctx.db.patch(item._id, { order });
    return changed(ctx, post, intent);
  },
});
export const setAltText = mutation({
  args: {
    ...itemArgs,
    altText: v.string(),
    altTextSource: v.optional(v.union(v.literal("author"), v.literal("draft"))),
  },
  returns: saveResult,
  handler: async (ctx, args) => {
    const { post, intent } = await editable(ctx, args.postId);
    await assertCurrentSave(ctx, post, intent, args);
    const row = await ctx.db.get(args.mediaId);
    if (!row || row.postId !== post._id) throw new Error("Media not found");
    if (args.altText.length > 1000)
      throw new Error("Alt text must be at most 1000 characters");
    await ctx.db.patch(row._id, {
      altText: args.altText.trim() || undefined,
      altTextSource: args.altText.trim()
        ? (args.altTextSource ?? "author")
        : undefined,
      updatedAt: Date.now(),
    });
    return changed(ctx, post, intent);
  },
});
export const setDecorative = mutation({
  args: { ...itemArgs, decorative: v.boolean() },
  returns: saveResult,
  handler: async (ctx, args) => {
    const { post, intent } = await editable(ctx, args.postId);
    await assertCurrentSave(ctx, post, intent, args);
    const row = await ctx.db.get(args.mediaId);
    if (!row || row.postId !== post._id) throw new Error("Media not found");
    await ctx.db.patch(row._id, {
      decorative: args.decorative,
      updatedAt: Date.now(),
    });
    return changed(ctx, post, intent);
  },
});
