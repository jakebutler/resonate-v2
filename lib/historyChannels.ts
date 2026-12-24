import type { BrandId } from "./domain";

export type HistoryChannel = {
  id: string;
  organizationId: string;
  name: string;
  type: string;
};

/**
 * Which connected LinkedIn account belongs to which brand when reading what was
 * already published. This is not the send mapping in publishRoute.ts: listing an
 * account here never makes it possible to send to it.
 */
const pages: Partial<Record<BrandId, string>> = {
  corvo: "corvo-labs-us",
  "lower-db": "the-lower-db",
};

export type HistoryMatch =
  | { ok: true; channel: HistoryChannel }
  | { ok: false; reason: "not-connected" | "ambiguous" };

/** A page is matched by its name. The profile is matched only when exactly one is connected. */
export function historyChannelFor(
  brandId: BrandId,
  channels: readonly HistoryChannel[],
): HistoryMatch {
  const matches =
    brandId === "personal"
      ? channels.filter((channel) => channel.type === "profile")
      : channels.filter(
          (channel) => channel.type !== "profile" && channel.name === pages[brandId],
        );
  if (matches.length === 1) return { ok: true, channel: matches[0] };
  return { ok: false, reason: matches.length ? "ambiguous" : "not-connected" };
}
