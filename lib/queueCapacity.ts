export const CAPACITY_MAX_AGE_MS = 5 * 60 * 1000;
export type QueueObservation = {
  identity: string;
  channelId: string;
  organizationId: string;
  checkedAt: number;
  complete: boolean;
  providerPosts: {
    id: string;
    channelId: string;
    status: string;
    dueAt?: string;
    /** Only read when posts are compared with it, and only for the account itself. */
    text?: string;
  }[];
  organizationLimit?: number;
  error?: string;
  apiWindows?: { policy: string; remaining: number; resetsAt: number }[];
};
export type DispatchAllocation = {
  providerPostId?: string;
  status: "active" | "uncertain" | "confirmed" | "released";
  channelId: string;
  organizationId: string;
  postId: string;
  dueAt?: string;
};
/**
 * How many posts one account may have waiting. Buffer reports its limit with
 * every count. The owner's own number only lowers it, and does not run out.
 */
export const effectiveLimit = (reported: number | undefined, own: number | undefined) =>
  (reported === undefined ? undefined : Math.min(reported, own ?? reported));

/** Buffer can be a little late with a post. */
const SENT_MS = 10 * 60_000;
/**
 * How many places are probably free now, from a count that may be hours old. A
 * post is taken as gone when its time came after that count. One that was late
 * already then is stuck, and still takes its place. This only decides whether
 * asking Buffer is worth it.
 */
export function likelyFree(
  observation: QueueObservation, ownLimit: number | undefined,
  { channelReserved, organizationReserved }: { channelReserved: number; organizationReserved: number },
  claims: readonly DispatchAllocation[], now = Date.now(),
) {
  const { organizationLimit, channelId, organizationId, checkedAt, providerPosts } = observation;
  if (organizationLimit === undefined) return 0;
  const waits = ({ dueAt = "" }: { dueAt?: string }) => !(Date.parse(dueAt) > checkedAt && Date.parse(dueAt) + SENT_MS < now);
  const counted = new Set(providerPosts.map(({ id }) => id));
  const taken = [
    ...providerPosts.filter(waits),
    ...claims.filter((claim) => claim.status !== "released" && claim.organizationId === organizationId &&
      !(claim.providerPostId && counted.has(claim.providerPostId)) && waits(claim)),
  ];
  return Math.min(
    effectiveLimit(organizationLimit, ownLimit)! - channelReserved - taken.filter((post) => post.channelId === channelId).length,
    organizationLimit - organizationReserved - taken.length,
  );
}

export function capacityProjection(
  observation: QueueObservation | null | undefined,
  /** The most the owner wants waiting there, if that is less than Buffer allows. */
  ownLimit: number | undefined,
  reservations: {
    postId: string;
    providerPostId?: string;
    status: string;
    channelId: string;
    organizationId: string;
  }[],
  claims: DispatchAllocation[],
  now = Date.now(),
) {
  const providerIds = new Set(observation?.providerPosts.map((p) => p.id));
  const activeProvider = (observation?.providerPosts ?? []).filter((p) =>
    ["scheduled", "sending"].includes(p.status),
  );
  const channelUsed = activeProvider.filter(
    (p) => p.channelId === observation?.channelId,
  ).length;
  const organizationUsed = activeProvider.length;
  // Only unreflected dispatch claims count; a provider row consumes the slot once.
  const unresolved = claims.filter(
    (c) =>
      c.status !== "released" &&
      (!c.providerPostId || !providerIds.has(c.providerPostId)),
  );
  const channelClaims = unresolved.filter(
    (c) => c.channelId === observation?.channelId,
  ).length;
  const organizationClaims = unresolved.filter(
    (c) => c.organizationId === observation?.organizationId,
  ).length;
  const claimPosts = new Set(claims.filter(c => c.status !== "released").map((c) => c.postId));
  const unconsumed = reservations.filter(
    (r) =>
      r.status === "reserved" &&
      !claimPosts.has(r.postId) &&
      (!r.providerPostId || !providerIds.has(r.providerPostId)),
  );
  const channelReserved = unconsumed.filter(
    (r) => r.channelId === observation?.channelId,
  ).length;
  const organizationReserved = unconsumed.filter(
    (r) => r.organizationId === observation?.organizationId,
  ).length;
  let unknown: string | null = null;
  if (!observation) unknown = "Capacity has not been checked.";
  else if (!observation.complete && observation.error === "missing-organization-limit")
    unknown = "Verify the organization queue ceiling.";
  else if (!observation.complete)
    unknown = "Provider pagination is incomplete; capacity is unknown.";
  else if (
    now - observation.checkedAt > CAPACITY_MAX_AGE_MS ||
    observation.checkedAt > now + 60000
  )
    unknown = "Capacity observation is stale; refresh before review.";
  else if (observation.organizationLimit === undefined)
    unknown = "Verify the organization queue ceiling.";
  const channelLimit = effectiveLimit(observation?.organizationLimit, ownLimit);
  const channelFree =
    channelLimit === undefined
      ? null
      : Math.max(0, channelLimit - channelUsed - channelClaims);
  const organizationFree =
    observation?.organizationLimit === undefined
      ? null
      : Math.max(
          0,
          observation.organizationLimit - organizationUsed - organizationClaims,
        );
  const available = unknown
    ? null
    : Math.max(
        0,
        Math.min(
          channelFree! - channelReserved,
          organizationFree === null
            ? Infinity
            : organizationFree - organizationReserved,
        ),
      );
  return {
    channelUsed,
    organizationUsed,
    channelFree,
    organizationFree,
    channelReserved,
    organizationReserved,
    channelClaims,
    organizationClaims,
    availableForBacklog: available,
    unknown,
  };
}
