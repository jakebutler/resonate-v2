# LinkedIn media storage (LM-01)

Images use decimal MB: at most **10,000,000 bytes**, the stricter interpretation
of LinkedIn's 10 MB limit. The blog hero remains limited to 5 MiB. Supported
formats are actual JPEG, PNG and WebP, fully decoded with sharp's warning-level
failure policy, at most 40 million pixels and 20,000 pixels per side. Animated
and multipage files are refused. Dimensions reflect EXIF orientation.

## Public API for LM-02

All functions require the post author and owner/editor brand membership. Even
list and file URL reads refuse viewers. Post ownership uses `getOwnedPost`,
extracted unchanged from publishing. Media edits use `assertCurrentSave`, with
exactly the text save's transition, stale-version and approval-reset checks.

- `postMedia.generateUploadUrl({ postId })` mutation returns
  `{ uploadId: Id<"postMediaUploads">, uploadUrl: string }`. Upload the browser
  File directly to that URL using Convex's storage HTTP upload protocol; its
  response supplies `storageId`. Tickets expire for attachment after one hour.
- `postMediaActions.add({ postId, uploadId, storageId, fileName,
  expectedSaveVersion, acknowledgeApprovalReset? })` action returns
  `{ mediaId: Id<"postMedia">, changed: boolean, saveVersion: string }`.
  A separate Node action module is necessary for sharp. Bytes are never action
  arguments. Begin and final attach each recheck authorization and save state.
- `postMedia.list({ postId })` query returns ordered stored rows, each with
  `_id`, `_creationTime`, `userId`, `brandId`, `postId`, `order`, `kind: "image"`,
  `storageId`, `sha256`, `bytes`, `contentType`, `fileName`, `width`, `height`,
  optional `altText`, optional `altTextSource: "author" | "draft"`, `decorative`,
  optional `bufferAssetId`, optional `bufferUploadedAt`, `createdAt`, `updatedAt`,
  and `url: string | null` (temporary thumbnail URL).
- `postMedia.reorder({ postId, mediaIds, expectedSaveVersion,
  acknowledgeApprovalReset? })` requires the complete exact ID permutation.
- `postMedia.remove({ postId, mediaId, expectedSaveVersion,
  acknowledgeApprovalReset? })` removes the row and file and compacts order.
- `postMedia.setAltText({ postId, mediaId, altText,
  altTextSource?: "author" | "draft", expectedSaveVersion,
  acknowledgeApprovalReset? })` trims text, defaults its source to author and
  clears empty descriptions. Maximum 1,000 characters.
- `postMedia.setDecorative({ postId, mediaId, decorative, expectedSaveVersion,
  acknowledgeApprovalReset? })` retains any saved description.

The last four mutations return `{ changed: boolean, saveVersion: string }`.
Use the latest returned saveVersion for the next edit; the existing post and
calendar queries also expose it. No-op media writes currently count as edits.
Alt text and decorative changes retain the file's Buffer asset cache.
Native Convex URLs are bearer URLs, not expiring authenticated links: access is
checked before URL issuance, but a recipient can share the returned URL. This
is a limitation of the existing storage URL path; true URL expiry/revocation
would require a separately signed serving endpoint.
`v2Storage.getFileUrl({ fileId, postId? })` permits media reads under the same
editor/author rule. Media cannot be reused as blog or legacy attachments.

## Storage safety and failed uploads

A client storage ID is hostile. Before any bytes are read, a transaction rejects
IDs owned by post media, visual references, raw/exported visual versions,
registered uploads, canonical blog heroes or legacy hero/file attachments.
Pending and late visual output and reflection exports are protected too.
Historical ownership without an index requires scans; large datasets may need
indexed ownership backfill later. Those checks fail closed on query limits.

An upload ticket is consumed by reserving the storage ID exclusively, before
validation; replay and concurrent use cannot attach it twice. The final insert
rechecks ownership, authorization, save version, channel and the 20-image cap.
Reservations remain as tombstones after removal or post deletion.

**Rejected client-supplied files are never deleted.** Convex's upload URL does
not bind the returned ID to the requesting principal. Even a recent unowned
file is insufficient proof that this caller uploaded it. Invalid images, failed
attachments and abandoned uploads can therefore leave inaccessible storage
orphans; garbage collection needs a separately designed ownership-safe flow.
A failed/consumed upload requires a new ticket and upload. Existing owned files
are never read or deleted by a refused attachment.

## Contract for LM-03

`lib/postMedia.ts` exports `postMediaVersion(rows)` where each row supplies
`{ order, sha256, altText?, decorative }`. It returns `undefined` for no rows,
otherwise ordered JSON tuples `[order, sha256, altText ?? null, decorative]`.
Every media mutation derives `v2Posts.mediaVersion` in the same transaction,
clears post and latest intent approval, and records `post.media_change`.
`socialReleaseVersion` appends this value only when defined; text-only approval
strings remain byte-identical. Existing callers pass full post objects; the
client destination-review type now explicitly carries the optional field.

LM-03 should recompute this version from the rows in the claim transaction,
and store/compare the reviewed media snapshot. Add its readiness and review
fields, Buffer preparation and dispatch there. Until then,
`bufferSubmissionContext` refuses posts with a mediaVersion or a media row,
covering direct, reviewed, retry and Queue claims. `revalidateBufferClaim`
also refuses media immediately before the provider request.

Post deletion removes attached media rows and storage files transactionally.
Other canonical creation paths create fresh text drafts from explicit fields;
none copies an existing v2 post with attachments. The other post deletion API
operates on legacy `posts`, not `v2Posts`, so it needs no media cleanup.
No editor UI, provider uploads, send support or automatic retention deletion
is introduced here.
