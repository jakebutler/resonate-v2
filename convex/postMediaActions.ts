"use node";
import { ConvexError, v } from "convex/values";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { internalAction } from "./_generated/server";
import { POST_MEDIA_MAX_BYTES } from "../lib/postMedia";

// Peak memory differs by format. Measured worst cases at these limits (scripts/measure-post-image.ts):
// JPEG 274 MiB, PNG 298 MiB, WebP 343 MiB, of the 512 MiB a Node action gets.
export const POST_MEDIA_MAX_PIXELS: Record<string, number> = {
  "image/jpeg": 36_000_000,
  "image/png": 24_000_000,
  "image/webp": 12_600_000,
};
function animatedPng(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (type === "acTL") return true;
    if (type === "IDAT") return false;
    offset += length + 12;
  }
  return false;
}
/** stats fully decodes without materializing an additional full raw pixel buffer. */
export async function inspectPostImage(bytes: Uint8Array) {
  if (bytes.byteLength > POST_MEDIA_MAX_BYTES)
    throw new ConvexError({ code: "MEDIA_TOO_LARGE", message: "This image is over 10 MB." });
  try {
    // One decode thread and no cache keep peak memory predictable. Size is checked below, before decoding.
    sharp.cache(false);
    sharp.concurrency(1);
    const image = sharp(bytes, { failOn: "warning", limitInputPixels: false });
    const metadata = await image.metadata();
    const contentType = ({ jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as Record<string, string>)[metadata.format ?? ""];
    if (!contentType) throw new Error();
    if ((metadata.pages ?? 1) !== 1 || (metadata.format === "png" && animatedPng(bytes)))
      throw new ConvexError({ code: "MEDIA_ANIMATED", message: "Animated images can’t be used. Choose a still JPG, PNG or WebP image." });
    let width = metadata.width ?? 0, height = metadata.height ?? 0;
    if (width < 1 || height < 1) throw new Error();
    // Header only so far: refuse before decoding any pixels.
    const limit = POST_MEDIA_MAX_PIXELS[contentType];
    if (width * height > limit || width > 20_000 || height > 20_000)
      throw new ConvexError({ code: "MEDIA_TOO_MANY_PIXELS", message: `This image is ${width} × ${height} pixels, which is too large. Resize it to at most ${Math.floor(limit / 1_000_000)} megapixels and 20,000 pixels a side, then try again.` });
    await image.stats();
    if (metadata.orientation && metadata.orientation >= 5 && metadata.orientation <= 8) [width, height] = [height, width];
    return { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.byteLength, contentType, width, height };
  } catch (error) {
    if (error instanceof ConvexError) throw error;
    throw new ConvexError({ code: "MEDIA_UNREADABLE", message: "This file is not a readable JPG, PNG or WebP image." });
  }
}
export const validate = internalAction({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    const blob = await ctx.storage.get(storageId);
    if (!blob) throw new ConvexError({ code: "MEDIA_MISSING", message: "The uploaded image is missing. Try again." });
    const metadata = await inspectPostImage(new Uint8Array(await blob.arrayBuffer()));
    // The upload endpoint stores the type it detected. Refuse anything else so storage only serves real image types.
    if (blob.type !== metadata.contentType) throw new ConvexError({ code: "MEDIA_TYPE", message: "The image type does not match its contents. Choose the original JPG, PNG or WebP file." });
    return metadata;
  },
});
