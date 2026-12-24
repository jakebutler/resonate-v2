import type { SnapshotMedia } from "../convex/bufferMedia";
import {
  observeBufferRateLimit,
  spendBufferRequest,
  type BufferRequestBudget,
} from "./bufferContracts";

type FileInput = {
  identity: Omit<SnapshotMedia[number], "bufferAssetId" | "bufferUploadedAt">;
  cached?: Pick<SnapshotMedia[number], "bufferAssetId" | "bufferUploadedAt">;
  url: string;
  contentType: string;
};
type Asset = { id: string; status: string; type?: string };
const pollQuery = `query BufferAssets($input: AssetsInput!) {
  assets(input: $input) { edges { node { id status type } } }
}`;
const failed =
  "An image upload failed. Nothing was scheduled. Check the images and try again.";
const timeout = "Image upload timed out. Nothing was scheduled. Try again.";
const denied =
  "Buffer refused the upload. Nothing was scheduled. Check that the Buffer key in Resonate can upload images.";
const limited =
  "Buffer reached its rate limit. Nothing was scheduled. Wait and try again.";

// One deadline across all files leaves room for destination checks, create
// and receipt persistence. Upload requests have their own rate limit.
export async function uploadBufferMedia(
  { files, organizationId }: { files: FileInput[]; organizationId: string },
  key: string,
  budget: BufferRequestBudget,
): Promise<{ media: SnapshotMedia; reason?: undefined } | { media: SnapshotMedia; reason: string }> {
  const deadline = Date.now() + 180_000;
  const controller = new AbortController();
  // Finished files are returned even when a later one fails, so the next try starts from there.
  const pending = new Set<string>();
  const uploaded: SnapshotMedia = [];
  const finished = () => uploaded.filter((item) => !pending.has(item.bufferAssetId));
  let reason = failed;
  async function request(upload: boolean, body: unknown) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      reason = timeout;
      throw new Error();
    }
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(Math.min(remaining, upload ? 40_000 : 15_000)),
    ]);
    try {
      const response = await fetch(
        upload
          ? "https://uploads.buffer.com/uploads/url"
          : "https://api.buffer.com",
        {
          method: "POST",
          redirect: "error",
          signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + key,
            ...(upload ? { Prefer: "wait=30" } : {}),
          },
          body: JSON.stringify(body),
        },
      );
      // Uploads have their own allowance, so only a refusal counts against the shared budget.
      if (!upload || response.status === 429) observeBufferRateLimit(response, budget);
      if (
        response.status === 429 ||
        budget.remaining < 3 ||
        (budget.backoffUntil ?? 0) > Date.now()
      ) {
        reason = limited;
        budget.backoffUntil ??= Date.now() + 60_000;
        throw new Error();
      }
      if (response.status === 401 || response.status === 403) reason = denied;
      if (response.status !== 200 && !(upload && response.status === 202))
        throw new Error();
      const data = await response.json();
      if (
        data.errors?.length ||
        (response.status === 202 && data.status !== "processing")
      )
        throw new Error();
      return data;
    } catch (error) {
      if (signal.aborted && !controller.signal.aborted) reason = timeout;
      throw error;
    }
  }
  function check(asset: Asset) {
    if (
      typeof asset?.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,256}$/.test(asset.id) ||
      (asset.type !== undefined && asset.type !== "image") ||
      !["ready", "processing"].includes(asset.status)
    )
      throw new Error();
  }

  try {
    const media: SnapshotMedia = [];
    for (let start = 0; start < files.length; start += 5) {
      const batch = await Promise.all(
        files.slice(start, start + 5).map(async (file) => {
          if (file.cached) return { ...file.identity, ...file.cached };
          const extension =
            file.contentType === "image/jpeg"
              ? "jpg"
              : file.contentType.slice(6);
          const filename =
            "image-" + (file.identity.order + 1) + "." + extension;
          const bufferUploadedAt = Date.now();
          const asset: Asset = await request(true, {
            url: file.url,
            metadata: { filename, organizationId },
          });
          check(asset);
          if (asset.status === "processing") pending.add(asset.id);
          const item = {
            ...file.identity,
            bufferAssetId: asset.id,
            bufferUploadedAt,
          };
          uploaded.push(item);
          return item;
        }),
      );
      media.push(...batch);
    }
    for (let delay = 5000; pending.size; delay = Math.min(delay * 2, 60000)) {
      if (Date.now() + delay >= deadline) return { media: finished(), reason: timeout };
      await new Promise((resolve) => setTimeout(resolve, delay));
      spendBufferRequest(budget);
      const result = await request(false, {
        query: pollQuery,
        variables: { input: { organizationId, ids: [...pending] } },
      });
      const edges: { node: Asset }[] = result.data.assets.edges;
      if (!Array.isArray(edges) || edges.length !== pending.size)
        throw new Error();
      const seen = new Set<string>();
      for (const { node } of edges) {
        check(node);
        if (!pending.has(node.id) || seen.has(node.id)) throw new Error();
        seen.add(node.id);
        if (node.status === "ready") pending.delete(node.id);
      }
    }
    return Date.now() >= deadline ? { media: finished(), reason: timeout } : { media };
  } catch {
    controller.abort();
    return { media: finished(), reason };
  }
}
