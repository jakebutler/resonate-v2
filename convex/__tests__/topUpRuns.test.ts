import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { MONTHLY_RESERVE } from "../linkedInHistory";
import { queueCapacity } from "../queuePlanning";
import { day, DAY, HOUR, NOW, topUpFixture } from "./helpers/topUp.fixture";

type Fixture = Awaited<ReturnType<typeof topUpFixture>>;
type PostId = Id<"v2Posts">;

/** What looking at an article's own site and at GitHub finds. */
const articles = vi.hoisted(() => ({ checked: [] as string[], check: undefined as ((id: string) => Promise<unknown>) | undefined }));
vi.mock("../articlePublication", async (original) => ({
  ...(await original<typeof import("../articlePublication")>()),
  refreshArticle: async (_ctx: unknown, _userId: string, { postId }: { postId: string }) => {
    articles.checked.push(postId);
    await articles.check?.(postId);
    return { recorded: true };
  },
}));
afterEach(() => {
  articles.checked = [];
  articles.check = undefined;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const HAND = "Buffer already has another post for that day, which did not come from Resonate.";
const ALIKE = "Buffer already has a post that looks like this one, which did not come from Resonate.";

/** Buffer is full. The posts of `days` are confirmed and wait. */
async function line(days: number[], prepare?: (f: Fixture, posts: PostId[]) => Promise<unknown>) {
  const f = await topUpFixture();
  f.fill();
  await f.check();
  const posts: PostId[] = [];
  for (const n of days) posts.push(await f.add(day(n)));
  await prepare?.(f, posts);
  for (const postId of posts) await f.confirm(postId);
  await f.settle();
  expect(f.buffer.created).toEqual([]);
  /** The first `n` posts in Buffer are deleted there. */
  const free = (n = 1) => f.buffer.posts.splice(0, n);
  const holds = async () => Object.fromEntries(await Promise.all(posts.map(async (id, i) => [days[i], (await f.shown(id))?.hold ?? null])));
  return { ...f, posts, free, holds };
}

describe("a post that cannot go", () => {
  it("does not keep the ones after it from going", async () => {
    const f = await line([9, 10, 11, 12, 13], (f, posts) => f.promote(posts[0]));
    // Its article is not there any more.
    articles.check = (id) => f.live(id as PostId, { availability: "unverified" });
    f.free(3);
    f.buffer.byHand("Something about a lighthouse", `${day(10)}T20:00:00Z`);
    f.buffer.byHand((await f.textOf(f.posts[2])).replace("Number 3", "Number three"), `${day(25)}T20:00:00Z`);
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([await f.textOf(f.posts[3])]);
    expect(await f.holds()).toMatchObject({ 9: expect.stringMatching(/article/i), 10: HAND, 11: ALIKE, 12: null, 13: null });
    // It was checked once, though it stayed first in line.
    expect(articles.checked).toHaveLength(1);
  });

  it("is held when something was posted on LinkedIn on its day, or when it is out already", async () => {
    const f = await line([1, 9, 10]);
    f.free(1);
    f.buffer.byHand("I wrote this one on my phone this morning.", `${day(1)}T14:00:00Z`, "sent");
    f.buffer.byHand(await f.textOf(f.posts[1]), `${day(0)}T18:00:00Z`, "sent");
    await f.run(Date.parse(`${day(1)}T16:00:00Z`));
    expect(f.buffer.created).toEqual([await f.textOf(f.posts[2])]);
    expect(await f.shown(f.posts[0])).toMatchObject({ status: "confirmed", need: "held", hold: "Something else was already posted on LinkedIn that day." });
    // The owner is asked about this one.
    expect(await f.shown(f.posts[1])).toMatchObject({ status: "confirmed", need: "answer" });
    // Nothing repeats itself later.
    await f.run(NOW + 3 * DAY);
    expect(f.buffer.created).toHaveLength(1);
  });

  it("is compared with what a post from Resonate says in Buffer now", async () => {
    const f = await topUpFixture();
    f.fill(8);
    await f.check();
    const words = "what the tide table told us when we finally read it from the first page to the last";
    const [first, alike, second] = [await f.add(day(5), { content: `One: ${words}.` }), await f.add(day(6), { content: `Two: ${words}.` }), await f.add(day(7))];
    for (const postId of [first, second]) {
      await f.user.action(api.bufferLive.confirmAndSchedule, { postId, reviewed: (await f.read(postId)).reviewed! });
      await f.check();
    }
    // The owner said that these two are not the same.
    const asked = (await f.user.query(api.feed.detail, { id: alike }))!.question!;
    await f.user.mutation(api.feed.keepSeparate, { postId: alike, publishedId: asked.id as never, seen: asked.seen });
    const last = await f.add(day(8));
    for (const postId of [alike, last]) await f.confirm(postId);
    await f.settle();
    // In Buffer, one that came from Resonate now says what the last one says, which still waits.
    f.buffer.posts.at(-1)!.text = await f.textOf(last);
    // Another line break in the first one is no change.
    f.buffer.posts.at(-2)!.text = `One:\n${words}. `;
    f.buffer.posts.splice(0, 3);
    await f.run(NOW + DAY);
    expect(f.buffer.created).toHaveLength(3);
    expect(f.buffer.created.at(-1)).toBe(await f.textOf(alike));
    expect(await f.shown(last)).toMatchObject({ status: "confirmed", hold: "Buffer already has a post that looks like this one, which was changed there." });
  });

  it("is held when only the link of another one was changed in Buffer to the same link", async () => {
    const f = await topUpFixture();
    f.fill(9);
    await f.check();
    const words = "This week's news from the harbor is in the new edition, and it is a long one:";
    const [first, second] = [await f.add(day(5), { content: `${words} https://example.com/one` }), await f.add(day(6), { content: `${words} https://example.com/two` })];
    await f.user.action(api.bufferLive.confirmAndSchedule, { postId: first, reviewed: (await f.read(first)).reviewed! });
    await f.check();
    const asked = (await f.user.query(api.feed.detail, { id: second }))!.question!;
    await f.user.mutation(api.feed.keepSeparate, { postId: second, publishedId: asked.id as never, seen: asked.seen });
    await f.confirm(second);
    await f.settle();
    f.buffer.posts.at(-1)!.text = await f.textOf(second);
    f.buffer.posts.shift();
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([await f.textOf(first)]);
    expect(await f.shown(second)).toMatchObject({ need: "held", hold: expect.stringContaining("which was changed there") });
  });

  it("goes beside another post from Resonate on its day, because the owner planned both", async () => {
    const f = await topUpFixture();
    f.fill(9);
    await f.check();
    const [first, second] = [await f.add(day(5)), await f.add(day(5), { time: "15:00" })];
    await f.user.action(api.bufferLive.confirmAndSchedule, { postId: first, reviewed: (await f.read(first)).reviewed! });
    await f.check();
    await f.confirm(second);
    f.buffer.posts.splice(0, 1);
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([await f.textOf(first), await f.textOf(second)]);
  });

  it("goes after all once what held it is over", async () => {
    const f = await line([9, 10, 11], (f, posts) => f.promote(posts[0]));
    let there = "unverified";
    articles.check = (id) => f.live(id as PostId, { availability: there });
    f.free(4);
    const [sameDay, alike] = [
      f.buffer.byHand("Something about a lighthouse", `${day(10)}T20:00:00Z`),
      f.buffer.byHand((await f.textOf(f.posts[2])).replace("Number 3", "Number three"), `${day(25)}T20:00:00Z`),
    ];
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([]);
    expect(await f.holds()).toMatchObject({ 9: expect.any(String), 10: HAND, 11: ALIKE });
    const told = await Promise.all(f.posts.map(async (id) => (await f.rowOf(id))!.updatedAt));
    // Looking at the database alone does not end what Buffer said, and does not count as news.
    for (const hours of [1, 2, 3]) await f.run(NOW + DAY + hours * HOUR);
    expect(await f.holds()).toMatchObject({ 9: expect.any(String), 10: HAND, 11: ALIKE });
    expect(await Promise.all(f.posts.map(async (id) => (await f.rowOf(id))!.updatedAt))).toEqual(told);
    // A count from the page does not say what the posts are about, so it ends nothing.
    vi.setSystemTime(NOW + 2 * DAY);
    await f.check();
    // A day later Buffer is asked, and says the same. That is no news either.
    await f.run(NOW + 2 * DAY + HOUR);
    expect(await f.holds()).toMatchObject({ 9: expect.any(String), 10: HAND, 11: ALIKE });
    expect(await Promise.all(f.posts.map(async (id) => (await f.rowOf(id))!.updatedAt))).toEqual(told);
    there = "verified";
    f.buffer.posts = f.buffer.posts.filter(({ id }) => id !== sameDay && id !== alike);
    await f.run(NOW + 3 * DAY + 2 * HOUR);
    expect(f.buffer.created).toEqual(await Promise.all(f.posts.map(f.textOf)));
  });
});

describe("a problem of the account", () => {
  const nothing = async (f: Awaited<ReturnType<typeof line>>) => {
    expect(f.buffer.created).toEqual([]);
    expect(await f.attempts()).toEqual([]);
    // No post is blamed for it.
    expect(await f.holds()).toEqual({ 9: null, 10: null });
    expect((await f.shown(f.posts[0]))!.status).toBe("confirmed");
  };
  const asked = (f: Fixture) => f.buffer.asked.length;

  it.each<[string, (f: Fixture) => void, (f: Fixture) => void]>([
    ["is not connected", (f) => { f.buffer.account.isDisconnected = true; }, (f) => { f.buffer.account.isDisconnected = false; }],
    ["is paused", (f) => { f.buffer.account.isQueuePaused = true; }, (f) => { f.buffer.account.isQueuePaused = false; }],
    ["is locked", (f) => { f.buffer.account.isLocked = true; }, (f) => { f.buffer.account.isLocked = false; }],
    ["cannot be counted", (f) => { f.buffer.broken.BufferQueue = () => new Response("", { status: 500 }); }, (f) => { f.buffer.broken = {}; }],
    ["does not say how many it takes", (f) => { f.buffer.broken.BufferQueueLimits = () => new Response("", { status: 500 }); }, (f) => { f.buffer.broken = {}; }],
    ["cannot be read", (f) => { f.buffer.broken.BufferHistory = () => new Response("", { status: 500 }); }, (f) => { f.buffer.broken = {}; }],
    ["does not answer", (f) => { f.buffer.broken.BufferAccount = () => { throw new Error("offline"); }; }, (f) => { f.buffer.broken = {}; }],
  ])("stops everything when it %s, waits six hours, and then goes on", async (_, wrong, right) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const f = await line([9, 10]);
    f.free(2);
    wrong(f);
    await f.run(NOW + DAY);
    await nothing(f);
    expect((await f.account()).topUpFailedAt).toBe(NOW + DAY);
    right(f);
    const before = asked(f);
    for (const hours of [1, 3, 5]) await f.run(NOW + DAY + hours * HOUR);
    expect(asked(f)).toBe(before);
    await f.run(NOW + DAY + 6 * HOUR);
    expect(f.buffer.created).toHaveLength(2);
    expect((await f.account()).topUpFailedAt).toBeUndefined();
  });

  it("does not wait when the owner checks the account", async () => {
    const f = await line([9, 10]);
    f.buffer.broken.BufferQueue = () => new Response("", { status: 500 });
    f.free(2);
    await f.run(NOW + DAY);
    await nothing(f);
    f.buffer.broken = {};
    vi.setSystemTime(NOW + DAY + HOUR);
    await f.check();
    await f.run();
    expect(f.buffer.created).toHaveLength(2);
  });

  it("does not wait when the owner confirms something new", async () => {
    const f = await topUpFixture();
    await f.check();
    await f.t.mutation(internal.topUp.noteRun, { accountId: f.accountId, sent: false });
    vi.setSystemTime(NOW + 60_000);
    const postId = await f.add(day(9));
    const { reviewed } = await f.read(postId);
    await f.user.mutation(api.sendConfirmations.confirm, { postId, reviewed: reviewed! });
    await f.settle();
    expect(f.buffer.created).toHaveLength(1);
  });

  it("asks Buffer for nothing while sending is switched off", async () => {
    for (const [name, value] of [["BUFFER_LIVE_SUBMISSION", ""], ["LIVE_PROVIDER_VALIDATION_APPROVED", ""], ["BUFFER_TOP_UPS", ""], ["BUFFER_API_KEY", ""]]) {
      const f = await line([9, 10]);
      f.free(2);
      vi.stubEnv(name, value);
      const before = asked(f);
      await f.run(NOW + DAY);
      expect(asked(f)).toBe(before);
      expect(f.buffer.created).toEqual([]);
    }
  });

  it("leaves Buffer alone for as long as it said", async () => {
    const f = await line([9, 10]);
    f.free(2);
    await f.t.mutation(internal.bufferDelivery.recordBackoff, { backoffUntil: NOW + DAY + 2 * HOUR });
    const before = asked(f);
    await f.run(NOW + DAY);
    await nothing(f);
    expect(asked(f)).toBe(before);
    await f.run(NOW + DAY + 3 * HOUR);
    expect(f.buffer.created).toHaveLength(2);
  });

  it("stops when Buffer asks for a break in the middle", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const f = await line([9, 10]);
    f.free(2);
    f.buffer.broken.BufferCreatePost = () => new Response("", { status: 429, headers: { "retry-after": "7200" } });
    await f.run(NOW + DAY);
    expect(f.buffer.asked.filter((name) => name === "BufferCreatePost")).toHaveLength(1);
    expect(f.buffer.created).toEqual([]);
    expect((await f.shown(f.posts[1]))).toMatchObject({ status: "confirmed", hold: null });
    const before = asked(f);
    f.buffer.broken = {};
    await f.run(NOW + DAY + HOUR);
    expect(asked(f)).toBe(before);
  });

  it("does not blame an image for a break that Buffer asks for", async () => {
    const f = await line([9, 10], (f, posts) => f.addImage(posts[0]));
    f.free(2);
    f.buffer.upload = () => new Response("", { status: 429, headers: { "retry-after": "7200" } });
    await f.run(NOW + DAY);
    expect(f.buffer.uploads).toBe(1);
    await nothing(f);
  });

  it("keeps the last requests of the month for the owner", async () => {
    const f = await line([9, 10]);
    f.free(2);
    f.buffer.monthly = 40;
    await f.check();
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([]);
    expect(await f.attempts()).toEqual([]);
    expect(f.buffer.monthly).toBeGreaterThan(0);
    expect(await f.holds()).toEqual({ 9: null, 10: null });
  });

  it("does nothing while somebody else is asking Buffer, and is not put off by it", async () => {
    const f = await line([9, 10]);
    f.free(2);
    vi.setSystemTime(NOW + DAY);
    expect(await f.t.mutation(internal.linkedInHistory.beginLinking, { runId: "somebody" })).toMatchObject({ requests: expect.any(Number) });
    await f.run();
    await nothing(f);
    expect((await f.account()).topUpFailedAt).toBeUndefined();
    await f.t.mutation(internal.bufferDelivery.finishPoll, { token: "somebody", requests: 0 });
    // Also when what is on LinkedIn was read just before, and only the sending is left.
    vi.setSystemTime(NOW + DAY + HOUR);
    await f.user.action(api.linkedInImport.importNow, { brandId: "corvo" });
    await f.t.mutation(internal.linkedInHistory.beginLinking, { runId: "somebody" });
    await f.run();
    await nothing(f);
    expect((await f.account()).topUpFailedAt).toBeUndefined();
    await f.t.mutation(internal.bufferDelivery.finishPoll, { token: "somebody", requests: 0 });
    await f.run(NOW + DAY + 2 * HOUR);
    expect(f.buffer.created).toHaveLength(2);
    // And it leaves Buffer to the next one at once.
    expect(await f.t.mutation(internal.linkedInHistory.beginLinking, { runId: "next" })).toMatchObject({ requests: expect.any(Number) });
  });

  it.each([["counted", "BufferQueue"], ["read what is out", "BufferHistory"]])("stops without a word when somebody else takes Buffer after it %s", async (_, request) => {
    const f = await line([9, 10]);
    f.free(2);
    const hold = (claimedUntil?: number) => f.t.run(async (ctx) =>
      ctx.db.patch((await ctx.db.query("bufferPollControl").first())!._id, { claimToken: claimedUntil ? "somebody" : undefined, claimedUntil }));
    f.buffer.during[request] = () => hold(NOW + DAY + 30 * 60_000);
    await f.run(NOW + DAY);
    await nothing(f);
    expect((await f.account()).topUpFailedAt).toBeUndefined();
    f.buffer.during = {};
    await f.run(NOW + DAY + HOUR);
    expect(f.buffer.created).toHaveLength(2);
  });

  it("does not know how many requests are left, asks two, and keeps the reserve all the same", async () => {
    for (const [left, sent] of [[60, 1], [2, 0]]) {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const f = await line([9]);
      f.free(1);
      f.buffer.monthly = MONTHLY_RESERVE + left;
      expect(await f.t.run(async (ctx) => (await ctx.db.query("bufferPollControl").first())?.monthly ?? null)).toBeNull();
      await f.run(NOW + DAY);
      expect(f.buffer.created).toHaveLength(sent);
      expect(f.buffer.monthly).toBeGreaterThanOrEqual(MONTHLY_RESERVE);
    }
  });

  it("keeps the reserve when Buffer has fewer requests left than it remembered", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (let left = 0; left <= 16; left++) {
      const f = await line([9]);
      f.free(1);
      vi.setSystemTime(NOW + DAY - 20 * 60_000);
      await f.user.action(api.linkedInImport.importNow, { brandId: "corvo" });
      f.buffer.monthly = MONTHLY_RESERVE + left;
      await f.run(NOW + DAY);
      // It takes one request to find out.
      expect(f.buffer.monthly, `${left} left`).toBeGreaterThanOrEqual(MONTHLY_RESERVE - (left ? 0 : 1));
      expect((await f.attempts()).length, `${left} left`).toBe(f.buffer.created.length);
    }
  });

  it("never uses up a confirmation when the requests run out on the way", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const came = new Set<string>();
    // Whether an image is ready costs requests too, after the run has seen that there are enough.
    for (const slow of [0, 5]) for (let left = 0; left <= 30; left += 3) {
      const f = await topUpFixture();
      f.fill();
      f.buffer.monthly = MONTHLY_RESERVE + left + 6;
      await f.check();
      const postId = await f.add(day(9));
      await f.addImage(postId);
      await f.confirm(postId);
      await f.settle();
      f.buffer.posts.shift();
      if (slow) f.buffer.upload = (id) => Response.json({ id, status: "processing", type: "image" }, { status: 202 });
      f.buffer.slow = slow;
      let over = false;
      const running = f.run(NOW + DAY).finally(() => { over = true; });
      while (!over) await (vi.getTimerCount() ? vi.advanceTimersToNextTimerAsync() : new Promise(setImmediate));
      await running;
      const attempts = await f.attempts();
      // All of it, or nothing at all.
      expect(attempts.map(({ status }) => status), `${left} left`).toEqual(f.buffer.created.map(() => "success"));
      expect((await f.shown(postId))!.status, `${left} left`).toBe(attempts.length ? "in-buffer" : "confirmed");
      came.add(`${slow}: ${attempts.length ? "sent" : "waits"}`);
    }
    expect(came.size).toBe(4);
  }, 20_000);
});

describe("what goes out while it looks", () => {
  /** The same words are in Buffer already, put there by hand. They go out at noon. */
  const NOON = Date.parse(`${day(1)}T20:00:00Z`);
  const twin = async () => {
    const f = await topUpFixture();
    const postId = await f.add(day(6));
    f.fill(10);
    await f.check();
    await f.confirm(postId);
    await f.settle();
    f.buffer.posts.shift();
    f.buffer.byHand(await f.textOf(postId), new Date(NOON).toISOString());
    return { ...f, postId };
  };
  const once = async (f: Awaited<ReturnType<typeof twin>>) => {
    expect(f.buffer.created).toEqual([]);
    expect(await f.attempts()).toEqual([]);
  };

  it("counts, when it was read shortly before that", async () => {
    const f = await twin();
    vi.setSystemTime(NOON - 20 * 60_000);
    await f.t.action(internal.linkedInImport.runDaily, {});
    await f.hour(NOON + 15 * 60_000);
    await once(f);
    expect(await f.shown(f.postId)).toMatchObject({ status: "confirmed", need: "answer" });
  });

  it.each(["BufferQueue", "BufferHistory", "BufferCreatePost"])("counts, when that is during %s", async (request) => {
    const f = await twin();
    f.buffer.posts.shift();
    // Another one that can go, so that the run goes on to the end.
    const other = await f.add(day(5));
    await f.confirm(other);
    f.buffer.during[request] = () => { vi.setSystemTime(NOON + 1000); };
    await f.run(NOON - 1000);
    expect(f.buffer.created).toEqual([await f.textOf(other)]);
    expect((await f.shown(f.postId))!.need).not.toBeNull();
  });

  it("is why nothing is sent on an answer that is older than the count", async () => {
    const f = await line([9]);
    f.free(1);
    const next = () => f.t.mutation(internal.topUp.next, { accountId: f.accountId, refreshed: [], done: [] });
    const count = (at: number) => f.t.run(async (ctx) => {
      const [row] = await ctx.db.query("queueObservations").order("desc").take(1);
      await ctx.db.patch(row._id, { checkedAt: at, observation: {
        ...row.observation, checkedAt: at, providerPosts: f.buffer.posts.map(({ id, channelId, status, dueAt, text }) => ({ id, channelId, status, dueAt, text })),
      } });
    });
    vi.setSystemTime(NOW + HOUR);
    await f.check();
    await count(NOW + HOUR);
    expect(await next()).toEqual({ step: "stop" });
    vi.setSystemTime(NOW + HOUR + 1000);
    await f.user.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect(await next()).toMatchObject({ step: "send" });
    // One that is still running, or that failed, has not said everything.
    const account = await f.account();
    await f.t.run((ctx) => ctx.db.patch(f.accountId, { startedAt: account.completeAt! + 1 }));
    expect(await next()).toEqual({ step: "stop" });
    await f.t.run((ctx) => ctx.db.patch(f.accountId, { startedAt: account.startedAt, problem: "provider" }));
    expect(await next()).toEqual({ step: "stop" });
    await f.t.run((ctx) => ctx.db.patch(f.accountId, { problem: undefined }));
    expect(await next()).toMatchObject({ step: "send" });
    await count(NOW + HOUR + 1001);
    vi.setSystemTime(NOW + HOUR + 1001);
    expect(await next()).toEqual({ step: "stop" });
    // Nor after a few minutes.
    await count(NOW + HOUR);
    vi.setSystemTime(NOW + HOUR + 3 * 60_000 + 1);
    expect(await next()).toEqual({ step: "stop" });
  });
});

describe("whether there is a place", () => {
  it("does not take the place of a post that is late", async () => {
    const f = await topUpFixture();
    f.fill(9);
    // Its time is over, and Buffer still has not sent it.
    const stuck = f.buffer.byHand("Stuck", new Date(NOW - 2 * HOUR).toISOString());
    f.buffer.waiting = () => f.buffer.posts.filter(({ status }) => status !== "sent");
    await f.check();
    const postId = await f.add(day(9));
    await f.confirm(postId);
    await f.settle();
    const before = f.buffer.asked.length;
    for (let hour = 1; hour < 22; hour++) await f.run(NOW + hour * HOUR);
    expect(f.buffer.asked).toHaveLength(before);
    f.buffer.posts = f.buffer.posts.filter(({ id }) => id !== stuck);
    await f.run(NOW + DAY);
    expect(f.buffer.created).toHaveLength(1);
  });

  it("asks once the time of a post in Buffer is over, and sends no more than there is room for", async () => {
    const f = await line([9, 10, 11], async (f) => {
      f.buffer.posts.pop();
      f.buffer.byHand("Going out today", new Date(NOW + 2 * HOUR).toISOString());
      await f.check();
    });
    const before = f.buffer.asked.length;
    await f.run(NOW + HOUR);
    await f.run(NOW + 2 * HOUR + 60_000);
    expect(f.buffer.asked).toHaveLength(before);
    await f.run(NOW + 3 * HOUR);
    expect(f.buffer.created).toEqual([await f.textOf(f.posts[0])]);
    // It knows what it has just put there.
    const now = f.buffer.asked.length;
    await f.run(NOW + 4 * HOUR);
    expect(f.buffer.asked).toHaveLength(now);
  });

  it("looks once a day, also when nothing points to a free place", async () => {
    const f = await line([9]);
    f.free(1);
    const before = f.buffer.asked.length;
    for (let hour = 1; hour < 23; hour++) await f.run(NOW + hour * HOUR);
    expect(f.buffer.asked).toHaveLength(before);
    await f.run(NOW + 23 * HOUR);
    expect(f.buffer.created).toHaveLength(1);
  });

  it("sends in the order of their times, not of the confirmations", async () => {
    const f = await line([12, 9, 15]);
    f.free(2);
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([await f.textOf(f.posts[1]), await f.textOf(f.posts[0])]);
  });

  it("respects the owner's own limit, and none left out is told that it is held", async () => {
    const f = await topUpFixture();
    f.fill(3);
    await f.check();
    const { identity } = (await f.t.run((ctx) => ctx.db.query("queueObservations").first()))!;
    await f.user.mutation(api.queuePlanning.confirmConstraint, { brandId: "corvo", identity, channelLimit: 4, evidence: "Own choice" });
    const posts = [];
    for (const n of [9, 10]) posts.push(await f.add(day(n)));
    // The first one goes the usual way.
    const { reviewed } = await f.read(posts[0]);
    expect(await f.user.action(api.bufferLive.confirmAndSchedule, { postId: posts[0], reviewed: reviewed! })).toMatchObject({ outcome: "scheduled" });
    await f.confirm(posts[1]);
    await f.settle();
    for (const days of [1, 2]) await f.run(NOW + days * DAY);
    expect(f.buffer.created).toHaveLength(1);
    expect(await f.shown(posts[1])).toMatchObject({ status: "confirmed", hold: null });
    f.buffer.posts.shift();
    await f.run(NOW + 3 * DAY);
    expect(f.buffer.created).toHaveLength(2);
  });

  it("does not send when Buffer does not tell what its posts say", async () => {
    const f = await line([9]);
    f.free(2);
    f.buffer.byHand(undefined, `${day(25)}T20:00:00Z`);
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([]);
    expect(await f.attempts()).toEqual([]);
  });

  it("sends beside a post that has only an image, while it waits in Buffer and after it went out", async () => {
    const f = await line([9, 10], async (f) => {
      f.buffer.posts.shift();
      f.buffer.byHand(null as never, new Date(NOW + 30 * HOUR).toISOString());
      await f.check();
    });
    f.free(1);
    await f.run(NOW + DAY);
    expect(f.buffer.created).toEqual([await f.textOf(f.posts[0])]);
    for (let hour = 25; hour < 34; hour++) await f.hour(NOW + hour * HOUR);
    expect(f.buffer.created).toEqual([await f.textOf(f.posts[0]), await f.textOf(f.posts[1])]);
    expect((await f.account()).problem).toBeUndefined();
  });

  it("shows nobody what the posts in Buffer say", async () => {
    const f = await line([9]);
    f.free(2);
    f.buffer.byHand("Private words nobody has published", `${day(25)}T20:00:00Z`);
    await f.run(NOW + DAY);
    // They are kept to compare them.
    expect(JSON.stringify(await f.t.run((ctx) => ctx.db.query("queueObservations").collect()))).toContain("Private words");
    const told = async () => JSON.stringify([
      await f.t.run((ctx) => queueCapacity(ctx, { userId: "owner", brandId: "corvo", channelId: "linkedin" })), await f.overview(), await f.read(f.posts[0]),
    ]);
    expect(await told()).toContain(`"providerPosts":[{"channelId"`);
    expect(await told()).not.toContain("Private words");
  });

  it("keeps what posts say only for the account itself", async () => {
    const f = await line([9]);
    f.free(2);
    f.buffer.byHand("Private words of another account", `${day(9)}T20:00:00Z`, "scheduled", "elsewhere");
    await f.run(NOW + DAY);
    // Another account can have a post on the same day.
    expect(f.buffer.created).toHaveLength(1);
    const counts = await f.t.run((ctx) => ctx.db.query("queueObservations").collect());
    expect(counts.at(-1)!.observation.providerPosts.some(({ text }) => text)).toBe(true);
    expect(JSON.stringify(counts)).not.toContain("Private words");
  });

  it("leaves out what is too close to its time", async () => {
    const f = await line([1, 9]);
    f.free(2);
    await f.run(Date.parse(`${day(1)}T16:50:00Z`));
    expect(f.buffer.created).toEqual([await f.textOf(f.posts[1])]);
    expect(await f.shown(f.posts[0])).toMatchObject({ status: "confirmed", hold: "Its time was too close to send it safely." });
  });
});
