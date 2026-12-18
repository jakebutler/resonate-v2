import { destinationIdentity, type BufferDestination } from "./bufferContracts";
import type { BrandId, ChannelId } from "./domain";

export type RoutePost = {
  brandId: BrandId;
  channelId: ChannelId;
  accountId?: string | null;
};

export type BrandRoute = {
  kind: "brand-route";
  brandId: BrandId;
  channelName: string;
  routable: boolean;
  destinationIdentity?: string;
};

export type PublishRoute =
  | BrandRoute
  | { kind: "account"; brandId: BrandId }
  | { kind: "unassigned"; brandId: BrandId };

export const ACCOUNTS_NOT_READY = "Publishing accounts are not ready.";

const defaults: Partial<Record<BrandId, string>> = {
  corvo: "corvo-labs-us",
  "lower-db": "the-lower-db",
};

// A non-empty deployment list replaces the entire default list, even when
// malformed. The first matching entry wins, including an empty channel.
function bufferLinkedInChannelForBrand(brandId: BrandId, mapping?: string) {
  if (!mapping?.trim()) return defaults[brandId];
  for (const pair of mapping.split(",")) {
    const separator = pair.indexOf(":");
    if (separator !== -1 && pair.slice(0, separator).trim() === brandId)
      return pair.slice(separator + 1).trim();
  }
}

export function resolvePublishRoute(
  { brandId, channelId, accountId }: RoutePost,
  { mapping, destination, routable }: {
    mapping?: string;
    destination?: BufferDestination | null;
    routable?: boolean;
  } = {},
): PublishRoute {
  if (accountId != null) return { kind: "account", brandId };
  const channelName = channelId === "linkedin" && bufferLinkedInChannelForBrand(brandId, mapping);
  if (!channelName) return { kind: "unassigned", brandId };
  return {
    kind: "brand-route", brandId, channelName, routable: routable === true,
    ...(destination?.organizationId && destination.channelId
      ? { destinationIdentity: destinationIdentity(destination) } : {}),
  };
}

export function routeRefusal(route: Exclude<PublishRoute, BrandRoute>) {
  return route.kind === "account"
    ? ACCOUNTS_NOT_READY
    : `No Buffer LinkedIn channel mapping exists for brand ${route.brandId}.`;
}
