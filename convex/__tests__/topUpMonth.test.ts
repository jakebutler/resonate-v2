import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { day, HOUR, NOW, topUpFixture } from "./helpers/topUp.fixture";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a month in which more is confirmed than Buffer holds", () => {
  it("sends every post once, in the order of their times, without anybody coming back", async () => {
    const f = await topUpFixture();
    await f.check();
    // Three a week, from tomorrow on.
    const dates = [1, 2, 3].flatMap((first) => [0, 7, 14, 21, 28, 35].map((week) => first + week)).sort((a, b) => a - b).slice(0, 16);
    const posts = [];
    for (const n of dates) posts.push(await f.add(day(n)));
    for (const postId of posts) {
      const { ready, reviewed } = await f.read(postId);
      if (ready) expect(await f.user.action(api.bufferLive.confirmAndSchedule, { postId, reviewed: reviewed! })).toMatchObject({ outcome: "scheduled" });
      else expect(await f.confirm(postId)).toMatchObject({ outcome: "waiting" });
    }
    await f.settle();
    expect(f.buffer.created).toHaveLength(10);
    const before = f.buffer.asked.length;
    for (let hour = 1; hour <= 40 * 24; hour++) {
      // The daily look at what is out, at 12:40 UTC.
      if (hour % 24 === 21) await f.t.action(internal.linkedInImport.runDaily, {});
      await f.hour(NOW + hour * HOUR);
    }
    expect(f.buffer.created).toEqual(await Promise.all(posts.map(f.textOf)));
    expect(f.buffer.posts.every(({ status }) => status === "sent")).toBe(true);
    expect((await f.attempts()).map(({ status }) => status)).toEqual(posts.map(() => "success"));
    // Buffer allows 3,000 a month. Most of these ask whether a post went out.
    expect(f.buffer.asked.length - before).toBeLessThan(600);
  }, 300_000);

  it("asks Buffer little while there is room and nothing that waits can go", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const f = await topUpFixture();
    f.fill();
    await f.check();
    // For the end of the month: its article is not live, somebody planned the day by hand, and one is out already.
    const [article, sameDay, out] = [await f.add(day(36)), await f.add(day(37)), await f.add(day(38))];
    await f.live(await f.promote(article));
    for (const postId of [article, sameDay, out]) await f.confirm(postId);
    await f.settle();
    await f.live((await f.t.run((ctx) => ctx.db.get(article)))!.companionLink!.articlePostId as never, { availability: "unverified" });
    f.buffer.posts.splice(0, 5);
    f.buffer.byHand("Something about a lighthouse", `${day(37)}T20:00:00Z`);
    f.buffer.byHand(await f.textOf(out), `${day(0)}T17:00:00Z`, "sent");
    const days = 6;
    let before = f.buffer.asked.length;
    for (let hour = 1; hour <= days * 24; hour++) await f.hour(NOW + hour * HOUR);
    expect(f.buffer.created).toEqual([]);
    expect(await f.attempts()).toEqual([]);
    expect([await f.shown(article), await f.shown(sameDay), await f.shown(out)].map((row) => [row!.status, row!.need]))
      .toEqual([["confirmed", "held"], ["confirmed", "held"], ["confirmed", "answer"]]);
    // Every day is like the last one. Tried once with 28 days, which takes a minute.
    expect(f.buffer.asked.length - before).toBeLessThan(10 * days);

    // The account is not connected either, for two days more.
    f.buffer.account.isDisconnected = true;
    before = f.buffer.asked.length;
    for (let hour = days * 24 + 1; hour <= (days + 2) * 24; hour++) await f.hour(NOW + hour * HOUR);
    expect(f.buffer.created).toEqual([]);
    expect(f.buffer.asked.length - before).toBeLessThan(2 * 20);
  }, 120_000);
});
