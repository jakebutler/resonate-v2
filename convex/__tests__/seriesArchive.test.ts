import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { attachSequencePart } from "../series";

const modules = import.meta.glob("../**/*.ts");
const userId = "gardener";
const brandId = "corvo";
const archived = /series is archived/i;
async function fixture() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: userId });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const seriesId = await user.mutation(api.seriesSetup.start, { brandId, title: "Fern notes", partCount: 2 });
  const setup = (await user.query(api.seriesSetup.get, { seriesId }))!;
  const campaignId = setup.campaignId;
  const make = (channelId: "linkedin" | "corvo-blog" = "linkedin") =>
    user.mutation(api.publishing.createPostWithIntent, {
      brandId,
      channelId,
      title: "Rain",
      content: "A new leaf appeared.",
    });
  const { postId, intentId } = await make();
  const second = await make();
  await t.run(async (ctx) => {
    await attachSequencePart(ctx, userId, seriesId, "leaf", postId);
    await ctx.db.patch(second.postId, { sourceCampaignId: campaignId });
    await ctx.db.patch(second.intentId, { placement: "unplaced" });
  });
  const archive = () => user.mutation(api.series.archive, { seriesId });
  const restore = () => user.mutation(api.series.restore, { seriesId });
  const read = () => user.query(api.series.get, { seriesId });
  const snapshot = () =>
    t.run(async ({ db }) => ({
      posts: await db.query("v2Posts").collect(),
      intents: await db.query("v2PublishingIntents").collect(),
      links: await db.query("seriesPostLinks").collect(),
      states: await db.query("v2ProviderStates").collect(),
      attempts: await db.query("v2PublishAttempts").collect(),
      claims: await db.query("queueDispatchClaims").collect(),
      reservations: await db.query("queueReservations").collect(),
    }));
  return { t, user, seriesId, campaignId, make, postId, intentId, second, archive, restore, read, snapshot };
}

it("archives both membership paths once and restores unchanged dates, approvals and drafts", async () => {
  const { t, user, seriesId, postId, second, archive, restore, snapshot, read } = await fixture();
  await user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
  await t.run((ctx) => ctx.db.patch(second.postId, { scheduledDate: "2035-05-01" }));
  const lists = async () => ({
    series: (await user.query(api.series.list, {})).map((s: { _id: string }) => s._id),
    setup: (await user.query(api.seriesSetup.listInSetup, {})).map((s) => s._id),
    posts: (await user.query(api.publishing.listPosts, {})).map((p) => p._id),
    calendar: (await user.query(api.publishing.listCalendarItems, {})).map((p) => p.post._id),
    queue: (await user.query(api.queuePlanning.plan, { brandId })).candidates.map(
      (p: { post: { _id: string } }) => p.post._id,
    ),
  });
  const before = await snapshot();
  const visible = await lists();
  expect(visible.queue).toEqual(expect.arrayContaining([postId, second.postId]));
  await archive();
  const hidden = await read();
  expect(hidden.archivedAt).toEqual(expect.any(Number));
  await archive();
  expect(await read()).toEqual(hidden);
  expect(await lists()).toEqual({ series: [], setup: [], posts: [], calendar: [], queue: [] });
  expect(await user.query(api.series.list, { archived: true })).toMatchObject([{ _id: seriesId }]);
  for (const id of [postId, second.postId]) {
    expect(await user.query(api.publishing.getCalendarItem, { postId: id })).toMatchObject({
      archivedSeriesId: seriesId,
    });
    await expect(
      user.mutation(api.publishing.setApproval, { postId: id, approvalState: "approved" }),
    ).rejects.toThrow(archived);
  }
  expect(await snapshot()).toEqual(before);
  await restore();
  const restored = await read();
  await restore();
  expect(await read()).toEqual(restored);
  expect(restored.archivedAt).toBeUndefined();
  expect(await lists()).toEqual(visible);
  expect(await snapshot()).toEqual(before);
  const events = await t.run((ctx) => ctx.db.query("v2AuditEvents").collect());
  expect(events.map((e) => e.action).filter((a) => /^series\.(archive|restore)$/.test(a))).toEqual([
    "series.archive",
    "series.restore",
  ]);
});

it("keeps shared posts visible until their last active series is archived", async () => {
  const { t, user, postId, archive, restore } = await fixture();
  const seriesId = await user.mutation(api.series.create, { brandId, title: "Growth", kind: "sequence" });
  await t.run((ctx) => attachSequencePart(ctx, userId, seriesId, "bud", postId));
  await archive();
  expect(await user.query(api.publishing.listPosts, {})).toMatchObject([{ _id: postId }]);
  expect((await user.query(api.queuePlanning.plan, { brandId })).candidates).toMatchObject([
    { post: { _id: postId }, hold: expect.stringMatching(archived) },
  ]);
  await user.mutation(api.series.archive, { seriesId });
  expect(await user.query(api.publishing.listCalendarItems, {})).toEqual([]);
  await restore();
  expect(await user.query(api.publishing.listCalendarItems, {})).toMatchObject([{ post: { _id: postId } }]);
});

it("requires the owning editor even for repeated requests", async () => {
  const { t, seriesId, archive, restore } = await fixture();
  const other = t.withIdentity({ subject: "visitor" });
  await other.mutation(api.publishing.seedMvpWorkspace, {});
  for (const fn of [api.series.archive, api.series.restore])
    await expect(other.mutation(fn, { seriesId })).rejects.toThrow(/not found/);
  await archive();
  await t.run(async ({ db }) => {
    const role = await db
      .query("v2BrandMemberships")
      .withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId))
      .unique();
    await db.patch(role!._id, { role: "viewer" });
  });
  await expect(archive()).rejects.toThrow(/editor/);
  await expect(restore()).rejects.toThrow(/editor/);
});

it.each([
  "scheduled",
  "submitted",
  "queued",
  "publishing",
  "cancel-requested",
  "published",
  "needs-review",
] as const)("refuses %s even without a receipt", async (status) => {
  const { t, second, archive } = await fixture();
  await t.run((ctx) => ctx.db.patch(second.postId, { status }));
  await expect(archive()).rejects.toThrow(/cannot archive/i);
});

it.each([
  "state",
  "receipt",
  "attempt",
  "ambiguous",
  "active intent",
  "uncertain claim",
  "reservation",
  "blog export",
  "article PR",
])("refuses %s even on a draft", async (evidence) => {
  const { t, postId, intentId, archive, snapshot, read } = await fixture();
  await t.run(async ({ db }) => {
    const state = (await db
      .query("v2ProviderStates")
      .withIndex("by_post", (q) => q.eq("postId", postId))
      .first())!;
    const base = {
      userId,
      postId,
      brandId,
      channelId: "linkedin" as const,
      identity: "garden",
      organizationId: "shed",
      updatedAt: 1,
    };
    if (evidence === "state") await db.patch(state._id, { status: "removed" });
    if (evidence === "receipt") await db.patch(state._id, { lastReceipt: { id: "leaf" } });
    if (evidence === "active intent") await db.patch(intentId, { activeBufferClaimKey: "held" });
    if (evidence === "blog export") await db.patch(postId, { blogExportClaimKey: "held" });
    if (evidence === "article PR") await db.patch(postId, { prUrl: "https://example.invalid/pull/1" });
    if (evidence === "reservation")
      await db.insert("queueReservations", {
        ...base,
        seriesId: (await db.query("postSeries").first())!._id,
        actor: userId,
        status: "reserved",
      });
    if (["attempt", "ambiguous", "uncertain claim"].includes(evidence)) {
      const attemptId = await db.insert("v2PublishAttempts", {
        postId,
        intentId,
        userId,
        providerId: "buffer",
        status: evidence === "ambiguous" ? "ambiguous" : "permanent-failure",
        idempotencyKey: "leaf",
        retryCount: 0,
        submissionSnapshot: {
          postId,
          brandId,
          channelId: "linkedin",
          title: "Rain",
          content: "Rain",
          timezone: "UTC",
        },
        sanitizedResponse: {},
        createdAt: 1,
        updatedAt: 1,
      });
      if (evidence === "uncertain claim") {
        await db.delete(attemptId);
        await db.insert("queueDispatchClaims", {
          userId,
          postId,
          intentId,
          attemptId,
          identity: "garden",
          channelId: "linkedin",
          organizationId: "shed",
          updatedAt: 1,
          status: "uncertain",
        });
      }
    }
  });
  const before = await snapshot();
  await expect(archive()).rejects.toThrow(/cannot archive/i);
  expect((await read()).archivedAt).toBeUndefined();
  expect(await snapshot()).toEqual(before);
});

it("permits a purely simulated receipt", async () => {
  const { user, t, postId, intentId, archive, snapshot } = await fixture();
  await t.run(async ({ db }) => {
    for (const id of [postId, intentId]) await db.patch(id, { scheduledDate: "2035-05-01" });
  });
  await user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
  await user.mutation(api.publishing.submitMockProvider, { postId, mode: "published" });
  expect((await snapshot()).states.some((s) => s.simulated)).toBe(true);
  await archive();
});

it("guards existing reviews, queue release, publication, placement and editing, then reopens on restore", async () => {
  const { user, postId, seriesId, campaignId, archive, restore, snapshot } = await fixture();
  const postIds = [postId];
  const { saveVersion } = await user.query(api.publishing.getPostById, { postId });
  const approve = () => user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
  const date = () =>
    user.mutation(api.publishing.reschedule, {
      postId,
      scheduledDate: "2035-05-01",
      expectedSaveVersion: saveVersion,
    });
  const prepare = () => user.mutation(api.queueRelease.prepare, { brandId, postIds });
  const reviewId = await prepare();
  await user.mutation(api.seriesReview.select, { seriesId, postIds, expectedRevision: 0 });
  const packetId = await user.mutation(api.seriesReview.prepare, { seriesId, expectedRevision: 1 });
  const review = () => user.mutation(api.seriesReview.approve, { packetId, expectedSelectionRevision: 1 });
  const before = await snapshot();
  await archive();
  for (const action of [
    approve,
    date,
    prepare,
    review,
    () => user.mutation(api.queuePlanning.reserve, { seriesId, postId }),
    () =>
      user.mutation(api.publishing.claimBlogExport, { postId, fingerprint: "", schedule: "", key: "leaf" }),
    () => user.mutation(api.publishing.submitMockProvider, { postId }),
    () => user.mutation(api.seriesPlacement.createEmptyParts, { campaignId }),
    () => user.mutation(api.seriesPlacement.placeSequence, { campaignId, placements: [], timezone: "UTC" }),
    () =>
      user.mutation(api.publishing.updateContent, {
        postId,
        content: "Edited",
        expectedSaveVersion: saveVersion,
      }),
  ])
    await expect(action()).rejects.toThrow(archived);
  expect(await user.action(internal.bufferLive.submit, { postId })).toMatchObject({
    submitted: false,
    reason: expect.stringMatching(archived),
  });
  expect(await user.action(api.bufferLive.confirmAndSchedule, { postId, reviewed: "old" })).toMatchObject({
    outcome: "refused",
    sentence: expect.stringMatching(archived),
  });
  expect(await user.query(api.queueRelease.latest, { brandId })).toBeNull();
  expect(
    await user.mutation(internal.queueRelease.begin, { reviewId, userId, runId: "batch" }),
  ).toMatchObject({ execute: false, reason: expect.stringMatching(archived) });
  for (const reviewed of [undefined, "old"])
    expect(
      await user.mutation(internal.publishing.claimBufferSubmission, { postId, userId, reviewed }),
    ).toMatchObject({ eligible: false, reason: expect.stringMatching(archived) });
  expect(await snapshot()).toEqual(before);
  await restore();
  expect(await review()).toMatchObject({
    approved: false,
    errors: [{ reason: expect.stringMatching(/changed|stale/i) }],
  });
  await prepare();
  await date();
  await approve();
  const fresh = await user.mutation(api.seriesReview.prepare, { seriesId, expectedRevision: 1 });
  expect(
    await user.mutation(api.seriesReview.approve, { packetId: fresh, expectedSelectionRevision: 1 }),
  ).toMatchObject({ approved: true });
});

it("filters saved queue plans, series pickers and campaign-only dated drafts", async () => {
  const { user, t, archive, restore, second, seriesId, postId } = await fixture();
  await t.run(({ db }) => db.patch(second.intentId, { placement: undefined }));
  const target = await user.mutation(api.series.create, { brandId, title: "Other notes" });
  const pick = () =>
    user.query(api.series.picker, { seriesId: target, paginationOpts: { cursor: null, numItems: 20 } });
  const last = () => user.query(api.queuePlanning.lastPlan, { brandId });
  await user.mutation(api.queuePlanning.saveDryRun, { brandId });
  expect((await last()).rows).toHaveLength(2);
  await archive();
  expect((await last()).rows).toEqual([]);
  expect((await pick()).page).toEqual([]);
  expect(await user.query(api.publishing.listCalendarItems, { seriesId })).toEqual([]);
  expect(await user.query(api.publishing.listCalendarItems, {})).toEqual([]);
  expect(await user.query(api.publishing.listPosts, {})).toEqual([]);
  await expect(
    user.mutation(api.seriesReview.select, { seriesId, postIds: [postId], expectedRevision: 0 }),
  ).rejects.toThrow(archived);
  await restore();
  expect((await last()).rows).toHaveLength(2);
  expect((await pick()).page).toHaveLength(2);
});

it("fails closed on overflow instead of skipping older dispatch history", async () => {
  const { t, postId, intentId, archive } = await fixture();
  await t.run(async ({ db }) => {
    for (let i = 0; i < 100; i++)
      await db.insert("v2ProviderStates", {
        postId,
        intentId,
        providerId: "buffer",
        status: "not-submitted",
        createdAt: i,
        updatedAt: i,
      });
  });
  await expect(archive()).rejects.toThrow(/too large/i);
});

it("keeps the dependency inspector usable for an active companion of an archived article", async () => {
  const { user, t, make } = await fixture();
  const { postId: articlePostId } = await make("corvo-blog");
  const { postId } = await make();
  const seriesId = await user.mutation(api.series.create, { brandId, title: "Wildflowers" });
  await user.mutation(api.series.attach, { seriesId, key: "flowers", articlePostId, companionPostIds: [] });
  await t.run(({ db }) => db.patch(postId, { companionLink: { articlePostId, placement: "body" } }));
  await user.mutation(api.series.archive, { seriesId });
  expect(await user.query(api.articleDependencies.details, { postId })).toMatchObject({
    post: { _id: postId },
  });
});
