import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { publicationHold, publicationHoldMessage } from "../publicationHold";
import { day, DAY, HOUR, NOW, topUpFixture, zone } from "./helpers/topUp.fixture";

type Fixture = Awaited<ReturnType<typeof topUpFixture>>;
type PostId = Id<"v2Posts">;
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Buffer is full, and this post waits for a place. */
async function waiting(prepare?: (f: Fixture, postId: PostId) => Promise<unknown>, over: Parameters<Fixture["add"]>[1] = {}) {
  const f = await topUpFixture();
  f.fill();
  await f.check();
  const postId = await f.add(day(9), over);
  await prepare?.(f, postId);
  expect(await f.confirm(postId)).toEqual({ outcome: "waiting", sentence: "Confirmed. Resonate sends it to Buffer as soon as a place is free." });
  await f.settle();
  expect(f.buffer.created).toEqual([]);
  /** One post in Buffer is deleted there, and a day passes. */
  const room = async (at = NOW + DAY) => {
    f.buffer.posts.pop();
    await f.run(at);
  };
  return { ...f, postId, room };
}

describe("confirming while Buffer is full", () => {
  it("counts as going out, and asks Buffer for nothing until there may be a place", async () => {
    const f = await topUpFixture();
    f.fill();
    await f.check();
    const postId = await f.add(day(1));
    expect(await f.shown(postId)).toMatchObject({ status: "not-confirmed" });
    const asked = f.buffer.asked.length;
    const { ready, waits, preview } = await f.read(postId);
    expect({ ready, waits, text: preview?.text }).toEqual({ ready: false, waits: true, text: await f.textOf(postId) });
    expect((await f.read(postId)).confirmation).toBeUndefined();
    await f.confirm(postId);
    await f.settle();
    expect(await f.read(postId)).toMatchObject({ ready: false, waits: true, confirmation: { stands: true } });
    expect(await f.shown(postId)).toEqual({ status: "confirmed", need: null, hold: null, changed: null });
    const { answer, weeks, buffer } = await f.overview();
    expect(answer.counts).toMatchObject({ confirmed: 1, held: 0, notConfirmed: 0 });
    expect(weeks[0].days.find(({ itemIds }) => itemIds.includes(postId))).toMatchObject({ state: "covered" });
    expect(buffer).toMatchObject({ topUps: true });
    for (let hour = 1; hour < 20; hour++) await f.hour(NOW + hour * HOUR);
    expect(f.buffer.asked).toHaveLength(asked);
    expect(await f.attempts()).toEqual([]);
  });

  it("sends exactly what was confirmed once there is a place, and only once", async () => {
    const f = await waiting(undefined, { comment: "The numbers are here." });
    f.buffer.during.BufferCreatePost = () => { f.buffer.during.BufferCreatePost = undefined; };
    await f.room();
    expect(f.buffer.created).toEqual([await f.textOf(f.postId)]);
    expect(await f.shown(f.postId)).toEqual({ status: "in-buffer", need: null, hold: null, changed: null });
    expect((await f.rowOf(f.postId))!.attemptId).toBe((await f.attempts())[0]._id);
    expect(f.buffer.inputs[0].metadata).toEqual({ linkedin: { firstComment: "The numbers are here." } });
    // Account, count, account, history, count once more, account, create.
    expect(f.buffer.asked.slice(-12)).toEqual(["BufferAccount", "BufferChannels", "BufferQueueLimits", "BufferQueue", "BufferAccount", "BufferChannels",
      "BufferHistory", "BufferQueueLimits", "BufferQueue", "BufferAccount", "BufferChannels", "BufferCreatePost"]);
    expect((await f.account()).topUpFailedAt).toBeUndefined();
    await f.run(NOW + 2 * DAY);
    expect(f.buffer.created).toHaveLength(1);
  });

  it("sends right away when a place came free while the owner was reading", async () => {
    const f = await topUpFixture();
    f.fill();
    await f.check();
    const postId = await f.add(day(9));
    const { reviewed } = await f.read(postId);
    f.buffer.posts.pop();
    await f.check();
    expect(await f.read(postId)).toMatchObject({ ready: true });
    // The count is newer than the one on the screen. That is no reason to read the post again.
    const answer = await f.user.mutation(api.sendConfirmations.confirm, { postId, reviewed: reviewed! });
    expect(answer).toMatchObject({ outcome: "waiting" });
    await f.settle();
    expect(f.buffer.created).toHaveLength(1);
  });

  it("does not take a yes for something else than what was on the screen", async () => {
    const f = await topUpFixture();
    f.fill();
    await f.check();
    const postId = await f.add(day(9));
    const { reviewed } = await f.read(postId);
    await f.t.run((ctx) => ctx.db.patch(postId, { content: "Something else entirely, for people with a harbor." }));
    expect(await f.user.mutation(api.sendConfirmations.confirm, { postId, reviewed: reviewed! })).toMatchObject({
      outcome: "stale-review", changed: expect.arrayContaining(["text"]),
    });
    expect(await f.rowOf(postId)).toBeNull();
    expect((await f.t.run((ctx) => ctx.db.get(postId)))!.approvalState).not.toBe("approved");
  });

  it.each<[string, (f: Fixture, postId: PostId) => unknown]>([
    ["automatic sending is off", () => vi.stubEnv("BUFFER_TOP_UPS", "")],
    ["its account is not linked to this person", (f) => f.t.run((ctx) => ctx.db.delete(f.accountId))],
    ["its time is too close", async (f, postId) => {
      vi.setSystemTime(Date.parse(`${day(9)}T08:46:00-08:00`));
      await f.check();
      expect((await f.read(postId)).checks.find(({ id }) => id === "capacity")).toMatchObject({ result: "fail" });
    }],
    ["the day is full as well", (f) => f.t.run(async (ctx) => {
      const row = (await ctx.db.query("queueConstraints").first());
      const [seen] = await ctx.db.query("queueObservations").order("desc").take(1);
      if (!row) await ctx.db.insert("queueConstraints", {
        userId: "owner", brandId: "corvo", identity: seen.identity, channelId: "page", organizationId: "org",
        channelLimit: 10, dailyLimit: 0, evidence: "test", actor: "owner", checkedAt: Date.now(), revision: 1,
      });
    })],
    ["it may already be out", (f, postId) => f.t.run(async (ctx) => {
      await ctx.db.insert("linkedInPosts", {
        userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", providerPostId: "x", origin: "linkedin",
        text: (await ctx.db.get(postId))!.content, sentAt: NOW - DAY, links: [], linksPending: false,
      });
    })],
  ])("is not offered when %s", async (_, prepare) => {
    const f = await topUpFixture();
    f.fill();
    await f.check();
    const postId = await f.add(day(9));
    const { reviewed } = await f.read(postId);
    await prepare(f, postId);
    const now = await f.read(postId);
    expect(now.waits ?? false).toBe(false);
    expect(now.reviewed).toBeUndefined();
    // Not even with a value that was good a moment ago.
    expect(await f.user.mutation(api.sendConfirmations.confirm, { postId, reviewed: reviewed! })).toMatchObject({ outcome: "refused" });
    expect(await f.rowOf(postId)).toBeNull();
  });

  it("is not for somebody else in the brand", async () => {
    const f = await waiting();
    const other = f.t.withIdentity({ subject: "other" });
    await other.mutation(api.publishing.seedMvpWorkspace, {});
    const { reviewed } = await f.read(f.postId).then(() => f.rowOf(f.postId)).then((row) => ({ reviewed: row!.parts }));
    await expect(other.mutation(api.sendConfirmations.confirm, { postId: f.postId, reviewed })).rejects.toThrow();
    expect(await other.mutation(api.sendConfirmations.takeBack, { postId: f.postId })).toEqual({ sentence: "This post was not confirmed." });
    expect((await f.rowOf(f.postId))!.takenBackAt).toBeUndefined();
  });
});

describe("a post that is in Buffer already", () => {
  const LOOKS = "Buffer already has a post that looks like this one, which did not come from Resonate. Change one of them, or take the other one out of Buffer.";
  const found = async (f: Fixture, postId: PostId) => (await f.read(postId)).checks.find(({ id }) => id === "in-buffer");
  const press = (f: Fixture, postId: PostId, reviewed: string) => f.user.action(api.bufferLive.confirmAndSchedule, { postId, reviewed });

  it("is not sent a second time by the button either, after automatic sending held it", async () => {
    const f = await waiting();
    f.buffer.posts.splice(0, 2);
    const copy = f.buffer.byHand(await f.textOf(f.postId), "2035-05-01T17:00:00Z");
    await f.run(NOW + DAY);
    expect(await f.shown(f.postId)).toMatchObject({ status: "confirmed", need: "held", hold: LOOKS.split(" Change")[0] });
    // The owner opens the review, which asks Buffer once more.
    expect(await f.user.action(api.prepareForPublish.prepareForPublish, { postId: f.postId })).toMatchObject({ ready: false, checks: expect.arrayContaining([
      { id: "in-buffer", result: "fail", sentence: LOOKS, fix: { kind: "action", target: "bufferLive.refreshPostCapacity" } },
    ]) });
    expect(f.buffer.created).toEqual([]);
    // Without the copy it goes, and only once.
    f.buffer.posts = f.buffer.posts.filter(({ id }) => id !== copy);
    const { ready, confirmation, reviewed } = await f.user.action(api.prepareForPublish.prepareForPublish, { postId: f.postId });
    // Automatic sending has not looked again, so it is still held.
    expect({ ready, confirmation }).toMatchObject({ ready: true, confirmation: { stands: true, sentence: LOOKS.split(" Change")[0] } });
    vi.stubEnv("BUFFER_TOP_UPS", "");
    expect((await f.read(f.postId)).confirmation).toMatchObject({ stands: true, sentence: "Resonate does not send by itself at the moment." });
    vi.stubEnv("BUFFER_TOP_UPS", "on");
    expect(await press(f, f.postId, reviewed!)).toMatchObject({ outcome: "scheduled" });
    await f.run(NOW + 2 * DAY);
    expect(f.buffer.created).toEqual([await f.textOf(f.postId)]);
  });

  it("stops one that was never confirmed, also when the copy came while it was being read", async () => {
    const f = await topUpFixture({ on: false });
    await f.check();
    const postId = await f.add(day(9));
    const { ready, reviewed, confirmation } = await f.read(postId);
    expect({ ready, confirmation }).toEqual({ ready: true, confirmation: undefined });
    f.buffer.byHand(`${await f.textOf(postId)} Really.`, "2035-05-01T17:00:00Z");
    await f.check();
    expect(await found(f, postId)).toMatchObject({ result: "fail", sentence: LOOKS });
    // What was on the screen before does not count any more, and every step up to the request asks this itself.
    expect(await press(f, postId, reviewed!)).toMatchObject({ outcome: "stale-review" });
    const hold = await f.t.run(async (ctx) => publicationHold(ctx, (await ctx.db.get(postId))!));
    expect(publicationHoldMessage(hold!)).toBe("Buffer already has a post that looks like this one. Review this one again.");
    expect(f.buffer.created).toEqual([]);
    expect(await f.attempts()).toEqual([]);
  });

  it("says nothing about other posts, other accounts and its own ones", async () => {
    const f = await topUpFixture();
    await f.check();
    const [first, second] = [await f.add(day(8)), await f.add(day(9))];
    f.buffer.byHand(await f.textOf(first), "2035-05-01T17:00:00Z", "scheduled", "other-page");
    f.buffer.byHand(undefined, "2035-05-02T17:00:00Z");
    f.buffer.byHand("Something about a quay that nobody has written about before, with its cranes and its cats.", "2035-05-03T17:00:00Z");
    await f.check();
    expect(await press(f, first, (await f.read(first)).reviewed!)).toMatchObject({ outcome: "scheduled" });
    await f.check();
    expect(await found(f, second)).toBeUndefined();
    // One of ours that was made to say the same there is another matter.
    f.buffer.posts.at(-1)!.text = await f.textOf(second);
    await f.check();
    expect(await found(f, second)).toMatchObject({ sentence: expect.stringMatching(/which was changed there\./) });
    // What was counted for an account that was connected before says nothing about this one.
    await f.t.run(async (ctx) => {
      for (const row of await ctx.db.query("queueObservations").collect()) await ctx.db.patch(row._id, { identity: "before" });
    });
    expect(await found(f, second)).toBeUndefined();
  });
});

describe("what the review says about an earlier yes", () => {
  const said = async (f: Pick<Fixture, "read" | "t">, postId: PostId) => {
    const { ready, waits = false, confirmation } = await f.read(postId);
    const { given, ...rest } = confirmation ?? { stands: null };
    // Whatever is in the way, it says what was confirmed for as long as that counts.
    const at = (await f.t.run((ctx) => ctx.db.get(postId)))!;
    expect(given).toEqual(rest.stands ? { accountLabel: "Fixture", date: at.scheduledDate, time: at.scheduledTime, timezone: at.timezone } : undefined);
    return { ready, waits, confirmation: rest };
  };

  it("lets it stand while the count of the queue is too old, or did not come through", async () => {
    const f = await waiting();
    const stands = { ready: false, waits: false, confirmation: { stands: true } };
    vi.setSystemTime(NOW + 6 * 60_000);
    expect(await said(f, f.postId)).toEqual(stands);
    // Buffer does not answer when it is asked again.
    f.buffer.broken = { BufferQueue: () => new Response("no", { status: 500 }) };
    expect(await f.user.action(api.prepareForPublish.prepareForPublish, { postId: f.postId })).toMatchObject({ ready: false, confirmation: { stands: true } });
    f.buffer.broken = {};
    await f.room();
    expect(f.buffer.created).toEqual([await f.textOf(f.postId)]);
  });

  it("says why it stays here while there is a place", async () => {
    const f = await waiting();
    f.buffer.posts.splice(0, 2);
    f.buffer.byHand("Something about a quay that nobody has written about before, with its cranes and its cats.", `${day(9)}T21:00:00Z`);
    await f.run(NOW + DAY);
    const sentence = "Buffer already has another post for that day, which did not come from Resonate.";
    const held = { ready: true, waits: false, confirmation: { stands: true, sentence } };
    expect(await said(f, f.postId)).toEqual(held);
    await f.run(NOW + 2 * DAY);
    expect(await said(f, f.postId)).toMatchObject({ confirmation: held.confirmation });
    expect(f.buffer.created).toEqual([]);
  });

  it("says so when it ended, whatever else is in the way", async () => {
    const f = await waiting();
    await f.user.mutation(api.sendConfirmations.takeBack, { postId: f.postId });
    const back = { stands: false, sentence: "You took this confirmation back." };
    expect(await said(f, f.postId)).toEqual({ ready: false, waits: true, confirmation: back });
    vi.setSystemTime(NOW + 6 * 60_000);
    expect(await said(f, f.postId)).toEqual({ ready: false, waits: false, confirmation: back });
    await f.check();
    await f.confirm(f.postId);
    expect(await said(f, f.postId)).toMatchObject({ confirmation: { stands: true } });
    await f.user.mutation(api.postArchive.archive, { postId: f.postId });
    expect(await said(f, f.postId)).toMatchObject({ ready: false, confirmation: { stands: false, sentence: "The post changed after you confirmed it. Review it again." } });
  });

  it("leaves the rest to the attempt once it was handed on", async () => {
    const f = await waiting();
    await f.room();
    expect(f.buffer.created).toHaveLength(1);
    expect(await f.read(f.postId)).toMatchObject({ ready: false, confirmation: { stands: false, used: true }, recovery: { outcome: "scheduled" } });
  });

  it("does not promise a place to an account that lost its link, or that is limited to 0", async () => {
    const f = await waiting();
    const { identity } = (await f.t.run((ctx) => ctx.db.query("queueObservations").first()))!;
    const limit = (channelLimit: number) => f.user.mutation(api.queuePlanning.confirmConstraint, { brandId: "corvo", identity, channelLimit, evidence: "Own choice" });
    await limit(0);
    expect((await said(f, f.postId)).confirmation).toEqual({ stands: true, sentence: "Your own limit for this account is 0, so nothing goes to Buffer." });
    await limit(10);
    expect((await said(f, f.postId)).confirmation).toEqual({ stands: true });
    await f.t.run(async (ctx) => { for (const row of await ctx.db.query("linkedInAccounts").collect()) await ctx.db.delete(row._id); });
    expect((await said(f, f.postId)).confirmation).toEqual({ stands: true, sentence: "This LinkedIn account is not linked to you, so nothing can wait in line for it." });
  });
});

describe("the owner's own limit of 0", () => {
  it("is no covered feed: what was confirmed is held for as long as it stands", async () => {
    const f = await waiting();
    const { identity } = (await f.t.run((ctx) => ctx.db.query("queueObservations").first()))!;
    const limit = (channelLimit: number) => f.user.mutation(api.queuePlanning.confirmConstraint, { brandId: "corvo", identity, channelLimit, evidence: "Own choice" });
    await limit(0);
    expect(await f.shown(f.postId)).toMatchObject({ status: "confirmed", need: "held", hold: "Your own limit for this account is 0, so nothing goes to Buffer." });
    expect((await f.overview()).answer.counts).toMatchObject({ confirmed: 0, held: 1 });
    await f.room();
    expect(f.buffer.created).toEqual([]);
    await limit(10);
    expect(await f.shown(f.postId)).toMatchObject({ status: "confirmed", need: null, hold: null });
    await f.run(NOW + 2 * DAY);
    expect(f.buffer.created).toHaveLength(1);
  });
});

it("says when nothing but another date can help any more", async () => {
  const f = await waiting();
  const row = async () => (await f.overview()).items.find(({ id }) => id === f.postId) as { tooLate: boolean; hold: string | null };
  expect(await row()).toMatchObject({ tooLate: false, hold: null });
  vi.setSystemTime(Date.parse(`${day(9)}T17:00:00Z`) - 10 * 60_000);
  expect(await row()).toMatchObject({ tooLate: true, hold: "Its time was too close to send it safely." });
});

describe("what ends a confirmation", () => {
  const edit = (args: Record<string, unknown>) => async (f: Fixture, postId: PostId) =>
    f.user.mutation(api.publishing.updateContent, { postId, ...args, expectedSaveVersion: await f.saveVersion(postId), acknowledgeApprovalReset: true });
  const move = (args: Record<string, unknown>) => async (f: Fixture, postId: PostId) =>
    f.user.mutation(api.publishing.reschedule, { postId, scheduledDate: day(9), scheduledTime: "09:00", ...args, expectedSaveVersion: await f.saveVersion(postId) });
  const approval = (approvalState: "approved" | "unapproved") => (f: Fixture, postId: PostId) =>
    f.user.mutation(api.publishing.setApproval, { postId, approvalState });
  const settings = (platformSettings: { hashtags?: string[] }) => async (f: Fixture, postId: PostId) =>
    f.user.mutation(api.publishing.updatePlatformSettings, { postId, platformSettings, expectedSaveVersion: await f.saveVersion(postId), acknowledgeApprovalReset: true });

  const before = "Number 1: what the harbor taught us, told by harbor people who keep a harbor themselves.";
  /** Each is changed and then changed back, with approval as it was. The word is what the owner reads about it. */
  const changes: [string, string | null, (f: Fixture, postId: PostId) => Promise<unknown>, (f: Fixture, postId: PostId) => Promise<unknown>][] = [
    ["its text", "text", edit({ content: "Other words about a harbor and its people." }), async (f, postId) => { await edit({ content: before })(f, postId); await approval("approved")(f, postId); }],
    ["its title", "post", edit({ title: "Another title" }), async (f, postId) => { await edit({ title: "About the harbor" })(f, postId); await approval("approved")(f, postId); }],
    ["its first comment", "firstComment", edit({ linkedinFirstComment: "Look here." }), async (f, postId) => { await edit({ linkedinFirstComment: "" })(f, postId); await approval("approved")(f, postId); }],
    ["its hashtags", "hashtags", settings({ hashtags: ["Harbor"] }), async (f, postId) => { await settings({})(f, postId); await approval("approved")(f, postId); }],
    ["its day", "time", move({ scheduledDate: day(10) }), move({})],
    ["its time", "time", move({ scheduledTime: "10:00" }), move({})],
    ["its timezone", "timezone", move({ timezone: "America/New_York" }), move({ timezone: zone })],
    ["its approval", "post", approval("unapproved"), approval("approved")],
    ["being archived", null, (f, postId) => f.user.mutation(api.postArchive.archive, { postId }), (f, postId) => f.user.mutation(api.postArchive.restore, { postId })],
    ["being marked as posted", null, async (f, postId) => {
      const { seen } = (await f.user.query(api.feed.detail, { id: postId }))!;
      await f.user.mutation(api.feed.markPosted, { postId, seen: seen!, at: NOW });
    }, async (f, postId) => {
      const { receipt } = (await f.user.query(api.feed.detail, { id: postId }))!;
      await f.user.mutation(api.feed.undoPosted, { postId, receipt: receipt! });
    }],
  ];

  it.each(changes)("a change of %s, also once it is undone", async (_, what, change, undo) => {
    const f = await waiting();
    const old = (await f.rowOf(f.postId))!;
    vi.setSystemTime(NOW + HOUR);
    await change(f, f.postId);
    if (what) expect((await f.shown(f.postId))!.changed).toContain(what);
    await f.room();
    expect(f.buffer.created).toEqual([]);
    await undo(f, f.postId);
    expect((await f.t.run((ctx) => ctx.db.get(f.postId)))).toMatchObject({ content: before, approvalState: "approved", scheduledDate: day(9), scheduledTime: "09:00", timezone: zone });
    await f.run(NOW + 2 * DAY);
    expect(f.buffer.created).toEqual([]);
    expect(await f.attempts()).toEqual([]);
    expect(await f.rowOf(f.postId)).toEqual(old);
    expect(await f.shown(f.postId)).toMatchObject({ status: "not-confirmed", hold: null, changed: expect.any(Array) });
    // Confirmed again, it goes.
    await f.check();
    const { reviewed } = await f.read(f.postId);
    await f.user.mutation(api.sendConfirmations.confirm, { postId: f.postId, reviewed: reviewed! });
    await f.settle();
    expect(f.buffer.created).toHaveLength(1);
  });

  type Images = { ids: Id<"postMedia">[]; save: () => Promise<{ postId: PostId; expectedSaveVersion: string; acknowledgeApprovalReset: true }>; f: Fixture };
  it.each<[string, (images: Images) => Promise<unknown>, ((images: Images) => Promise<unknown>) | null]>([
    ["description", async ({ f, ids, save }) => f.user.mutation(api.postMedia.setAltText, { ...(await save()), mediaId: ids[0], altText: "A quay" }),
      async ({ f, ids, save }) => f.user.mutation(api.postMedia.setAltText, { ...(await save()), mediaId: ids[0], altText: "A harbor" })],
    ["order", async ({ f, ids, save }) => f.user.mutation(api.postMedia.reorder, { ...(await save()), mediaIds: [ids[1], ids[0]] }),
      async ({ f, ids, save }) => f.user.mutation(api.postMedia.reorder, { ...(await save()), mediaIds: ids })],
    ["number", async ({ f, ids, save }) => f.user.mutation(api.postMedia.remove, { ...(await save()), mediaId: ids[1] }), null],
    // Without a trace on the post itself.
    ["content", ({ f, ids }) => f.t.run((ctx) => ctx.db.patch(ids[0], { sha256: "0".repeat(64) })), null],
  ])("a change of the %s of its images, also once it is undone", async (_, change, undo) => {
    const ids: Id<"postMedia">[] = [];
    const f = await waiting(async (f, postId) => { for (const order of [0, 1]) ids.push(await f.addImage(postId, order)); });
    const images: Images = { f, ids, save: async () => ({ postId: f.postId, expectedSaveVersion: await f.saveVersion(f.postId), acknowledgeApprovalReset: true }) };
    vi.setSystemTime(NOW + HOUR);
    await change(images);
    expect((await f.shown(f.postId))!).toMatchObject({ status: "not-confirmed", changed: expect.arrayContaining(["media"]) });
    if (undo) {
      await undo(images);
      await approval("approved")(f, f.postId);
      // The button is there again.
      await f.check();
      expect(await f.read(f.postId)).toMatchObject({ waits: true, confirmation: { stands: false, sentence: "The post changed after you confirmed it. Review it again." } });
    }
    await f.room();
    expect(f.buffer.created).toEqual([]);
    expect(f.buffer.uploads).toBe(0);
    expect((await f.shown(f.postId))!.status).toBe("not-confirmed");
  });

  it("a change of its article, and not another check of it", async () => {
    const f = await waiting((f, postId) => f.promote(postId));
    const articleId = (await f.t.run((ctx) => ctx.db.get(f.postId)))!.companionLink!.articlePostId as PostId;
    vi.setSystemTime(NOW + DAY - 60_000);
    await f.live(articleId);
    expect(await f.shown(f.postId)).toMatchObject({ status: "confirmed", hold: null });
    const words = (await f.t.run((ctx) => ctx.db.get(articleId)))!.content;
    for (const content of ["A changed article", words]) await f.t.run((ctx) => ctx.db.patch(articleId, { content, updatedAt: Date.now() }));
    // Its words are what they were. Still, somebody changed it.
    await f.live(articleId);
    expect(await f.shown(f.postId)).toMatchObject({ status: "not-confirmed", changed: ["post"] });
    await f.room();
    expect(f.buffer.created).toEqual([]);
  });

  it.each(["link", "campaign"] as const)("a change of any series it is in by its %s", async (by) => {
    let second: Id<"postSeries">;
    const f = await waiting(async (f, postId) => {
      if (by === "campaign") {
        second = await f.t.run(async (ctx) => {
          const now = Date.now();
          const campaignId = await ctx.db.insert("campaigns", { userId: "owner", brandId: "corvo", title: "Campaign", status: "active", corpusIds: [], createdAt: now, updatedAt: now });
          await ctx.db.patch(postId, { sourceCampaignId: campaignId });
          return ctx.db.insert("postSeries", { userId: "owner", brandId: "corvo", kind: "sequence", title: "Series", revision: 0, campaignId, createdAt: now, updatedAt: now });
        });
        return;
      }
      for (const title of ["First", "Second"]) {
        second = await f.user.mutation(api.series.create, { brandId: "corvo", title, kind: "sequence" });
        await f.t.run(async (ctx) => {
          const entryId = await ctx.db.insert("seriesEntries", { kind: "sequence", partId: "one", seriesId: second, key: "one", sequence: 1, companionPostIds: [postId] });
          await ctx.db.insert("seriesPostLinks", { seriesId: second, entryId, postId });
        });
      }
    });
    expect((await f.shown(f.postId))!.status).toBe("confirmed");
    // A post with a date keeps its series from being archived. Should that ever change, archiving counts as a change here.
    await expect(f.user.mutation(api.series.archive, { seriesId: second! })).rejects.toThrow(/because a post is scheduled/);
    expect((await f.shown(f.postId))!.status).toBe("confirmed");
    await f.t.run((ctx) => ctx.db.patch(second!, { revision: 2 }));
    expect(await f.shown(f.postId)).toMatchObject({ status: "not-confirmed", changed: ["post"] });
    await f.room();
    expect(f.buffer.created).toEqual([]);
  });

  it("a place that was reserved for it afterwards, for as long as that stands", async () => {
    const f = await waiting();
    const { identity } = (await f.t.run((ctx) => ctx.db.query("queueObservations").first()))!;
    const seriesId = await f.user.mutation(api.series.create, { brandId: "corvo", title: "Launch", kind: "sequence" });
    const reservation = await f.t.run((ctx) => ctx.db.insert("queueReservations", {
      userId: "owner", brandId: "corvo", seriesId, postId: f.postId, identity, channelId: "page", organizationId: "org", status: "reserved", actor: "owner", updatedAt: NOW,
    }));
    await f.room();
    expect(f.buffer.created).toEqual([]);
    expect(await f.shown(f.postId)).toMatchObject({ status: "confirmed", need: "held", hold: "This post already holds a place in the queue." });
    await f.t.run((ctx) => ctx.db.patch(reservation, { status: "released" }));
    await f.run(NOW + 2 * DAY);
    expect(f.buffer.created).toHaveLength(1);
  });

  it("taking it back", async () => {
    const f = await waiting();
    expect(await f.user.mutation(api.sendConfirmations.takeBack, { postId: f.postId })).toEqual({ sentence: "Taken back. It will not go out until you confirm it again." });
    expect(await f.shown(f.postId)).toEqual({ status: "not-confirmed", need: "send", hold: null, changed: null });
    expect(await f.read(f.postId)).toMatchObject({ waits: true, confirmation: { stands: false, sentence: "You took this confirmation back." } });
    await f.room();
    expect(f.buffer.created).toEqual([]);
    expect(await f.user.mutation(api.sendConfirmations.takeBack, { postId: f.postId })).toEqual({ sentence: "This post was not confirmed." });
  });

  it("taking it back, also when another tab still says yes to what it showed before", async () => {
    const f = await topUpFixture();
    f.fill();
    await f.check();
    const postId = await f.add(day(9));
    const { reviewed } = await f.read(postId);
    await f.confirm(postId);
    // Pressing twice is fine.
    expect(await f.user.mutation(api.sendConfirmations.confirm, { postId, reviewed: reviewed! })).toMatchObject({ outcome: "waiting" });
    vi.setSystemTime(NOW + 10_000);
    await f.user.mutation(api.sendConfirmations.takeBack, { postId });
    expect(await f.user.mutation(api.sendConfirmations.confirm, { postId, reviewed: reviewed! })).toMatchObject({ outcome: "stale-review" });
    expect(await f.shown(postId)).toMatchObject({ status: "not-confirmed" });
    // Read again, it can be confirmed again. A newer count of Buffer does not stand in the way of that later on.
    await f.confirm(postId);
    expect(await f.shown(postId)).toMatchObject({ status: "confirmed", need: null });
  });

  it("deleting the post, without a trace", async () => {
    const f = await waiting();
    await f.user.mutation(api.publishing.deletePost, { postId: f.postId });
    expect(await f.t.run((ctx) => ctx.db.query("sendConfirmations").collect())).toEqual([]);
    await f.room();
    expect(f.buffer.created).toEqual([]);
  });
});

describe("while it is being sent", () => {
  /** Does something at the last moment before Buffer is asked to create the post, when the place is taken already. */
  const atTheLastMoment = (f: Fixture, act: () => Promise<unknown>) => {
    f.buffer.during.BufferChannels = async () => {
      if (!(await f.attempts()).length) return;
      f.buffer.during.BufferChannels = undefined;
      await act();
    };
  };

  it.each<[string, (f: Fixture, postId: PostId) => Promise<unknown>]>([
    ["taken back", (f, postId) => f.user.mutation(api.sendConfirmations.takeBack, { postId })],
    ["edited in the database", (f, postId) => f.t.run((ctx) => ctx.db.patch(postId, { content: "Other words for a harbor.", updatedAt: Date.now() + 1 }))],
    ["touched without a visible change", (f, postId) => f.t.run((ctx) => ctx.db.patch(postId, { updatedAt: Date.now() + 1 }))],
    ["unlinked", (f) => f.t.run((ctx) => ctx.db.delete(f.accountId))],
    ["switched off", async () => vi.stubEnv("BUFFER_TOP_UPS", "")],
  ])("stops when it is %s, and does not try again by itself", async (_, act) => {
    const f = await waiting();
    atTheLastMoment(f, () => act(f, f.postId));
    await f.room();
    expect(f.buffer.created).toEqual([]);
    const [attempt, ...more] = await f.attempts();
    expect(more).toEqual([]);
    expect(attempt.status).not.toBe("pending");
    expect((await f.rowOf(f.postId))!.attemptId).toBe(attempt._id);
    await f.run(NOW + 2 * DAY);
    expect(await f.attempts()).toHaveLength(1);
    expect(f.buffer.created).toEqual([]);
  });

  it("says that it may be too late to take it back", async () => {
    const f = await waiting();
    let said;
    f.buffer.during.BufferCreatePost = async () => { said = await f.user.mutation(api.sendConfirmations.takeBack, { postId: f.postId }); };
    await f.room();
    expect(said).toEqual({ sentence: "Resonate was already sending this post. Check what came of it.", sending: true });
    expect(f.buffer.created).toHaveLength(1);
    expect((await f.shown(f.postId))!.status).toBe("in-buffer");
  });

  it("does not promise to stop what the owner sends from another tab", async () => {
    const f = await waiting();
    f.buffer.posts.pop();
    await f.check();
    const { reviewed } = await f.read(f.postId);
    let said = "";
    f.buffer.during.BufferChannels = async () => {
      if (!(await f.attempts()).length) return;
      said = (await f.user.mutation(api.sendConfirmations.takeBack, { postId: f.postId })).sentence;
    };
    expect(await f.user.action(api.bufferLive.confirmAndSchedule, { postId: f.postId, reviewed: reviewed! })).toMatchObject({ outcome: "scheduled" });
    expect(said).toBe("Resonate was already sending this post. Check what came of it.");
    // Nor when Buffer has it already.
    await f.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("sendConfirmations").first())!._id, { takenBackAt: undefined }));
    expect((await f.user.mutation(api.sendConfirmations.takeBack, { postId: f.postId })).sentence).toBe("Resonate was already sending this post. Check what came of it.");
  });

  it("stops what the owner sends from another tab as long as it has no place", async () => {
    const f = await waiting((f, postId) => f.addImage(postId));
    f.buffer.posts.pop();
    await f.check();
    const { reviewed } = await f.read(f.postId);
    let said;
    f.buffer.during.upload = async () => { said = await f.user.mutation(api.sendConfirmations.takeBack, { postId: f.postId }); };
    expect(await f.user.action(api.bufferLive.confirmAndSchedule, { postId: f.postId, reviewed: reviewed! })).toMatchObject({ outcome: "stale-review" });
    expect(said).toEqual({ sentence: "Taken back. It will not go out until you confirm it again." });
    expect(f.buffer.created).toEqual([]);
    // Read again, it goes.
    f.buffer.during = {};
    expect(await f.user.action(api.bufferLive.confirmAndSchedule, { postId: f.postId, reviewed: (await f.read(f.postId)).reviewed! })).toMatchObject({ outcome: "scheduled" });
  });

  it("reads Buffer again after images were uploaded, because that takes a while", async () => {
    const f = await waiting((f, postId) => f.addImage(postId));
    const second = await f.add(day(10));
    await f.confirm(second);
    await f.settle();
    f.buffer.posts.splice(-3);
    f.buffer.during.upload = async () => {
      vi.setSystemTime(Date.now() + 2 * 60_000);
      f.buffer.byHand(await f.textOf(f.postId), `${day(9)}T17:00:00Z`);
    };
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([await f.textOf(second)]);
    expect(f.buffer.uploads).toBe(1);
    expect(await f.shown(f.postId)).toMatchObject({ status: "confirmed", need: "held" });
  });

  it("reads Buffer again as well when the images could not be uploaded", async () => {
    const f = await waiting((f, postId) => f.addImage(postId));
    const second = await f.add(day(10));
    await f.confirm(second);
    await f.settle();
    f.buffer.posts.splice(-3);
    f.buffer.upload = () => new Response("no", { status: 400 });
    // Meanwhile the owner schedules the next one in Buffer.
    f.buffer.during.upload = async () => {
      vi.setSystemTime(Date.now() + 2 * 60_000);
      f.buffer.byHand(await f.textOf(second), `${day(10)}T17:00:00Z`);
    };
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([]);
    expect(await f.shown(second)).toMatchObject({ status: "confirmed", need: "held" });
  });

  it("ends when Buffer does not keep the images it was given", async () => {
    const f = await waiting((f, postId) => f.addImage(postId));
    f.buffer.posts.splice(-3);
    // They count as too old by the time they are needed.
    f.buffer.during.BufferQueue = () => f.t.run((ctx) => ctx.db.patch(f.postId, { bufferAssetBindings: undefined }));
    await f.run(NOW + DAY);
    expect(f.buffer.uploads).toBe(2);
    expect(f.buffer.created).toEqual([]);
    expect(await f.shown(f.postId)).toMatchObject({ status: "confirmed", need: null });
  });

  it.each([
    ["schedules", "while LinkedIn is read", "BufferHistory"], ["schedules", "while the one before it is created", "BufferCreatePost"],
    ["changes", "while LinkedIn is read", "BufferHistory"], ["changes", "while the one before it is created", "BufferCreatePost"],
    ["changes what was just sent", "before the next one goes", "BufferQueueLimits"],
  ])("sees what the owner %s in Buffer %s", async (does, _, request) => {
    const f = await topUpFixture();
    f.fill();
    await f.check();
    const [first, second, third] = [await f.add(day(8)), await f.add(day(9)), await f.add(day(10))];
    for (const postId of [first, second, third]) await f.confirm(postId);
    await f.settle();
    f.buffer.posts.splice(-5);
    f.buffer.during[request] = async () => {
      const own = f.buffer.posts.find(({ id }) => id.startsWith("sent-"));
      if (request === "BufferQueueLimits" && !own) return;
      f.buffer.during = {};
      if (own && request === "BufferQueueLimits") own.text = await f.textOf(second);
      else if (does === "schedules") f.buffer.byHand(await f.textOf(second), `${day(9)}T17:00:00Z`);
      else f.buffer.posts[0].text = await f.textOf(second);
    };
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([await f.textOf(first), await f.textOf(third)]);
    expect(await f.shown(second)).toMatchObject({ status: "confirmed", need: "held" });
    expect((await f.rowOf(second))!.attemptId).toBeUndefined();
  });

  it("reads LinkedIn again when a post left Buffer in the meantime, because it can be out now", async () => {
    const f = await waiting();
    f.buffer.posts.splice(-3);
    f.buffer.asked.length = 0;
    f.buffer.during.BufferHistory = () => { f.buffer.during = {}; f.buffer.posts.shift(); };
    await f.run(NOW + DAY);
    expect(f.buffer.asked.filter((name) => name === "BufferHistory")).toHaveLength(2);
    expect(f.buffer.created).toHaveLength(1);
  });

  it("leaves it to the next run when Buffer changes all the time, or does not answer", async () => {
    const f = await waiting();
    await f.confirm(await f.add(day(10)));
    await f.settle();
    f.buffer.posts.splice(-5);
    let changes = 0;
    f.buffer.asked.length = 0;
    f.buffer.during.BufferHistory = () => { f.buffer.byHand(`Another thing, number ${++changes}`, `2035-08-${10 + changes}T17:00:00Z`); };
    await f.run(NOW + DAY);
    expect(f.buffer.asked.filter((name) => name === "BufferHistory")).toHaveLength(2);
    expect(f.buffer.created).toEqual([]);
    expect(await f.shown(f.postId)).toMatchObject({ status: "confirmed", need: null });

    f.buffer.during = { BufferHistory: () => { f.buffer.broken.BufferQueue = () => new Response("", { status: 500 }); } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    f.buffer.asked.length = 0;
    await f.run(NOW + DAY + 7 * HOUR);
    expect(f.buffer.created).toEqual([]);
    // The count, and one look. The post after it does not ask again.
    expect(f.buffer.asked.filter((name) => name === "BufferQueue")).toHaveLength(2);
    expect((await f.rowOf(f.postId))!.attemptId).toBeUndefined();
    f.buffer.during = f.buffer.broken = {};
    await f.run(NOW + DAY + 14 * HOUR);
    expect(f.buffer.created).toHaveLength(2);
  });

  it("asks Buffer again only for a post whose images it does not have yet", async () => {
    const f = await waiting((f, postId) => f.addImage(postId));
    await f.confirm(await f.add(day(10)));
    await f.settle();
    f.buffer.posts.splice(-3);
    f.buffer.asked.length = 0;
    await f.run(NOW + DAY);
    expect(f.buffer.created).toHaveLength(2);
    expect(f.buffer.uploads).toBe(1);
    // Once before the image was there, and once after. The post without one needs no round of its own, only the look before it goes.
    expect(f.buffer.asked.filter((name) => name === "BufferHistory")).toHaveLength(2);
    expect(f.buffer.asked.filter((name) => name === "BufferQueue")).toHaveLength(2 + 2);
  });

  it("stops when the post changes while its images are uploaded, before a place is taken", async () => {
    const f = await waiting((f, postId) => f.addImage(postId));
    f.buffer.during.upload = () => f.t.run((ctx) => ctx.db.patch(f.postId, { updatedAt: Date.now() + 1 }));
    await f.room();
    expect(f.buffer.created).toEqual([]);
    expect(await f.attempts()).toEqual([]);
    expect(await f.shown(f.postId)).toMatchObject({ status: "not-confirmed", changed: ["post"] });
  });

  it("takes no place for a value that is new but was never confirmed", async () => {
    const f = await waiting();
    await f.t.run((ctx) => ctx.db.patch(f.postId, { updatedAt: Date.now() + 1 }));
    f.buffer.posts.pop();
    await f.check();
    const { reviewed, ready } = await f.read(f.postId);
    expect(ready).toBe(true);
    const row = (await f.rowOf(f.postId))!;
    const claim = (args: Record<string, unknown>) => f.t.mutation(internal.publishing.claimBufferSubmission, {
      postId: f.postId, userId: "owner", reviewed: reviewed!, confirmationId: row._id, ...args,
    });
    expect(await claim({})).toEqual({ eligible: false, outcome: "refused", reason: "The post changed after you confirmed it. Review it again." });
    // Nor with the confirmation of another post, or without what was reviewed.
    const other = await f.add(day(12));
    const { reviewed: second } = await f.read(other);
    expect(await claim({ postId: other, reviewed: second })).toMatchObject({ eligible: false, reason: "This confirmation was already used." });
    expect(await claim({ reviewed: undefined })).toMatchObject({ eligible: false });
    expect(await f.attempts()).toEqual([]);
  });

  it("sends images, and one that Buffer refused holds only its own post for a day", async () => {
    const f = await waiting((f, postId) => f.addImage(postId));
    const second = await f.add(day(10));
    await f.confirm(second);
    await f.settle();
    f.buffer.upload = () => new Response("no", { status: 400 });
    f.buffer.posts.splice(-2);
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([await f.textOf(second)]);
    const hold = "An image upload failed. Nothing was scheduled. Check the images and try again.";
    expect(await f.shown(f.postId)).toEqual({ status: "confirmed", need: "held", hold, changed: null });
    f.buffer.upload = (id) => Response.json({ id, status: "ready", type: "image" });
    const tried = f.buffer.uploads;
    for (const hours of [7, 14, 21]) await f.run(NOW + DAY + hours * HOUR);
    expect(f.buffer.uploads).toBe(tried);
    expect((await f.shown(f.postId))!.hold).toBe(hold);
    await f.run(NOW + 2 * DAY);
    expect(f.buffer.created).toHaveLength(2);
    expect((await f.shown(f.postId))!.status).toBe("in-buffer");
  });

  it("sends one that Buffer rejected once, after it was confirmed again", async () => {
    const f = await topUpFixture();
    await f.check();
    const postId = await f.add(day(9));
    const { reviewed } = await f.read(postId);
    f.fill();
    expect(await f.user.action(api.bufferLive.confirmAndSchedule, { postId, reviewed: reviewed! })).toMatchObject({ outcome: "rejected" });
    expect((await f.shown(postId))!.status).toBe("failed");
    await f.check();
    await f.confirm(postId);
    expect(await f.shown(postId)).toEqual({ status: "confirmed", need: null, hold: null, changed: null });
    f.buffer.posts.pop();
    await f.run(NOW + DAY);
    expect(f.buffer.created).toHaveLength(1);
  });

  it("does not send again when nobody knows what came of it, and sends nothing after it", async () => {
    const f = await waiting();
    const second = await f.add(day(10));
    await f.confirm(second);
    await f.settle();
    f.buffer.broken.BufferCreatePost = () => new Response("", { status: 502 });
    f.buffer.posts.splice(-3);
    await f.run(NOW + DAY);
    expect(f.buffer.asked.filter((name) => name === "BufferCreatePost")).toHaveLength(1);
    expect((await f.shown(f.postId))!.status).toBe("needs-check");
    expect((await f.shown(second))!.status).toBe("confirmed");
    f.buffer.broken = {};
    await f.run(NOW + 2 * DAY);
    expect((await f.attempts()).filter(({ postId }) => postId === f.postId)).toHaveLength(1);
  });

  it("creates one post, however many run at once", async () => {
    const f = await waiting();
    f.buffer.posts.pop();
    vi.setSystemTime(NOW + DAY);
    await Promise.all([f.run(), f.run(), f.run()]);
    expect(f.buffer.created).toHaveLength(1);
    expect(await f.attempts()).toHaveLength(1);
  });

  it("creates one post when the owner presses the button at the same moment", async () => {
    const f = await waiting();
    let answer: unknown;
    f.buffer.during.BufferQueue = async () => {
      f.buffer.during.BufferQueue = undefined;
      // Another tab counted the queue a moment ago, and there the button sends right away.
      f.buffer.during.BufferChannels = async () => {
        if (!(await f.attempts()).length) return;
        f.buffer.during.BufferChannels = undefined;
        const { reviewed } = await f.read(f.postId);
        answer = await f.user.action(api.bufferLive.confirmAndSchedule, { postId: f.postId, reviewed: reviewed ?? "old" });
      };
    };
    await f.room();
    expect(answer).not.toMatchObject({ outcome: "scheduled" });
    expect(f.buffer.created).toHaveLength(1);
  });

  it("goes on after a run that died, and never repeats what it began", async () => {
    const f = await waiting();
    f.buffer.posts.pop();
    vi.setSystemTime(NOW + DAY);
    // It died with the lock in its hand.
    await f.t.mutation(internal.linkedInHistory.beginLinking, { runId: "dead" });
    await f.run();
    expect(f.buffer.created).toEqual([]);
    await f.run(NOW + DAY + HOUR);
    expect(f.buffer.created).toHaveLength(1);
    // Another one died right after it took the place.
    const second = await f.add(day(12));
    f.buffer.posts.splice(0, 5);
    await f.check();
    await f.user.mutation(api.sendConfirmations.confirm, { postId: second, reviewed: (await f.read(second)).reviewed! });
    const claimed = await f.t.mutation(internal.publishing.claimBufferSubmission, {
      postId: second, userId: "owner", reviewed: (await f.read(second)).reviewed!, confirmationId: (await f.rowOf(second))!._id,
    });
    expect(claimed).toMatchObject({ eligible: true });
    await f.run(NOW + 2 * DAY);
    await f.run(NOW + 3 * DAY);
    expect((await f.attempts()).filter(({ postId }) => postId === second).length).toBe(1);
    expect(f.buffer.created).toHaveLength(1);
    expect((await f.shown(second))!.status).toBe("needs-check");
  });
});
