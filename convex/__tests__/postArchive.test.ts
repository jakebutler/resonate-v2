import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { attachSequencePart } from "../series";
import { confirmFixture, receipt } from "./helpers/confirm.fixture";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const brandId = "corvo" as const;
const zone = "America/Los_Angeles";
// A Monday morning in Los Angeles.
const NOW = Date.parse("2026-03-02T16:00:00Z");
const alone = /This post is archived\. Restore it/;
const withSeries = /series/;

async function setup() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "owner" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  await t.mutation(internal.linkedInHistory.bind, { userId: "owner", brandId, organizationId: "org", channelId: "page", channelName: "fixture", kind: "page" });
  await user.mutation(api.feed.saveCadence, { brandId, cadence: { perWeek: 3, weekdays: [2, 3, 4], time: "09:00", timezone: zone } });
  let count = 0;
  const add = async (title: string, day?: string, { channelId = "linkedin", approved = true }: { channelId?: "linkedin" | "corvo-blog"; approved?: boolean } = {}) => {
    const { postId, intentId } = await user.mutation(api.publishing.createPostWithIntent, {
      brandId, channelId, title, content: `Fixture number ${++count} is about ${title}`,
      ...(day ? { scheduledDate: day, scheduledTime: "09:00" } : {}), timezone: zone,
    });
    if (approved) await user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
    return { postId, intentId };
  };
  /** An article with the posts that promote it. */
  const series = async (title: string, ...posts: Id<"v2Posts">[]) => {
    const seriesId = await user.mutation(api.series.create, { brandId, title, kind: "article" }) as Id<"postSeries">;
    const { postId: articlePostId } = await add(`Article of ${title}`, undefined, { channelId: "corvo-blog", approved: false });
    await user.mutation(api.series.attach, { seriesId, key: "one", articlePostId, companionPostIds: posts });
    return seriesId;
  };
  const archive = (postId: Id<"v2Posts">) => user.mutation(api.postArchive.archive, { postId });
  const restore = (postId: Id<"v2Posts">) => user.mutation(api.postArchive.restore, { postId });
  const overview = () => user.query(api.feed.overview, { brandId });
  const entry = async (seriesId: Id<"postSeries">) =>
    (await user.query(api.series.entries, { seriesId, paginationOpts: { cursor: null, numItems: 20 } })).page[0] as { kind: string; companionPostIds: string[]; posts: { post: { title: string } }[] };
  const lists = async () => {
    const page = await overview();
    return {
      posts: (await user.query(api.publishing.listPosts, {})).filter((post: { channelId: string }) => post.channelId === "linkedin").map((post: { _id: string }) => post._id).sort(),
      calendar: (await user.query(api.publishing.listCalendarItems, {})).filter((row) => row.post.channelId === "linkedin").map((row) => row.post._id as string).sort(),
      queue: (await user.query(api.queuePlanning.plan, { brandId })).candidates.map((row: { post: { _id: string } }) => row.post._id).sort(),
      feed: page.items.map((item) => item.id).sort(),
      fill: page.candidates.map((candidate) => candidate.id).sort(),
    };
  };
  const everything = () => t.run(async ({ db }) => ({
    posts: await db.query("v2Posts").collect(), intents: await db.query("v2PublishingIntents").collect(),
    states: await db.query("v2ProviderStates").collect(), attempts: await db.query("v2PublishAttempts").collect(),
    links: await db.query("seriesPostLinks").collect(),
  }));
  const role = (value: "viewer" | "owner") => t.run(async (ctx) => {
    const row = (await ctx.db.query("v2BrandMemberships").collect()).find((member) => member.userId === "owner" && member.brandId === brandId)!;
    await ctx.db.patch(row._id, { role: value });
  });
  return { t, user, add, series, entry, archive, restore, overview, lists, everything, role };
}
const refusal = (message: RegExp) => expect.objectContaining({ data: expect.objectContaining({ code: "FEED_REFUSED", message: expect.stringMatching(message) }) });

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => vi.useRealTimers());

describe("archiving one post", () => {
  it("takes it off every list and brings it back exactly as it was", async () => {
    const f = await setup();
    const { postId: missed } = await f.add("A test — LinkedIn 2", "2026-02-10");
    const { postId: kept } = await f.add("Kept", "2026-02-12");
    const [before, visible, page] = [await f.everything(), await f.lists(), await f.overview()];
    expect(visible).toEqual({ posts: [missed, kept].sort(), calendar: [missed, kept].sort(), queue: [missed, kept].sort(), feed: [missed, kept].sort(), fill: [missed, kept].sort() });
    expect(page.answer.counts).toMatchObject({ missed: 2 });
    expect(await f.user.query(api.feed.detail, { id: missed })).toMatchObject({ canArchive: true, archivedAt: null });

    await f.archive(missed);
    expect(await f.lists()).toEqual({ posts: [kept], calendar: [kept], queue: [kept], feed: [kept], fill: [kept] });
    expect(await f.overview()).toMatchObject({ answer: { counts: { missed: 1 } }, archived: [{ id: missed, title: "A test" }], suggestions: [{ candidateId: kept }] });
    expect(await f.user.query(api.feed.detail, { id: missed })).toMatchObject({ canArchive: false, archivedAt: NOW, status: "hidden", canMove: false, question: null });
    expect(await f.user.query(api.publishing.getCalendarItem, { postId: missed })).toMatchObject({ post: { archivedAt: NOW } });

    vi.setSystemTime(NOW + 1000);
    await f.archive(missed);
    expect(await f.overview()).toMatchObject({ archived: [{ id: missed }] });
    expect(await f.user.query(api.feed.detail, { id: missed })).toMatchObject({ archivedAt: NOW });
    await f.restore(missed);
    await f.restore(missed);
    expect(await f.lists()).toEqual(visible);
    const after = await f.everything();
    expect(after.posts.find((post) => post._id === missed)).not.toHaveProperty("archivedAt");
    // Only when it was away is new.
    expect(after.posts.find((post) => post._id === missed)).toMatchObject({ lastAway: { from: NOW, until: NOW + 1000 } });
    expect({ ...after, posts: after.posts.map((post) => ({ ...post, updatedAt: 0, lastAway: undefined })) }).toEqual({ ...before, posts: before.posts.map((post) => ({ ...post, updatedAt: 0 })) });
    const events = await f.t.run((ctx) => ctx.db.query("v2AuditEvents").withIndex("by_post", (q) => q.eq("postId", missed)).collect());
    expect(events.map((event) => event.action).filter((action) => /archive|restore/.test(action))).toEqual(["post.archive", "post.restore"]);
  });

  it("lists the last one first", async () => {
    const f = await setup();
    const posts = [await f.add("One"), await f.add("Two"), await f.add("Three")];
    for (const [index, { postId }] of [posts[1], posts[2], posts[0]].entries()) {
      vi.setSystemTime(NOW + index);
      await f.archive(postId);
    }
    expect((await f.overview()).archived.map(({ title }) => title)).toEqual(["One", "Three", "Two"]);
  });

  it("stops everything that could change or send it", async () => {
    const f = await setup();
    const { postId, intentId } = await f.add("Quiet", "2026-02-10");
    const { postId: other } = await f.add("Other", "2026-03-20");
    const { saveVersion } = await f.user.query(api.publishing.getPostById, { postId });
    const { version, seen } = (await f.user.query(api.feed.detail, { id: postId }))!;
    const reviewId = await f.user.mutation(api.queueRelease.prepare, { brandId, postIds: [other, postId] });
    await f.user.mutation(api.queuePlanning.saveDryRun, { brandId });
    expect((await f.user.query(api.queuePlanning.lastPlan, { brandId })).rows).toHaveLength(2);
    await f.archive(postId);
    // A send that already passed every earlier check when the post was put away.
    const attemptId = await f.t.run((ctx) => ctx.db.insert("v2PublishAttempts", {
      postId, intentId, userId: "owner", providerId: "buffer", status: "pending", retryCount: 0, idempotencyKey: "pending", sanitizedResponse: {}, createdAt: 1, updatedAt: 1,
      submissionSnapshot: { postId, brandId, channelId: "linkedin", title: "t", content: "c", timezone: zone },
    }));
    const before = await f.everything();
    for (const [name, action] of Object.entries({
      approve: () => f.user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" }),
      date: () => f.user.mutation(api.publishing.reschedule, { postId, scheduledDate: "2026-03-20", expectedSaveVersion: saveVersion }),
      text: () => f.user.mutation(api.publishing.updateContent, { postId, content: "Edited", expectedSaveVersion: saveVersion }),
      release: () => f.user.mutation(api.queueRelease.prepare, { brandId, postIds: [other, postId] }),
      simulate: () => f.user.mutation(api.publishing.submitMockProvider, { postId }),
    })) await expect(action(), name).rejects.toThrow(alone);
    for (const [name, action] of Object.entries({
      accept: () => f.user.mutation(api.feed.acceptDates, { brandId, timezone: zone, moves: [{ postId, scheduledDate: "2026-03-20", scheduledTime: "09:00", expectedVersion: version! }] }),
      mark: () => f.user.mutation(api.feed.markPosted, { postId, seen: seen!, at: NOW - 1000 }),
    })) await expect(action(), name).rejects.toEqual(refusal(alone));
    expect(await f.user.action(api.bufferLive.submit, { postId })).toMatchObject({ submitted: false, reason: expect.stringMatching(alone) });
    expect(await f.user.action(api.bufferLive.confirmAndSchedule, { postId, reviewed: "old" })).toMatchObject({ outcome: "refused", sentence: expect.stringMatching(alone) });
    for (const reviewed of [undefined, "old"])
      expect(await f.t.mutation(internal.publishing.claimBufferSubmission, { postId, userId: "owner", reviewed })).toMatchObject({ eligible: false, reason: expect.stringMatching(alone) });
    expect(await f.t.mutation(internal.queueRelease.begin, { reviewId, userId: "owner", runId: "batch" })).toMatchObject({ execute: false, reason: expect.stringMatching(alone) });
    expect(await f.t.mutation(internal.publishing.revalidateBufferClaim, { attemptId, userId: "owner" })).toMatch(alone);
    expect(await f.t.query(internal.publishing.getBufferCancelContext, { postId, userId: "owner" })).toMatchObject({ eligible: false, reason: expect.stringMatching(alone) });
    expect((await f.user.query(api.queuePlanning.lastPlan, { brandId })).rows).toHaveLength(1);
    expect(await f.user.query(api.publishReadiness.getPublishReadiness, { postId })).toMatchObject({
      ready: false, checks: [{ sentence: expect.stringMatching(alone), fix: { kind: "action", target: "postArchive.restore" } }],
    });
    expect(await f.everything()).toEqual(before);
  });

  it("stays away when its series is restored, and the other way around", async () => {
    const f = await setup();
    const { postId } = await f.add("Part", undefined, { approved: false });
    const { postId: next } = await f.add("Next part", undefined, { approved: false });
    const seriesId = await f.series("Old", postId, next);
    // A part that is away is not on the calendar, also where another series uses it.
    await f.series("Current", postId, next);
    await f.archive(postId);
    expect((await f.lists()).calendar).toEqual([next]);
    await f.user.mutation(api.series.archive, { seriesId });
    expect((await f.lists()).calendar).toEqual([next]);
    await expect(f.user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" })).rejects.toThrow(alone);
    await expect(f.user.mutation(api.publishing.setApproval, { postId: next, approvalState: "approved" })).rejects.toThrow(withSeries);
    await f.restore(postId);
    expect(await f.user.query(api.feed.detail, { id: postId })).toMatchObject({ archivedAt: null, canArchive: false, canMove: false });
    await f.archive(postId);
    await f.user.mutation(api.series.restore, { seriesId });
    expect((await f.lists()).calendar).toEqual([next]);
    expect((await f.overview()).archived).toEqual([{ id: postId, title: "Part" }]);
  });
});

describe("an archived post of a series", () => {
  it("leaves its page and its review, and takes its old place when it is back", async () => {
    const f = await setup();
    const [{ postId: first }, { postId: second }] = [await f.add("First", "2026-03-20"), await f.add("Second", "2026-03-21")];
    const seriesId = await f.series("Case", first, second);
    const titles = async () => (await f.entry(seriesId)).posts.map(({ post }) => post.title);
    await f.user.mutation(api.seriesReview.select, { seriesId, postIds: [first, second], expectedRevision: 0 });
    await f.user.mutation(api.seriesReview.prepare, { seriesId, expectedRevision: 1 });
    expect(await f.user.query(api.seriesReview.packet, { seriesId })).toMatchObject({ stale: false });
    await f.archive(first);
    expect(await titles()).toEqual(["Article of Case", "Second"]);
    expect(await f.entry(seriesId)).toMatchObject({ kind: "article", companionPostIds: [second] });
    // What was prepared is old now, and the next one goes on without it.
    // The review that was prepared before is old, and does not show the post any more.
    expect(await f.user.query(api.seriesReview.packet, { seriesId })).toMatchObject({ stale: true, rows: [{ postId: second }] });
    expect(await f.user.query(api.seriesReview.selection, { seriesId })).toMatchObject({ postIds: [second], revision: 2 });
    await f.user.mutation(api.seriesReview.prepare, { seriesId, expectedRevision: 2 });
    expect(await f.user.query(api.seriesReview.packet, { seriesId })).toMatchObject({ stale: false, rows: [{ postId: second }] });
    await expect(f.user.mutation(api.seriesReview.select, { seriesId, postIds: [first], expectedRevision: 2 })).rejects.toThrow(alone);
    await f.restore(first);
    expect(await titles()).toEqual(["Article of Case", "First", "Second"]);
  });

  it("still shows an entry that is really broken", async () => {
    const f = await setup();
    const [{ postId: first }, { postId: second }] = [await f.add("First"), await f.add("Second")];
    const seriesId = await f.series("Case", first, second);
    await f.archive(first);
    await f.t.run((ctx) => ctx.db.patch(second, { userId: "someone-else" }));
    expect(await f.entry(seriesId)).toMatchObject({ kind: "malformed", posts: [] });
  });
});

it("is not on the page of the idea it came from", async () => {
  const f = await setup();
  const { postId } = await f.add("From an idea");
  const id = await f.t.run(async (ctx) => {
    const ideaId = await ctx.db.insert("capturedIdeas", { userId: "owner", brandId, status: "inbox", tags: [], latestEntryPreview: "", lastCapturedAt: 1, createdAt: 1, updatedAt: 1 });
    await ctx.db.insert("capturedIdeaV2PostLinks", { ideaId, postId, userId: "owner", brandId, channelId: "linkedin", createdAt: 1 });
    return ideaId;
  });
  const linked = async () => (await f.user.query(api.ideas.getById, { id })).postLinks.length;
  expect(await linked()).toBe(1);
  await f.archive(postId);
  expect(await linked()).toBe(0);
  await f.restore(postId);
  expect(await linked()).toBe(1);
});

describe("many posts", () => {
  it("finds every archived one, and gives their room to the others", async () => {
    const f = await setup();
    const { postId } = await f.add("Oldest");
    await f.archive(postId);
    await f.t.run(async (ctx) => {
      const { _id, _creationTime, archivedAt, ...post } = (await ctx.db.get(postId))!;
      for (let index = 0; index < 300; index++) await ctx.db.insert("v2Posts", { ...post, title: `Newer ${index}` });
    });
    expect(await f.overview()).toMatchObject({ complete: true, archived: [{ id: postId, title: "Oldest" }] });
    expect(await f.user.query(api.feed.detail, { id: postId })).toMatchObject({ archivedAt: NOW, title: "Oldest" });
  }, 20_000);
});

describe("archived posts of a campaign", () => {
  it("stay hidden while its series is active, also next to another archived series", async () => {
    const f = await setup();
    const seriesId = await f.user.mutation(api.seriesSetup.start, { brandId, title: "Active", partCount: 2 });
    const { campaignId } = (await f.user.query(api.seriesSetup.get, { seriesId }))!;
    const { postId, intentId } = await f.add("Draft of the campaign");
    const { postId: elsewhere } = await f.add("In an old series", undefined, { approved: false });
    await f.t.run((ctx) => ctx.db.patch(postId, { sourceCampaignId: campaignId }));
    await f.user.mutation(api.series.archive, { seriesId: await f.series("Old", elsewhere) });
    expect((await f.lists()).posts).toEqual([postId]);
    await f.archive(postId);
    expect((await f.lists()).posts).toEqual([]);
    // Its own page still opens, so it can be read and restored, also when it never was on the calendar.
    await f.t.run((ctx) => ctx.db.patch(intentId, { placement: "unplaced" }));
    expect(await f.user.query(api.publishing.getCalendarItem, { postId })).toMatchObject({ post: { _id: postId, archivedAt: NOW } });
  });
});

describe("what may be archived", () => {
  type Records = { t: Awaited<ReturnType<typeof setup>>["t"]; postId: Id<"v2Posts">; intentId: Id<"v2PublishingIntents"> };
  const attempt = ({ t, postId, intentId }: Records, status: "success" | "ambiguous" | "permanent-failure" | "pending", providerPostId?: string) => t.run((ctx) =>
    ctx.db.insert("v2PublishAttempts", {
      postId, intentId, userId: "owner", providerId: "buffer", status, idempotencyKey: "key", retryCount: 0, sanitizedResponse: {}, createdAt: 1, updatedAt: 1,
      ...(providerPostId ? { providerPostId } : {}),
      submissionSnapshot: { postId, brandId, channelId: "linkedin", title: "t", content: "c", timezone: zone },
    }));
  const state = ({ t, postId, intentId }: Records, status: "queued" | "removed" | "cancelled" | "failed" | "published" | "needs-review", providerPostId?: string, over: { publishedAt?: string; publishedUrl?: string; dueAt?: string; updatedAt?: number; lastAttemptId?: Id<"v2PublishAttempts"> } = {}) =>
    t.run((ctx) => ctx.db.insert("v2ProviderStates", { postId, intentId, providerId: "buffer", status, createdAt: 2, updatedAt: 2, ...(providerPostId ? { providerPostId } : {}), ...over }));

  const reserve = ({ t, postId }: Records) => t.run(async (ctx) => ctx.db.insert("queueReservations", {
    userId: "owner", postId, brandId, channelId: "linkedin", identity: "page", organizationId: "org", updatedAt: 1, actor: "owner", status: "reserved",
    seriesId: await ctx.db.insert("postSeries", { userId: "owner", brandId, title: "Fixture", kind: "sequence", revision: 0, createdAt: 1, updatedAt: 1 } as never),
  }));

  it.each<[string, (records: Records) => Promise<unknown>]>([
    ["a draft", async () => null],
    ["one that Buffer refused", (records) => attempt(records, "permanent-failure")],
    ["one that was taken back from Buffer", async (records) => {
      await attempt(records, "success", "p1");
      await state(records, "cancelled", "p1", { dueAt: "2026-02-10T17:00:00Z", updatedAt: Date.parse("2026-02-10T16:59:00Z") });
    }],
    ["one that Buffer took and could not send", async (records) => {
      await attempt(records, "permanent-failure", "p1");
      await state(records, "failed", "p1", { dueAt: "2026-02-10T17:00:00Z", updatedAt: Date.parse("2026-02-10T17:15:00Z") });
    }],
    ["one that was taken back when the try did not keep Buffer’s id yet", async (records) => {
      await attempt(records, "permanent-failure");
      await state(records, "cancelled", "p1", { lastAttemptId: await attempt(records, "success") });
    }],
  ])("lets %s go", async (_, prepare) => {
    const f = await setup();
    const post = await f.add("Fixture", "2026-02-10");
    await prepare({ t: f.t, ...post });
    expect(await f.user.query(api.feed.detail, { id: post.postId })).toMatchObject({ canArchive: true });
    await f.archive(post.postId);
    expect((await f.overview()).items).toEqual([]);
  });

  it.each<[string, (records: Records) => Promise<unknown>, RegExp?]>([
    ["waits in Buffer", async (records) => { await attempt(records, "success", "p1"); await state(records, "queued", "p1"); }],
    ["is out", async (records) => { await attempt(records, "success", "p1"); await state(records, "published", "p1"); }],
    ["was out and then taken down", async (records) => { await attempt(records, "success", "p1"); await state(records, "removed", "p1"); }],
    ["was out, whatever became of it", async (records) => { await attempt(records, "success", "p1"); await state(records, "cancelled", "p1", { publishedAt: "2026-02-10T17:00:00Z" }); }],
    ["was taken back only after its time", async (records) => {
      await attempt(records, "success", "p1");
      await state(records, "cancelled", "p1", { dueAt: "2026-02-10T17:00:00Z", updatedAt: Date.parse("2026-02-10T17:02:00Z") });
    }],
    ["was out according to its last try", async (records) => {
      const attemptId = await attempt(records, "success", "p1");
      await records.t.run((ctx) => ctx.db.patch(attemptId, { observedDeliveryStatus: "published" }));
      await state(records, "cancelled", "p1");
    }],
    ["is on LinkedIn", ({ t, postId }) => t.run((ctx) => ctx.db.insert("linkedInPosts", {
      userId: "owner", brandId, organizationId: "org", channelId: "page", providerPostId: "p1", origin: "buffer", text: "Fixture", sentAt: NOW - 1000, links: [], linksPending: false, postId,
    } as never))],
    ["was taken back, while another send has no answer that belongs to it", async (records) => {
      await attempt(records, "success");
      await state(records, "cancelled", "p1", { lastAttemptId: await attempt(records, "success", "p1") });
    }],
    ["could not be sent, while another send may be out", async (records) => {
      await attempt(records, "permanent-failure", "p1");
      await attempt(records, "success", "p2");
      await state(records, "failed", "p1");
    }],
    ["could not be sent, but was seen on LinkedIn", async (records) => {
      await attempt(records, "permanent-failure", "p1");
      await state(records, "failed", "p1", { publishedUrl: "https://www.linkedin.com/feed/update/one" });
    }],
    ["is about to be sent", ({ t, intentId }) => t.run((ctx) => ctx.db.patch(intentId, { activeBufferClaimKey: "claim" }))],
    ["is being sent", async (records) => { await attempt(records, "pending"); await records.t.run((ctx) => ctx.db.patch(records.intentId, { activeBufferClaimKey: "claim" })); }],
    ["may have gone out", (records) => attempt(records, "ambiguous")],
    ["failed without proof that it was stopped", async (records) => {
      const attemptId = await attempt(records, "permanent-failure");
      await records.t.run((ctx) => ctx.db.patch(attemptId, { reviewed: "what the owner saw" }));
    }],
    ["needs a check", (records) => state(records, "needs-review")],
    ["was taken back once and sent again without an answer", async (records) => { await attempt(records, "success", "p1"); await attempt(records, "ambiguous"); await state(records, "cancelled", "p1"); }],
    ["holds a place in the queue", (records) => reserve(records), /holds a place/],
    ["was taken back, and holds a place again", async (records) => { await attempt(records, "success", "p1"); await state(records, "cancelled", "p1"); await reserve(records); }, /holds a place/],
  ])("keeps one that %s", async (_, prepare, message = /went out, or may still go out/) => {
    const f = await setup();
    const post = await f.add("Fixture", "2026-02-10");
    await prepare({ t: f.t, ...post });
    const before = await f.everything();
    expect(await f.user.query(api.feed.detail, { id: post.postId })).toMatchObject({ canArchive: false });
    await expect(f.archive(post.postId)).rejects.toEqual(refusal(message));
    expect(await f.everything()).toEqual(before);
  });

  it("lets one go that was confirmed, taken by Buffer, and reported as failed by the hourly check", async () => {
    vi.setSystemTime(Date.parse(receipt.dueAt) - 3 * 3_600_000);
    const f = await confirmFixture();
    vi.stubGlobal("fetch", f.fetch);
    expect((await f.confirm()).outcome).toBe("scheduled");
    const canArchive = async () => (await f.user.query(api.feed.detail, { id: f.postId }))!.canArchive;
    expect(await canArchive()).toBe(false);
    vi.setSystemTime(Date.parse(receipt.dueAt) + 45 * 60_000);
    f.service.lookup = { ...receipt, status: "error" };
    await f.t.action(internal.bufferLive.refreshSubmittedStatuses, {});
    expect(await canArchive()).toBe(true);
    await f.user.mutation(api.postArchive.archive, { postId: f.postId });
    expect((await f.user.query(api.feed.overview, { brandId })).items).toEqual([]);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("keeps one part of a set with the others", async () => {
    const f = await setup();
    const { postId } = await f.add("Part one", undefined, { approved: false });
    const seriesId = await f.user.mutation(api.series.create, { brandId, title: "Numbered", kind: "sequence" }) as Id<"postSeries">;
    await f.t.run((ctx) => attachSequencePart(ctx, "owner", seriesId, "one", postId));
    const { postId: drafted } = await f.add("Drafted in a set");
    const { campaignId } = await f.user.mutation(api.campaigns.createCampaign, { brandId, title: "Set" });
    await f.t.run(async (ctx) => {
      const shapeId = await ctx.db.insert("campaignShapes", { campaignId: campaignId as Id<"campaigns">, preset: "standard", status: "accepted", createdAt: 1, updatedAt: 1 });
      const sourceSlotId = await ctx.db.insert("campaignSlots", { shapeId, seq: 1, channel: "linkedin", mediaType: "post", role: "hook", title: "One" });
      await ctx.db.patch(drafted, { sourceSlotId });
    });
    for (const id of [postId, drafted]) {
      await expect(f.archive(id)).rejects.toEqual(refusal(/one part of a set/));
      expect(await f.user.query(api.feed.detail, { id })).toMatchObject({ canArchive: false });
    }
  });

  it("keeps one that was posted by hand, until that is taken back", async () => {
    const f = await setup();
    const { postId } = await f.add("Fixture", "2026-02-10");
    const { seen } = (await f.user.query(api.feed.detail, { id: postId }))!;
    await f.user.mutation(api.feed.markPosted, { postId, seen: seen!, at: NOW - 1000 });
    await expect(f.archive(postId)).rejects.toEqual(refusal(/went out/));
    const { receipt } = (await f.user.query(api.feed.detail, { id: postId }))!;
    await f.user.mutation(api.feed.undoPosted, { postId, receipt: receipt! });
    await f.archive(postId);
    expect((await f.overview()).items).toEqual([]);
  });

  it("is for LinkedIn posts, and for an owner or editor", async () => {
    const f = await setup();
    const { postId: article } = await f.add("Article", undefined, { channelId: "corvo-blog", approved: false });
    await expect(f.archive(article)).rejects.toEqual(refusal(/Only LinkedIn posts/));
    const { postId } = await f.add("Mine", "2026-02-10");
    const other = f.t.withIdentity({ subject: "visitor" });
    await other.mutation(api.publishing.seedMvpWorkspace, {});
    for (const change of [api.postArchive.archive, api.postArchive.restore]) {
      await expect(other.mutation(change, { postId })).rejects.toThrow(/not found/);
      await expect(f.t.mutation(change, { postId })).rejects.toThrow(/Unauthorized/i);
    }
    await f.role("viewer");
    expect(await f.user.query(api.feed.detail, { id: postId })).toMatchObject({ canArchive: false });
    await expect(f.archive(postId)).rejects.toThrow(/owner or editor/);
    await f.role("owner");
    await f.archive(postId);
    await f.role("viewer");
    await expect(f.restore(postId)).rejects.toThrow(/owner or editor/);
  });
});
