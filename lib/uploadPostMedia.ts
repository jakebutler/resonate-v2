import type { Id } from "../convex/_generated/dataModel";

export type MediaUploadResult = { mediaId: Id<"postMedia">; changed: boolean; saveVersion: string; previousSaveVersion: string };
export class MediaUploadError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = "MediaUploadError"; }
}
export function postMediaEndpoint(convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL, siteUrl = process.env.NEXT_PUBLIC_CONVEX_SITE_URL) {
  if (!siteUrl && !convexUrl) throw new MediaUploadError("CONFIGURATION", "Image uploads are not configured.");
  const url = new URL(siteUrl || convexUrl!);
  if (!siteUrl) {
    if (url.hostname.endsWith(".convex.cloud")) url.hostname = url.hostname.replace(/\.convex\.cloud$/, ".convex.site");
    else if ((url.hostname === "127.0.0.1" || url.hostname === "localhost") && url.port === "3210") url.port = "3211";
    else throw new MediaUploadError("CONFIGURATION", "Image uploads need a Convex site URL.");
  }
  return new URL("/post-media", url).toString();
}
export async function uploadPostMedia({ file, postId, getToken, acknowledgeApprovalReset = false, onProgress, signal }: {
  file: File;
  postId: Id<"v2Posts">;
  getToken: (options: { template: "convex"; skipCache?: boolean }) => Promise<string | null>;
  acknowledgeApprovalReset?: boolean;
  onProgress?: (progress: { loaded: number; total: number }) => void;
  signal?: AbortSignal;
}): Promise<MediaUploadResult> {
  if (signal?.aborted) throw new MediaUploadError("ABORTED", "Image upload cancelled.");
  const url = new URL(postMediaEndpoint());
  url.searchParams.set("postId", postId);
  url.searchParams.set("fileName", file.name);
  url.searchParams.set("acknowledgeApprovalReset", String(acknowledgeApprovalReset));
  const attempt = async (skipCache: boolean) => {
    const token = await getToken({ template: "convex", ...(skipCache ? { skipCache } : {}) });
    if (!token) throw new MediaUploadError("UNAUTHORIZED", "Sign in to upload an image.");
    return send(token);
  };
  // Clerk tokens are short-lived and can expire during a slow upload. A 401 stored nothing, so retry once.
  try { return await attempt(false); }
  catch (error) {
    if (!(error instanceof MediaUploadError) || error.code !== "UNAUTHORIZED") throw error;
    return attempt(true);
  }
  function send(token: string) { return new Promise<MediaUploadResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const fail = (code: string, message: string) => reject(new MediaUploadError(code, message));
    const abort = () => { xhr.abort(); fail("ABORTED", "Image upload cancelled."); };
    const cleanup = () => signal?.removeEventListener("abort", abort);
    xhr.open("POST", url.toString());
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = event => onProgress?.({ loaded: event.loaded, total: event.lengthComputable ? event.total : file.size });
    xhr.onload = () => {
      cleanup();
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300 && typeof data.mediaId === "string" && typeof data.changed === "boolean" && typeof data.saveVersion === "string" && typeof data.previousSaveVersion === "string") resolve(data);
        else fail(typeof data.code === "string" ? data.code : "MEDIA_UPLOAD_FAILED", typeof data.message === "string" ? data.message : "The image could not be uploaded.");
      } catch { fail("MEDIA_UPLOAD_FAILED", "The image could not be uploaded."); }
    };
    xhr.onerror = () => { cleanup(); fail("NETWORK", "The upload connection failed. Try again."); };
    xhr.onabort = () => { cleanup(); fail("ABORTED", "Image upload cancelled."); };
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    xhr.send(file);
  }); }
}
