import type { snapshotMedia } from "./bufferValidators";
import type { Infer } from "convex/values";
import {
  POST_MEDIA_MAX_BYTES,
  POST_MEDIA_MAX_IMAGES,
  postMediaVersion,
} from "../lib/postMedia";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { sha256 } from "./queueDispatch";
import { findUnpublishable } from "../lib/publishableText";

type Post = Doc<"v2Posts">;
type Row = Doc<"postMedia">;
export const scheduleMedia = "Use Schedule review to send a post with media.";
export const mediaChanged = "The media changed. Review the images again.";
const tooMany = "Use at most 20 images.";
const invalid =
  "Check that each image is still stored and within the image limits.";
const missingAlt = "Describe each image or mark it decorative.";
const unsafeAlt = "Check the alt text for placeholders, file paths or private links.";
export const mediaRefusals = new Set([
  mediaChanged,
  tooMany,
  invalid,
  missingAlt,
  unsafeAlt,
]);
export type SnapshotMedia = Infer<typeof snapshotMedia>;

export async function mediaRows(ctx: QueryCtx, post: Post) {
  const rows = await ctx.db
    .query("postMedia")
    .withIndex("by_post", (q) => q.eq("postId", post._id))
    .take(POST_MEDIA_MAX_IMAGES + 1);
  return rows.sort((a, b) => a.order - b.order);
}

// Bind the actual storage objects too. Replacing a row with an identical copy
// must not allow an in-flight upload to be attached to the new row.
export function mediaDigest(post: Post, rows: Row[]) {
  if (!rows.length && post.mediaVersion === undefined) return undefined;
  return sha256(
    JSON.stringify([
      post.mediaVersion,
      postMediaVersion(rows),
      rows.map((r) => [r._id, r.storageId]),
    ]),
  );
}

export function mediaIdentity(r: Row) {
  return {
    id: r._id,
    storageId: r.storageId,
    sha256: r.sha256,
    order: r.order,
    altText: r.altText,
    decorative: r.decorative,
  };
}
export function matchesMedia(
  post: Post,
  rows: Row[],
  media: SnapshotMedia = [],
) {
  return (
    postMediaVersion(rows) === post.mediaVersion &&
    postMediaVersion(media) === post.mediaVersion &&
    rows.length === media.length &&
    rows.every(
      (r, i) =>
        r._id === media[i].id &&
        r.storageId === media[i].storageId &&
        r.order === media[i].order &&
        r.sha256 === media[i].sha256 &&
        r.userId === post.userId &&
        r.brandId === post.brandId,
    )
  );
}
export function sameSnapshot(a?: SnapshotMedia, b?: SnapshotMedia) {
  if (!a || !b) return a === b;
  return (
    postMediaVersion(a) === postMediaVersion(b) &&
    a.length === b.length &&
    a.every(
      (item, i) =>
        item.id === b[i].id &&
        item.storageId === b[i].storageId &&
        item.order === b[i].order &&
        item.bufferAssetId === b[i].bufferAssetId &&
        item.bufferUploadedAt === b[i].bufferUploadedAt,
    )
  );
}

export async function inspectMedia(ctx: QueryCtx, post: Post, rows: Row[]) {
  if (rows.length > POST_MEDIA_MAX_IMAGES) return { reason: tooMany };
  if (postMediaVersion(rows) !== post.mediaVersion)
    return { reason: mediaChanged };
  const items = await Promise.all(
    rows.map(async (r, i) => {
      if (
        r.userId !== post.userId ||
        r.brandId !== post.brandId ||
        r.order !== i ||
        r.kind !== "image" ||
        !/^image\/(jpeg|png|webp)$/.test(r.contentType) ||
        r.bytes < 1 ||
        r.bytes > POST_MEDIA_MAX_BYTES ||
        r.width < 1 ||
        r.height < 1 ||
        r.width > 20000 ||
        r.height > 20000 ||
        r.width * r.height > 40_000_000 ||
        !/^[a-f0-9]{64}$/.test(r.sha256)
      )
        return null;
      const stored = await ctx.db.system.get(r.storageId);
      const base64 = btoa(
        String.fromCharCode(
          ...r.sha256.match(/../g)!.map((hex) => parseInt(hex, 16)),
        ),
      );
      if (
        !stored ||
        stored.size !== r.bytes ||
        ![r.sha256, base64].includes(stored.sha256)
      )
        return null;
      const thumbnailUrl = await ctx.storage.getUrl(r.storageId);
      if (!thumbnailUrl) return null;
      return {
        id: r._id,
        fileName: r.fileName,
        altText: r.altText,
        decorative: r.decorative,
        width: r.width,
        height: r.height,
        thumbnailUrl,
      };
    }),
  );
  if (items.some((item) => !item)) return { reason: invalid };
  if (
    rows.some(
      (r) => !r.decorative && (!r.altText?.trim() || r.altText.length > 1000),
    )
  )
    return { reason: missingAlt };
  if (rows.some((r) => !r.decorative && findUnpublishable(r.altText!).length))
    return { reason: unsafeAlt };
  return { items: items.filter((item) => item !== null) };
}

// Keep the fixed postMedia shape. Only trust a cache entry whose server-written
// binding still names this file, asset and destination organization.
function binding(row: Row, asset: string, organizationId: string) {
  return sha256(
    JSON.stringify([row._id, row.storageId, row.sha256, asset, organizationId]),
  );
}
export function fresh(uploadedAt: number) {
  const age = Date.now() - uploadedAt;
  return age >= 0 && age < 6 * 86400000;
}
export async function cachedAsset(
  post: Post,
  row: Row,
  organizationId: string,
) {
  if (
    row.bufferAssetId &&
    row.bufferUploadedAt &&
    fresh(row.bufferUploadedAt) &&
    post.bufferAssetBindings?.includes(
      await binding(row, row.bufferAssetId, organizationId),
    )
  )
    return {
      bufferAssetId: row.bufferAssetId,
      bufferUploadedAt: row.bufferUploadedAt,
    };
}

/**
 * Save uploaded assets on rows that still hold the uploaded file. The claim saves exactly what it will send.
 * A confirmation that did not claim may only fill gaps: it must never replace the assets of one that did.
 */
export async function saveAssets(
  ctx: MutationCtx,
  post: Post,
  media: SnapshotMedia,
  organizationId: string,
  onlyMissing = false,
) {
  const rows = await mediaRows(ctx, post);
  const saved: string[] = [];
  const kept: string[] = [];
  for (const row of rows) {
    const item = media.find(
      (m) => m.id === row._id && m.storageId === row.storageId && m.sha256 === row.sha256,
    );
    if (item && !(onlyMissing && await cachedAsset(post, row, organizationId))) {
      const { bufferAssetId, bufferUploadedAt } = item;
      await ctx.db.patch(row._id, { bufferAssetId, bufferUploadedAt });
      saved.push(await binding(row, bufferAssetId, organizationId));
    } else if (row.bufferAssetId) {
      const current = await binding(row, row.bufferAssetId, organizationId);
      if (post.bufferAssetBindings?.includes(current)) kept.push(current);
    }
  }
  await ctx.db.patch(post._id, { bufferAssetBindings: [...saved, ...kept] });
}
