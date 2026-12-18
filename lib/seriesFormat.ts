export const seriesFormats = {
  linkedin: "LinkedIn posts",
  "corvo-blog": "Blog posts",
  "linkedin-article": "LinkedIn articles",
} as const;
export type SeriesFormat = keyof typeof seriesFormats;

export function formatForSeries(channel?: string): SeriesFormat {
  if (channel === "corvo-blog" || channel === "linkedin-article") return channel;
  return "linkedin";
}
