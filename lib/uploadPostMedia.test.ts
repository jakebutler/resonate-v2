import { afterEach, expect, it, vi } from "vitest";
import { postMediaEndpoint, uploadPostMedia } from "./uploadPostMedia";
import type { Id } from "../convex/_generated/dataModel";
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it("derives cloud and local endpoints and honors the site override", () => {
  expect(postMediaEndpoint("https://invented.convex.cloud", "")).toBe("https://invented.convex.site/post-media");
  expect(postMediaEndpoint("http://127.0.0.1:3210", "")).toBe("http://127.0.0.1:3211/post-media");
  expect(postMediaEndpoint("http://localhost:3210", "")).toBe("http://localhost:3211/post-media");
  expect(postMediaEndpoint("https://invented.convex.cloud", "https://upload.invalid")).toBe("https://upload.invalid/post-media");
});
function fixture() {
  const xhr = { open: vi.fn(), setRequestHeader: vi.fn(), send: vi.fn(), abort: vi.fn(), upload: { onprogress: null as ((event: unknown) => void) | null }, onload: null as (() => void) | null, onerror: null as (() => void) | null, onabort: null as (() => void) | null, status: 200, responseText: JSON.stringify({ mediaId: "invented", changed: true, saveVersion: "version" }) };
  vi.stubGlobal("XMLHttpRequest", class { constructor() { return xhr; } });
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://invented.convex.cloud");
  vi.stubEnv("NEXT_PUBLIC_CONVEX_SITE_URL", "");
  const options = { file: new File(["invented"], "garden & flowers.png", { type: "image/png" }), postId: "invented-post" as Id<"v2Posts">, getToken: vi.fn().mockResolvedValue("invented"), acknowledgeApprovalReset: true };
  return { xhr, options };
}
it("sends the Clerk token and safely encoded name, reports progress and returns JSON", async () => {
  const { xhr, options } = fixture();
  const onProgress = vi.fn();
  const pending = uploadPostMedia({ ...options, onProgress });
  await Promise.resolve();
  expect(options.getToken).toHaveBeenCalledWith({ template: "convex" });
  expect(xhr.setRequestHeader).toHaveBeenCalledWith("Authorization", "Bearer invented");
  expect(new URL(xhr.open.mock.calls[0][1]).searchParams.get("fileName")).toBe(options.file.name);
  xhr.upload.onprogress!({ loaded: 4, total: 8, lengthComputable: true });
  expect(onProgress).toHaveBeenCalledWith({ loaded: 4, total: 8 });
  xhr.onload!();
  await expect(pending).resolves.toEqual({ mediaId: "invented", changed: true, saveVersion: "version" });
});
it.each(["json", "network", "abort", "malformed"])("handles %s upload failure", async kind => {
  const { xhr, options } = fixture();
  const controller = new AbortController();
  const pending = uploadPostMedia({ ...options, signal: controller.signal });
  await Promise.resolve();
  if (kind === "json") { xhr.status = 413; xhr.responseText = JSON.stringify({ code: "MEDIA_TOO_LARGE", message: "This image is over 10 MB." }); xhr.onload!(); }
  if (kind === "network") xhr.onerror!();
  if (kind === "abort") controller.abort();
  if (kind === "malformed") { xhr.responseText = "broken"; xhr.onload!(); }
  await expect(pending).rejects.toMatchObject({ code: kind === "json" ? "MEDIA_TOO_LARGE" : kind === "network" ? "NETWORK" : kind === "abort" ? "ABORTED" : "MEDIA_UPLOAD_FAILED" });
});
it("does not send an upload aborted while getting its token", async () => {
  const { xhr, options } = fixture();
  const controller = new AbortController();
  const pending = uploadPostMedia({ ...options, signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ code: "ABORTED" });
  expect(xhr.send).not.toHaveBeenCalled();
});
