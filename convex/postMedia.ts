import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getOwnedPost, requireMediaUserId } from "./ownedPost";
import {
  approvalCleared,
  assertCurrentSave,
  assertPostTransition,
  assertApprovalReset,
  editorialSaveArgs,
  latestSaveVersion,
  saved,
  saveResult,
} from "./postSave";
import { latestIntent } from "./intentPlacement";
import {
  postMediaVersion,
  POST_MEDIA_MAX_IMAGES,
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
  const userId = await requireMediaUserId(ctx),
    post = await getOwnedPost(ctx, userId, postId, true);
  if (post.channelId !== "linkedin")
    throw new ConvexError({ code: "MEDIA_CHANNEL", message: "Images are only available for LinkedIn posts." });
  const intent = await latestIntent(ctx, postId);
  if (!intent) throw new ConvexError({ code: "MEDIA_INTENT", message: "This post has no publishing intent." });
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
    ...approvalCleared(post, now),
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
    await getOwnedPost(ctx, await requireMediaUserId(ctx), postId, "editor-read");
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
const appendArgs = { ...postArgs, acknowledgeApprovalReset: v.optional(v.boolean()) };
async function authorizeAppend(ctx: MutationCtx, args: { postId: Id<"v2Posts">; acknowledgeApprovalReset?: boolean }) {
  const result = await editable(ctx, args.postId);
  await assertPostTransition(ctx, result.post);
  assertApprovalReset(result.post, result.intent, args);
  const rows = await ctx.db.query("postMedia").withIndex("by_post", q => q.eq("postId", args.postId)).collect();
  if (rows.length >= POST_MEDIA_MAX_IMAGES)
    throw new ConvexError({ code: "MEDIA_LIMIT", message: "This post already has 20 images." });
  return { ...result, rows };
}
export const authorizeUpload = internalMutation({
  args: { postId: v.string(), acknowledgeApprovalReset: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const postId = ctx.db.normalizeId("v2Posts", args.postId);
    if (!postId) throw new ConvexError({ code: "MEDIA_REQUEST", message: "Choose a valid post for this image." });
    await authorizeAppend(ctx, { ...args, postId });
  },
});
export const referencesFile = internalQuery({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => !!await ctx.db.query("postMedia").withIndex("by_storageId", q => q.eq("storageId", storageId)).first(),
});
export const attach = internalMutation({
  args: {
    ...appendArgs,
    storageId: v.id("_storage"),
    ...imageMetadata,
  },
  returns: v.object({ mediaId: v.id("postMedia"), previousSaveVersion: v.string(), ...saveResult.fields }),
  handler: async (ctx, args) => {
    const { userId, post, intent, rows } = await authorizeAppend(ctx, args);
    // Adding an image is allowed at any version. Report the one it started from, so the editor can
    // tell that someone else changed the post and not build its next save on a change it never showed.
    const previousSaveVersion = await latestSaveVersion(ctx, post);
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
    return { mediaId, previousSaveVersion, ...(await changed(ctx, post, intent)) };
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
      throw new ConvexError({ code: "MEDIA_INVALID_EDIT", message: "Reorder requires every media ID exactly once." });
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
    if (!row || row.postId !== post._id) throw new ConvexError({ code: "MEDIA_INVALID_EDIT", message: "Media not found." });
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
    if (!row || row.postId !== post._id) throw new ConvexError({ code: "MEDIA_INVALID_EDIT", message: "Media not found." });
    if (args.altText.length > 1000)
      throw new ConvexError({ code: "MEDIA_INVALID_EDIT", message: "Alt text must be at most 1000 characters." });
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
    if (!row || row.postId !== post._id) throw new ConvexError({ code: "MEDIA_INVALID_EDIT", message: "Media not found." });
    await ctx.db.patch(row._id, {
      decorative: args.decorative,
      updatedAt: Date.now(),
    });
    return changed(ctx, post, intent);
  },
});
