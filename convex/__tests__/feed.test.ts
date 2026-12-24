import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { postSaveVersion } from "../../lib/postVersion";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { confirmFixture } from "./helpers/confirm.fixture";

const modules = import.meta.glob("../**/*.ts");
const zone = "America/Los_Angeles";
// A Monday morning in Los Angeles.
const NOW = Date.parse("2026-03-02T16:00:00Z");
const DAY = 86_400_000;
const la = (day: string, time = "09:00") => Date.parse(`${day}T${time}:00-08:00`);

type PostInput = {
  title?: string; content?: string; day?: string; time?: string; approved?: boolean; blog?: boolean;
  article?: Id<"v2Posts">; over?: Record<string, unknown>;
};

async function setup() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "owner" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  await t.mutation(internal.linkedInHistory.bind, {
    userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", channelName: "fixture", kind: "page",
  });
  await user.mutation(api.feed.saveCadence, {
    brandId: "corvo", cadence: { perWeek: 3, weekdays: [2, 3, 4], time: "09:00", timezone: zone },
  });
  let count = 0;
  const add = async (input: PostInput = {}) => {
    const { postId, intentId } = await user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: input.blog ? "corvo-blog" : "linkedin",
      title: input.title ?? `Post ${++count}`,
      content: input.content ?? `Fixture number ${count} has its own words about topic ${count}`,
      ...(input.day ? { scheduledDate: input.day, scheduledTime: input.time ?? "09:00" } : {}), timezone: zone,
    });
    await t.run(async (ctx) => {
      if (input.approved) {
        await ctx.db.patch(postId, { approvalState: "approved", ...(input.day ? { status: "scheduled" as const } : { status: "approved" as const }) });
        await ctx.db.patch(intentId, { approvalState: "approved" });
      }
      if (input.article)
        await ctx.db.patch(postId, { companionLink: {
          articlePostId: input.article, placement: "body", canonicalUrl: "https://example.com/a", resolvedPlacement: "body",
        } as never });
      if (input.over) await ctx.db.patch(postId, input.over);
    });
    return postId;
  };
  const article = (slug: string, live = true, over: PostInput = {}) => add({
    blog: true, title: `Article ${slug}`, ...over, over: {
      ...(live ? { status: "published" } : {}),
      blogArtifact: {
        repository: "fixture/blog", prNumber: 1, branchName: "fixture", mdxPath: "a.mdx", canonicalUrl: `https://example.com/${slug}`,
      },
    },
  });
  const publish = (over: Record<string, unknown> = {}) => t.run((ctx) => ctx.db.insert("linkedInPosts", {
    userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", providerPostId: `p${++count}`,
    origin: "linkedin", text: `Something published by hand ${count}`, sentAt: NOW - DAY,
    url: `https://www.linkedin.com/feed/update/${count}`, links: [], linksPending: false, ...over,
  } as never));
  const saveVersion = (postId: Id<"v2Posts">) => t.run(async (ctx) => postSaveVersion({
    post: (await ctx.db.get(postId))!,
    intent: await ctx.db.query("v2PublishingIntents").withIndex("by_post", (q) => q.eq("postId", postId)).first(),
  }));
  const move = async (postId: Id<"v2Posts">, scheduledDate: string, scheduledTime = "09:00") => ({
    postId, scheduledDate, scheduledTime, expectedSaveVersion: await saveVersion(postId),
  });
  const accept = async (...moves: Awaited<ReturnType<typeof move>>[]) =>
    user.mutation(api.feed.acceptDates, { brandId: "corvo", timezone: zone, moves });
  const overview = () => user.query(api.feed.overview, { brandId: "corvo" });
  const get = (postId: Id<"v2Posts">) => t.run((ctx) => ctx.db.get(postId));
  const dates = async (...ids: Id<"v2Posts">[]) => Promise.all(ids.map(async (id) => (await get(id))!.scheduledDate));
  return { t, user, add, article, publish, move, accept, overview, get, dates };
}
const refusal = (message: RegExp) => expect.objectContaining({ data: expect.objectContaining({
  code: "FEED_REFUSED", message: expect.stringMatching(message),
}) });

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the overview", () => {
  it("covers a day with what was published by hand, and fills the open days with missed posts", async () => {
    const f = await setup();
    const missed = await f.add({ day: "2026-02-10", approved: true });
    const later = await f.add({ day: "2026-02-12", approved: true });
    await f.publish({ sentAt: la("2026-03-02", "07:00") });
    const page = await f.overview();
    expect(page.weeks[0].days[0]).toMatchObject({ day: "2026-03-02", state: "covered" });
    // Three a week, one is out, so two more this week.
    expect(page.weeks[0].days.filter((d) => d.state === "open").map((d) => d.day)).toEqual(["2026-03-03", "2026-03-04"]);
    expect(page.suggestions.map((s) => [s.candidateId, s.at])).toEqual([
      [missed, la("2026-03-03")], [later, la("2026-03-04")],
    ]);
    expect(page.answer).toMatchObject({ action: { code: "review-missed", count: 2 }, counts: { live: 1, missed: 2, notConfirmed: 0 } });
    expect(page.items.find((i) => i.id === missed)).toMatchObject({ status: "missed", need: "new-date", canMove: true });
  });

  it("shows a joined post once, with its reach and address", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-02-10" });
    const linkedInPostId = await f.publish({ metrics: { impressions: 120 }, sentAt: la("2026-02-11") });
    await f.user.mutation(api.feed.markPosted, { postId, linkedInPostId });
    const page = await f.overview();
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      id: postId, status: "live", at: la("2026-02-11"), impressions: 120, url: expect.stringContaining("linkedin.com"),
    });
  });

  it("never suggests a draft without approval, a series part, or a post whose article is not live", async () => {
    const f = await setup();
    const draft = await f.add();
    const waiting = await f.add({ day: "2026-02-10", approved: true, article: await f.article("later", false) });
    const seriesId = await f.user.mutation(api.series.create, { brandId: "corvo", title: "Parts", kind: "sequence" }) as Id<"postSeries">;
    const part = await f.add({ day: "2026-02-11", approved: true });
    await f.t.run(async (ctx) => {
      const entryId = await ctx.db.insert("seriesEntries", { kind: "sequence", partId: "one", key: "one", seriesId, sequence: 1, companionPostIds: [part] });
      await ctx.db.insert("seriesPostLinks", { seriesId, entryId, postId: part });
    });
    const page = await f.overview();
    expect(page.suggestions).toEqual([]);
    expect(page.candidates.map((c) => [c.id, c.hold])).toEqual(expect.arrayContaining([
      [draft, null], [waiting, "article"], [part, "sequence"],
    ]));
    expect(page.answer.action).toMatchObject({ code: "review-missed" });
  });

  it("rests an article that was promoted by hand under a short link", async () => {
    const f = await setup();
    const article = await f.article("a");
    const postId = await f.add({ day: "2026-02-10", approved: true, article });
    await f.publish({
      sentAt: la("2026-02-25"), links: [{ url: "https://lnkd.in/x", target: "https://www.example.com/a/?utm=1", tries: 1 }],
    });
    // Two weeks after February 25 is March 11, one hour short because the clocks changed.
    expect((await f.overview()).suggestions).toEqual([expect.objectContaining({ candidateId: postId, at: la("2026-03-11", "08:00") })]);
    expect((await f.user.query(api.feed.detail, { id: postId }))?.others).toEqual([
      expect.objectContaining({ kind: "linkedin", status: "live" }),
    ]);
  });

  it("asks about a look-alike instead of suggesting it", async () => {
    const f = await setup();
    const text = "We rebuilt the whole intake flow in a week and here is exactly what broke along the way";
    const postId = await f.add({ content: text, day: "2026-02-10", approved: true });
    const linkedInPostId = await f.publish({ text: `${text} https://lnkd.in/abc` });
    const page = await f.overview();
    expect(page.suggestions).toEqual([]);
    expect(page.answer.action).toEqual({ code: "answer", id: postId });
    expect(page.items.find((i) => i.id === postId)).toMatchObject({ need: "answer", question: { id: linkedInPostId } });
    await f.user.mutation(api.feed.keepSeparate, { postId, linkedInPostId });
    expect((await f.overview()).suggestions).toHaveLength(1);
    // The answer was about these exact words.
    await f.t.run((ctx) => ctx.db.patch(postId, { content: `${text} today` }));
    expect((await f.overview()).answer.action).toEqual({ code: "answer", id: postId });
  });

  it("keeps other people’s posts out, and sets no target for an account Resonate cannot post to", async () => {
    const f = await setup();
    await f.add({ day: "2026-02-10" });
    await f.publish();
    const other = f.t.withIdentity({ subject: "other" });
    await expect(other.query(api.feed.overview, { brandId: "corvo" })).rejects.toThrow(/denied/);
    await other.mutation(api.publishing.seedMvpWorkspace, {});
    expect((await other.query(api.feed.overview, { brandId: "corvo" }))).toMatchObject({ items: [], linked: false });
    expect(await other.query(api.feed.detail, { id: (await f.overview()).items[0].id })).toBeNull();
    const personal = await f.user.query(api.feed.overview, { brandId: "personal", timezone: zone });
    expect(personal).toMatchObject({ sendable: false, cadence: { perWeek: 0, saved: false, timezone: zone }, buffer: null });
  });
});

describe("accepting dates", () => {
  it("moves several posts at once, keeps approval, and can swap two days", async () => {
    const f = await setup();
    const a = await f.add({ day: "2026-02-10", approved: true });
    const b = await f.add({ day: "2026-02-12" });
    expect(await f.accept(await f.move(a, "2026-03-03"), await f.move(b, "2026-03-04"))).toEqual({ moved: 2 });
    expect(await f.get(a)).toMatchObject({ scheduledDate: "2026-03-03", approvalState: "approved", status: "scheduled" });
    expect(await f.get(b)).toMatchObject({ scheduledDate: "2026-03-04", approvalState: "unapproved" });
    await f.accept(await f.move(a, "2026-03-04"), await f.move(b, "2026-03-03"));
    expect(await f.dates(a, b)).toEqual(["2026-03-04", "2026-03-03"]);
  });

  it.each<[string, RegExp, (f: Awaited<ReturnType<typeof setup>>, good: Id<"v2Posts">) => Promise<unknown>]>([
    ["two posts on one day", /already goes out/, async (f, good) =>
      f.accept(await f.move(good, "2026-03-03"), await f.move(await f.add(), "2026-03-03", "15:00"))],
    ["a day with a post published by hand", /already goes out/, async (f, good) => {
      await f.publish({ sentAt: la("2026-03-02", "07:00") });
      return f.accept(await f.move(good, "2026-03-02"));
    }],
    ["a day in the past", /future/, async (f, good) => f.accept(await f.move(await f.add(), "2026-03-04"), await f.move(good, "2026-03-01"))],
    ["an impossible time", /valid date/, async (f, good) => f.accept(await f.move(good, "2026-03-08", "02:30"))],
    ["a post that changed meanwhile", /changed since/, async (f, good) => {
      const move = await f.move(good, "2026-03-03");
      await f.t.run((ctx) => ctx.db.patch(good, { content: "Edited" }));
      return f.accept(move);
    }],
    ["the same post twice", /different posts/, async (f, good) => f.accept(await f.move(good, "2026-03-03"), await f.move(good, "2026-03-04"))],
    ["an article that is not live by then", /will not be live/, async (f, good) => {
      const article = await f.article("soon", false, { day: "2026-03-10" });
      return f.accept(await f.move(good, "2026-03-03"), await f.move(await f.add({ article }), "2026-03-05"));
    }],
    ["one article twice in two weeks", /same article/, async (f, good) => {
      const article = await f.article("a");
      return f.accept(
        await f.move(good, "2026-03-03"),
        await f.move(await f.add({ article }), "2026-03-04"), await f.move(await f.add({ article }), "2026-03-12"));
    }],
    ["a post Buffer already has", /already sent/, async (f, good) => {
      await f.t.run(async (ctx) => {
        const intent = (await ctx.db.query("v2PublishingIntents").withIndex("by_post", (q) => q.eq("postId", good)).first())!;
        await ctx.db.insert("v2ProviderStates", {
          postId: good, intentId: intent._id, providerId: "buffer", status: "queued", providerPostId: "real", createdAt: NOW, updatedAt: NOW,
        });
      });
      return f.accept(await f.move(await f.add(), "2026-03-04"), await f.move(good, "2026-03-03"));
    }],
  ])("refuses %s and changes nothing", async (_, message, attempt) => {
    const f = await setup();
    const good = await f.add({ day: "2026-02-10", approved: true });
    await expect(attempt(f, good)).rejects.toEqual(refusal(message));
    expect(await f.dates(good)).toEqual(["2026-02-10"]);
    expect(await f.t.run((ctx) => ctx.db.query("v2AuditEvents").filter((q) => q.eq(q.field("action"), "post.reschedule")).collect())).toEqual([]);
  });

  it("keeps the parts of a series in order", async () => {
    const f = await setup();
    const seriesId = await f.user.mutation(api.series.create, { brandId: "corvo", title: "Parts", kind: "sequence" }) as Id<"postSeries">;
    const parts = [await f.add({ day: "2026-03-03" }), await f.add({ day: "2026-03-05" })];
    await f.t.run(async (ctx) => {
      for (const [i, postId] of parts.entries()) {
        const entryId = await ctx.db.insert("seriesEntries", {
          kind: "sequence", partId: `p${i}`, key: `p${i}`, seriesId, sequence: i + 1, companionPostIds: [postId],
        });
        await ctx.db.insert("seriesPostLinks", { seriesId, entryId, postId });
      }
    });
    await expect(f.accept(await f.move(parts[0], "2026-03-06"))).rejects.toEqual(refusal(/out of order/));
    await f.accept(await f.move(parts[0], "2026-03-06"), await f.move(parts[1], "2026-03-10"));
    expect(await f.dates(...parts)).toEqual(["2026-03-06", "2026-03-10"]);
  });

  it("refuses a viewer and another person", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-02-10" });
    const move = await f.move(postId, "2026-03-03");
    const other = f.t.withIdentity({ subject: "other" });
    await other.mutation(api.publishing.seedMvpWorkspace, {});
    await expect(other.mutation(api.feed.acceptDates, { brandId: "corvo", timezone: zone, moves: [move] })).rejects.toEqual(refusal(/cannot get a date/));
    await f.t.run(async (ctx) => {
      for (const row of await ctx.db.query("v2BrandMemberships").collect()) await ctx.db.patch(row._id, { role: "viewer" });
    });
    await expect(f.accept(move)).rejects.toEqual(refusal(/editor/));
  });
});

describe("posted by hand", () => {
  it("joins the imported post by its address, blocks edits and deletion, and can be undone", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-02-10", approved: true });
    const rowId = await f.publish({ url: "https://www.linkedin.com/feed/update/urn:li:share:7", sentAt: la("2026-02-11") });
    await f.user.mutation(api.feed.markPosted, { postId, url: "https://linkedin.com/feed/update/urn:li:share:7/?utm=1" });
    expect(await f.get(postId)).toMatchObject({ status: "published" });
    expect(await f.t.run((ctx) => ctx.db.get(rowId))).toMatchObject({ postId });
    await expect(f.accept(await f.move(postId, "2026-03-03"))).rejects.toEqual(refusal(/already sent/));
    await expect(f.user.mutation(api.publishing.deletePost, { postId })).rejects.toThrow(/record must be kept/);
    await f.user.mutation(api.feed.undoPosted, { postId });
    expect(await f.get(postId)).toMatchObject({ status: "scheduled", approvalState: "approved" });
    expect((await f.t.run((ctx) => ctx.db.get(rowId)))?.postId).toBeUndefined();
    await f.accept(await f.move(postId, "2026-03-03"));
  });

  it("needs a day, refuses other sites, the future, and a LinkedIn post that belongs elsewhere", async () => {
    const f = await setup();
    const [a, b] = [await f.add(), await f.add()];
    const mark = (args: Record<string, unknown>, postId = a) => f.user.mutation(api.feed.markPosted, { postId, ...args });
    await expect(mark({})).rejects.toEqual(refusal(/day it went out/));
    await expect(mark({ at: NOW + DAY })).rejects.toEqual(refusal(/day it went out/));
    await expect(mark({ at: NOW - DAY, url: "https://example.com/x" })).rejects.toEqual(refusal(/address/));
    const linkedInPostId = await f.publish();
    await mark({ linkedInPostId });
    await expect(mark({ linkedInPostId }, b)).rejects.toEqual(refusal(/belongs to another/));
    const foreign = await f.publish({ channelId: "someone-else" });
    await expect(mark({ linkedInPostId: foreign }, b)).rejects.toEqual(refusal(/not on this account/));
  });

  const fixture = async () => {
    vi.useRealTimers();
    const f = await confirmFixture();
    await f.t.mutation(internal.linkedInHistory.bind, {
      userId: f.userId, brandId: "corvo", organizationId: "org", channelId: "page", channelName: "fixture", kind: "page",
    });
    const publish = (text: string) => f.t.run((ctx) => ctx.db.insert("linkedInPosts", {
      userId: f.userId, brandId: "corvo", organizationId: "org", channelId: "page", providerPostId: "hand",
      origin: "linkedin", text, sentAt: Date.now() - DAY, links: [], linksPending: false,
    }));
    return { ...f, publish };
  };

  it("stops a confirmed send at every step, before anything reaches Buffer", async () => {
    const f = await fixture();
    await f.user.mutation(api.feed.markPosted, { postId: f.postId, at: Date.now() - DAY });
    expect(await f.read()).toMatchObject({ ready: false });
    const refused = /already published/;
    expect(await f.t.mutation(internal.publishing.claimBufferSubmission, { postId: f.postId, userId: f.userId }))
      .toMatchObject({ eligible: false, reason: expect.stringMatching(refused) });
    expect((await f.confirm()).outcome).not.toBe("scheduled");
    expect(f.service.creates).toEqual([]);
  });

  it("asks before sending a look-alike, and sends once the owner says it is another post", async () => {
    const f = await fixture();
    await f.t.run((ctx) => ctx.db.patch(f.postId, { content: "An update about something new" }));
    const row = await f.publish("An update about something new");
    const before = await f.read();
    expect(before.ready).toBe(false);
    expect(before.checks.find((check) => check.id === "already-published")).toMatchObject({ result: "fail" });
    await f.user.mutation(api.feed.keepSeparate, { postId: f.postId, linkedInPostId: row });
    const after = await f.read();
    expect(after.checks.some((check) => check.id === "already-published")).toBe(false);
    expect((await f.confirm(after.reviewed!)).outcome).toBe("scheduled");
  });

  it("stops at the last check when the same post appears on LinkedIn after the claim", async () => {
    const f = await fixture();
    await f.t.run((ctx) => ctx.db.patch(f.postId, { content: "An update about something new" }));
    f.service.beforeCreate = () => f.publish("An update about something new");
    const outcome = await f.confirm((await f.read()).reviewed!);
    expect(outcome.outcome).not.toBe("scheduled");
    expect(f.service.creates).toEqual([]);
  });
});
