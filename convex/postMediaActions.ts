"use node";
import { v } from "convex/values";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { action } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { editorialSaveArgs } from "./postSave";
import { POST_MEDIA_MAX_BYTES } from "../lib/postMedia";

/** Decode the complete image, including its pixels, rather than trusting a header or MIME. */
export async function inspectPostImage(bytes: Uint8Array) {
  if (!bytes.byteLength || bytes.byteLength > POST_MEDIA_MAX_BYTES)
    throw new Error("Images must be at most 10 MB (10,000,000 bytes)");
  try {
    const image = sharp(bytes, {
      failOn: "warning",
      limitInputPixels: 40_000_000,
    });
    const metadata = await image.metadata();
    const contentType = (
      { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as Record<
        string,
        string
      >
    )[metadata.format ?? ""];
    if (!contentType || (metadata.pages ?? 1) !== 1)
      throw new Error("Unsupported image");
    const { info } = await image
      .rotate()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (
      info.width < 1 ||
      info.height < 1 ||
      info.width > 20_000 ||
      info.height > 20_000
    )
      throw new Error("Invalid image dimensions");
    return {
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.byteLength,
      contentType,
      width: info.width,
      height: info.height,
    };
  } catch {
    throw new Error(
      "Upload must be a fully readable JPG, PNG or WebP image within the dimension limits",
    );
  }
}
export const add = action({
  args: {
    postId: v.id("v2Posts"),
    uploadId: v.id("postMediaUploads"),
    storageId: v.id("_storage"),
    fileName: v.string(),
    ...editorialSaveArgs,
  },
  returns: v.object({
    mediaId: v.id("postMedia"),
    changed: v.boolean(),
    saveVersion: v.string(),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{
    mediaId: Id<"postMedia">;
    changed: boolean;
    saveVersion: string;
  }> => {
    // Authorization and exclusive reservation happen before any file bytes are read.
    const { fileName, ...save } = args;
    await ctx.runMutation(internal.postMedia.beginUpload, save);
    if (
      !fileName.trim() ||
      fileName.length > 160 ||
      /[\\/\u0000-\u001f]/.test(fileName)
    )
      throw new Error("Image needs a safe file name");
    const blob = await ctx.storage.get(args.storageId);
    if (!blob) throw new Error("Uploaded file is missing");
    if (blob.size > POST_MEDIA_MAX_BYTES)
      throw new Error("Images must be at most 10 MB (10,000,000 bytes)");
    const metadata = await inspectPostImage(
      new Uint8Array(await blob.arrayBuffer()),
    );
    // A refused client ID is never deleted: the upload URL cannot prove who uploaded it.
    return ctx.runMutation(internal.postMedia.attach, {
      ...save,
      ...metadata,
      fileName: fileName.trim(),
    });
  },
});
