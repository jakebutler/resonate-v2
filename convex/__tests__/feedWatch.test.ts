import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { BrandId } from "../campaignAccess";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const zone = "America/Los_Angeles";
const HOUR = 3_600_000;
const la = (day: string, time = "09:00") => Date.parse(`${day}T${time}:00-08:00`);
// The first check after a Tuesday night.
const NOW = la("2026-03-04", "00:25");

type Sent = { key: string; to: string[]; from: string; subject: string; text: string; html: string };
async function setup({ on = true } = {}) {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "owner" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const link = async (brandId: BrandId, channelName = "fixture") => {
    await t.mutation(internal.linkedInHistory.bind, {
      userId: "owner", brandId, organizationId: "org", channelId: brandId, channelName, kind: "page",
    });
    await user.mutation(api.feed.saveCadence, { brandId, cadence: { perWeek: 3, weekdays: [2, 3, 4], time: "09:00", timezone: zone } });
  };
  await link("corvo");
  const sent: Sent[] = [];
  const answer = { next: () => Response.json({ id: "one" }) as Response | Promise<Response> };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(url).toBe("https://api.resend.com/emails");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer key");
    sent.push({ key: new Headers(init.headers).get("Idempotency-Key")!, ...JSON.parse(String(init.body)) });
    return answer.next();
  });
  let count = 0;
  const add = async (title: string, day?: string, { time = "09:00", brandId = "corvo" as BrandId, blog = false } = {}) => {
    const { postId } = await user.mutation(api.publishing.createPostWithIntent, {
      brandId, channelId: blog ? "corvo-blog" : "linkedin", title, content: `Words of number ${++count} about ${title}`,
      ...(day ? { scheduledDate: day, ...(time ? { scheduledTime: time } : {}) } : {}), timezone: zone,
    });
    return postId;
  };
  const run = async (at?: number) => {
    if (at !== undefined) vi.setSystemTime(at);
    await t.action(internal.feedWatch.run, {});
  };
  const due = async (at: number) => {
    vi.setSystemTime(at);
    const { accounts, people } = await t.mutation(internal.feedWatch.start, {});
    for (const userId of people) await t.mutation(internal.feedWatch.finish, { userId, outcome: null });
    return accounts.length;
  };
  const save = (over: Partial<{ on: boolean; address: string; timezone: string }> = {}, who = user) =>
    who.mutation(api.feedWatch.saveSettings, { on: true, address: "me@example.com", timezone: zone, ...over });
  const settle = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  const intentOf = (postId: Id<"v2Posts">) => t.run(async (ctx) =>
    (await ctx.db.query("v2PublishingIntents").withIndex("by_post", (q) => q.eq("postId", postId)).first())!._id);
  const attempt = async (postId: Id<"v2Posts">, status: "pending" | "ambiguous" | "success" | "permanent-failure", createdAt: number, brandId: BrandId = "corvo") => {
    const intentId = await intentOf(postId);
    return t.run((ctx) => ctx.db.insert("v2PublishAttempts", {
      postId, intentId, userId: "owner", providerId: "buffer", status, idempotencyKey: `${postId}-${brandId}-${createdAt}`, retryCount: 0, sanitizedResponse: {},
      createdAt, updatedAt: createdAt, submissionSnapshot: { postId, brandId, channelId: "linkedin", title: "t", content: "c", timezone: zone },
    }));
  };
  /** Buffer took this post. */
  const inBuffer = async (postId: Id<"v2Posts">, dueAt: number) => {
    const intentId = await intentOf(postId);
    const lastAttemptId = await attempt(postId, "success", NOW);
    await t.run((ctx) => ctx.db.insert("v2ProviderStates", {
      postId, intentId, providerId: "buffer", status: "queued", providerPostId: `real-${postId}`, createdAt: NOW, updatedAt: NOW,
      dueAt: new Date(dueAt).toISOString(), lastAttemptId,
    }));
  };
  /** The hourly check hears from Buffer how it went. No new try is made for that. */
  const hear = (postId: Id<"v2Posts">, status: "queued" | "failed" | "published" | "provider-draft", dueAt?: number) => t.run(async (ctx) => {
    const state = (await ctx.db.query("v2ProviderStates").withIndex("by_post", (q) => q.eq("postId", postId)).collect()).find((row) => row.providerPostId)!;
    await ctx.db.patch(state._id, { status, updatedAt: Date.now(), ...(dueAt ? { dueAt: new Date(dueAt).toISOString() } : {}) });
    await ctx.db.patch(postId, { status, updatedAt: Date.now() });
    const tried = (await ctx.db.query("v2PublishAttempts").collect()).find((row) => row.postId === postId)!;
    if (status === "failed") await ctx.db.patch(tried._id, { status: "permanent-failure", updatedAt: Date.now() });
  });
  /** A look reads the rhythm, so with this one it fails. */
  const zoneOf = (timezone: string) => t.run(async (ctx) => {
    const row = (await ctx.db.query("feedCadences").first())!;
    await ctx.db.patch(row._id, { cadence: { ...row.cadence, timezone } });
  });
  const loseAccess = (brandId: BrandId) => t.run(async (ctx) => {
    const row = (await ctx.db.query("v2BrandMemberships").collect()).find((m) => m.userId === "owner" && m.brandId === brandId)!;
    await ctx.db.delete(row._id);
  });
  /** Resonate asked Buffer to take this post. */
  const send = async (postId: Id<"v2Posts">, status: "pending" | "permanent-failure", createdAt: number, brandId: BrandId = "corvo") => {
    const intentId = await intentOf(postId);
    if (status === "pending") await t.run((ctx) => ctx.db.patch(intentId, { activeBufferClaimKey: "claim" }));
    await attempt(postId, status, createdAt, brandId);
  };
  /** A numbered series with this post as its only part. */
  const seriesOf = (postId: Id<"v2Posts">) => t.run(async (ctx) => {
    const seriesId = await ctx.db.insert("postSeries", { userId: "owner", brandId: "corvo", kind: "sequence", title: "Series", revision: 0, createdAt: NOW, updatedAt: NOW });
    const entryId = await ctx.db.insert("seriesEntries", { kind: "sequence", seriesId, key: "one", partId: "one", sequence: 1, companionPostIds: [postId] });
    await ctx.db.insert("seriesPostLinks", { seriesId, entryId, postId });
    return seriesId;
  });
  /** Emails are on, and what is there now is known. */
  const turnOn = async () => {
    await save();
    await settle();
    sent.length = 0;
  };
  if (on) await turnOn();
  return { t, user, link, add, run, due, save, settle, turnOn, sent, answer, inBuffer, hear, zoneOf, loseAccess, send, seriesOf };
}
const refusal = (message: RegExp) => expect.objectContaining({ data: { code: "FEED_REFUSED", message: expect.stringMatching(message) } });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: NOW });
  vi.stubEnv("RESEND_API_KEY", "key");
  vi.stubEnv("FEED_EMAIL_FROM", "Resonate <queue@example.com>");
  vi.stubEnv("APP_URL", "https://app.example.com");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("emails about problems", () => {
  it("tells about a post once, on the day it misses its date, and never about what was there before", async () => {
    const f = await setup({ on: false });
    await f.add("Long gone", "2026-02-10");
    await f.add("Today", "2026-03-04");
    await f.turnOn();
    await f.run();
    await f.run(la("2026-03-04", "08:25"));
    expect(f.sent).toEqual([]);
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent).toEqual([expect.objectContaining({
      to: ["me@example.com"], from: "Resonate <queue@example.com>", subject: "“Today” missed its date",
      text: expect.stringMatching(/fixture[\s\S]*“Today”: Wednesday, Mar 4 at 9:00 AM[\s\S]*https:\/\/app\.example\.com\/queue\?brandId=corvo/),
    })]);
    for (const time of ["10:25", "11:25"]) await f.run(la("2026-03-04", time));
    await f.run(la("2026-03-05", "10:25"));
    expect(f.sent).toHaveLength(1);
  });

  it("puts everything that went wrong at once in one email", async () => {
    const f = await setup();
    const [refused, late] = [await f.add("Refused", "2026-03-20"), await f.add("Late", "2026-03-04", { time: "09:10" })];
    await f.inBuffer(late, la("2026-03-04", "09:10"));
    await f.run();
    // Buffer gets an hour before a post counts as late, and not a moment more.
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent).toEqual([]);
    await f.send(refused, "permanent-failure", la("2026-03-04", "10:20"));
    await f.run(la("2026-03-04", "10:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["2 posts need you"]);
    expect(f.sent[0].text).toMatch(/“Late”[^\n]*could not confirm[\s\S]*“Refused”[^\n]*Sending failed/);
  });

  it("says that a post on an account Resonate cannot send to is the owner's to publish", async () => {
    const f = await setup();
    await f.link("personal", "Me");
    await f.add("By hand", "2026-03-04", { brandId: "personal" });
    await f.run();
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent[0].text).toMatch(/Me[\s\S]*yours to publish/);
    // A later post there is not waiting for anything yet.
    await f.add("Next one", "2026-03-06", { brandId: "personal" });
    await f.run(la("2026-03-05", "10:25"));
    expect(await f.user.query(api.feedWatch.waiting, {})).toEqual([{ brandId: "corvo", waiting: 0, old: false }, { brandId: "personal", waiting: 1, old: false }]);
  });

  it("keeps quiet about what went wrong just before emails were turned on", async () => {
    const f = await setup({ on: false });
    await f.add("Before", "2026-03-04", { time: "09:00" });
    await f.add("After", "2026-03-04", { time: "09:20", brandId: "corvo" });
    await f.run();
    vi.setSystemTime(la("2026-03-04", "09:15"));
    await f.save();
    await f.settle();
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["Emails from your queue are on", "“After” missed its date"]);
  });

  it("sends nothing while emails are off, and does not catch up afterwards", async () => {
    const f = await setup({ on: false });
    await f.add("Today", "2026-03-04");
    await f.run();
    await f.run(la("2026-03-04", "09:25"));
    await f.save();
    await f.settle();
    await f.run(la("2026-03-04", "10:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["Emails from your queue are on"]);
  });

  it("sends nothing after emails were turned off, not even what was already waiting", async () => {
    const f = await setup();
    await f.add("Today", "2026-03-04");
    await f.run();
    f.answer.next = () => Response.json({}, { status: 500 });
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent).toHaveLength(1);
    await f.save({ on: false });
    f.answer.next = () => Response.json({ id: "one" });
    await f.run(la("2026-03-04", "10:25"));
    await f.run(la("2026-03-10"));
    expect(f.sent).toHaveLength(1);
    // Turned on again, that is old news.
    await f.save();
    await f.settle();
    await f.run(la("2026-03-10", "01:25"));
    expect(f.sent.slice(1).map((mail) => mail.subject)).toEqual(["Emails from your queue are on"]);
  });

  it("asks again before every single email whether it may go out, and where to", async () => {
    const f = await setup();
    await f.add("Today", "2026-03-09", { time: "06:10" });
    await f.run();
    await f.run(la("2026-03-08", "20:00"));
    // On this Monday two emails are due. After the first one, they are turned off.
    f.answer.next = async () => { await f.save({ on: false }); return Response.json({ id: "one" }); };
    await f.run(la("2026-03-09", "06:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Today” missed its date"]);
  });

  it("hears about an account that was just linked, but only what goes wrong from then on", async () => {
    const f = await setup();
    await f.add("Old news", "2026-03-03", { brandId: "lower-db" });
    vi.setSystemTime(la("2026-03-04", "08:40"));
    await f.link("lower-db", "The other page");
    await f.add("Fresh news", "2026-03-04", { brandId: "lower-db" });
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Fresh news” missed its date"]);
  });

  it("knows old news from new when the first look failed", async () => {
    const f = await setup({ on: false });
    await f.add("Before", "2026-03-04", { time: "08:00" });
    await f.send(await f.add("Refused before", "2026-03-20"), "permanent-failure", la("2026-03-04", "08:05"));
    const late = await f.add("Late before", "2026-03-04", { time: "07:00" });
    await f.inBuffer(late, la("2026-03-04", "07:00"));
    await f.send(await f.add("Refused after", "2026-03-21"), "permanent-failure", la("2026-03-04", "08:45"));
    await f.add("After", "2026-03-04", { time: "09:00" });
    await f.zoneOf("Nowhere/Else");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.setSystemTime(la("2026-03-04", "08:30"));
    await f.turnOn();
    error.mockRestore();
    await f.zoneOf(zone);
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0].text).toMatch(/“After”/);
    expect(f.sent[0].text).toMatch(/“Refused after”/);
    expect(f.sent[0].text).not.toMatch(/before/);
  });

  it("does not repeat what an earlier look said when a new one fails", async () => {
    const f = await setup();
    const postId = await f.add("Today", "2026-03-04");
    f.answer.next = () => Response.json({}, { status: 500 });
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent).toHaveLength(1);
    f.answer.next = () => Response.json({ id: "one" });
    vi.setSystemTime(la("2026-03-04", "09:35"));
    const { seen } = (await f.user.query(api.feed.detail, { id: postId }))!;
    await f.user.mutation(api.feed.markPosted, { postId, seen, at: la("2026-03-04", "09:01") });
    await f.zoneOf("Nowhere/Else");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await f.run(la("2026-03-04", "09:40"));
    error.mockRestore();
    expect(f.sent).toHaveLength(1);
  });

  it("lets one run write to a person at a time, so nothing is told twice", async () => {
    const f = await setup();
    await f.add("First", "2026-03-04", { time: "09:00" });
    await f.add("Second", "2026-03-04", { time: "09:26" });
    let done!: () => void;
    const answered = new Promise<void>((resolve) => { done = resolve; });
    f.answer.next = async () => { await answered; return Response.json({ id: "one" }); };
    const slow = f.run(la("2026-03-04", "09:25"));
    await vi.waitFor(() => expect(f.sent).toHaveLength(1));
    f.answer.next = () => Response.json({ id: "one" });
    // Someone saves their settings while the first email is still on its way.
    vi.setSystemTime(la("2026-03-04", "09:27"));
    await f.t.action(internal.feedWatch.run, { userId: "owner" });
    expect(f.sent).toHaveLength(1);
    // It comes back in a minute, not at once.
    expect(await f.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect().then((jobs) => jobs.at(-1)!.scheduledTime - Date.now()))).toBe(60_000);
    done();
    await slow;
    await f.settle();
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“First” missed its date", "“Second” missed its date"]);
    expect(await f.t.run((ctx) => ctx.db.query("feedAlerts").first())).not.toHaveProperty("busyUntil");
    // A run that broke off does not keep the others out for good.
    await f.t.mutation(internal.feedWatch.start, {});
    await f.add("Third", "2026-03-04", { time: "10:00" });
    await f.run(la("2026-03-04", "10:25"));
    expect(f.sent).toHaveLength(3);
  });

  it("checks between two emails whether an account is still theirs", async () => {
    const f = await setup({ on: false });
    await f.turnOn();
    await f.add("Today", "2026-03-04");
    vi.setSystemTime(la("2026-03-04", "09:25"));
    f.answer.next = async () => { await f.loseAccess("corvo"); return Response.json({ id: "one" }); };
    await f.save({ address: "new@example.com" });
    await f.settle();
    expect(f.sent.map((mail) => mail.subject)).toEqual(["Emails from your queue are on"]);
  });

  it("has nothing to say to someone whose last account is gone", async () => {
    const f = await setup();
    await f.save({ address: "new@example.com" });
    const hello = () => f.t.query(internal.feedWatch.next, { userId: "owner", kind: "hello", looked: [] });
    expect(await hello()).toMatchObject({ to: "new@example.com" });
    await f.loseAccess("corvo");
    expect(await hello()).toBeNull();
  });

  it("sends nothing more once emails are turned off between two of them", async () => {
    const f = await setup();
    await f.add("Today", "2026-03-04");
    vi.setSystemTime(la("2026-03-04", "09:25"));
    f.answer.next = async () => { await f.save({ on: false }); return Response.json({ id: "one" }); };
    await f.save({ address: "new@example.com" });
    await f.settle();
    expect(f.sent.map((mail) => mail.subject)).toEqual(["Emails from your queue are on"]);
  });

  it("tells nobody about an account that is no longer theirs", async () => {
    const f = await setup();
    await f.link("lower-db", "The other page");
    await f.add("Not theirs", "2026-03-04");
    await f.add("Still theirs", "2026-03-04", { brandId: "lower-db" });
    await f.run();
    f.answer.next = () => Response.json({}, { status: 500 });
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent[0].text).toMatch(/Not theirs[\s\S]*Still theirs/);
    await f.loseAccess("corvo");
    f.answer.next = () => Response.json({ id: "one" });
    await f.run(la("2026-03-04", "10:25"));
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1].text).toMatch(/Still theirs/);
    expect(f.sent[1].text).not.toMatch(/Not theirs/);
    expect(f.sent[1].key).not.toBe(f.sent[0].key);
  });

  it("drops a warning that was solved before it could be sent", async () => {
    const f = await setup();
    const postId = await f.add("Today", "2026-03-04");
    await f.run();
    f.answer.next = () => Response.json({}, { status: 500 });
    await f.run(la("2026-03-04", "09:25"));
    f.answer.next = () => Response.json({ id: "one" });
    const { version } = (await f.user.query(api.feed.detail, { id: postId }))!;
    await f.user.mutation(api.feed.acceptDates, { brandId: "corvo", timezone: zone, moves: [{ postId, expectedVersion: version!, scheduledDate: "2026-03-20", scheduledTime: "09:00" }] });
    await f.run(la("2026-03-04", "10:25"));
    expect(f.sent).toHaveLength(1);
    // The email itself was still never sent, and the page keeps saying that.
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ problem: "unavailable" });
  });

  it("does not tell about something it could not look at again", async () => {
    const f = await setup();
    await f.add("Today", "2026-03-04");
    await f.run();
    f.answer.next = () => Response.json({}, { status: 500 });
    await f.run(la("2026-03-04", "09:25"));
    await f.zoneOf("Nowhere/Else");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await f.run(la("2026-03-04", "10:25"));
    expect(f.sent).toHaveLength(1);
    error.mockRestore();
    await f.zoneOf(zone);
    await f.run(la("2026-03-04", "11:25"));
    expect(f.sent).toHaveLength(2);
  });

  it("tells again when another try fails, though the date is the same", async () => {
    const f = await setup();
    const postId = await f.add("Stubborn", "2026-03-20");
    await f.run();
    for (const time of ["09:10", "10:10", "10:20"]) {
      await f.send(postId, "permanent-failure", la("2026-03-04", time));
      if (time !== "10:10") await f.run(la("2026-03-04", `${time.slice(0, 2)}:25`));
    }
    await f.run(la("2026-03-04", "11:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(Array(2).fill("“Stubborn” could not be sent"));
  });

  it("tells again when Buffer gives up on a post that was only late before", async () => {
    const f = await setup();
    const postId = await f.add("Slow", "2026-03-20");
    await f.inBuffer(postId, la("2026-03-04", "01:00"));
    await f.run(la("2026-03-04", "02:25"));
    await f.run(la("2026-03-04", "03:25"));
    expect(f.sent.map((mail) => mail.text)).toEqual([expect.stringContaining("We could not confirm this went out.")]);
    await f.hear(postId, "failed");
    await f.run(la("2026-03-04", "04:25"));
    await f.run(la("2026-03-04", "05:25"));
    expect(f.sent.slice(1).map((mail) => mail.text)).toEqual([expect.stringContaining("Buffer could not send it.")]);
  });

  it.each([
    ["the answer to that try is not certain", "ambiguous" as const, false],
    ["a newer try still waits for its answer", "pending" as const, true],
    ["a newer try got another answer", "success" as const, true],
  ])("does not say that Buffer could not send it when %s", async (_, status, again) => {
    const f = await setup();
    const postId = await f.add("Unsure", "2026-03-20");
    await f.inBuffer(postId, la("2026-03-20"));
    await f.run(la("2026-03-04", "01:25"));
    vi.setSystemTime(la("2026-03-04", "02:10"));
    await f.hear(postId, "failed");
    await f.t.run(async (ctx) => {
      const tried = (await ctx.db.query("v2PublishAttempts").first())!;
      const { _id, _creationTime, ...rest } = tried;
      if (again) await ctx.db.insert("v2PublishAttempts", { ...rest, idempotencyKey: "again", status, createdAt: Date.now(), updatedAt: Date.now() });
      else await ctx.db.patch(tried._id, { status });
    });
    await f.run(la("2026-03-04", "02:25"));
    expect(f.sent.map((mail) => mail.text)).toEqual([expect.stringContaining("We could not confirm this went out.")]);
  });

  it("finds an old post that went wrong among hundreds of newer ones", async () => {
    const f = await setup();
    await f.add("Written long ago", "2026-03-04");
    await f.t.run(async (ctx) => {
      const { _id, _creationTime, scheduledDate, scheduledTime, ...post } = (await ctx.db.query("v2Posts").collect()).find((row) => row.title === "Written long ago")!;
      for (let index = 0; index < 320; index++) await ctx.db.insert("v2Posts", { ...post, title: `Idea ${index}` });
    });
    await f.run();
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Written long ago” missed its date"]);
  }, 20_000);

  it("reads the posts nearest to today first when there are too many", async () => {
    const f = await setup();
    await f.add("Written long ago", "2026-03-04");
    await f.t.run(async (ctx) => {
      const { _id, _creationTime, ...post } = (await ctx.db.query("v2Posts").collect()).find((row) => row.title === "Written long ago")!;
      for (let index = 0; index < 320; index++) await ctx.db.insert("v2Posts", { ...post, title: `Far ${index}`, scheduledDate: index % 2 ? "2026-09-01" : "2025-09-01" });
    });
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Written long ago” missed its date"]);
  }, 20_000);

  it("still tells about a problem that the page counted first", async () => {
    const f = await setup();
    await f.add("Today", "2026-03-04");
    await f.run();
    vi.setSystemTime(la("2026-03-04", "09:05"));
    await f.user.mutation(api.feedWatch.count, { brandId: "corvo", timezone: zone });
    expect(await f.user.query(api.feedWatch.waiting, {})).toEqual([{ brandId: "corvo", waiting: 1, old: false }]);
    expect(f.sent).toEqual([]);
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent).toHaveLength(1);
  });

  it("does not tell again about a post that comes back from the archive, nor about a date that passed long ago", async () => {
    const f = await setup({ on: false });
    const old = await f.add("Before", "2026-02-10");
    // It was away when emails were turned on, so no look ever saw it.
    const away = await f.add("Away", "2026-02-11");
    await f.user.mutation(api.postArchive.archive, { postId: away });
    await f.turnOn();
    const today = await f.add("Today", "2026-03-04");
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Today” missed its date"]);
    const ids = [old, today];
    for (const postId of ids) await f.user.mutation(api.postArchive.archive, { postId });
    // A whole series can be put away too.
    const part = await f.add("Part", "2026-03-04", { time: "10:00" });
    await f.run(la("2026-03-04", "10:25"));
    expect(f.sent).toHaveLength(2);
    const seriesId = await f.seriesOf(part);
    const putAway = (archivedAt?: number) => f.t.run((ctx) => ctx.db.patch(seriesId, { archivedAt, updatedAt: Date.now() }));
    await putAway(NOW);
    await f.run(la("2026-03-05", "10:25"));
    await f.run(la("2026-03-06", "10:25"));
    for (const postId of [...ids, away]) await f.user.mutation(api.postArchive.restore, { postId });
    await putAway();
    await f.run(la("2026-03-07", "10:25"));
    expect((await f.t.run((ctx) => ctx.db.query("feedLooks").first()))!).toMatchObject({ problems: Array(4).fill({ told: true }), putAway: [] });
    expect(f.sent).toHaveLength(2);
  });

  it("does not tell about a post that failed before emails were on, when it comes back from the archive", async () => {
    const f = await setup({ on: false });
    const postId = await f.add("Refused", "2026-03-20");
    await f.send(postId, "permanent-failure", NOW);
    vi.setSystemTime(NOW + HOUR);
    await f.user.mutation(api.postArchive.archive, { postId });
    vi.setSystemTime(NOW + 2 * HOUR);
    await f.turnOn();
    await f.run(NOW + 26 * HOUR);
    await f.user.mutation(api.postArchive.restore, { postId });
    await f.run(NOW + 50 * HOUR);
    expect((await f.t.run((ctx) => ctx.db.query("feedLooks").first()))!.problems).toEqual([expect.objectContaining({ status: "failed", told: true })]);
    expect(f.sent).toEqual([]);
  });

  it("shows a post as missed without an email, when its date passed while it was archived", async () => {
    const f = await setup();
    const alone = await f.add("Alone", "2026-03-05");
    const part = await f.add("Part", "2026-03-05", { time: "10:00" });
    const later = await f.add("Later", "2026-03-07");
    const seriesId = await f.seriesOf(part);
    for (const postId of [alone, later]) await f.user.mutation(api.postArchive.archive, { postId });
    await f.t.run((ctx) => ctx.db.patch(part, { status: "draft" }));
    await f.user.mutation(api.series.archive, { seriesId });
    // No look falls between the date and the way back.
    vi.setSystemTime(la("2026-03-06", "10:26"));
    for (const postId of [alone, later]) await f.user.mutation(api.postArchive.restore, { postId });
    await f.user.mutation(api.series.restore, { seriesId });
    await f.run(la("2026-03-06", "11:25"));
    const missed = async () => (await f.user.query(api.feed.overview, { brandId: "corvo" })).items.flatMap(({ title, status }) => (status === "missed" ? [title] : []));
    expect(await missed()).toEqual(["Alone", "Part"]);
    expect(f.sent).toEqual([]);
    // A date that passes after it came back is news like any other.
    await f.run(la("2026-03-07", "09:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Later” missed its date"]);
  });

  it("does not tell about a day without a time that was over before the post came back", async () => {
    const f = await setup();
    const [over, open] = [await f.add("Over", "2026-03-04", { time: "" }), await f.add("Still open", "2026-03-05", { time: "" })];
    vi.setSystemTime(la("2026-03-04", "20:00"));
    for (const postId of [over, open]) await f.user.mutation(api.postArchive.archive, { postId });
    vi.setSystemTime(la("2026-03-05", "00:05"));
    for (const postId of [over, open]) await f.user.mutation(api.postArchive.restore, { postId });
    await f.run(la("2026-03-05", "00:25"));
    expect(f.sent).toEqual([]);
    await f.run(la("2026-03-06", "00:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Still open” missed its date"]);
  });

  it("tells about the end of a day, also when its noon was the time that passed in the archive", async () => {
    for (const away of [true, false]) {
      const f = await setup();
      const postId = await f.add("Noon", "2026-03-05", { time: "12:00" });
      vi.setSystemTime(la("2026-03-05", "11:55"));
      if (away) await f.user.mutation(api.postArchive.archive, { postId });
      vi.setSystemTime(la("2026-03-05", "12:05"));
      if (away) await f.user.mutation(api.postArchive.restore, { postId });
      await f.run(la("2026-03-05", "12:25"));
      expect(f.sent.map((mail) => mail.subject)).toEqual(away ? [] : ["“Noon” missed its date"]);
      const { saveVersion } = await f.user.query(api.publishing.getPostById, { postId });
      await f.user.mutation(api.publishing.reschedule, { postId, scheduledDate: "2026-03-05", expectedSaveVersion: saveVersion });
      await f.run(la("2026-03-06", "00:25"));
      expect((await f.user.query(api.feed.overview, { brandId: "corvo" })).items).toMatchObject([{ id: postId, status: "missed", noTime: true }]);
      expect(f.sent.map((mail) => mail.subject)).toEqual(["“Noon” missed its date"]);
      vi.setSystemTime(NOW);
    }
  });

  it("tells about a date in the past that the owner sets by hand, also when it passed in the archive before", async () => {
    for (const away of [true, false]) {
      const f = await setup();
      const postId = await f.add("Back again", "2026-03-05");
      vi.setSystemTime(la("2026-03-05", "08:55"));
      if (away) await f.user.mutation(api.postArchive.archive, { postId });
      vi.setSystemTime(la("2026-03-05", "09:05"));
      if (away) await f.user.mutation(api.postArchive.restore, { postId });
      for (const [scheduledDate, sent] of [["2026-03-07", 0], ["2026-03-05", 1]] as const) {
        const { saveVersion } = await f.user.query(api.publishing.getPostById, { postId });
        await f.user.mutation(api.publishing.reschedule, { postId, scheduledDate, scheduledTime: "09:00", expectedSaveVersion: saveVersion });
        // Without a deadline in between, the daily look finds it.
        await f.run(la(sent ? "2026-03-06" : "2026-03-05", "09:25"));
        expect(f.sent.map((mail) => mail.subject)).toEqual(Array(sent).fill("“Back again” missed its date"));
      }
      vi.setSystemTime(NOW);
    }
  });

  it("knows about every time it was away, also when no look came in between", async () => {
    const f = await setup();
    const alone = await f.add("Alone", "2026-03-05");
    const [first, second] = [await f.add("First part", "2026-03-05"), await f.add("Second part", "2026-03-05", { time: "09:12" })];
    const seriesId = await f.seriesOf(first);
    await f.t.run(async (ctx) => {
      const { entryId } = (await ctx.db.query("seriesPostLinks").withIndex("by_post", (q) => q.eq("postId", first)).first())!;
      await ctx.db.insert("seriesPostLinks", { seriesId, entryId, postId: second });
      for (const postId of [first, second]) await ctx.db.patch(postId, { status: "draft" });
    });
    // Away from 08:55 to 09:05, over the first two dates, and again from 09:10 to 09:15.
    for (const [time, change] of [["08:55", "archive"], ["09:05", "restore"], ["09:10", "archive"], ["09:15", "restore"]] as const) {
      vi.setSystemTime(la("2026-03-05", time));
      await f.user.mutation(api.postArchive[change], { postId: alone });
      await f.user.mutation(api.series[change], { seriesId });
    }
    await f.run(la("2026-03-05", "09:25"));
    expect((await f.t.run((ctx) => ctx.db.query("feedLooks").first()))!.problems).toEqual(Array(3).fill(expect.objectContaining({ status: "missed", told: true })));
    expect(f.sent).toEqual([]);
  });

  it("still knows that a post was away with its series after it left that series", async () => {
    const f = await setup();
    const part = await f.add("Part", "2026-03-05");
    await f.add("Alone", "2026-03-05", { time: "09:12" });
    const seriesId = await f.seriesOf(part);
    await f.t.run((ctx) => ctx.db.patch(part, { status: "draft" }));
    const at = (time: string) => vi.setSystemTime(la("2026-03-05", time));
    at("08:55");
    await f.user.mutation(api.series.archive, { seriesId });
    at("09:05");
    await f.user.mutation(api.series.restore, { seriesId });
    const { entryId } = (await f.t.run((ctx) => ctx.db.query("seriesPostLinks").first()))!;
    await f.user.mutation(api.series.detach, { seriesId, entryId });
    expect(await f.t.run((ctx) => ctx.db.query("seriesPostLinks").collect())).toEqual([]);
    await f.run(la("2026-03-05", "09:25"));
    expect((await f.t.run((ctx) => ctx.db.query("feedLooks").first()))!.problems.map(({ title, told }) => [title, told])).toEqual([["Part", true], ["Alone", true]]);
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Alone” missed its date"]);
  });

  it("tells about a date that passed while only one series of the post was away, because it stayed on the page", async () => {
    // Before the check: nothing more, the series comes back, and then the post also leaves it.
    for (const steps of [0, 1, 2]) {
      const f = await setup();
      const shared = await f.add("Shared", "2026-03-05");
      await f.t.run((ctx) => ctx.db.patch(shared, { status: "draft" }));
      const [seriesId] = [await f.seriesOf(shared), await f.seriesOf(shared)];
      vi.setSystemTime(la("2026-03-05", "08:55"));
      await f.user.mutation(api.series.archive, { seriesId });
      vi.setSystemTime(la("2026-03-05", "09:05"));
      if (steps > 0) await f.user.mutation(api.series.restore, { seriesId });
      if (steps > 1) {
        const { entryId } = (await f.t.run((ctx) => ctx.db.query("seriesPostLinks").withIndex("by_series", (q) => q.eq("seriesId", seriesId)).first()))!;
        await f.user.mutation(api.series.detach, { seriesId, entryId });
      }
      expect((await f.user.query(api.feed.overview, { brandId: "corvo" })).items).toMatchObject([{ id: shared, status: "missed" }]);
      await f.run(la("2026-03-05", "09:25"));
      expect(f.sent.map((mail) => mail.subject)).toEqual(["“Shared” missed its date"]);
      vi.setSystemTime(NOW);
    }
  });

  it("remembers where a post was on its date, also when it leaves its series before the others come back", async () => {
    // It leaves the series that kept it on the page, or the one that came back first.
    for (const seen of [true, false]) {
      const f = await setup();
      const shared = await f.add("Shared", "2026-03-05");
      await f.t.run((ctx) => ctx.db.patch(shared, { status: "draft" }));
      const [away, other] = [await f.seriesOf(shared), await f.seriesOf(shared)];
      vi.setSystemTime(la("2026-03-05", "08:55"));
      await f.user.mutation(api.series.archive, { seriesId: away });
      if (!seen) await f.user.mutation(api.series.archive, { seriesId: other });
      vi.setSystemTime(la("2026-03-05", "09:05"));
      if (!seen) await f.user.mutation(api.series.restore, { seriesId: other });
      const { entryId } = (await f.t.run((ctx) => ctx.db.query("seriesPostLinks").withIndex("by_series", (q) => q.eq("seriesId", other)).first()))!;
      await f.user.mutation(api.series.detach, { seriesId: other, entryId });
      await f.user.mutation(api.series.restore, { seriesId: away });
      await f.run(la("2026-03-05", "09:25"));
      expect((await f.user.query(api.feed.overview, { brandId: "corvo" })).items).toMatchObject([{ id: shared, status: "missed" }]);
      expect(f.sent.map((mail) => mail.subject)).toEqual(seen ? ["“Shared” missed its date"] : []);
      vi.setSystemTime(NOW);
    }
  });

  it("tells about a date that passed before the post was put into a series that was away then, also after it left", async () => {
    for (const leaves of [false, true]) {
      const f = await setup();
      const late = await f.add("Late", "2026-03-05");
      const seriesId = await f.user.mutation(api.series.create, { brandId: "corvo", title: "Articles", kind: "article" }) as Id<"postSeries">;
      vi.setSystemTime(la("2026-03-05", "08:55"));
      await f.user.mutation(api.series.archive, { seriesId });
      vi.setSystemTime(la("2026-03-05", "09:05"));
      await f.user.mutation(api.series.restore, { seriesId });
      vi.setSystemTime(la("2026-03-05", "09:10"));
      const articlePostId = await f.add("Article", undefined, { blog: true });
      const entryId = await f.user.mutation(api.series.attach, { seriesId, key: "one", articlePostId, companionPostIds: [late] });
      if (leaves) await f.user.mutation(api.series.detach, { seriesId, entryId, postId: late });
      await f.run(la("2026-03-05", "09:25"));
      expect(f.sent.map((mail) => mail.subject)).toEqual(["“Late” missed its date"]);
      vi.setSystemTime(NOW);
    }
  });

  it("still tells about a date that passed before the post was put away, or after it came back", async () => {
    const f = await setup();
    const before = await f.add("Before", "2026-03-05");
    const after = await f.add("After", "2026-03-05", { time: "09:20" });
    // Both are put away for a few minutes, and no look falls in between.
    vi.setSystemTime(la("2026-03-05", "09:05"));
    for (const postId of [before, after]) await f.user.mutation(api.postArchive.archive, { postId });
    vi.setSystemTime(la("2026-03-05", "09:10"));
    for (const postId of [before, after]) await f.user.mutation(api.postArchive.restore, { postId });
    await f.run(la("2026-03-05", "09:25"));
    expect((await f.t.run((ctx) => ctx.db.query("feedLooks").first()))!.problems.map(({ status }) => status)).toEqual(["missed", "missed"]);
    expect(f.sent.map((mail) => mail.subject)).toEqual([expect.stringContaining("2 posts")]);
  });

  it("remembers what it told about a post that was put away while the email was on its way", async () => {
    const f = await setup();
    const postId = await f.add("Today", "2026-03-04");
    await f.link("personal", "Me");
    f.answer.next = async () => {
      vi.setSystemTime(la("2026-03-04", "09:26"));
      await f.user.mutation(api.postArchive.archive, { postId });
      await f.user.mutation(api.feedWatch.count, { brandId: "corvo", timezone: zone });
      return Response.json({ id: "one" });
    };
    await f.run(la("2026-03-04", "09:25"));
    await f.run(la("2026-03-05", "10:25"));
    // Only the account it belongs to keeps it.
    expect((await f.t.run((ctx) => ctx.db.query("feedLooks").collect())).map(({ putAway }) => putAway?.length)).toEqual([1, 0]);
    f.answer.next = () => Response.json({ id: "one" });
    await f.user.mutation(api.postArchive.restore, { postId });
    await f.run(la("2026-03-06", "10:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Today” missed its date"]);
  });

  it("tells again when a post is late once more, after it got another time in Buffer", async () => {
    const f = await setup();
    const postId = await f.add("Late twice", "2026-03-04");
    await f.inBuffer(postId, la("2026-03-04"));
    await f.run(la("2026-03-04", "10:25"));
    await f.hear(postId, "queued", la("2026-03-05"));
    await f.run(la("2026-03-04", "11:25"));
    expect(f.sent).toHaveLength(1);
    await f.run(la("2026-03-05", "10:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Late twice” needs a check", "“Late twice” needs a check"]);
  });
});

describe("when to look", () => {
  it("leaves an account alone while nothing can have changed", async () => {
    const f = await setup();
    await f.add("Later", "2026-03-04");
    await f.add("No time", "2026-03-06", { time: "" });
    await f.add("Article", "2026-03-04", { time: "03:00", blog: true });
    await f.add("Elsewhere", "2026-03-04", { time: "04:00", brandId: "lower-db" });
    for (const time of ["00:25", "01:25", "05:25", "08:25"]) expect(await f.due(la("2026-03-04", time))).toBe(0);
    expect(await f.due(la("2026-03-04", "09:25"))).toBe(1);
    await f.run();
    for (const time of ["10:25", "20:25"]) expect(await f.due(la("2026-03-04", time))).toBe(0);
    expect(await f.due(la("2026-03-05", "10:25"))).toBe(1);
    await f.run(la("2026-03-06", "22:25"));
    expect(await f.due(la("2026-03-06", "23:25"))).toBe(0);
    expect(await f.due(la("2026-03-07", "00:25"))).toBe(1);
  });

  it("looks after a send, and again when its answer is overdue", async () => {
    const f = await setup();
    const postId = await f.add("Sent", "2026-04-01");
    await f.run();
    await f.send(await f.add("Elsewhere", undefined, { brandId: "lower-db" }), "pending", NOW + HOUR - 60_000, "lower-db");
    expect(await f.due(NOW + HOUR)).toBe(0);
    await f.send(postId, "pending", NOW + HOUR - 60_000);
    expect(await f.due(NOW + HOUR)).toBe(1);
    await f.run();
    expect(f.sent).toEqual([]);
    await f.run(NOW + 2 * HOUR);
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Sent” needs a check"]);
    expect(await f.due(NOW + 3 * HOUR)).toBe(0);
  });
});

describe("news from Buffer", () => {
  it("looks as soon as a planned post fails, and when a post that was moved there is late", async () => {
    const f = await setup();
    const [fails, moved] = [await f.add("Fails", "2026-03-20"), await f.add("Moved in Buffer", "2026-03-25")];
    await f.inBuffer(fails, la("2026-03-20"));
    await f.inBuffer(moved, la("2026-03-05", "13:00"));
    await f.run(NOW + 2 * HOUR);
    expect(await f.due(la("2026-03-04", "09:25"))).toBe(0);
    vi.setSystemTime(la("2026-03-04", "10:15"));
    await f.hear(fails, "failed");
    await f.run(la("2026-03-04", "10:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual([expect.stringContaining("“Fails”")]);
    expect(await f.due(la("2026-03-04", "11:25"))).toBe(0);
    await f.run(la("2026-03-05", "10:20"));
    await f.run(la("2026-03-05", "13:25"));
    expect(f.sent).toHaveLength(1);
    await f.run(la("2026-03-05", "14:25"));
    expect(f.sent.slice(1).map((mail) => mail.subject)).toEqual(["“Moved in Buffer” needs a check"]);
  });

  it("looks as soon as Buffer says something else about a post, also when it went out after all", async () => {
    const f = await setup();
    const [held, moved] = [await f.add("Held", "2026-03-20"), await f.add("Moved up", "2026-03-25")];
    await f.inBuffer(held, la("2026-03-20"));
    await f.inBuffer(moved, la("2026-03-25"));
    await f.run(la("2026-03-05", "00:25"));
    // The hourly check hears the same as before.
    vi.setSystemTime(la("2026-03-05", "01:15"));
    await f.hear(held, "queued");
    expect(await f.due(la("2026-03-05", "01:25"))).toBe(0);
    await f.hear(held, "provider-draft");
    await f.run(la("2026-03-05", "02:25"));
    expect(f.sent.map((mail) => mail.subject)).toEqual(["“Held” needs a check"]);
    await f.hear(moved, "queued", la("2026-03-05", "01:00"));
    await f.run(la("2026-03-05", "03:25"));
    expect(f.sent.slice(1).map((mail) => mail.subject)).toEqual(["“Moved up” needs a check"]);
    expect(await f.user.query(api.feedWatch.waiting, {})).toMatchObject([{ brandId: "corvo", waiting: 2 }]);
    await f.hear(moved, "published");
    await f.run(la("2026-03-05", "04:25"));
    expect(await f.user.query(api.feedWatch.waiting, {})).toMatchObject([{ brandId: "corvo", waiting: 1 }]);
    expect(f.sent).toHaveLength(2);
  });
});

describe("the weekly email", () => {
  const monday = (time: string) => la("2026-03-09", time) - HOUR; // The clocks changed the day before.
  it("goes out once every Monday at seven where the person lives, with all accounts in it", async () => {
    const f = await setup();
    await f.link("personal", "Me");
    await f.add("Coming", "2026-03-11");
    await f.t.run((ctx) => ctx.db.insert("linkedInPosts", {
      userId: "owner", brandId: "corvo", organizationId: "org", channelId: "corvo", providerPostId: "p", origin: "linkedin",
      text: "What went out", sentAt: la("2026-03-05"), links: [], linksPending: false, metrics: { impressions: 1200 },
    }));
    for (const time of ["05:25", "06:25"]) await f.run(monday(time));
    expect(f.sent).toEqual([]);
    for (const time of ["07:25", "08:25", "20:25"]) await f.run(monday(time));
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0].subject).toMatch(/^Your week: /);
    expect(f.sent[0].text).toMatch(
      /fixture[\s\S]*Last week\n- “What went out”, Thu, Mar 5, 1,200 views[\s\S]*This week\n- Wednesday, Mar 11, 9:00 AM: “Coming”[\s\S]*Open days\n- Tuesday, Mar 10[\s\S]*\nMe\n/);
    await f.run(monday("07:25") + 7 * 24 * HOUR);
    expect(f.sent.filter((mail) => mail.subject.startsWith("Your week"))).toHaveLength(2);
  });

  it("tells about the week that begins, also where that Monday is not there yet", async () => {
    const f = await setup({ on: false });
    await f.add("On Wednesday", "2026-03-11");
    await f.save({ timezone: "Asia/Tokyo" });
    await f.settle();
    f.sent.length = 0;
    // Monday, 7:25 AM in Tokyo is Sunday afternoon in Los Angeles.
    await f.run(Date.parse("2026-03-09T07:25:00+09:00"));
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0].text).toMatch(/This week\n- Wednesday, Mar 11, 9:00 AM: “On Wednesday”/);
  });

  it("writes a late Monday email from what is true by then", async () => {
    const f = await setup();
    const postId = await f.add("Early post", "2026-03-09", { time: "06:30" });
    await f.run(monday("06:35"));
    f.answer.next = () => Response.json({}, { status: 500 });
    await f.run(monday("07:25"));
    expect(f.sent.at(-1)!.text).toMatch(/“Early post”\. Missed/);
    vi.setSystemTime(monday("08:15"));
    const { seen } = (await f.user.query(api.feed.detail, { id: postId }))!;
    await f.user.mutation(api.feed.markPosted, { postId, seen, at: monday("06:31") });
    f.answer.next = () => Response.json({ id: "one" });
    await f.run(monday("08:25"));
    expect(f.sent.at(-1)!.subject).toMatch(/^Your week/);
    expect(f.sent.at(-1)!.text).toMatch(/“Early post”\. Live/);
    expect(await f.due(monday("09:25"))).toBe(0);
  });

  it("looks no more often on a Monday when emails are off", async () => {
    const f = await setup();
    await f.save({ on: false });
    await f.run(monday("07:25"));
    expect(await f.due(monday("08:25"))).toBe(0);
  });

  it("marks a Monday with nothing to tell as done", async () => {
    const f = await setup();
    await f.user.mutation(api.feed.saveCadence, { brandId: "corvo", cadence: { perWeek: 0, weekdays: [], time: "09:00", timezone: zone } });
    await f.run(monday("07:25"));
    expect(f.sent).toEqual([]);
    expect(await f.due(monday("08:25"))).toBe(0);
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ problem: null, sentAt: NOW });
  });

  it("says so when one account cannot be read, and still tells about the other", async () => {
    const f = await setup();
    await f.link("personal", "Me");
    await f.add("Coming", "2026-03-11");
    await f.t.run(async (ctx) => {
      const row = (await ctx.db.query("feedCadences").collect()).find((cadence) => cadence.brandId === "personal")!;
      await ctx.db.patch(row._id, { cadence: { ...row.cadence, timezone: "Nowhere/Else" } });
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await f.run(monday("07:25"));
    expect(error).toHaveBeenCalled();
    error.mockRestore();
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0].text).toMatch(/“Coming”[\s\S]*Me\nResonate could not read this account’s queue/);
  });
});

describe("the number in the menu", () => {
  const read = async (f: Awaited<ReturnType<typeof setup>>) => (await f.user.query(api.feedWatch.waiting, {}))[0];
  /** What the menu asks for once it hears that its number is old. */
  const count = (f: Awaited<ReturnType<typeof setup>>) => f.user.mutation(api.feedWatch.count, { brandId: "corvo", timezone: zone, onlyIfOld: true });
  const onPage = async (f: Awaited<ReturnType<typeof setup>>, timezone = zone) =>
    (await f.user.query(api.feed.overview, { brandId: "corvo", timezone })).answer.counts.waiting;

  it("says that it is old after any change, until it is counted again", async () => {
    const f = await setup({ on: false });
    // Nobody ever counted.
    expect(await read(f)).toEqual({ brandId: "corvo", waiting: 0, old: true });
    await count(f);
    expect(await read(f)).toEqual({ brandId: "corvo", waiting: 0, old: false });
    // Another account, and articles, are not in this number.
    vi.setSystemTime(NOW + HOUR);
    await f.add("Elsewhere", "2026-03-06", { brandId: "personal" });
    await f.add("Article", "2026-03-06", { blog: true });
    expect(await read(f)).toMatchObject({ old: false });
    await f.add("Far away", "2026-05-06");
    await count(f);
    vi.setSystemTime(NOW + 2 * HOUR);
    const postId = await f.add("Soon", "2026-03-06");
    expect(await read(f)).toEqual({ brandId: "corvo", waiting: 0, old: true });
    await count(f);
    expect(await read(f)).toEqual({ brandId: "corvo", waiting: 1, old: false });
    vi.setSystemTime(NOW + 3 * HOUR);
    await f.user.mutation(api.postArchive.archive, { postId });
    expect(await read(f)).toEqual({ brandId: "corvo", waiting: 1, old: true });
    await count(f);
    expect(await read(f)).toEqual({ brandId: "corvo", waiting: 0, old: false });
  });

  it("is old after a post is gone, or its series is put away", async () => {
    const f = await setup({ on: false });
    const [gone, kept] = [await f.add("Gone", "2026-03-06"), await f.add("In a series", "2026-03-10")];
    vi.setSystemTime(NOW + HOUR);
    await f.add("The last change", "2026-03-12");
    const seriesId = await f.seriesOf(kept);
    await count(f);
    expect(await read(f)).toEqual({ brandId: "corvo", waiting: 3, old: false });
    await f.user.mutation(api.publishing.deletePost, { postId: gone });
    expect(await read(f)).toMatchObject({ old: true });
    await count(f);
    expect(await read(f)).toEqual({ brandId: "corvo", waiting: 2, old: false });
    vi.setSystemTime(NOW + 2 * HOUR);
    // What archiving a series does. A dated part keeps a real one from being archived.
    await f.t.run((ctx) => ctx.db.patch(seriesId, { archivedAt: Date.now(), updatedAt: Date.now() }));
    expect(await read(f)).toMatchObject({ old: true });
    await count(f);
    expect(await read(f)).toEqual({ brandId: "corvo", waiting: 1, old: false });
  });

  it("reads the posts again only when that can give another number, or when the page asks for it", async () => {
    const f = await setup({ on: false });
    await f.add("Today", "2026-03-04");
    await count(f);
    const at = () => f.t.run(async (ctx) => (await ctx.db.query("feedLooks").first())!.at);
    // Time passes too. The page notices that a post missed its date, and nothing about the post changed.
    vi.setSystemTime(NOW + 12 * HOUR);
    await count(f);
    expect(await at()).toBe(NOW);
    await f.user.mutation(api.feedWatch.count, { brandId: "corvo", timezone: zone });
    expect(await at()).toBe(NOW + 12 * HOUR);
  });

  it("is what the page says within the hour, whatever only time changes", async () => {
    const f = await setup({ on: false });
    const start = la("2026-03-04", "23:30");
    vi.setSystemTime(start);
    await f.add("Two weeks away", "2026-03-18");
    await f.add("No time", "2026-03-19", { time: "" });
    await f.add("Missed a week ago", "2026-02-26", { time: "03:10" });
    const buffer = await f.add("Late", "2026-03-05", { time: "05:00" });
    await f.inBuffer(buffer, la("2026-03-05", "05:00"));
    await count(f);
    const seen = new Set<number>();
    let looks = 0;
    for (let hour = 1; hour <= 48; hour++) {
      const before = (await f.t.run((ctx) => ctx.db.query("feedLooks").first()))!.at;
      await f.run(start + hour * HOUR);
      const now = await read(f);
      expect(now).toEqual({ brandId: "corvo", waiting: await onPage(f), old: false });
      seen.add(now.waiting);
      if ((await f.t.run((ctx) => ctx.db.query("feedLooks").first()))!.at !== before) looks++;
    }
    expect([...seen]).toEqual([2, 1, 3]);
    // One for each of these four, and one a day.
    expect(looks).toBeLessThanOrEqual(7);
  });

  it("counts the days where the page does, also without a saved rhythm", async () => {
    const f = await setup({ on: false });
    await f.t.run(async (ctx) => ctx.db.delete((await ctx.db.query("feedCadences").first())!._id));
    vi.setSystemTime(la("2026-03-04", "18:00"));
    // In London it is the next day already.
    await f.add("Two weeks away", "2026-03-18");
    // The hourly look cannot know where the browser is, so it does not call its own number right.
    await f.run();
    expect(await read(f)).toMatchObject({ waiting: 1, old: true });
    for (const [timezone, waiting] of [[zone, 0], ["Europe/London", 1]] as const) {
      await f.user.mutation(api.feedWatch.count, { brandId: "corvo", timezone });
      expect([await onPage(f, timezone), (await read(f)).waiting]).toEqual([waiting, waiting]);
    }
    // From now on the hourly look remembers.
    await f.run(la("2026-03-05", "18:00"));
    expect(await read(f)).toMatchObject({ waiting: await onPage(f, "Europe/London"), old: false });
    expect((await f.t.run((ctx) => ctx.db.query("feedLooks").first()))!.timezone).toBe("Europe/London");
  });

  it("stays right when Buffer says the same again, and is old when posts can go somewhere else", async () => {
    const f = await setup({ on: false });
    const postId = await f.add("Later", "2026-03-20");
    await f.inBuffer(postId, la("2026-03-20"));
    const refresh = (providerStateStatus: "queued" | "cancelled") => f.t.run(async (ctx) => {
      const state = (await ctx.db.query("v2ProviderStates").collect()).find((row) => row.providerPostId)!;
      const post = (await ctx.db.get(postId))!;
      const tried = (await ctx.db.get(state.lastAttemptId!))!;
      await ctx.db.patch(tried._id, { providerPostId: state.providerPostId, submissionSnapshot: { ...tried.submissionSnapshot!, title: post.title, content: post.content } });
      return { poll: true, providerStateId: state._id, postId, providerStateStatus, providerPostId: state.providerPostId, expectedAttemptId: state.lastAttemptId, checkedAt: Date.now(), ok: true };
    }).then((args) => f.t.mutation(internal.publishing.recordBufferStatusRefresh, args));
    await refresh("queued");
    vi.setSystemTime(NOW + HOUR);
    await count(f);
    vi.setSystemTime(NOW + 2 * HOUR);
    await refresh("queued");
    expect(await read(f)).toMatchObject({ old: false });
    await refresh("cancelled");
    expect(await read(f)).toMatchObject({ old: true });
    await count(f);
    vi.setSystemTime(NOW + 3 * HOUR);
    await f.t.run((ctx) => ctx.db.insert("bufferDestinations", { userId: "owner", brandId: "corvo", updatedAt: Date.now() }));
    expect(await read(f)).toMatchObject({ old: true });
  });

  it("is old after another rhythm, and after an import, which can find that a post went out", async () => {
    const f = await setup({ on: false });
    const postId = await f.add("Late", "2026-03-04");
    await f.inBuffer(postId, la("2026-03-04"));
    vi.setSystemTime(la("2026-03-04", "12:30"));
    await count(f);
    expect(await read(f)).toMatchObject({ waiting: 1, old: false });
    const account = await f.t.run(async (ctx) => {
      const row = (await ctx.db.query("linkedInAccounts").first())!;
      await ctx.db.patch(row._id, { runId: "run", startedAt: Date.now() });
      return { accountId: row._id, runId: "run" };
    });
    vi.setSystemTime(la("2026-03-04", "12:40"));
    await f.t.mutation(internal.linkedInHistory.save, {
      ...account, posts: [{ channelId: "corvo", providerPostId: `real-${postId}`, origin: "buffer", sentAt: la("2026-03-04"), text: "Late" }],
    });
    await f.t.mutation(internal.linkedInHistory.finish, account);
    expect(await read(f)).toMatchObject({ old: true });
    await count(f);
    expect(await read(f)).toMatchObject({ waiting: 0, old: false });
    vi.setSystemTime(la("2026-03-04", "12:50"));
    await f.user.mutation(api.feed.saveCadence, { brandId: "corvo", cadence: { perWeek: 3, weekdays: [2, 3, 4], time: "09:00", timezone: "UTC" } });
    expect(await read(f)).toMatchObject({ old: true });
  });
});

describe("sending", () => {
  it("tries again with the same key until it goes out", async () => {
    const f = await setup();
    await f.add("Today", "2026-03-04");
    await f.run();
    f.answer.next = () => Response.json({ name: "internal_server_error" }, { status: 500 });
    await f.run(la("2026-03-04", "09:25"));
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ problem: "unavailable" });
    f.answer.next = () => Promise.reject(new Error("The connection dropped"));
    await f.run(la("2026-03-04", "10:25"));
    f.answer.next = () => Response.json({ id: "one" });
    await f.run(la("2026-03-04", "11:25"));
    expect(new Set(f.sent.map((mail) => mail.key)).size).toBe(1);
    // A lost answer is asked for again at once.
    expect(f.sent).toHaveLength(4);
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ problem: null, sentAt: la("2026-03-04", "11:25") });
    await f.run(la("2026-03-04", "12:25"));
    expect(f.sent).toHaveLength(4);
  });

  it("keeps saying that a warning did not go out, whatever else does", async () => {
    const f = await setup();
    await f.add("Today", "2026-03-04");
    await f.run();
    f.answer.next = () => Response.json({ name: "validation_error" }, { status: 403 });
    for (let hour = 9; hour < 18; hour++) await f.run(la("2026-03-04", `${String(hour).padStart(2, "0")}:25`));
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ problem: "setup" });
    // Hello to a new address arrives. The warning still does not.
    f.answer.next = () => (f.sent.at(-1)!.subject.startsWith("Emails") ? Response.json({ id: "one" }) : Response.json({}, { status: 422 }));
    await f.save({ address: "new@example.com" });
    await f.settle();
    expect(f.sent.slice(-2).map((mail) => [mail.to[0], mail.subject])).toEqual([
      ["new@example.com", "Emails from your queue are on"], ["new@example.com", "“Today” missed its date"],
    ]);
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ problem: "refused" });
    f.answer.next = () => Response.json({ id: "one" });
    await f.run(la("2026-03-04", "20:25"));
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ problem: null });
    const before = f.sent.length;
    await f.run(la("2026-03-04", "21:25"));
    expect(f.sent).toHaveLength(before);
  });

  it("leaves an email to whoever is already sending it", async () => {
    const f = await setup();
    await f.add("Today", "2026-03-04");
    await f.run();
    f.answer.next = () => Response.json({ name: "concurrent_idempotent_requests" }, { status: 409 });
    await f.run(la("2026-03-04", "09:25"));
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ problem: null });
    f.answer.next = () => Response.json({ id: "one" });
    await f.run(la("2026-03-04", "10:25"));
    expect(f.sent.map((mail) => mail.key)).toEqual([f.sent[0].key, f.sent[0].key]);
  });

  it("keeps an email when sending is not set up, and says why", async () => {
    const f = await setup();
    await f.add("Today", "2026-03-04");
    await f.run();
    vi.stubEnv("RESEND_API_KEY", " ");
    await f.run(la("2026-03-04", "09:25"));
    expect(f.sent).toEqual([]);
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ ready: false, problem: "setup" });
    vi.stubEnv("RESEND_API_KEY", "key");
    await f.run(la("2026-03-04", "10:25"));
    expect(f.sent).toHaveLength(1);
  });
});

describe("settings", () => {
  it("says hello to a new address, and forgets unsent emails when turned off", async () => {
    const f = await setup({ on: false });
    expect(await f.user.query(api.feedWatch.settings, {})).toEqual({ ready: true, on: false, address: null, sentAt: null, problem: null });
    await f.save({ address: " me@example.com " });
    await f.settle();
    await f.save({ timezone: "Europe/Amsterdam" });
    await f.settle();
    expect(f.sent.map((mail) => [mail.to, mail.subject])).toEqual([[["me@example.com"], "Emails from your queue are on"]]);
    // Nothing can be confirmed ahead while automatic sending is off.
    expect(f.sent[0].text).not.toContain("The day before");
    await f.save({ address: "new@example.com" });
    await f.settle();
    expect(f.sent.map((mail) => mail.to[0])).toEqual(["me@example.com", "new@example.com"]);
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ on: true, address: "new@example.com", sentAt: Date.now() });
    // Only the last of two quick changes is greeted.
    vi.setSystemTime(Date.now() + HOUR);
    await f.save({ address: "typo@example.com" });
    await f.save({ address: "me@example.com" });
    await f.settle();
    expect(f.sent.slice(2).map((mail) => mail.to[0])).not.toContain("typo@example.com");
    // An address that comes back gets a new greeting. With the key of the first one it would not be delivered, and still be called sent.
    vi.setSystemTime(Date.now() + HOUR);
    await f.save({ address: "new@example.com" });
    await f.settle();
    // Two quick changes can ask twice, with one key. That is one email.
    const delivered = [...new Map(f.sent.map((mail) => [mail.key, mail.to[0]])).values()];
    expect(delivered).toEqual(["me@example.com", "new@example.com", "me@example.com", "new@example.com"]);
    f.sent.length = 0;
    await f.save({ address: "third@example.com" });
    // The last email went to another address.
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ address: "third@example.com", sentAt: null });
    await f.save({ on: false });
    await f.settle();
    await f.run(NOW + HOUR);
    expect(f.sent).toEqual([]);
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ on: false, address: "third@example.com" });
  });

  it("greets again when emails were turned off and on while the first greeting was on its way", async () => {
    const f = await setup({ on: false });
    await f.save();
    f.answer.next = async () => {
      f.answer.next = () => Response.json({ id: "one" });
      vi.setSystemTime(Date.now() + 1000);
      await f.save({ on: false });
      await f.save();
      return Response.json({ id: "one" });
    };
    await f.settle();
    await f.run(NOW + HOUR);
    await f.run(NOW + 2 * HOUR);
    expect(f.sent.map((mail) => mail.subject)).toEqual(["Emails from your queue are on", "Emails from your queue are on"]);
    expect(new Set(f.sent.map((mail) => mail.key)).size).toBe(2);
  });

  it("shows only an email that went to this address, and greets one again that comes back", async () => {
    const f = await setup();
    await f.add("Today", "2026-03-04");
    vi.setSystemTime(la("2026-03-04", "09:25"));
    // The greeting does not get there, the warning does.
    f.answer.next = () => (f.sent.at(-1)!.subject.startsWith("Emails") ? Response.json({}, { status: 500 }) : Response.json({ id: "one" }));
    await f.save({ address: "other@example.com" });
    await f.settle();
    const sentAt = expect.any(Number);
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ address: "other@example.com", sentAt });
    await f.save();
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ address: "me@example.com", sentAt: null });
    f.answer.next = () => Response.json({ id: "one" });
    f.sent.length = 0;
    await f.settle();
    expect(f.sent.map((mail) => [mail.to[0], mail.subject])).toEqual([["me@example.com", "Emails from your queue are on"]]);
    expect(await f.user.query(api.feedWatch.settings, {})).toMatchObject({ address: "me@example.com", sentAt });
  });

  it("refuses what cannot work", async () => {
    const f = await setup({ on: false });
    for (const address of ["", "me", "me@example", "me@example.com, you@example.com", "Me <me@example.com>", `${"a".repeat(250)}@example.com`])
      await expect(f.save({ address })).rejects.toEqual(refusal(/valid email/));
    await expect(f.save({ timezone: "Nowhere/Else" })).rejects.toEqual(refusal(/time zone/));
    await f.save();
    await expect(f.save({ timezone: "Nowhere/Else" })).rejects.toEqual(refusal(/time zone/));
    await f.t.run(async (ctx) => ctx.db.delete((await ctx.db.query("feedAlerts").first())!._id));
    vi.stubEnv("APP_URL", "");
    await expect(f.save()).rejects.toEqual(refusal(/not set up/));
    expect(await f.t.run((ctx) => ctx.db.query("feedAlerts").collect())).toEqual([]);
  });

  it("is only there for someone an account is linked for", async () => {
    const f = await setup();
    await f.run();
    const other = f.t.withIdentity({ subject: "other" });
    await other.mutation(api.publishing.seedMvpWorkspace, {});
    expect(await other.query(api.feedWatch.settings, {})).toBeNull();
    expect(await other.query(api.feedWatch.waiting, {})).toEqual([]);
    const looks = () => f.t.run((ctx) => ctx.db.query("feedLooks").collect());
    const before = await looks();
    vi.setSystemTime(NOW + HOUR);
    await other.mutation(api.feedWatch.count, { brandId: "corvo", timezone: zone });
    expect(await looks()).toEqual(before);
    await expect(f.t.mutation(api.feedWatch.count, { brandId: "corvo", timezone: zone })).rejects.toThrow();
    await expect(f.save({}, other)).rejects.toEqual(refusal(/nothing to email about/));
    for (const read of [api.feedWatch.settings, api.feedWatch.waiting] as const) await expect(f.t.query(read, {})).rejects.toThrow();
    // A link that was made with an earlier membership shows and sends nothing any more.
    await f.add("Today", "2026-03-04");
    await f.t.run(async (ctx) => {
      const row = (await ctx.db.query("v2BrandMemberships").collect()).find((m) => m.userId === "owner" && m.brandId === "corvo")!;
      const { _id, _creationTime, ...rest } = row;
      await ctx.db.delete(_id);
      await ctx.db.insert("v2BrandMemberships", rest);
    });
    await f.run(la("2026-03-04", "09:25"));
    // Not even when the link lapsed after the account was picked.
    await f.t.mutation(internal.feedWatch.look, { accountId: await f.t.run(async (ctx) => (await ctx.db.query("linkedInAccounts").first())!._id) });
    await f.run(la("2026-03-04", "10:25"));
    expect(f.sent).toEqual([]);
    expect(await f.user.query(api.feedWatch.waiting, {})).toEqual([]);
  });
});
