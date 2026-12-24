import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { day, DAY, HOUR, NOW, topUpFixture, zone } from "./helpers/topUp.fixture";

type Fixture = Awaited<ReturnType<typeof topUpFixture>>;

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "key");
  vi.stubEnv("FEED_EMAIL_FROM", "Resonate <queue@example.com>");
  vi.stubEnv("APP_URL", "https://app.example.com");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Emails are on. Buffer is full, and one post is confirmed for each of `days`. */
async function setup(days: number[]) {
  const f = await topUpFixture();
  f.fill();
  await f.check();
  await f.user.mutation(api.feed.saveCadence, { brandId: "corvo", cadence: { perWeek: 3, weekdays: [2, 3, 4], time: "09:00", timezone: zone } });
  await f.user.mutation(api.feedWatch.saveSettings, { on: true, address: "me@example.com", timezone: zone });
  await f.settle();
  const posts: Id<"v2Posts">[] = [];
  for (const n of days) posts.push(await f.add(day(n)));
  for (const postId of posts) await f.confirm(postId);
  await f.settle();
  /** The hours up to this time, each with the send and the look for news that belong to it. */
  let hour = 0;
  const until = async (at: number, { sends = true } = {}) => {
    while (NOW + (hour + 1) * HOUR <= at) {
      vi.setSystemTime(NOW + ++hour * HOUR);
      if (sends) await f.hour(Date.now());
      await f.t.action(internal.feedWatch.run, {});
    }
  };
  /** Not the hello, and not the Monday email. */
  const news = () => f.buffer.mail.filter(({ subject }) => /not in Buffer|missed its date|need|needs|could not/.test(subject)).map(({ subject, text }) => ({
    subject, line: text.split("\n").find((line) => line.includes("AM")),
  }));
  return { ...f, posts, until, news };
}
const menu = async (f: Fixture) => (await f.user.query(api.feedWatch.waiting, {}))[0];
/** 9:00 AM on that day. */
const due = (n: number) => Date.parse(`${day(n)}T17:00:00Z`);

describe("hearing about a confirmed post that is not in Buffer", () => {
  it("happens once, the day before, when it only waits for a place", async () => {
    const f = await setup([4]);
    expect(f.buffer.mail[0].text).toContain("The day before, when a post you confirmed is still not in Buffer.");
    await f.until(due(4) - DAY - HOUR);
    expect(f.news()).toEqual([]);
    await f.until(due(4) - DAY + HOUR);
    expect(f.news()).toEqual([{
      subject: expect.stringMatching(/^“About the harbor” is not in Buffer yet/),
      line: expect.stringMatching(/“About the harbor”: Friday, Jan 12 at 9:00 AM\. You confirmed it, and it is not in Buffer yet\. Open it to see what you can do\./),
    }]);
    await f.until(due(4) - HOUR);
    expect(f.news()).toHaveLength(1);
    // Its last minutes are not news. That it missed its date is.
    await f.until(due(4) + 2 * HOUR);
    expect(f.news().map(({ subject }) => subject)).toEqual([expect.stringMatching(/not in Buffer/), "“About the harbor” missed its date"]);
  });

  it("does not happen when it got there in time", async () => {
    const f = await setup([4, 5]);
    await f.until(due(3));
    f.buffer.posts.splice(0, 2);
    await f.until(due(3) + 2 * HOUR);
    // One was told, before a place came free.
    expect(f.news()).toHaveLength(1);
    await f.until(due(6));
    expect(f.buffer.created).toHaveLength(2);
    expect(f.news()).toHaveLength(1);
  });

  it("happens two days before when it cannot go at all, on the last day, and for another reason", async () => {
    const f = await setup([5]);
    f.buffer.posts.splice(0, 2);
    const other = f.buffer.byHand("Something about a lighthouse", `${day(5)}T20:00:00Z`);
    await f.until(due(3) - HOUR);
    expect((await f.shown(f.posts[0]))!.need).toBe("held");
    expect(f.news()).toEqual([]);
    await f.until(due(3) + HOUR);
    expect(f.news()).toEqual([{ subject: expect.stringMatching(/is not in Buffer yet/), line: expect.stringMatching(/Buffer already has another post for that day/) }]);
    await f.until(due(4) - HOUR);
    expect(f.news()).toHaveLength(1);
    await f.until(due(4) + HOUR);
    expect(f.news()).toHaveLength(2);
    expect(f.news()[1]).toEqual(f.news()[0]);
    // Now it is one that looks the same, on another day.
    f.buffer.posts = f.buffer.posts.filter(({ id }) => id !== other);
    f.buffer.byHand(`${await f.textOf(f.posts[0])} Really.`, `${day(20)}T20:00:00Z`);
    await f.until(due(5) - HOUR);
    expect(f.news()).toHaveLength(3);
    expect(f.news()[2].line).toMatch(/looks like this one/);
  });

  it.each<[string, () => unknown, { sends?: boolean }, RegExp, number]>([
    ["when automatic sending was switched off", () => vi.stubEnv("BUFFER_TOP_UPS", ""), {}, /Resonate does not send by itself at the moment\./, 2],
    ["when nothing runs any more", () => {}, { sends: false }, /You confirmed it, and it is not in Buffer yet\. Open it/, 1],
  ])("happens %s", async (_, act, options, words, times) => {
    const f = await setup([5]);
    f.buffer.posts.splice(0, 2);
    act();
    await f.until(due(4) + HOUR, options);
    expect(f.buffer.created).toEqual([]);
    expect(f.news()).toEqual(Array(times).fill({ subject: expect.stringMatching(/is not in Buffer yet/), line: expect.stringMatching(words) }));
  });

  it("happens when one that Buffer refused before was confirmed again too late to find a place", async () => {
    const f = await setup([]);
    await f.until(due(2) - 3 * HOUR);
    f.buffer.posts.pop();
    await f.check();
    const postId = await f.add(day(2));
    const { reviewed } = await f.read(postId);
    f.buffer.byHand("Something about a quay", "2035-06-20T17:00:00Z");
    expect(await f.user.action(api.bufferLive.confirmAndSchedule, { postId, reviewed: reviewed! })).toMatchObject({ outcome: "rejected" });
    await f.until(due(2) - HOUR);
    const [failed] = f.news();
    expect(f.news()).toEqual([{ subject: expect.stringMatching(/could not be sent$/), line: expect.any(String) }]);
    // After the last look for news before its time.
    await f.until(due(2) - 40 * 60_000);
    vi.setSystemTime(due(2) - 39 * 60_000);
    await f.check();
    await f.confirm(postId);
    await f.settle();
    await f.until(due(2) + 5 * HOUR);
    expect(f.news()).toEqual([failed, { subject: expect.stringMatching(/missed its date$/), line: expect.stringContaining("9:00 AM") }]);
    expect(await f.shown(postId)).toMatchObject({ status: "missed", need: "new-date" });
    // With a new date it is one that failed before, as it was.
    const row = (await f.overview()).items.find(({ id }) => id === postId) as { version: string };
    await f.user.mutation(api.feed.acceptDates, { brandId: "corvo", timezone: zone, moves: [{ postId, expectedVersion: row.version, scheduledDate: day(9), scheduledTime: "09:00" }] });
    expect(await f.shown(postId)).toMatchObject({ status: "failed" });
  });

  it("stays with what is known already when that confirmation was taken back, or came before the try that failed", async () => {
    const f = await setup([]);
    const [back, before] = [await f.add(day(2)), await f.add(day(3))];
    /** There seems to be a place, and then Buffer says no. */
    const refuse = async (postId: Id<"v2Posts">) => {
      f.buffer.posts.pop();
      await f.check();
      const { reviewed } = await f.read(postId);
      f.buffer.byHand("Something about a quay", "2035-06-20T17:00:00Z");
      expect(await f.user.action(api.bufferLive.confirmAndSchedule, { postId, reviewed: reviewed! })).toMatchObject({ outcome: "rejected" });
      await f.check();
    };
    await refuse(back);
    vi.setSystemTime(Date.now() + 60_000);
    for (const postId of [back, before]) await f.confirm(postId);
    await f.user.mutation(api.sendConfirmations.takeBack, { postId: back });
    vi.setSystemTime(Date.now() + 60_000);
    await refuse(before);
    vi.setSystemTime(due(3) + 2 * HOUR);
    for (const postId of [back, before]) expect(await f.shown(postId)).toMatchObject({ status: "failed" });
  });

  it("does not happen for one that was taken back, or changed", async () => {
    const f = await setup([4, 5]);
    await f.user.mutation(api.sendConfirmations.takeBack, { postId: f.posts[0] });
    await f.user.mutation(api.publishing.reschedule, { postId: f.posts[1], scheduledDate: day(5), scheduledTime: "10:00", expectedSaveVersion: await f.saveVersion(f.posts[1]) });
    await f.until(due(4) - HOUR);
    expect(f.news()).toEqual([]);
  });
});

describe("the number in the menu", () => {
  it("does not count what waits by itself, and counts what cannot go", async () => {
    const f = await setup([5, 6, 7]);
    const count = () => f.user.mutation(api.feedWatch.count, { brandId: "corvo", timezone: zone, onlyIfOld: true });
    await count();
    expect(await menu(f)).toMatchObject({ waiting: 0, old: false });
    f.buffer.posts.splice(0, 2);
    f.buffer.byHand("Something about a lighthouse", `${day(5)}T20:00:00Z`);
    await f.run(NOW + DAY);
    // One place was free, and the second post has it. Nobody opened the page.
    expect(await menu(f)).toMatchObject({ waiting: 0, old: true });
    await count();
    expect(await menu(f)).toEqual({ brandId: "corvo", waiting: 1, old: false });
    expect((await f.overview()).answer).toMatchObject({ action: { code: "held", id: f.posts[0] }, counts: { held: 1, confirmed: 1, waiting: 1 } });
    // The same reason again is no change.
    await f.run(NOW + DAY + HOUR);
    expect(await menu(f)).toMatchObject({ old: false });
    vi.setSystemTime(NOW + DAY + 2 * HOUR);
    await f.user.mutation(api.sendConfirmations.takeBack, { postId: f.posts[2] });
    expect(await menu(f)).toMatchObject({ old: true });
    await count();
    expect(await menu(f)).toMatchObject({ waiting: 2, old: false });
  });
});
