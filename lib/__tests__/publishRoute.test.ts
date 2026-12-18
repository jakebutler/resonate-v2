import { describe, expect, it, vi } from "vitest";
import { resolvePublishRoute, type RoutePost } from "../publishRoute";
import { bufferProviderAdapter } from "../providerAdapters";
import { destinationIdentity, type BufferDestination } from "../bufferContracts";

const post = { brandId: "corvo", channelId: "linkedin" } as const;
const destination: BufferDestination = {
  channelId: "page", organizationId: "org", displayName: "Reviewed", handle: "reviewed",
  accountType: "page", disconnected: false, locked: false, queuePaused: false,
  flagsVerified: true, checkedAt: Date.now(),
  firstComment: { value: "unknown", source: "unknown", checkedAt: Date.now(), evidence: "" },
};
const identity = destinationIdentity(destination);

describe("resolvePublishRoute", () => {
  it.each([
    [post, undefined, true, "corvo-labs-us"],
    [{ ...post, brandId: "lower-db" }, "  ", true, "the-lower-db"],
    [post, "personal:mine, corvo: reviewed ", true, "reviewed"],
    [post, undefined, false, "corvo-labs-us"],
    [post, undefined, undefined, "corvo-labs-us"],
  ] as const)("keeps mapped routes separate from routability: %o %s %s", (input, mapping, routable, channelName) => {
    expect(resolvePublishRoute(input, { mapping, routable, destination })).toEqual({
      kind: "brand-route", brandId: input.brandId, channelName, routable: !!routable, destinationIdentity: identity,
    });
  });

  it.each<[RoutePost, string | undefined, string]>([
    [post, "personal:mine", "unassigned"],
    [post, "corvo: ,corvo:ignored", "unassigned"],
    [{ ...post, brandId: "freshproof" }, undefined, "unassigned"],
    [{ ...post, channelId: "reddit" }, undefined, "unassigned"],
    [{ ...post, accountId: "explicit" }, undefined, "account"],
    [{ ...post, accountId: "explicit", channelId: "x" }, "personal:mine", "account"],
  ])("never borrows a brand destination: %o", (input, mapping, kind) => {
    expect(resolvePublishRoute(input, { mapping, routable: true, destination })).toEqual({ kind, brandId: input.brandId });
  });

  it("does not infer physical identity from the channel name or incomplete discovery", () => {
    expect(resolvePublishRoute(post)).not.toHaveProperty("destinationIdentity");
    expect(resolvePublishRoute(post, { destination: { ...destination, organizationId: "" } })).not.toHaveProperty("destinationIdentity");
  });
});

const submission = {
  ...post, postId: "fixture", title: "Title", content: "Body", scheduledDate: "2035-12-12",
  scheduledTime: "09:00", timezone: "UTC", idempotencyKey: "fixture", expectedDestination: destination,
};
const context = {
  env: { BUFFER_API_KEY: "fixture", BUFFER_LIVE_SUBMISSION: "approved" },
  liveProviderValidationApproved: true,
};
it("uses the claimed channel even when it differs from defaults, and holds a changed live identity", async () => {
  const route = resolvePublishRoute(post, { mapping: "corvo:reviewed", routable: true, destination });
  const fetchImpl = vi.fn()
    .mockResolvedValueOnce(Response.json({ data: { account: { organizations: [{ id: "org" }] } } }))
    .mockResolvedValueOnce(Response.json({ data: { channels: [{ id: "other", organizationId: "org",
      name: "reviewed", service: "linkedin", isDisconnected: false, isLocked: false, isQueuePaused: false }] } }));
  expect(await bufferProviderAdapter.submit(submission, { ...context, route, fetchImpl }))
    .toMatchObject({ ok: false, sanitizedResponse: { destinationChanged: true } });
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it("refuses missing and account routes without discovery", async () => {
  const fetchImpl = vi.fn();
  for (const route of [undefined, resolvePublishRoute({ ...post, accountId: "future" })]) {
    const result = await bufferProviderAdapter.submit(submission, { ...context, route, fetchImpl });
    expect(result.ok).toBe(false);
    if (route) expect(result.reason).toMatch(/accounts are not ready/i);
  }
  expect(fetchImpl).not.toHaveBeenCalled();
});
