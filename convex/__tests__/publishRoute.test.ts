import { convexTest } from "convex-test";
import { defineSchema } from "convex/server";
import { afterEach, expect, it, vi } from "vitest";
import { destinationIdentity } from "../../lib/bufferContracts";
import { socialReleaseVersion } from "../../lib/socialPayload";
import { seedCapacity } from "../../test-support/queueCapacityFixture";
import { api, internal } from "../_generated/api";
import { previewSeedPosts } from "../previewSeedData";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const userId = "writer";
const brandId = "corvo";
const destination = {
  channelId: "page", organizationId: "org", displayName: "Fixture", handle: "corvo-labs-us",
  accountType: "page", disconnected: false, locked: false, queuePaused: false, flagsVerified: true,
  checkedAt: Date.now(), firstComment: {
    value: "unknown" as const, source: "unknown" as const, checkedAt: Date.now(), evidence: "Fixture",
  },
};
const identity = destinationIdentity(destination);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function fixture(futurePost = false) {
  // Future account-bearing documents exist only in this in-memory harness.
  const t = convexTest(futurePost ? defineSchema(schema.tables, { schemaValidation: false }) : schema, modules);
  const user = t.withIdentity({ subject: userId });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const { postId } = await user.mutation(api.publishing.createPostWithIntent, {
    brandId, channelId: "linkedin", title: "Intro", content: "An introduction",
    scheduledDate: "2035-01-22", scheduledTime: "09:30", timezone: "UTC",
  });
  await t.mutation(internal.bufferDestinations.record, { userId, brandId, destination });
  await seedCapacity(t, userId, brandId, destination);
  const item = async () => (await user.query(api.publishing.getCalendarItem, { postId }))!;
  const approve = async () => {
    await user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
    await user.mutation(api.bufferDestinations.pin, {
      postId, identity, expectedVersion: socialReleaseVersion((await item()).post),
    });
  };
  const assign = () => t.run(ctx => {
    const future = { accountId: "future", updatedAt: Date.now() };
    return ctx.db.patch(postId, future);
  });
  const snapshot = () => t.run(async ({ db }) => ({
    post: await db.get(postId), intents: await db.query("v2PublishingIntents").collect(),
    destinations: await db.query("bufferDestinations").collect(), observations: await db.query("queueObservations").collect(),
    attempts: await db.query("v2PublishAttempts").collect(), claims: await db.query("queueDispatchClaims").collect(),
    plans: await db.query("queuePlans").collect(), reservations: await db.query("queueReservations").collect(),
    states: await db.query("v2ProviderStates").collect(), audit: await db.query("v2AuditEvents").collect(),
    reviews: await db.query("queueReleaseReviews").collect(),
  }));
  vi.stubEnv("BUFFER_LIVE_SUBMISSION", "approved");
  vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", "approved");
  vi.stubEnv("BUFFER_API_KEY", "fixture");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  return { t, user, postId, item, assign, approve, snapshot, fetch };
}

it("keeps every preview fixture on its existing channel and physical destination", async () => {
  const { user } = await fixture();
  vi.stubEnv("ALLOW_PREVIEW_SEED", "1");
  vi.stubEnv("CONVEX_CLOUD_URL", "https://fixture.convex.cloud");
  await user.mutation(api.publishing.seedPreviewWorkspace, {});
  const items = await user.query(api.publishing.listCalendarItems, {});
  for (const seed of previewSeedPosts) {
    const row = items.find(item => item.post.title === seed.title)!;
    expect(row.post.channelId).toBe(seed.channelId);
    expect(row.route).toEqual(seed.channelId === "linkedin"
      ? { kind: "brand-route", destinationIdentity: identity } : { kind: "unassigned" });
  }
});

it("resolves the list and filtered-out item on the server, including a newly mapped brand", async () => {
  const { user, t, postId, item } = await fixture();
  vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "personal:mine");
  const personal = await user.mutation(api.publishing.createPostWithIntent, {
    brandId: "personal", channelId: "linkedin", title: "Personal", content: "Text",
  });
  await t.mutation(internal.bufferDestinations.record, { userId, brandId: "personal", destination: { ...destination, handle: "mine" } });
  const rows = await user.query(api.publishing.listCalendarItems, { brandIds: ["personal"] });
  expect(rows).toHaveLength(1);
  expect(rows[0].post._id).toBe(personal.postId);
  expect(rows[0].route).toEqual({ kind: "brand-route", destinationIdentity: identity });
  expect((await user.query(api.publishing.getCalendarItem, { postId: personal.postId }))?.route).toEqual(rows[0].route);
  expect((await item()).route).toEqual({ kind: "unassigned" });
  expect(await user.query(api.publishing.listCalendarItems, { brandIds: [brandId] }))
    .toMatchObject([{ post: { _id: postId }, route: { kind: "unassigned" } }]);
});

it("creates, edits and saves an unmapped draft without allowing a send", async () => {
  const { user, t, fetch } = await fixture();
  vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "personal:mine");
  const { postId } = await user.mutation(api.publishing.createPostWithIntent, {
    brandId, channelId: "linkedin", title: "Notes", content: "Draft", scheduledDate: "2035-02-01",
  });
  const read = async () => (await user.query(api.publishing.getCalendarItem, { postId }))!;
  await user.mutation(api.publishing.updateContent, { postId, content: "Saved", expectedSaveVersion: (await read()).saveVersion });
  expect(await read()).toMatchObject({ post: { content: "Saved" }, route: { kind: "unassigned" } });
  await user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
  expect(await user.mutation(api.publishing.submitMockProvider, { postId })).toMatchObject({ submitted: false });
  expect(await t.mutation(internal.publishing.claimBufferSubmission, { userId, postId })).toMatchObject({ eligible: false });
  expect(fetch).not.toHaveBeenCalled();
});

it("refuses account sends and planning before attempts, audits, reviews or reservations", async () => {
  const { user, t, postId, approve, assign, snapshot, fetch } = await fixture(true);
  await approve();
  const seriesId = await user.mutation(api.series.create, { brandId, title: "Fixture" });
  const article = await user.mutation(api.publishing.createPostWithIntent, { brandId, channelId: "corvo-blog", title: "Article", content: "Article" });
  await user.mutation(api.series.attach, { seriesId, key: "fixture", articlePostId: article.postId, companionPostIds: [postId] });
  await assign();
  const before = await snapshot();
  const reason = expect.stringMatching(/accounts are not ready/i);
  expect(await t.mutation(internal.publishing.claimBufferSubmission, { postId, userId })).toMatchObject({ eligible: false, reason });
  expect(await user.action(internal.bufferLive.submit, { postId })).toMatchObject({ submitted: false, reason });
  expect(await user.mutation(api.publishing.submitMockProvider, { postId })).toMatchObject({ submitted: false, reason });
  expect((await user.query(api.queuePlanning.plan, { brandId })).candidates).toMatchObject([{ eligible: false, hold: reason }]);
  await expect(user.mutation(api.queuePlanning.reserve, { postId, seriesId })).rejects.toThrow(/accounts are not ready/i);
  await expect(user.mutation(api.queuePlanning.saveDryRun, { brandId })).rejects.toThrow(/accounts are not ready/i);
  await expect(user.mutation(api.queueRelease.prepare, { brandId, postIds: [postId] })).rejects.toThrow(/accounts are not ready/i);
  expect(fetch).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});

it("claims a reviewed physical identity and re-checks account assignment before create", async () => {
  const { t, postId, approve, assign, snapshot, fetch } = await fixture(true);
  await approve();
  const claim = await t.mutation(internal.publishing.claimBufferSubmission, { userId, postId });
  if (!claim.eligible) throw new Error(claim.reason);
  expect(claim.route).toMatchObject({ kind: "brand-route", channelName: destination.handle, destinationIdentity: identity });
  await assign();
  const before = await snapshot();
  expect(await t.mutation(internal.publishing.revalidateBufferClaim, { userId, attemptId: claim.attemptId })).toMatch(/accounts are not ready/i);
  expect(fetch).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});

for (const kind of ["Destination", "Capacity"] as const) {
  const postAction = api.bufferLive[`refreshPost${kind}`];
  const brandAction = api.bufferLive[`refresh${kind}`];
  it.each(["account", "unassigned"])("refuses %s post " + kind + " refresh without reads from Buffer or writes", async mode => {
    const { t, user, postId, assign, snapshot, fetch } = await fixture(true);
    if (mode === "account") await assign();
    else vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "personal:mine");
    const before = await snapshot();
    const result = await user.action(postAction, { postId });
    expect(result.reason).toMatch(mode === "account" ? /accounts are not ready/i : /mapping/);
    await expect(t.withIdentity({ subject: "other" }).action(postAction, { postId })).rejects.toThrow(/Post not found/);
    expect(fetch).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });

  it("refreshes brand-only " + kind + " with an explicit no-account context and respects overrides", async () => {
    const { user, fetch, snapshot } = await fixture();
    vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "personal:mine");
    const before = await snapshot();
    expect((await user.action(brandAction, { brandId })).reason).toMatch(/mapping/);
    expect(fetch).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
    vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "corvo:reviewed");
    const orgs = { account: { organizations: [{ id: "org", limits: { scheduledPosts: 20 } }] } };
    for (const data of [orgs, { channels: [{ id: "page", name: "reviewed", service: "linkedin", organizationId: "org",
      isDisconnected: false, isLocked: false, isQueuePaused: false }] }, orgs, { posts: { edges: [], pageInfo: { hasNextPage: false } } }])
      fetch.mockResolvedValueOnce(Response.json({ data }));
    expect(await user.action(brandAction, { brandId })).toMatchObject(kind === "Destination" ? { verified: true } : { complete: true });
    expect(fetch).toHaveBeenCalledTimes(kind === "Destination" ? 2 : 4);
  });
}

it("keeps the mapped destination but blocks both sends when the channel row disappears", async () => {
  const { t, user, postId, approve, item, fetch } = await fixture();
  await approve();
  await t.run(async ({ db }) => {
    const channel = await db.query("v2Channels")
      .withIndex("by_brand_and_channel", q => q.eq("brandId", brandId).eq("channelId", "linkedin")).first();
    await db.delete(channel!._id);
  });
  expect((await item()).route).toEqual({ kind: "brand-route", destinationIdentity: identity });
  const reason = "Channel is not routable.";
  expect(await t.mutation(internal.publishing.claimBufferSubmission, { userId, postId })).toMatchObject({ eligible: false, reason });
  expect(await user.mutation(api.publishing.submitMockProvider, { postId })).toMatchObject({ submitted: false, reason });
  expect(fetch).not.toHaveBeenCalled();
});

it("refuses reassignment between post discovery and either refresh write", async () => {
  const { t, postId, assign, snapshot } = await fixture(true);
  await assign();
  const before = await snapshot();
  await expect(t.mutation(internal.bufferDestinations.record, { userId, brandId, postId, destination })).rejects.toThrow(/accounts are not ready/i);
  await expect(t.mutation(internal.queuePlanning.record, { userId, brandId, postId, observation: before.observations[0].observation })).rejects.toThrow(/accounts are not ready/i);
  expect(await snapshot()).toEqual(before);
});
