/** Decimal MB is the stricter LinkedIn limit. Blog hero limits are independent. */
export const POST_MEDIA_MAX_BYTES = 10_000_000;
export const POST_MEDIA_MAX_IMAGES = 20;
export type MediaVersionRow = {
  order: number;
  sha256: string;
  altText?: string;
  decorative: boolean;
};
/** Shared by mutations and send-time review; timestamps and provider caches are not editorial. */
export function postMediaVersion(
  rows: readonly MediaVersionRow[],
): string | undefined {
  if (!rows.length) return undefined;
  return JSON.stringify(
    [...rows]
      .sort((a, b) => a.order - b.order)
      .map((row) => [
        row.order,
        row.sha256,
        row.altText ?? null,
        row.decorative,
      ]),
  );
}
