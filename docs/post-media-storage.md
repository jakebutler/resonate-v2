# LinkedIn post images (#365)

Images are actual JPG, PNG or WebP, at most 10,000,000 bytes, **36 million
pixels (JPG), 24 million (PNG) or 12.6 million (WebP)**, 20,000 pixels per side, and 20 images per LinkedIn post. sharp fully
decodes with `stats()` and warning-level failure; EXIF orientations 5–8 swap
the dimensions without rotating a second pixel buffer. Animated/multipage
images are refused, including PNG `acTL` before `IDAT`. The endpoint
stores the type it detects from the file, not the one the browser reports.

## API for #366

`uploadPostMedia({ file: File, postId: Id<"v2Posts">,
getToken: (options: { template: "convex" }) => Promise<string | null>,
acknowledgeApprovalReset?: boolean,
onProgress?: ({ loaded: number, total: number }) => void,
signal?: AbortSignal }): Promise<{ mediaId: Id<"postMedia">,
changed: boolean, saveVersion: string }>` lives in `lib/uploadPostMedia.ts`.
It uses XMLHttpRequest progress, bearer authentication and no cookies.
Failures throw `MediaUploadError` with `code` and a safe `message`.

The helper derives `/post-media` from `NEXT_PUBLIC_CONVEX_URL`, replacing
`.convex.cloud` with `.convex.site`, or local port 3210 with 3211.
`NEXT_PUBLIC_CONVEX_SITE_URL` optionally overrides that derivation.
Production requires no additional setting.

The HTTP API is `POST /post-media?postId=...&fileName=...&acknowledgeApprovalReset=true`.
Encode parameters with URLSearchParams; send the raw file body, its image
Content-Type, and `Authorization: Bearer <Clerk convex-template JWT>`.
OPTIONS preflight and all handler responses carry CORS headers. Success is
`{ mediaId, changed, saveVersion, previousSaveVersion }`; failure is `{ code, message }` with
401/403 for access, 413 for size, 409 for state/approval/cap, 400 for invalid
images, and 500 for unexpected failures. Internal errors are never exposed.
`previousSaveVersion` is the version just before the image was added. When it is
not the version the editor holds, someone else changed the post: keep the held
version, so the next save is refused instead of overwriting that change.

The client never supplies a storage ID. The HTTP action checks identity,
author plus owner/editor membership, LinkedIn channel, the text edit transition,
approval acknowledgement and the cap **before reading bytes**. It checks both
Content-Length when present and the body byte count, stores the file itself,
then calls an internal Node validator and an internal attach mutation. Attach
repeats all authorization and state checks in the insert transaction. Adding
appends and needs no expectedSaveVersion. Refusals delete request-created
files; after an uncertain attach outcome a row reference check protects a
committed attachment. If that check or deletion is unavailable, the file must
be retained/reconciled rather than risking deletion of a committed image.
There are no upload tickets, ownership scans or client storage-ID attachment API.

Other APIs in `postMedia`:

- `list({ postId })`: ordered rows with temporary thumbnail `url`, or null URL.
  It refuses viewers, other users and signed-out callers.
- `reorder({ postId, mediaIds, expectedSaveVersion, acknowledgeApprovalReset? })`:
  requires the complete exact ID permutation.
- `remove({ postId, mediaId, expectedSaveVersion, acknowledgeApprovalReset? })`:
  deletes the file and row and compacts order.
- `setAltText({ postId, mediaId, altText, altTextSource?: "author" | "draft",
  expectedSaveVersion, acknowledgeApprovalReset? })`: trims, max 1,000 characters.
- `setDecorative({ postId, mediaId, decorative, expectedSaveVersion,
  acknowledgeApprovalReset? })`: retains saved description.

The four mutations return `{ changed, saveVersion }`, require the current
saveVersion, and use ConvexError code/message refusals. Every media write clears
approval on the post and latest intent, updates mediaVersion and emits an audit
event. Alt/decorative edits preserve Buffer asset caches. Uploads may be sent
one after another. **Do not save unchanged alt text on blur**: even a no-op
media write clears approval. Use the latest returned saveVersion for edits.

Files cannot be reused as blog/legacy attachments. Deleting a post deletes
its media. Storage URLs are bearer URLs; authorization governs their issuance,
not later sharing or expiry. No editor or send support is introduced here.

## Contract for #367

Keep the `postMedia` row shape and `postMediaVersion(rows)` format unchanged:
ordered JSON `[order, sha256, altText ?? null, decorative]` tuples, undefined
for no rows. Text-only socialReleaseVersion remains byte-identical.
**Recompute postMediaVersion from the rows at claim and at the last check;
do not trust the cached post field alone.** Stored destination reviews, Queue
pins and series packets become stale after media changes.
[LM-03](buffer-api-notes.md#linkedin-images-through-schedule-review-lm-03)
recomputes the version in the claim transaction and immediately before create.
Only Schedule review can claim a media post with its ordered, uploaded assets.
Direct submission, retry and Queue refuse media.

## Local evidence and deployment boundary

Fresh-process runs of `scripts/measure-post-image.ts` on Node 24 / sharp 0.34.5,
with every file padded to the full 10,000,000 bytes and read through Blob and
arrayBuffer copies like the Node action. Peak RSS at the limits, worst shape:

| Format | Limit | Peak |
| --- | --- | --- |
| JPEG (progressive CMYK) | 36 million pixels | 274 MiB |
| PNG (interlaced 16-bit RGBA) | 24 million pixels | 298 MiB |
| WebP (with alpha) | 12.6 million pixels | 343 MiB |

A Convex Node action has 512 MiB. sharp runs with one thread and no cache; with
its defaults the same PNG shapes used far more. To reproduce, run
`tsx scripts/measure-post-image.ts create /tmp/invented-image png 20000 1200 --pad`,
then `tsx scripts/measure-post-image.ts inspect /tmp/invented-image png` in a
fresh process.

Tests run entirely against convex-test and mocked browser transport. Real
Clerk JWT verification (including platform handling of malformed/expired
tokens and CORS), deployed HTTP routing, storage MIME delivery, OCC contention,
and memory on Convex's Node runtime still need a live deployment check. No
Convex commands or provider calls are part of this validation.
