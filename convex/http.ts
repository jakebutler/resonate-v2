import { httpRouter } from "convex/server";
import { ConvexError } from "convex/values";
import { requireUserId } from "./campaignAccess";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { POST_MEDIA_MAX_BYTES } from "../lib/postMedia";

// Bearer authentication only; no credentials or cookies. Any origin may use a valid token.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Vary": "Origin",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
function refuse(code: string, message: string): never { throw new ConvexError({ code, message }); }
export const uploadPostMedia = httpAction(async (ctx, request) => {
  let storageId: Id<"_storage"> | undefined;
  let attaching = false;
  try {
    let identity;
    try { identity = await requireUserId(ctx); } catch { /* invalid token */ }
    if (!request.headers.get("Authorization")?.startsWith("Bearer ") || !identity)
      refuse("UNAUTHORIZED", "Sign in to upload an image.");
    const params = new URL(request.url).searchParams;
    const postId = params.get("postId") as Id<"v2Posts"> | null;
    const fileName = params.get("fileName")?.trim() ?? "";
    if (!postId || !fileName || fileName.length > 160 || /[\\/\u0000-\u001f]/.test(fileName))
      refuse("MEDIA_REQUEST", "Choose an image with a valid file name and post.");
    const args = { postId, acknowledgeApprovalReset: params.get("acknowledgeApprovalReset") === "true" };
    await ctx.runMutation(internal.postMedia.authorizeUpload, args);
    const length = request.headers.get("Content-Length");
    if (length && Number(length) > POST_MEDIA_MAX_BYTES) refuse("MEDIA_TOO_LARGE", "This image is over 10 MB.");
    // Enforce the actual byte count as the body arrives, even without Content-Length.
    const reader = request.body?.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    if (reader) {
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        size += next.value.byteLength;
        if (size > POST_MEDIA_MAX_BYTES) { await reader.cancel(); refuse("MEDIA_TOO_LARGE", "This image is over 10 MB."); }
        chunks.push(new Uint8Array(next.value));
      }
    }
    storageId = await ctx.storage.store(new Blob(chunks, { type: request.headers.get("Content-Type") ?? "" }));
    const metadata = await ctx.runAction(internal.postMediaActions.validate, { storageId });
    attaching = true;
    const result = await ctx.runMutation(internal.postMedia.attach, { ...args, ...metadata, storageId, fileName });
    return json(result);
  } catch (error) {
    if (storageId) {
      // If a mutation committed but its response was lost, never delete its attached file.
      // If the reference check itself is unavailable, retain the file for reconciliation.
      try {
        if (!attaching || !await ctx.runQuery(internal.postMedia.referencesFile, { storageId })) await ctx.storage.delete(storageId);
      } catch { /* A failed cleanup needs operational reconciliation. */ }
    }
    const data = error instanceof ConvexError ? error.data : null;
    if (data && typeof data === "object" && "code" in data && "message" in data && typeof data.code === "string" && typeof data.message === "string") {
      const status = data.code === "UNAUTHORIZED" ? 401 : /ACCESS|EDITOR/.test(data.code) ? 403 : data.code === "MEDIA_TOO_LARGE" ? 413 : /SAVE_|MEDIA_LIMIT/.test(data.code) ? 409 : 400;
      return json({ code: data.code, message: data.message }, status);
    }
    return json({ code: "MEDIA_UPLOAD_FAILED", message: "The image could not be uploaded. Refresh the post and try again." }, 500);
  }
});
const http = httpRouter();
http.route({ path: "/post-media", method: "POST", handler: uploadPostMedia });
http.route({ path: "/post-media", method: "OPTIONS", handler: httpAction(async () => new Response(null, { status: 204, headers: cors })) });
export default http;
