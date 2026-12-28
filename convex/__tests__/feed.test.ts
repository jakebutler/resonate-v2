import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { deliverySummary } from "../../lib/deliverySummary";
import { postMediaVersion } from "../../lib/postMedia";
import { manualPublication } from "../markedByHand";
import { publicationHold, recentCopies } from "../publicationHold";
import { queueCapacity } from "../queuePlanning";
import schema from "../schema";
import { sha256 } from "../queueDispatch";
import { reviewRow } from "../seriesReview";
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
  const seenPage = {
    checkedAt: NOW - 30 * DAY, editorialVersion: "e", artifactVersion: "a", prState: "merged", mergeSha: "m", deploymentState: "success",
    deploymentContainsArticle: true, deploymentSha: "d", articleBlobSha: "b", availability: "verified",
  };
  const evidence = (postId: Id<"v2Posts">, over: Record<string, unknown> = {}) => t.run((ctx) => ctx.db.insert("articlePublications", {
    postId, userId: "owner", key: `k${++count}`, evidence: { ...seenPage, ...over },
  } as never));
  const article = async (slug: string, live = true, over: PostInput = {}) => {
    const postId = await add({
      blog: true, title: `Article ${slug}`, ...over, over: {
        ...(live ? { status: "published" } : {}),
        blogArtifact: {
          repository: "fixture/blog", prNumber: 1, branchName: "fixture", mdxPath: "a.mdx", canonicalUrl: `https://example.com/${slug}`,
        },
      },
    });
    if (live) await evidence(postId);
    return postId;
  };
  const publish = (over: Record<string, unknown> = {}) => t.run((ctx) => ctx.db.insert("linkedInPosts", {
    userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", providerPostId: `p${++count}`,
    origin: "linkedin", text: `Something published by hand ${count}`, sentAt: NOW - DAY,
    url: `https://www.linkedin.com/feed/update/${count}`, links: [], linksPending: false, ...over,
  } as never));
  const detail = (postId: Id<"v2Posts">) => user.query(api.feed.detail, { id: postId });
  const saveVersion = async (postId: Id<"v2Posts">) => (await user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion;
  /** Images as an upload stores them. */
  const images = async (postId: Id<"v2Posts">, ...rows: { altText?: string; decorative?: boolean }[]) => {
    const ids = await t.run(async (ctx) => Promise.all(rows.map(async (row, order) => {
      const bytes = `image-${++count}`;
      return ctx.db.insert("postMedia", {
        userId: "owner", brandId: "corvo", postId, order, storageId: await ctx.storage.store(new Blob([bytes])), kind: "image", sha256: await sha256(bytes),
        bytes: bytes.length, contentType: "image/png", fileName: `photo-${order + 1}.png`, width: 40, height: 50, decorative: false, createdAt: NOW, updatedAt: NOW, ...row,
      } as never);
    })));
    await t.run(async (ctx) => ctx.db.patch(postId, { mediaVersion: postMediaVersion((await ctx.db.query("postMedia").collect()).filter((row) => row.postId === postId)) }));
    return ids;
  };
  const move = async (postId: Id<"v2Posts">, scheduledDate: string, scheduledTime = "09:00") => ({
    postId, scheduledDate, scheduledTime, expectedVersion: (await detail(postId))!.version!,
  });
  const answers = ownerAnswers(user);
  const accept = async (...moves: Awaited<ReturnType<typeof move>>[]) =>
    user.mutation(api.feed.acceptDates, { brandId: "corvo", timezone: zone, moves });
  const overview = () => user.query(api.feed.overview, { brandId: "corvo" });
  const get = (postId: Id<"v2Posts">) => t.run((ctx) => ctx.db.get(postId));
  const dates = async (...ids: Id<"v2Posts">[]) => Promise.all(ids.map(async (id) => (await get(id))!.scheduledDate));
  /** What tomorrow's import would find. */
  type Found = { providerPostId: string; text: string; sentAt: number; url?: string };
  const importPosts = (...posts: Found[]) => runImport(posts);
  const runImport = async (posts: Found[], partial = false) => {
    const accountId = await t.run(async (ctx) => {
      const account = (await ctx.db.query("linkedInAccounts").first())!;
      await ctx.db.patch(account._id, { runId: "run", startedAt: Date.now() });
      return account._id;
    });
    await t.mutation(internal.linkedInHistory.save, {
      accountId, runId: "run", posts: posts.map((post) => ({ channelId: "page", origin: "linkedin" as const, ...post })),
    });
    await t.mutation(internal.linkedInHistory.finish, { accountId, runId: "run", ...(partial ? { problem: "provider" as const } : {}) });
    return t.run((ctx) => ctx.db.query("linkedInPosts").order("desc").collect());
  };
  /** A second home for a post, the way the series page adds one. */
  const inArticleSeries = async (postId: Id<"v2Posts">, articlePostId: Id<"v2Posts">) => {
    const seriesId = await user.mutation(api.series.create, { brandId: "corvo", title: "Articles", kind: "article" }) as Id<"postSeries">;
    await user.mutation(api.series.attach, { seriesId, key: "one", articlePostId, companionPostIds: [postId] });
  };
  /** What the check of the connected account found. */
  const account = (channelId: string) => t.run(async (ctx) => {
    for (const row of await ctx.db.query("linkedInAccounts").collect()) await ctx.db.delete(row._id);
    for (const row of await ctx.db.query("bufferDestinations").collect()) await ctx.db.delete(row._id);
    await ctx.db.insert("bufferDestinations", {
      userId: "owner", brandId: "corvo", updatedAt: NOW, destination: {
        organizationId: "org", channelId, handle: "fixture", displayName: channelId, accountType: "page", checkedAt: NOW, flagsVerified: true,
        locked: false, disconnected: false, queuePaused: false, firstComment: { value: "unknown", source: "unknown", checkedAt: 0, evidence: "" },
      },
    });
  });
  /** Leaving a brand and joining again, which anyone can do. */
  const rejoin = () => t.run(async (ctx) => {
    const old = (await ctx.db.query("v2BrandMemberships").collect()).find((row) => row.userId === "owner" && row.brandId === "corvo")!;
    const { _id, _creationTime, ...rest } = old;
    await ctx.db.delete(_id);
    await ctx.db.insert("v2BrandMemberships", rest);
  });
  return { t, user, add, article, evidence, publish, detail, images, saveVersion, move, accept, overview, get, dates, importPosts, runImport, rejoin, inArticleSeries, account, ...answers };
}
type PublishedId = Id<"linkedInPosts"> | Id<"manualPublications"> | Id<"v2PublishAttempts">;
type Owner = ReturnType<ReturnType<typeof convexTest>["withIdentity"]>;
/** Answers the way the page does: with the version of the text that was on the screen. */
function ownerAnswers(user: Pick<Owner, "query" | "mutation">) {
  const seen = async (postId: Id<"v2Posts">) => (await user.query(api.feed.detail, { id: postId }))!;
  return {
    mark: async (postId: Id<"v2Posts">, args: { publishedId?: PublishedId; at?: number; url?: string }) => {
      const post = await seen(postId);
      return user.mutation(api.feed.markPosted, {
        postId, seen: args.publishedId && post.question ? post.question.seen : post.seen!, ...args,
      });
    },
    keep: async (postId: Id<"v2Posts">, publishedId: PublishedId) =>
      user.mutation(api.feed.keepSeparate, { postId, publishedId, seen: (await seen(postId)).question!.seen }),
    undo: async (postId: Id<"v2Posts">) => user.mutation(api.feed.undoPosted, { postId, receipt: (await seen(postId)).receipt! }),
  };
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
    const postId = await f.add({ day: "2026-02-10", content: "The same words" });
    const linkedInPostId = await f.publish({ metrics: { impressions: 120 }, sentAt: la("2026-02-11"), text: "The same words" });
    await f.mark(postId, { publishedId: linkedInPostId });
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
    // A post that names no article itself is still known by where its published copy leads.
    const sent = await f.add({ over: { status: "published" } });
    const copy = await f.publish({ sentAt: la("2026-02-25"), postId: sent, links: [{ url: "https://lnkd.in/x", target: "https://example.com/a", tries: 1 }] });
    expect((await f.overview()).items.find((i) => i.id === sent)).toMatchObject({ article: { id: article } });
    await f.t.run(async (ctx) => { await ctx.db.delete(sent); await ctx.db.delete(copy); });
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
    expect(page.items.find((i) => i.id === postId)).toMatchObject({ need: "answer", question: linkedInPostId, canMove: false });
    expect((await f.detail(postId))?.question).toMatchObject({ id: linkedInPostId, text: expect.stringContaining(text) });
    await f.keep(postId, linkedInPostId);
    expect((await f.overview()).suggestions).toHaveLength(1);
    // The answer was about these exact words.
    await f.t.run((ctx) => ctx.db.patch(postId, { content: `${text} today` }));
    expect((await f.overview()).answer.action).toEqual({ code: "answer", id: postId });
  });

  it("keeps the day of a post that has no time yet", async () => {
    const f = await setup();
    const day = (scheduledDate: string) => f.user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "linkedin", title: "Day only", content: `Words for ${scheduledDate}`, scheduledDate, timezone: zone,
    });
    const { postId } = await day("2026-03-03");
    const { postId: past } = await day("2026-02-20");
    const today = await day("2026-03-02");
    const other = await f.add({ approved: true });
    const page = await f.overview();
    const row = (id: Id<"v2Posts">) => page.items.find((item) => item.id === id);
    expect(row(postId)).toMatchObject({ status: "not-confirmed", need: "time", noTime: true, at: la("2026-03-03", "12:00") });
    expect(row(today.postId)).toMatchObject({ status: "not-confirmed", need: "time" });
    expect(row(past)).toMatchObject({ status: "missed", need: "new-date", noTime: true });
    expect(page.weeks[0].days[1]).toMatchObject({ state: "needs-you", itemIds: [postId] });
    // Later that day it still waits, although noon has passed.
    const waiting = page.answer.counts.notConfirmed;
    vi.setSystemTime(la("2026-03-02", "13:00"));
    expect((await f.overview()).answer.counts.notConfirmed).toBe(waiting);
    vi.setSystemTime(NOW);
    expect(page.suggestions.map((s) => s.at)).not.toContain(la("2026-03-03"));
    await expect(f.accept(await f.move(other, "2026-03-03"))).rejects.toEqual(refusal(/already goes out/));
    await f.accept(await f.move(postId, "2026-03-03"));
    expect(await f.detail(postId)).toMatchObject({ need: "approve", noTime: false });
  });

  it("proposes no more dates than one step accepts, and only for posts that can take one", async () => {
    const f = await setup();
    await f.user.mutation(api.feed.saveCadence, {
      brandId: "corvo", cadence: { perWeek: 7, weekdays: [1, 2, 3, 4, 5, 6, 7], time: "09:00", timezone: zone },
    });
    const stray = await f.add({ day: "2026-01-01", approved: true });
    await f.t.run(async (ctx) => {
      for (const intent of await ctx.db.query("v2PublishingIntents").collect()) if (intent.postId === stray) await ctx.db.delete(intent._id);
    });
    for (let i = 0; i < 40; i++) await f.add({ day: "2026-02-10", time: `08:${10 + i}`, approved: true });
    const { suggestions, weeks, items, candidates } = await f.user.query(api.feed.overview, { brandId: "corvo", weeks: 9 });
    expect(suggestions).toHaveLength(30);
    expect(candidates.map((c) => c.id)).not.toContain(stray);
    const days = new Map(weeks.flatMap((week) => week.days).map((day) => [day.at, day.day]));
    const versions = new Map(items.flatMap((item) => (item.kind === "post" ? [[item.id, item.version]] : [])));
    expect(await f.user.mutation(api.feed.acceptDates, { brandId: "corvo", timezone: zone, moves: suggestions.map((s) => ({
      postId: s.candidateId as Id<"v2Posts">, expectedVersion: versions.get(s.candidateId)!,
      scheduledDate: days.get(s.at)!, scheduledTime: "09:00",
    })) })).toEqual({ moved: 30 });
  });

  it("does not call an article live because its pull request was merged", async () => {
    const f = await setup();
    const article = await f.article("merged", false, { day: "2026-02-20" });
    const postId = await f.add({ day: "2026-02-10", approved: true, article });
    await f.t.run((ctx) => ctx.db.patch(article, { blogPrStatus: "merged", status: "published" }));
    // An old status without a check says nothing about the page.
    expect((await f.overview()).items.find((i) => i.id === postId)).toMatchObject({ article: { live: false } });
    await f.evidence(article, { availability: "blocked", checkedAt: NOW - 4 * DAY });
    const page = await f.overview();
    expect(page.suggestions).toEqual([]);
    expect(page.items.find((i) => i.id === postId)).toMatchObject({ article: { live: false } });
    // The article's own date has passed too, so it promises nothing.
    await expect(f.accept(await f.move(postId, "2026-03-03"))).rejects.toEqual(refusal(/will not be live/));
    await f.evidence(article, { deploymentContainsArticle: false, checkedAt: NOW - 3 * DAY });
    expect((await f.overview()).suggestions).toEqual([]);
    await f.evidence(article, { checkedAt: NOW - 2 * DAY });
    expect((await f.overview()).suggestions).toHaveLength(1);
    expect(await f.accept(await f.move(postId, "2026-03-03"))).toEqual({ moved: 1 });
  });

  it("says when an account has more posts than it can check, and accepts no dates then", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-02-10", approved: true });
    await f.t.run(async (ctx) => {
      const { _id, _creationTime, ...post } = (await ctx.db.get(postId))!;
      for (let i = 0; i < 300; i++) await ctx.db.insert("v2Posts", { ...post, status: "cancelled" });
    });
    const page = await f.overview();
    expect(page.complete).toBe(false);
    await expect(f.user.mutation(api.feed.acceptDates, { brandId: "corvo", timezone: zone, moves: [{
      postId, expectedVersion: "any", scheduledDate: "2026-03-03", scheduledTime: "09:00",
    }] })).rejects.toEqual(refusal(/more posts than/));
  });

  it("does not call a check of Buffer that stopped halfway an empty queue", async () => {
    const f = await setup();
    await f.account("page");
    const { identity } = (await f.overview()).buffer!;
    const record = (complete: boolean, checkedAt: number) => f.t.run((ctx) => ctx.db.insert("queueObservations", {
      userId: "owner", brandId: "corvo", identity: identity!, checkedAt,
      observation: { identity: identity!, channelId: "page", organizationId: "org", checkedAt, complete, providerPosts: [], ...(complete ? { organizationLimit: 10 } : { error: "stopped" }) },
    }));
    const own = (channelLimit: number) => f.user.mutation(api.queuePlanning.confirmConstraint, { brandId: "corvo", identity: identity!, channelLimit, evidence: "Set by hand" });
    const buffer = async () => (await f.overview()).buffer;
    expect(await buffer()).toMatchObject({ used: null, limit: null, allowed: null, ownLimit: null });
    await record(true, NOW - 2);
    expect(await buffer()).toMatchObject({ used: 0, limit: 10, allowed: 10, ownLimit: null, checkedAt: NOW - 2 });
    await own(4);
    expect(await buffer()).toMatchObject({ limit: 4, allowed: 10, ownLimit: 4 });
    await own(40);
    expect(await buffer()).toMatchObject({ limit: 10, allowed: 10, ownLimit: 40 });
    await record(false, NOW - 1);
    expect(await buffer()).toMatchObject({ used: null, limit: 40, allowed: null, checkedAt: NOW - 1 });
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
    // Only one account has a rhythm of its own before one is saved. The page asks for the others.
    const rhythm = async (brandId: "corvo" | "lower-db") => {
      const { sendable, cadence } = await f.user.query(api.feed.overview, { brandId });
      return [sendable, cadence.perWeek, cadence.saved];
    };
    await f.t.run(async (ctx) => ctx.db.delete((await ctx.db.query("feedCadences").first())!._id));
    expect([await rhythm("corvo"), await rhythm("lower-db")]).toEqual([[true, 3, false], [true, 0, false]]);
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
    ["a post that joined a series meanwhile", /changed since/, async (f, good) => {
      const move = await f.move(good, "2026-03-03");
      const seriesId = await f.user.mutation(api.series.create, { brandId: "corvo", title: "Parts", kind: "sequence" }) as Id<"postSeries">;
      await f.t.run(async (ctx) => {
        const entryId = await ctx.db.insert("seriesEntries", { kind: "sequence", partId: "one", key: "one", seriesId, sequence: 1, companionPostIds: [good] });
        await ctx.db.insert("seriesPostLinks", { seriesId, entryId, postId: good });
      });
      return f.accept(move);
    }],
    ["the same post twice", /different posts/, async (f, good) => f.accept(await f.move(good, "2026-03-03"), await f.move(good, "2026-03-04"))],
    ["an article that is not live by then", /will not be live/, async (f, good) => {
      const article = await f.article("soon", false, { day: "2026-03-10" });
      return f.accept(await f.move(good, "2026-03-03"), await f.move(await f.add({ article }), "2026-03-05"));
    }],
    ["a second article that is not live by then", /will not be live/, async (f, good) => {
      const post = await f.add({ day: "2026-02-10", approved: true, article: await f.article("live") });
      const move = await f.move(post, "2026-03-05");
      await f.inArticleSeries(post, await f.article("soon", false, { day: "2026-03-10" }));
      const page = await f.overview();
      expect(page.candidates.find((c) => c.id === post)).toMatchObject({ hold: "article" });
      expect(page.suggestions.map((s) => s.candidateId)).not.toContain(post);
      await expect(f.accept(move)).rejects.toEqual(refusal(/changed since/));
      return f.accept(await f.move(good, "2026-03-03"), await f.move(post, "2026-03-05"));
    }],
    ["the second article of a post twice in two weeks", /same article/, async (f, good) => {
      const [a, b] = [await f.article("a"), await f.article("b")];
      const both = await f.add({ article: a, content: "Two reads: https://example.com/b" });
      return f.accept(await f.move(good, "2026-03-03"), await f.move(both, "2026-03-04"), await f.move(await f.add({ article: b }), "2026-03-12"));
    }],
    ["a second article that was promoted last week", /same article/, async (f, good) => {
      const [a, b] = [await f.article("a"), await f.article("b")];
      await f.publish({ sentAt: la("2026-02-25"), text: "Read this https://example.com/b" });
      const both = await f.add({ article: a, content: "Two reads: https://example.com/b" });
      expect((await f.detail(both))!.article).toMatchObject({ id: a });
      expect(b).not.toBe(a);
      return f.accept(await f.move(good, "2026-03-03"), await f.move(both, "2026-03-04"));
    }],
    ["an article that a dated post promotes second", /same article/, async (f, good) => {
      const [a, b] = [await f.article("a"), await f.article("b")];
      await f.add({ article: a, content: "Two reads: https://example.com/b", day: "2026-03-12", approved: true });
      return f.accept(await f.move(good, "2026-03-03"), await f.move(await f.add({ article: b }), "2026-03-04"));
    }],
    ["an article whose refused post can still be sent again", /same article/, async (f, good) => {
      const article = await f.article("a");
      const refused = await f.add({ article, day: "2026-03-04", approved: true });
      await f.t.run(async (ctx) => {
        const intent = (await ctx.db.query("v2PublishingIntents").withIndex("by_post", (q) => q.eq("postId", refused)).first())!;
        await ctx.db.insert("v2PublishAttempts", {
          postId: refused, intentId: intent._id, userId: "owner", providerId: "buffer", status: "retryable-failure", idempotencyKey: "k", retryCount: 0,
          sanitizedResponse: {}, createdAt: NOW, updatedAt: NOW,
          submissionSnapshot: { postId: refused, brandId: "corvo", channelId: "linkedin", title: "t", content: "c", timezone: zone },
        });
      });
      expect((await f.detail(refused))!.status).toBe("failed");
      const other = await f.add({ article });
      return f.accept(await f.move(good, "2026-03-05"), await f.move(other, "2026-03-03"));
    }],
    ["a post in two article series before the second one is live", /will not be live/, async (f, good) => {
      const post = await f.add();
      await f.inArticleSeries(post, await f.article("live"));
      await f.inArticleSeries(post, await f.article("soon", false, { day: "2026-03-10" }));
      return f.accept(await f.move(good, "2026-03-03"), await f.move(post, "2026-03-05"));
    }],
    ["a date that was proposed for another account", /changed since/, async (f, good) => {
      await f.account("first");
      const move = await f.move(good, "2026-03-03");
      await f.account("second");
      return f.accept(move);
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

describe("the images of a post", () => {
  it("shows an editor every image in its order, and why it cannot be sent with them", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-03-04" });
    expect((await f.detail(postId))!.images).toEqual({ count: 0, problem: null, list: [] });
    const [first, second] = await f.images(postId, { altText: "The harbor at low tide" }, {});
    const before = (await f.detail(postId))!;
    expect(before.images).toMatchObject({ count: 2, problem: "Describe each image or mark it decorative.", list: [
      { id: first, fileName: "photo-1.png", altText: "The harbor at low tide", decorative: false, width: 40, height: 50, url: expect.stringMatching(/^https?:/) },
      { id: second, altText: null, decorative: false },
    ] });
    // Where the file is kept, and whose it is, is nobody's business here.
    expect(Object.keys(before.images!.list![0]).sort()).toEqual(["altText", "decorative", "fileName", "height", "id", "url", "width"]);
    await f.user.mutation(api.postMedia.setDecorative, { postId, mediaId: second as Id<"postMedia">, decorative: true, expectedSaveVersion: await f.saveVersion(postId) });
    const after = (await f.detail(postId))!;
    expect(after.images).toMatchObject({ problem: null, list: [{}, { decorative: true }] });
    // A date that was chosen for the post as it was is refused.
    expect(after.version).not.toBe(before.version);
    expect(after.seen).toBe(before.seen);
  });
  it("still lists an image whose file is gone", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-03-04" });
    const [id] = await f.images(postId, { altText: "A boat" });
    await f.t.run(async (ctx) => { const row = await ctx.db.get(id as Id<"postMedia">); await ctx.storage.delete(row!.storageId); });
    expect((await f.detail(postId))!.images).toMatchObject({ count: 1, problem: expect.stringMatching(/still stored/), list: [{ altText: "A boat", url: null }] });
  });
  it("tells a viewer only how many there are, and nothing about a post from LinkedIn", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-03-04" });
    await f.images(postId, {}, { altText: "The harbor" });
    const found = await f.publish();
    expect((await f.user.query(api.feed.detail, { id: found }))!.images).toBeNull();
    await f.t.run(async (ctx) => { for (const row of await ctx.db.query("v2BrandMemberships").collect()) await ctx.db.patch(row._id, { role: "viewer" }); });
    const seen = (await f.detail(postId))!;
    expect(seen.images).toEqual({ count: 2, problem: null, list: null });
    expect(JSON.stringify(seen)).not.toContain("The harbor");
    await expect(f.user.query(api.postMedia.list, { postId })).rejects.toThrow(/owner or editor/);
  });
});

describe("a date close to another post about the article", () => {
  const remark = (f: Awaited<ReturnType<typeof setup>>, postId: Id<"v2Posts">, scheduledDate: string, scheduledTime: string | null = "09:00") =>
    f.user.query(api.feed.dateRemark, { postId, scheduledDate, ...(scheduledTime ? { scheduledTime } : {}), timezone: zone });
  it("is said in the editor in the words of the queue, which refuses it", async () => {
    const f = await setup();
    const article = await f.article("tides");
    await f.add({ day: "2026-03-10", article });
    const postId = await f.add({ article });
    const words = "Another post promotes the same article within two weeks of that day, on Tuesday, Mar 10.";
    expect(await remark(f, postId, "2026-03-17")).toBe(`${words} You can keep this date.`);
    expect(await remark(f, postId, "2026-03-17", null)).toBe(`${words} You can keep this date.`);
    await expect(f.accept(await f.move(postId, "2026-03-17"))).rejects.toEqual(refusal(new RegExp(`^${words}$`)));
    expect(await remark(f, postId, "2026-03-24")).toBeNull();
    expect((await f.accept(await f.move(postId, "2026-03-24"))).moved).toBe(1);
  });
  it("never stops the editor from saving it, and stays in sight on the queue", async () => {
    const f = await setup();
    const article = await f.article("tides");
    await f.add({ day: "2026-03-10", article });
    const postId = await f.add({ article, day: "2026-04-14" });
    expect((await f.detail(postId))!.tooClose).toBeNull();
    await f.user.mutation(api.publishing.reschedule, { postId, scheduledDate: "2026-03-17", scheduledTime: "09:00", timezone: zone, expectedSaveVersion: await f.saveVersion(postId) });
    expect(await f.dates(postId)).toEqual(["2026-03-17"]);
    expect((await f.detail(postId))!.tooClose).toEqual({ at: Date.parse("2026-03-10T09:00:00-07:00"), within: "two weeks" });
  });
  it("is said again when an archived post comes back with its old date, on both", async () => {
    const f = await setup();
    const article = await f.article("tides");
    const postId = await f.add({ day: "2026-03-12", article });
    await f.user.mutation(api.postArchive.archive, { postId });
    await f.add({ day: "2026-03-10", article });
    expect((await f.detail(postId))!.tooClose).toBeNull();
    await f.user.mutation(api.postArchive.restore, { postId });
    expect(await f.dates(postId)).toEqual(["2026-03-12"]);
    expect((await f.detail(postId))!.tooClose).toEqual({ at: Date.parse("2026-03-10T09:00:00-07:00"), within: "two weeks" });
    expect(await remark(f, postId, "2026-03-12")).toMatch(/on Tuesday, Mar 10\. You can keep/);
  });
  it("still goes for a day without a time until that day is over", async () => {
    const f = await setup();
    const article = await f.article("tides");
    await f.add({ day: "2026-03-03", article });
    const postId = await f.add({ article });
    const { intent } = (await f.user.query(api.publishing.getCalendarItem, { postId }))!;
    for (const id of [postId, intent!._id]) await f.t.run((ctx) => ctx.db.patch(id as Id<"v2Posts">, { scheduledDate: "2026-03-02", timezone: zone }));
    const both = async () => [(await f.detail(postId))!.tooClose, await remark(f, postId, "2026-03-02", null)];
    const said = [{ at: la("2026-03-03"), within: "two weeks" }, expect.stringMatching(/on Tuesday, Mar 3\. You can keep/)];
    for (const time of ["08:00", "14:00", "23:59"]) {
      vi.setSystemTime(la("2026-03-02", time));
      expect(await both()).toEqual(said);
    }
    // With a time, it is over at that moment.
    expect(await remark(f, postId, "2026-03-02", "14:00")).toBeNull();
    vi.setSystemTime(la("2026-03-03", "00:00"));
    expect(await both()).toEqual([null, null]);
  });
  it("goes by the link in the text and by the series, and says nothing without an article or about the past", async () => {
    const f = await setup();
    const article = await f.article("tides");
    await f.add({ day: "2026-03-10", article });
    const linked = await f.add({ content: "Read it here: https://example.com/tides" });
    const placed = await f.add();
    await f.inArticleSeries(placed, article);
    expect(await remark(f, linked, "2026-03-17")).toMatch(/Mar 10/);
    expect(await remark(f, placed, "2026-03-17")).toMatch(/Mar 10/);
    expect(await remark(f, await f.add(), "2026-03-10")).toBeNull();
    expect(await remark(f, linked, "2026-02-24")).toBeNull();
    expect(await remark(f, linked, "2026-02-31")).toBeNull();
  });
  it("goes by the links that are in the editor, before they are saved", async () => {
    const f = await setup();
    const article = await f.article("tides");
    await f.add({ day: "2026-03-10", article });
    const asked = (postId: Id<"v2Posts">, ...links: string[]) => f.user.query(api.feed.dateRemark, { postId, links, scheduledDate: "2026-03-17", timezone: zone });
    const [plain, linked, placed] = [await f.add(), await f.add({ content: "Read it here: https://example.com/tides" }), await f.add()];
    await f.inArticleSeries(placed, article);
    expect(await asked(plain, "https://www.example.com/tides/?from=post")).toMatch(/Mar 10/);
    expect(await asked(plain, "https://example.com/other", "not an address")).toBeNull();
    // The link was just taken out. A place in a series stays.
    expect(await asked(linked)).toBeNull();
    expect(await asked(placed)).toMatch(/Mar 10/);
  });
  it("is said while a look-alike is still to be answered, but not about that look-alike", async () => {
    const f = await setup();
    const article = await f.article("tides");
    const text = "Why the harbor floods every spring, in five numbers. https://example.com/tides";
    const postId = await f.add({ content: text, day: "2026-03-12" });
    const found = await f.publish({ text, sentAt: NOW - DAY });
    const row = (await f.detail(postId))!;
    expect(row).toMatchObject({ need: "answer", canMove: false, question: { id: found }, tooClose: null });
    expect(await remark(f, postId, "2026-03-12")).toBeNull();
    await f.add({ day: "2026-03-10", article });
    expect((await f.detail(postId))!.tooClose).toEqual({ at: Date.parse("2026-03-10T09:00:00-07:00"), within: "two weeks" });
    expect(await remark(f, postId, "2026-03-12")).toMatch(/on Tuesday, Mar 10/);
    // It is another post after all, so that one counts too.
    await f.keep(postId, found);
    expect((await f.detail(postId))!.tooClose).toMatchObject({ within: "two weeks" });
  });
  it("leaves a look-alike out in the panel and in the editor, also one that went out from another post here", async () => {
    const text = "Why the harbor floods every spring, in five numbers. https://example.com/tides";
    for (const from of ["by hand", "with Buffer"]) {
      const f = await setup();
      await f.article("tides");
      const other = await f.add({ content: text, day: "2026-03-01" });
      if (from === "by hand") await f.mark(other, { at: NOW - DAY });
      else await f.t.run(async (ctx) => {
        const intent = (await ctx.db.query("v2PublishingIntents").withIndex("by_post", (q) => q.eq("postId", other)).first())!;
        const rest = { postId: other, intentId: intent._id, providerId: "buffer" as const, providerPostId: "real", createdAt: NOW - DAY, updatedAt: NOW - DAY };
        const lastAttemptId = await ctx.db.insert("v2PublishAttempts", {
          ...rest, userId: "owner", status: "success", idempotencyKey: "k", retryCount: 0, sanitizedResponse: {},
          submissionSnapshot: { postId: other, brandId: "corvo", channelId: "linkedin", title: "t", content: text, timezone: zone },
        });
        await ctx.db.insert("v2ProviderStates", { ...rest, status: "published", publishedAt: new Date(NOW - DAY).toISOString(), lastAttemptId });
        await ctx.db.patch(other, { status: "published" });
      });
      const postId = await f.add({ content: text, day: "2026-03-12" });
      const { question, tooClose } = (await f.detail(postId))!;
      expect(question).not.toBeNull();
      expect(question!.id).not.toBe(other);
      expect([tooClose, await remark(f, postId, "2026-03-12")]).toEqual([null, null]);
      await f.keep(postId, question!.id);
      expect((await f.detail(postId))!.tooClose).toMatchObject({ within: "two weeks" });
      expect(await remark(f, postId, "2026-03-12")).toMatch(/You can keep/);
    }
  });
  it("says nothing about a post that is out, also when its saved date is still ahead", async () => {
    const f = await setup();
    const article = await f.article("tides");
    const text = "Why the harbor floods every spring, in five numbers. https://example.com/tides";
    const postId = await f.add({ content: text, day: "2026-03-03", article });
    const url = "https://www.linkedin.com/feed/update/urn:li:share:7100000000000000001";
    await f.mark(postId, { at: NOW - 60_000, url });
    await f.importPosts({ providerPostId: "one", text, sentAt: NOW - 60_000, url });
    expect((await f.detail(postId))!.tooClose).toBeNull();
    expect(await remark(f, postId, "2026-03-03")).toBeNull();
    // It does count for the next post about the article.
    expect(await remark(f, await f.add({ article }), "2026-03-03")).toMatch(/You can keep/);
  });
  it("is nobody else's to ask", async () => {
    const f = await setup();
    const postId = await f.add();
    const other = f.t.withIdentity({ subject: "other" });
    await other.mutation(api.publishing.seedMvpWorkspace, {});
    await expect(other.query(api.feed.dateRemark, { postId, scheduledDate: "2026-03-17", timezone: zone })).rejects.toThrow(/not found/);
  });
});

describe("posted by hand", () => {
  it("knows the imported post by its address, blocks edits and deletion, and can be undone", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-02-10", approved: true });
    const rowId = await f.publish({ url: "https://www.linkedin.com/feed/update/urn:li:share:7", sentAt: la("2026-02-11") });
    await f.mark(postId, { url: "https://linkedin.com/feed/update/urn:li:share:7/?utm=1" });
    expect(await f.get(postId)).toMatchObject({ status: "published" });
    expect((await f.overview()).items).toEqual([expect.objectContaining({ id: postId, at: la("2026-02-11") })]);
    await expect(f.accept(await f.move(postId, "2026-03-03"))).rejects.toEqual(refusal(/already sent/));
    await expect(f.user.mutation(api.publishing.deletePost, { postId })).rejects.toThrow(/record must be kept/);
    await f.undo(postId);
    expect(await f.get(postId)).toMatchObject({ status: "scheduled", approvalState: "approved" });
    expect((await f.overview()).items.map((i) => i.id)).toEqual([postId, rowId]);
    await f.accept(await f.move(postId, "2026-03-03"));
  });

  it("needs a day, refuses other sites, the future, and a LinkedIn post that belongs elsewhere", async () => {
    const f = await setup();
    const [a, b] = [await f.add({ content: "The same words" }), await f.add({ content: "The same words" })];
    const mark = (args: Parameters<typeof f.mark>[1], postId = a) => f.mark(postId, args);
    await expect(mark({})).rejects.toEqual(refusal(/day it went out/));
    await expect(mark({ at: NOW + DAY })).rejects.toEqual(refusal(/day it went out/));
    await expect(mark({ at: NOW - DAY, url: "https://example.com/x" })).rejects.toEqual(refusal(/address/));
    const linkedInPostId = await f.publish({ text: "The same words", url: "https://www.linkedin.com/feed/update/urn:li:share:9" });
    await mark({ publishedId: linkedInPostId });
    await expect(mark({ url: "https://www.linkedin.com/feed/update/urn:li:share:9" }, b)).rejects.toEqual(refusal(/belongs to another/));
    const foreign = await f.publish({ channelId: "someone-else" });
    await expect(mark({ publishedId: foreign }, b)).rejects.toEqual(refusal(/not on this account/));
  });

  it("only counts for the text that was on the screen", async () => {
    const f = await setup();
    const text = "We rebuilt the whole intake flow in a week and here is exactly what broke along the way";
    const postId = await f.add({ content: text, day: "2026-02-10" });
    const linkedInPostId = await f.publish({ text });
    const { question, seen } = (await f.detail(postId))!;
    const pair = { postId, publishedId: linkedInPostId, seen: question!.seen };
    const changed = refusal(/text changed/);
    await f.t.run((ctx) => ctx.db.patch(postId, { content: `${text} today` }));
    await expect(f.user.mutation(api.feed.keepSeparate, pair)).rejects.toEqual(changed);
    await expect(f.user.mutation(api.feed.markPosted, pair)).rejects.toEqual(changed);
    await expect(f.user.mutation(api.feed.markPosted, { postId, seen: seen!, at: NOW - DAY })).rejects.toEqual(changed);
    await f.t.run(async (ctx) => { await ctx.db.patch(postId, { content: text }); await ctx.db.patch(linkedInPostId, { text: `${text} now` }); });
    await expect(f.user.mutation(api.feed.keepSeparate, pair)).rejects.toEqual(changed);
    expect(await f.get(postId)).toMatchObject({ status: "scheduled" });
    expect((await f.overview()).answer.action).toEqual({ code: "answer", id: postId });
  });

  const intake = "We rebuilt the whole intake flow in a week and here is exactly what broke along the way";
  const share = (id: number) => `https://www.linkedin.com/feed/update/urn:li:share:${id}`;
  /** What the page lists, by title or by the imported text. */
  const listed = async (f: Awaited<ReturnType<typeof setup>>) => (await f.overview()).items.map((i) => (i.kind === "linkedin" ? i.excerpt : i.title));

  it("shows a post once when the import finds it later, by its address or by its words on that day", async () => {
    const f = await setup();
    const [byUrl, byText, far] = [await f.add(), await f.add({ content: intake }), await f.add({ content: `${intake} again and again` })];
    await f.mark(byUrl, { at: NOW - DAY, url: share(1) });
    await f.mark(byText, { at: NOW - 2 * DAY });
    await f.mark(far, { at: NOW - 60 * DAY });
    const rows = await f.importPosts(
      { providerPostId: "one", text: "Other words entirely", sentAt: NOW - DAY / 2, url: `${share(1)}/` },
      { providerPostId: "two", text: intake, sentAt: NOW - 2 * DAY - 2 * 3_600_000, url: share(2) },
    );
    // Only Buffer's own record ties an imported post to a Resonate post.
    expect(rows.map((row) => row.postId)).toEqual([undefined, undefined]);
    expect((await f.overview()).items.map((i) => [i.id, i.at, i.url])).toEqual([
      [far, NOW - 60 * DAY, null], [byText, NOW - 2 * DAY, share(2)], [byUrl, NOW - DAY / 2, `${share(1)}/`],
    ]);
    const calendar = () => f.user.query(api.linkedInHistory.published, { from: NOW - 30 * DAY, to: NOW });
    expect((await calendar()).posts).toEqual([]);
    await f.undo(byUrl);
    expect((await f.overview()).items.map((i) => [i.kind, i.at])).toContainEqual(["linkedin", NOW - DAY / 2]);
    expect((await calendar()).posts.map((post) => post.text)).toEqual(["Other words entirely"]);
  });

  it("never pairs posts the owner told apart, and lets the typed address decide", async () => {
    const f = await setup();
    const monday = { providerPostId: "monday", text: `${intake} on Monday`, sentAt: NOW - 3 * DAY, url: share(1) };
    const tuesday = { providerPostId: "tuesday", text: `${intake} on Tuesday`, sentAt: NOW - 2 * DAY, url: share(2) };
    const [row] = await f.importPosts(monday);
    const postId = await f.add({ title: "Mine", content: `${intake} on Tuesday` });
    await f.keep(postId, row._id);
    await f.mark(postId, { at: NOW - 2 * DAY + 5, url: tuesday.url });
    await f.importPosts(monday);
    expect(await listed(f)).toEqual([monday.text, "Mine"]);
    await f.importPosts(monday, tuesday);
    expect(await listed(f)).toEqual([monday.text, "Mine"]);
    expect(await f.detail(postId)).toMatchObject({ url: tuesday.url, at: tuesday.sentAt });
    // The same without an address: what was told apart stays apart.
    const other = await f.add({ title: "Other", content: `${intake} on Monday` });
    for (let question = (await f.detail(other))!.question; question; question = (await f.detail(other))!.question)
      await f.keep(other, question.id);
    await f.mark(other, { at: NOW - 3 * DAY + 5 });
    expect(await listed(f)).toEqual([monday.text, "Other", "Mine"]);
    // Not even its exact address overrules the owner.
    await f.undo(other);
    await f.t.run(async (ctx) => {
      for (const known of await ctx.db.query("linkedInPosts").collect()) await ctx.db.patch(known._id, { url: undefined });
    });
    await f.mark(other, { at: NOW - 3 * DAY + 5, url: monday.url });
    await f.importPosts(monday, tuesday);
    expect(await listed(f)).toEqual([monday.text, "Other", "Mine"]);
  });

  it("drops a guess as soon as the typed address turns up", async () => {
    const f = await setup();
    const postId = await f.add({ title: "Mine", content: intake });
    // LinkedIn numbers a post differently as an activity, so this address cannot rule the first post out.
    await f.mark(postId, { at: NOW - 2 * DAY, url: "https://www.linkedin.com/posts/me_we-share-3-tips-activity-77-AbCd" });
    const look = { providerPostId: "look", text: `${intake} indeed`, sentAt: NOW - 2 * DAY - 2 * 3_600_000, url: share(1) };
    await f.importPosts(look);
    expect(await listed(f)).toEqual(["Mine"]);
    const real = { providerPostId: "real", text: `${intake} again`, sentAt: NOW - DAY, url: "https://www.linkedin.com/feed/update/urn:li:activity:77/" };
    await f.runImport([look, real], true);
    expect(await listed(f)).toEqual([look.text, "Mine"]);
    expect(await f.detail(postId)).toMatchObject({ at: NOW - DAY, url: real.url });
  });

  it("shows both when an address says they are different, or when one could be two", async () => {
    const f = await setup();
    await f.mark(await f.add({ title: "Mine", content: intake }), { at: NOW - 2 * DAY + 5, url: share(2) });
    await f.importPosts({ providerPostId: "look", text: intake, sentAt: NOW - 2 * DAY, url: share(1) });
    expect(await listed(f)).toEqual([intake, "Mine"]);
    const g = await setup();
    await g.mark(await g.add({ title: "Mine", content: intake }), { at: NOW - 2 * DAY + 5 });
    await g.importPosts(
      { providerPostId: "a", text: intake, sentAt: NOW - 2 * DAY }, { providerPostId: "b", text: `${intake} today`, sentAt: NOW - 2 * DAY + 3_600_000 },
    );
    expect(await listed(g)).toEqual([intake, "Mine", `${intake} today`]);
    const h = await setup();
    for (const title of ["One", "Two"]) await h.mark(await h.add({ title, content: `${intake} ${title}` }), { at: NOW - DAY + 5 });
    await h.importPosts({ providerPostId: "one", text: intake, sentAt: NOW - DAY });
    expect((await listed(h)).sort()).toEqual(["One", "Two", intake]);
  });

  it("shows a post that is out even when its draft was still hidden", async () => {
    const f = await setup();
    const hidden = async (title: string) => {
      const postId = await f.add({ title, content: `${intake} ${title}` });
      await f.t.run((ctx) => ctx.db.patch(postId, { variantReviewStatus: "pending" }));
      return postId;
    };
    const [marked, joined] = [await hidden("Marked"), await hidden("Joined")];
    expect(await listed(f)).toEqual([]);
    await f.mark(marked, { at: NOW - DAY });
    await f.publish({ text: `${intake} Marked`, sentAt: NOW - DAY - 60_000 });
    expect(await listed(f)).toEqual(["Marked"]);
    // An import that belongs to a hidden draft by Buffer’s own id is a publication too.
    await f.publish({ text: "Something Buffer sent", sentAt: NOW - 2 * DAY, postId: joined });
    expect(await listed(f)).toHaveLength(2);
    expect((await f.overview()).answer.counts.live).toBe(2);
    // The calendar lists each once too: as the imported post while the draft is not on it, as the Resonate post after that.
    const imported = async () => (await f.user.query(api.linkedInHistory.published, { from: NOW - 30 * DAY, to: NOW })).posts.length;
    const own = async () => (await f.user.query(api.publishing.listCalendarItems, {})).filter((row) => !row.postedCopy).length;
    expect([await imported(), await own()]).toEqual([2, 0]);
    const intentOf = (postId: Id<"v2Posts">) => f.t.run(async (ctx) =>
      (await ctx.db.query("v2PublishingIntents").withIndex("by_post", (q) => q.eq("postId", postId)).first())!._id);
    for (const postId of [marked, joined]) await f.t.run((ctx) => ctx.db.patch(postId, { variantReviewStatus: undefined }));
    expect([await imported(), await own()]).toEqual([0, 2]);
    const intentId = await intentOf(joined);
    await f.t.run((ctx) => ctx.db.patch(intentId, { placement: "unplaced" }));
    expect([await imported(), await own()]).toEqual([1, 1]);
    // A repeat is not an entry of its own, so it stands for nothing when the first one is hidden.
    const content = "Quite another story, about calendars and what they leave out";
    const row = await f.publish({ text: content, sentAt: NOW - 3 * DAY });
    const [first, second] = [await f.add({ content }), await f.add({ content })];
    await f.mark(first, { publishedId: row });
    await f.mark(second, { publishedId: (await f.detail(second))!.question!.id });
    expect([await imported(), await own()]).toEqual([1, 2]);
    await f.t.run((ctx) => ctx.db.patch(first, { variantReviewStatus: "pending" }));
    expect([await imported(), await own()]).toEqual([2, 1]);
  });

  it("keeps a published post on the calendar when its series is archived", async () => {
    const f = await setup();
    const postId = await f.add();
    await f.inArticleSeries(postId, await f.article("a"));
    await f.publish({ postId });
    const imported = async () => (await f.user.query(api.linkedInHistory.published, { from: NOW - 30 * DAY, to: NOW })).posts.length;
    expect(await imported()).toBe(0);
    await f.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("postSeries").first())!._id, { archivedAt: NOW }));
    expect((await f.user.query(api.publishing.listCalendarItems, {})).map((row) => row.post._id)).not.toContain(postId);
    expect(await imported()).toBe(1);
  });

  it("shows how a post was published to nobody but its owner", async () => {
    const f = await setup();
    const postId = await f.add();
    await f.mark(postId, { at: NOW - DAY });
    const other = f.t.withIdentity({ subject: "other" });
    await other.mutation(api.publishing.seedMvpWorkspace, {});
    const trail = (who: Pick<Owner, "query">) => who.query(api.publishing.getPostAuditTrail, { postId });
    expect((await trail(f.user)).auditEvents.length).toBeGreaterThan(0);
    expect(await trail(other)).toEqual({ attempts: [], auditEvents: [] });
  });

  it("believes the import over a send that was never settled", async () => {
    const f = await setup();
    const postId = await f.add({ over: { status: "submitted" } });
    await f.t.run(async (ctx) => {
      const intentId = (await ctx.db.query("v2PublishingIntents").first())!._id;
      await ctx.db.insert("v2PublishAttempts", {
        userId: "owner", postId, intentId, providerId: "buffer", status: "ambiguous", idempotencyKey: "k", retryCount: 0, sanitizedResponse: {},
        providerPostId: "sent", createdAt: NOW - DAY, updatedAt: NOW - DAY,
        submissionSnapshot: { postId, brandId: "corvo", channelId: "linkedin", title: "", content: "Some words", timezone: zone },
      });
    });
    expect(await f.detail(postId)).toMatchObject({ status: "needs-check" });
    await f.publish({ postId, providerPostId: "sent", sentAt: NOW - DAY });
    expect(await f.detail(postId)).toMatchObject({ status: "live", need: null, at: NOW - DAY });
    expect((await f.overview()).items).toHaveLength(1);
  });

  it("asks about a draft with the same text as a marked post, and shows a repeat once", async () => {
    const f = await setup();
    const [out, twin, repeat] = [
      await f.add({ content: intake, title: "The original" }), await f.add({ content: intake, day: "2026-03-04" }), await f.add({ content: intake, day: "2026-03-05" }),
    ];
    await f.mark(out, { at: NOW - DAY });
    const { question } = (await f.detail(twin))!;
    expect(question).toMatchObject({ text: intake, at: NOW - DAY, from: "The original", coming: false });
    await f.keep(repeat, question!.id);
    expect(await f.detail(repeat)).toMatchObject({ question: null, status: "not-confirmed" });
    await f.mark(twin, { publishedId: question!.id });
    // One publication, shown once. The repeat has nothing left to do.
    expect(await f.get(twin)).toMatchObject({ status: "published" });
    expect((await f.overview()).items.map((i) => i.id)).toEqual([out, repeat]);
    const calendar = (postId: Id<"v2Posts">) => f.user.query(api.publishing.getCalendarItem, { postId });
    expect(await calendar(out)).toMatchObject({ postedAt: NOW - DAY, postedCopy: false });
    expect(await calendar(twin)).toMatchObject({ postedAt: NOW - DAY, postedCopy: true });
  });

  it("asks again when the import finds the same text, because that is another record", async () => {
    const f = await setup();
    const [out, repeat] = [await f.add({ content: intake }), await f.add({ content: intake, day: "2026-03-05" })];
    await f.mark(out, { at: NOW - DAY });
    await f.keep(repeat, (await f.detail(repeat))!.question!.id);
    const [row] = await f.importPosts({ providerPostId: "one", text: intake, sentAt: NOW - DAY });
    expect((await f.detail(repeat))!.question).toMatchObject({ id: row._id });
    await f.keep(repeat, row._id);
    expect(await f.detail(repeat)).toMatchObject({ question: null });
    await f.importPosts({ providerPostId: "one", text: intake, sentAt: NOW - DAY });
    expect(await f.detail(repeat)).toMatchObject({ question: null });
  });

  it("keeps comparing with the marked text when LinkedIn returns none, or another one", async () => {
    const f = await setup();
    await f.mark(await f.add({ content: intake }), { at: NOW - DAY, url: share(1) });
    const twin = await f.add({ content: intake, day: "2026-03-05" });
    for (const text of ["", "Something the owner rewrote on LinkedIn afterwards, with other words in it"]) {
      await f.importPosts({ providerPostId: "one", text, sentAt: NOW - DAY, url: share(1) });
      expect((await f.detail(twin))!.question).toMatchObject({ text: intake });
    }
  });

  it("asks about a post that is only a link, or only a symbol", async () => {
    const f = await setup();
    const link = await f.add({ content: "https://www.example.com/a/?utm=1", day: "2026-03-05" });
    const symbol = await f.add({ content: "🎉🎉", day: "2026-03-06" });
    const other = await f.add({ content: "https://example.com/b", day: "2026-03-07" });
    const shared = await f.publish({ text: "https://lnkd.in/x", links: [{ url: "https://lnkd.in/x", target: "https://example.com/a", tries: 1 }] });
    const party = await f.publish({ text: "🎉🎉" });
    expect((await f.detail(link))!.question).toMatchObject({ id: shared });
    expect((await f.detail(symbol))!.question).toMatchObject({ id: party });
    expect((await f.detail(other))!.question).toBeNull();
    // Two posts without a word or a link have nothing in common.
    expect((await f.detail(await f.add({ content: "🚀" })))!.question).toBeNull();
  });

  it.each([
    ["one word added", "Our second field guide is live", true],
    ["one word left out", "Our guide is live", true],
    ["one word changed", "Our field guide was live", true],
    ["two words added", "Our second new field guide is live", false],
    ["two words changed", "Our garden guide was live", false],
  ])("asks about a short post that is nearly the same: %s", async (_, content, asks) => {
    const f = await setup();
    await f.publish({ text: "Our field guide is live" });
    expect(Boolean((await f.detail(await f.add({ content })))!.question)).toBe(asks);
  });

  it("asks about a post that is only a link while nobody knows where its short link leads", async () => {
    const f = await setup();
    const link = await f.add({ content: "https://example.com/a", day: "2026-03-05" });
    const row = await f.publish({ text: "https://lnkd.in/x", links: [{ url: "https://lnkd.in/x", tries: 3 }] });
    expect((await f.detail(link))!.question).toMatchObject({ id: row });
    await f.t.run((ctx) => ctx.db.patch(row, { links: [{ url: "https://lnkd.in/x", target: "https://example.com/b", tries: 3 }] }));
    expect((await f.detail(link))!.question).toBeNull();
  });

  it("takes an answer only for the draft and the record it was given for", async () => {
    const f = await setup();
    const [a, b] = [await f.add({ content: intake }), await f.add({ content: intake })];
    const [one, two] = [await f.publish({ text: intake }), await f.publish({ text: intake })];
    const { id, seen } = (await f.detail(a))!.question!;
    const other = id === one ? two : one;
    const stale = refusal(/text changed/);
    await expect(f.user.mutation(api.feed.keepSeparate, { postId: b, publishedId: id, seen })).rejects.toEqual(stale);
    await expect(f.user.mutation(api.feed.keepSeparate, { postId: a, publishedId: other, seen })).rejects.toEqual(stale);
    await expect(f.user.mutation(api.feed.markPosted, { postId: b, publishedId: id, seen })).rejects.toEqual(stale);
    await expect(f.user.mutation(api.feed.markPosted, { postId: b, at: NOW - DAY, seen: (await f.detail(a))!.seen! })).rejects.toEqual(stale);
    await f.user.mutation(api.feed.keepSeparate, { postId: a, publishedId: id, seen });
  });

  it("does not take an address the owner said is a different post", async () => {
    const f = await setup();
    const postId = await f.add({ content: intake });
    const row = await f.publish({ text: intake, url: share(4) });
    await f.keep(postId, row);
    await expect(f.mark(postId, { url: share(4) })).rejects.toEqual(refusal(/is a different one/));
    await f.mark(postId, { at: NOW - DAY });
  });

  it("opens a post that is older than the ones the page lists", async () => {
    const f = await setup();
    const old = await f.add({ content: intake });
    const row = await f.publish({ text: intake });
    await f.t.run(async (ctx) => {
      const { _id, _creationTime, ...post } = (await ctx.db.get(old))!;
      for (let i = 0; i < 300; i++) await ctx.db.insert("v2Posts", { ...post, content: `Filler ${i}` });
    });
    expect((await f.overview()).items.some((item) => item.id === old)).toBe(false);
    expect((await f.detail(old))!.question).toMatchObject({ id: row });
    await f.keep(old, row);
    expect((await f.detail(old))!.question).toBeNull();
  });

  it("counts every day LinkedIn reports, whatever looks like the same post", async () => {
    const f = await setup();
    vi.setSystemTime(NOW + DAY);
    await f.user.mutation(api.feed.saveCadence, {
      brandId: "corvo", cadence: { perWeek: 2, weekdays: [3, 4], time: "09:00", timezone: zone },
    });
    await f.add({ day: "2026-02-10", approved: true });
    // Marked for Monday, found on Tuesday: one of the two days may be wrong, so both stay listed.
    await f.mark(await f.add({ title: "Out", content: intake }), { at: NOW });
    await f.publish({ text: intake, sentAt: NOW + DAY - 60_000 });
    const page = await f.overview();
    expect(page.weeks[0]).toMatchObject({ covered: 2, open: 0 });
    expect(page.suggestions.map((s) => s.at)).toEqual([la("2026-03-11", "08:00")]);
    expect(await listed(f)).toHaveLength(3);
  });

  it("rests an article that only the imported text names", async () => {
    const f = await setup();
    const article = await f.article("a");
    const links = [{ url: "https://lnkd.in/x", target: "https://example.com/a", tries: 1 }];
    // The list pairs the two by their words and their day, and shows one.
    await f.mark(await f.add({ title: "Out", content: intake }), { at: NOW - 60_000 });
    await f.publish({ text: intake, sentAt: la("2026-03-02", "07:00"), links });
    expect(await listed(f)).toEqual(["Out"]);
    const again = await f.add({ day: "2026-02-10", approved: true, article });
    await expect(f.accept(await f.move(again, "2026-03-05"))).rejects.toEqual(refusal(/same article/));
    await expect(f.accept(await f.move(await f.add(), "2026-03-02"))).rejects.toEqual(refusal(/already goes out/));
    expect((await f.overview()).suggestions.map((s) => s.at)).toEqual([la("2026-03-17", "08:00")]);
  });

  it("shows nothing that was imported once the link has lapsed", async () => {
    const f = await setup();
    const postId = await f.add({ content: intake });
    const row = await f.publish({ text: intake, url: share(4), metrics: { impressions: 120 } });
    await f.mark(postId, { publishedId: row });
    await f.t.run((ctx) => ctx.db.patch(row, { url: share(5), sentAt: NOW - 3 * DAY, metrics: { impressions: 500 } }));
    expect(await f.detail(postId)).toMatchObject({ at: NOW - 3 * DAY, url: share(5), impressions: 500 });
    await f.rejoin();
    // Only what was known when it was marked.
    expect(await f.detail(postId)).toMatchObject({ at: NOW - DAY, url: share(4), impressions: null });
    expect(await f.user.query(api.publishing.getCalendarItem, { postId })).toMatchObject({ postedAt: NOW - DAY });
    await f.undo(postId);
  });

  it("goes by the real day of a marked post when deciding whether it is recent", async () => {
    const f = await setup();
    const [out, twin] = [await f.add({ content: intake }), await f.add({ content: intake, day: "2026-03-05" })];
    await f.mark(out, { at: NOW - 200 * DAY, url: share(6) });
    expect((await f.detail(twin))!.question).toBeNull();
    const row = await f.publish({ text: "Rewritten on LinkedIn, so only the marked text is alike", url: share(6), sentAt: NOW - 20 * DAY });
    await f.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("manualPublications").first())!._id, { publishedId: row }));
    expect((await f.detail(twin))!.question).toMatchObject({ text: intake, at: NOW - 20 * DAY });
  });

  it("lists one publication once, however many posts were marked as it", async () => {
    const f = await setup();
    const row = await f.publish({ text: intake });
    const [first, second] = [await f.add({ title: "First", content: intake }), await f.add({ title: "Second", content: intake })];
    // Both pages were open with the same question before either was answered.
    const seen = await Promise.all([first, second].map(async (postId) => ({ postId, publishedId: row, seen: (await f.detail(postId))!.question!.seen })));
    for (const answer of seen) await f.user.mutation(api.feed.markPosted, answer);
    expect(await listed(f)).toEqual(["First"]);
    await f.undo(first);
    expect(await listed(f)).toEqual(["Second", "First"]);
    // The same when Buffer's own record already ties it to another post.
    const g = await setup();
    const [sent, twin] = [await g.add({ title: "Sent", over: { status: "published" } }), await g.add({ title: "Twin", content: intake })];
    await g.mark(twin, { publishedId: await g.publish({ text: intake, postId: sent }) });
    expect(await g.user.query(api.publishing.getCalendarItem, { postId: twin })).toMatchObject({ postedCopy: true });
    expect(await listed(g)).toEqual(["Sent"]);
  });

  it("sends nothing when there are more recent posts than it can compare", async () => {
    const f = await setup();
    const [out, twin] = [await f.add({ content: intake }), await f.add({ content: intake, day: "2026-03-05" })];
    await f.mark(out, { at: NOW - 170 * DAY });
    const more = (count: number, at: number) => f.t.run(async (ctx) => {
      const { _id, _creationTime, ...receipt } = (await ctx.db.query("manualPublications").first())!;
      for (let i = 0; i < count; i++) await ctx.db.insert("manualPublications", { ...receipt, text: `Filler ${i}`, at });
    });
    const hold = () => f.t.run(async (ctx) => publicationHold(ctx, (await ctx.db.get(twin))!));
    // Hundreds of newer records do not push the one that matters out of sight, and old ones do not count.
    await more(999, NOW - DAY);
    await more(5, NOW - 600 * DAY);
    expect(await hold()).toMatchObject({ code: "asked" });
    expect((await f.overview()).complete).toBe(true);
    await more(1, NOW - DAY);
    expect(await hold()).toEqual({ code: "too-many" });
    expect((await f.overview()).complete).toBe(false);
  }, 20_000);

  it("is not stopped by what other people, brands or channels sent", async () => {
    const f = await setup();
    const postId = await f.add();
    await f.t.run(async (ctx) => {
      const intentId = (await ctx.db.query("v2PublishingIntents").first())!._id;
      const row = {
        postId, intentId, status: "success" as const, idempotencyKey: "k", retryCount: 0, sanitizedResponse: {}, updatedAt: NOW,
        submissionSnapshot: { postId, brandId: "corvo" as const, channelId: "linkedin" as const, title: "", content: "Something else", timezone: zone },
      };
      for (let i = 0; i < 340; i++) {
        const createdAt = i % 2 ? NOW - DAY : NOW - 300 * DAY;
        await ctx.db.insert("v2PublishAttempts", { ...row, userId: "other", providerId: "buffer", createdAt });
        await ctx.db.insert("v2PublishAttempts", { ...row, userId: "owner", providerId: "github-pr", createdAt });
        await ctx.db.insert("v2PublishAttempts", {
          ...row, userId: "owner", providerId: "buffer", createdAt, submissionSnapshot: { ...row.submissionSnapshot, brandId: "personal" },
        });
        await ctx.db.insert("v2ProviderStates", { postId, intentId, providerId: "buffer", status: "published", lastCheckedAt: NOW, createdAt, updatedAt: NOW });
      }
    });
    const read = await f.t.run(async (ctx) => {
      const found = await recentCopies(ctx, "owner", "corvo", null);
      return { complete: found.complete, copies: found.copies.length };
    });
    expect(read).toEqual({ complete: true, copies: 0 });
  }, 20_000);

  it("takes back one record and leaves the others as they were", async () => {
    const f = await setup();
    const [out, twin] = [await f.add({ title: "Original", content: intake, day: "2026-03-04" }), await f.add({ title: "Twin", content: intake, day: "2026-03-05" })];
    const packet = async (postId: Id<"v2Posts">) => f.t.run(async (ctx) => (await reviewRow(ctx, (await ctx.db.get(postId))!)).reviewVersion);
    const calendar = (postId: Id<"v2Posts">) => f.user.query(api.publishing.getCalendarItem, { postId });
    const clean = await packet(twin);
    // The review of a post that was never marked has these seven parts, and a mark on another post adds none.
    expect(JSON.parse(clean)).toHaveLength(7);
    await f.mark(out, { at: NOW - 3 * DAY, url: share(1) });
    expect(await packet(twin)).toBe(clean);
    await f.mark(twin, { publishedId: (await f.detail(twin))!.question!.id });
    const marked = await packet(twin);
    expect(marked).not.toBe(clean);
    // The import corrects the day of the original, and with it the day of its repeat.
    await f.importPosts({ providerPostId: "one", text: intake, sentAt: NOW - 2 * DAY, url: share(1) });
    expect(await calendar(twin)).toMatchObject({ postedAt: NOW - 2 * DAY, postedCopy: true });
    expect(await packet(twin)).not.toBe(marked);
    const old = (await f.detail(out))!.receipt!;
    await f.undo(out);
    // The twin was marked too, so it now stands for the publication itself.
    expect(await f.get(out)).toMatchObject({ status: "scheduled" });
    expect(await calendar(twin)).toMatchObject({ postedAt: NOW - 2 * DAY, postedCopy: false });
    // One post went out, so one is listed: not the twin and the imported one beside it.
    expect((await listed(f)).filter((title) => title !== "Original")).toEqual(["Twin"]);
    expect((await f.detail(out))!.question).toMatchObject({ from: "Twin" });
    // Marked again: an old page cannot undo the new record.
    await f.mark(out, { publishedId: (await f.detail(out))!.question!.id });
    await expect(f.user.mutation(api.feed.undoPosted, { postId: out, receipt: old })).rejects.toEqual(refusal(/changed since/));
    await f.undo(twin);
    expect(await packet(twin)).toBe(clean);
    // It was marked as the twin was, but it stands for the publication, not for the record that is gone.
    expect(await calendar(out)).toMatchObject({ postedAt: NOW - 2 * DAY, postedCopy: false });
    expect((await listed(f)).sort()).toEqual(["Original", "Twin"]);
  });

  it("lets a repeat stand for the post once the first record is taken back", async () => {
    const f = await setup();
    const [out, twin] = [await f.add({ title: "Original", content: intake }), await f.add({ title: "Twin", content: intake })];
    await f.mark(out, { at: NOW - DAY });
    await f.mark(twin, { publishedId: (await f.detail(twin))!.question!.id });
    expect(await listed(f)).toEqual(["Original"]);
    await f.undo(out);
    expect(await f.detail(twin)).toMatchObject({ status: "live", at: NOW - DAY });
    // The same when an import had already found it, under words that no longer look alike.
    const g = await setup();
    const [first, second] = [await g.add({ title: "First", content: intake }), await g.add({ title: "Second", content: intake })];
    await g.publish({ text: "Rewritten on LinkedIn since", url: share(8), sentAt: NOW - 2 * DAY });
    await g.mark(first, { url: share(8) });
    await g.mark(second, { publishedId: (await g.detail(second))!.question!.id });
    await g.undo(first);
    expect((await listed(g)).sort()).toEqual(["First", "Second"]);
    expect(await g.detail(second)).toMatchObject({ status: "live", at: NOW - 2 * DAY });
  });

  it("leaves archived posts out, dates none of them, and keeps a published one from being archived", async () => {
    const f = await setup();
    const [inside, shared] = [await f.add({ title: "Inside" }), await f.add({ title: "Shared", content: intake })];
    await f.publish({ text: intake });
    const series = async (title: string, posts: Id<"v2Posts">[]) => {
      const seriesId = await f.user.mutation(api.series.create, { brandId: "corvo", title, kind: "sequence" }) as Id<"postSeries">;
      await f.t.run(async (ctx) => {
        const entryId = await ctx.db.insert("seriesEntries", { kind: "sequence", partId: "one", key: "one", seriesId, sequence: 1, companionPostIds: posts });
        for (const postId of posts) await ctx.db.insert("seriesPostLinks", { seriesId, entryId, postId });
      });
      return seriesId;
    };
    const old = await series("Old", [inside, shared]);
    await series("Current", [shared]);
    expect((await listed(f)).sort()).toEqual(["Inside", "Shared", expect.stringContaining("We rebuilt")].sort());
    await f.user.mutation(api.series.archive, { seriesId: old });
    const page = await f.overview();
    // A post that another series still uses stays visible, but it cannot be dated or sent.
    expect(page.items.filter((i) => i.kind === "post")).toEqual([expect.objectContaining({ title: "Shared", canMove: false, question: null })]);
    expect(page.candidates).toEqual([]);
    for (const postId of [inside, shared]) {
      await expect(f.accept(await f.move(postId, "2026-03-03"))).rejects.toEqual(refusal(/archived series/));
      await expect(f.mark(postId, { at: NOW - DAY })).rejects.toEqual(refusal(/archived series/));
    }
    const out = await f.add({ title: "Out" });
    const published = await series("Published", [out]);
    await f.mark(out, { at: NOW - DAY });
    await expect(f.user.mutation(api.series.archive, { seriesId: published }))
      .rejects.toThrow(/publishing history/);
  });

  it("still finds the publication when the first record is taken back before the import", async () => {
    const f = await setup();
    const [first, second, third, fourth, draft] = await Promise.all(["First", "Second", "Third", "Fourth", "Draft"].map((title) => f.add({ title, content: intake })));
    await f.mark(first, { url: share(9), at: NOW - 181 * DAY + 60_000 + 2 * DAY });
    // Two pages were open with the question about the first.
    const answer = async (postId: Id<"v2Posts">) => {
      const { question } = (await f.detail(postId))!;
      return { postId, publishedId: question!.id, seen: question!.seen };
    };
    for (const said of await Promise.all([second, third].map(answer))) await f.user.mutation(api.feed.markPosted, said);
    // This one is asked about a post that is itself a repeat.
    await f.mark(fourth, { publishedId: (await f.detail(fourth))!.question!.id });
    const points = await f.t.run(async (ctx) => (await Promise.all([second, third, fourth].map((id) => manualPublication(ctx, id)))).map((row) => row!.publishedId));
    expect(points[1]).toBe(points[0]);
    expect(points[2]).not.toBe(points[0]);
    await f.undo(first);
    // The next one stands for it now, and the others are repeats of that one.
    const states = async () => Promise.all([second, third, fourth].map(async (postId) => (await f.detail(postId))!.status));
    expect(await states()).toEqual(["live", "hidden", "hidden"]);
    // Both days are more than half a year ago until the import knows better, and LinkedIn returns other words.
    vi.setSystemTime(NOW + 3 * DAY);
    expect((await f.detail(draft))!.question).toBeNull();
    await f.importPosts({ providerPostId: "one", text: "Rewritten on LinkedIn since then", sentAt: NOW - 170 * DAY, url: share(9) });
    expect((await f.detail(draft))!.question).toMatchObject({ text: intake, at: NOW - 170 * DAY });
    await f.undo(second);
    expect(await f.detail(third)).toMatchObject({ status: "live", at: NOW - 170 * DAY });
    expect((await states()).slice(1)).toEqual(["live", "hidden"]);
  });

  it("undoes only the record that was on the screen", async () => {
    const f = await setup();
    const postId = await f.add();
    await f.mark(postId, { at: NOW - 3 * DAY });
    const old = (await f.detail(postId))!.receipt!;
    await f.undo(postId);
    await f.mark(postId, { at: NOW - DAY });
    await expect(f.user.mutation(api.feed.undoPosted, { postId, receipt: old })).rejects.toEqual(refusal(/changed since/));
    expect(await f.detail(postId)).toMatchObject({ status: "live", at: NOW - DAY });
  });

  it("is out on the older screens too, and cannot be sent", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-03-04", approved: true });
    const send = () => f.t.query(internal.publishing.getBufferSubmissionContext, { postId, userId: "owner" });
    expect((await send()).reason).not.toMatch(/already published/);
    await f.mark(postId, { at: NOW - DAY });
    expect(await send()).toMatchObject({ eligible: false, reason: expect.stringMatching(/already published/) });
    const item = (await f.user.query(api.publishing.getCalendarItem, { postId }))!;
    expect(deliverySummary([item as never])).toMatchObject({ published: 1, notSubmitted: 0 });
    expect(deliverySummary([{ ...item, postedCopy: true } as never])).toMatchObject({ published: 0, notSubmitted: 0 });
  });

  it("shows the real day on the calendar, and the planned one again after undo", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-02-10" });
    const row = () => f.user.query(api.publishing.getCalendarItem, { postId });
    expect((await row())?.postedAt).toBeNull();
    await f.mark(postId, { at: la("2026-02-11", "07:00") });
    expect(await row()).toMatchObject({ postedAt: la("2026-02-11", "07:00"), post: { scheduledDate: "2026-02-10" } });
    await f.undo(postId);
    expect((await row())?.postedAt).toBeNull();
  });

  it("gives back the place it held in Buffer", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-03-03" });
    const slot = await f.t.run(async (ctx) => {
      const seriesId = await ctx.db.insert("postSeries", { kind: "article", userId: "owner", brandId: "corvo", title: "S", revision: 1, createdAt: 1, updatedAt: 1 });
      return ctx.db.insert("queueReservations", {
        userId: "owner", brandId: "corvo", identity: "page", channelId: "page", organizationId: "org", seriesId, postId, status: "reserved",
        actor: "owner", updatedAt: 1,
      });
    });
    await f.mark(postId, { at: NOW - DAY });
    expect(await f.t.run((ctx) => ctx.db.get(slot))).toMatchObject({ status: "released" });
  });

  it("keeps a record that arrived while it was marked, and refuses to mark a send that is not settled", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-02-10", approved: true });
    await f.mark(postId, { at: NOW - DAY });
    const state = (status: string) => f.t.run(async (ctx) => {
      const intent = (await ctx.db.query("v2PublishingIntents").withIndex("by_post", (q) => q.eq("postId", postId)).first())!;
      await ctx.db.insert("v2ProviderStates", {
        postId, intentId: intent._id, providerId: "buffer", status, providerPostId: "real", createdAt: NOW, updatedAt: NOW,
      } as never);
      await ctx.db.patch(postId, { status: status as never });
    });
    await state("queued");
    await f.undo(postId);
    expect(await f.get(postId)).toMatchObject({ status: "queued" });
    expect(await f.detail(postId)).toMatchObject({ receipt: null });
    await expect(f.mark(postId, { at: NOW - DAY })).rejects.toEqual(refusal(/record of sending/));
  });

  it("can be undone after the account link has lapsed, but not answered", async () => {
    const f = await setup();
    const postId = await f.add({ content: "The same words" });
    const linkedInPostId = await f.publish({ text: "The same words" });
    await f.mark(postId, { publishedId: linkedInPostId });
    await f.rejoin();
    expect(await f.overview()).toMatchObject({ linked: false, linkAgain: true });
    await f.undo(postId);
    expect(await f.get(postId)).toMatchObject({ status: "draft" });
    await expect(f.mark(postId, { publishedId: linkedInPostId })).rejects.toEqual(refusal(/not on this account/));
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
    return { ...f, publish, ...ownerAnswers(f.user) };
  };

  it("stops a confirmed send at every step, before anything reaches Buffer", async () => {
    const f = await fixture();
    await f.mark(f.postId, { at: Date.now() - DAY });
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
    await f.keep(f.postId, row);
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

  it("stops at the last check when a draft with the same text is marked as published after the claim", async () => {
    const f = await fixture();
    const text = "An update about something new";
    await f.t.run((ctx) => ctx.db.patch(f.postId, { content: text }));
    const { postId: twin } = await f.user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "linkedin", title: "Twin", content: text, timezone: zone,
    });
    const { reviewed } = await f.read();
    f.service.beforeCreate = () => f.mark(twin, { at: Date.now() - DAY });
    expect((await f.confirm(reviewed!)).outcome).not.toBe("scheduled");
    expect(f.service.creates).toEqual([]);
    // Sending it again on purpose is still possible.
    await f.keep(f.postId, (await f.user.query(api.feed.detail, { id: f.postId }))!.question!.id);
    expect((await f.read()).checks.some((check) => check.id === "already-published")).toBe(false);
  });

  it("compares with what Resonate itself sent, before any import has seen it", async () => {
    const f = await fixture();
    // The text Buffer gets includes the hashtags, so the twin has them too.
    const twinOf = async (title: string) => {
      const { postId } = await f.user.mutation(api.publishing.createPostWithIntent, {
        brandId: "corvo", channelId: "linkedin", title, content: "An update about something new", timezone: zone,
      });
      return postId;
    };
    await f.t.run((ctx) => ctx.db.patch(f.postId, { content: "An update about something new" }));
    const [twin, other] = [await twinOf("Twin"), await twinOf("Other")];
    const page = (id: string) => f.user.query(api.feed.detail, { id });
    const hold = (postId: Id<"v2Posts">) => f.t.run(async (ctx) => publicationHold(ctx, (await ctx.db.get(postId))!));
    expect(await hold(twin)).toBeNull();
    // From the moment it is claimed, not only once Buffer has answered.
    let during: unknown;
    f.service.beforeCreate = async () => { during = await hold(twin); };
    expect((await f.confirm((await f.read()).reviewed!)).outcome).toBe("scheduled");
    expect(during).toMatchObject({ code: "asked", match: { postId: f.postId, coming: true } });
    expect(await hold(f.postId)).toBeNull();
    const { question } = (await page(twin))!;
    expect(question).toMatchObject({ coming: true, at: Date.parse("2035-09-03T21:30:00.000Z"), from: "A post" });
    // It is not out, so nothing can be the same as it yet.
    await expect(f.mark(twin, { publishedId: question!.id })).rejects.toEqual(refusal(/not gone out yet/));
    await f.keep(other, question!.id);
    expect(await hold(other)).toBeNull();
    const state = (patch: Record<string, unknown>) => f.t.run(async (ctx) => {
      const row = (await ctx.db.query("v2ProviderStates").withIndex("by_post", (q) => q.eq("postId", f.postId)).first())!;
      await ctx.db.patch(row._id, patch);
    });
    await state({ status: "cancelled" });
    expect(await hold(twin)).toBeNull();
    const publishedUrl = "https://www.linkedin.com/feed/update/urn:li:share:5";
    await state({ status: "published", publishedAt: new Date(Date.now() - 60_000).toISOString(), publishedUrl });
    expect((await page(twin))!.question).toMatchObject({ coming: false, url: publishedUrl });
    // The answer still stands for what was compared. The imported copy is another record, so it is asked about once.
    expect(await hold(other)).toBeNull();
    const row = await f.publish((await page(f.postId))!.text);
    await f.t.run((ctx) => ctx.db.patch(row, { postId: f.postId }));
    expect(await hold(other)).toMatchObject({ code: "asked", match: { id: row } });
    await f.keep(other, row);
    expect(await hold(other)).toBeNull();
    // Edited on LinkedIn afterwards: the answer about the text that was sent says nothing about this one.
    await f.t.run((ctx) => ctx.db.patch(row, { text: "An update about something new, now on LinkedIn" }));
    await f.t.run((ctx) => ctx.db.patch(other, { content: "An update about something new, now on LinkedIn" }));
    expect(await hold(other)).toMatchObject({ code: "asked" });
    await f.t.run((ctx) => ctx.db.patch(other, { content: "An update about something new" }));
    await f.t.run(async (ctx) => ctx.db.patch(row, { text: (await ctx.db.query("v2PublishAttempts").first())!.submissionSnapshot.content }));
    await expect(f.mark(other, { at: Date.now() - DAY, url: publishedUrl })).rejects.toEqual(refusal(/belongs to another/));
    await f.mark(twin, { publishedId: question!.id });
    expect((await page(twin))!.status).toBe("hidden");
    await f.undo(twin);
    expect((await page(f.postId))!.status).toBe("live");
  });

  it.each([
    ["one that was never settled", new Error("The connection dropped"), true],
    ["one that Buffer refused", { message: "Rejected" }, false],
  ])("counts a failed send only when it may still be out: %s", async (_, answer, counts) => {
    const f = await fixture();
    await f.t.run((ctx) => ctx.db.patch(f.postId, { content: "An update about something new" }));
    const { postId: twin } = await f.user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "linkedin", title: "Twin", content: "An update about something new", timezone: zone,
    });
    const hold = () => f.t.run(async (ctx) => publicationHold(ctx, (await ctx.db.get(twin))!));
    f.service.create = answer;
    expect((await f.confirm((await f.read()).reviewed!)).outcome).not.toBe("scheduled");
    if (counts) expect(await hold()).toMatchObject({ code: "asked", match: { coming: true } });
    else expect(await hold()).toBeNull();
  });

  it.each([
    ["still waiting in Buffer", { status: "queued" }, true],
    ["waiting for a check since", { status: "needs-review", dueAt: "long ago" }, true],
    ["published since", { status: "published", publishedAt: "soon" }, true],
    ["published long ago", { status: "published", publishedAt: "long ago" }, false],
    ["cancelled", { status: "cancelled" }, false],
    ["never heard of again", { status: "submitted" }, true, { observedDeliveryStatus: undefined }],
    ["answered with both a post and an error", { status: "failed" }, true, { status: "ambiguous" }],
  ] as [string, { status: string; publishedAt?: string; dueAt?: string }, boolean, object?][])("remembers a send made more than half a year ago: %s", async (_, state, counts, attemptIs) => {
    const f = await fixture();
    await f.t.run((ctx) => ctx.db.patch(f.postId, { content: "An update about something new" }));
    const { postId: twin } = await f.user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "linkedin", title: "Twin", content: "An update about something new", timezone: zone,
    });
    expect((await f.confirm((await f.read()).reviewed!)).outcome).toBe("scheduled");
    await f.t.run(async (ctx) => {
      const old = Date.now() - 300 * DAY;
      for (const attempt of await ctx.db.query("v2PublishAttempts").collect())
        await ctx.db.patch(attempt._id, { createdAt: old, observedDeliveryStatus: state.status as never, ...attemptIs });
      for (const row of await ctx.db.query("v2ProviderStates").collect())
        await ctx.db.patch(row._id, {
          ...state, createdAt: old, lastCheckedAt: Date.now() - DAY,
          ...(state.dueAt ? { dueAt: new Date(old).toISOString() } : {}),
          ...(state.publishedAt ? { publishedAt: new Date(Date.now() - (state.publishedAt === "soon" ? DAY : 250 * DAY)).toISOString() } : {}),
        } as never);
    });
    const hold = () => f.t.run(async (ctx) => publicationHold(ctx, (await ctx.db.get(twin))!));
    if (counts) expect(await hold()).toMatchObject({ code: "asked", match: { postId: f.postId } });
    else expect(await hold()).toBeNull();
  });

  it("forgets a send that Buffer took and then reported as failed", async () => {
    const f = await fixture();
    await f.t.run((ctx) => ctx.db.patch(f.postId, { content: "An update about something new" }));
    const { postId: twin } = await f.user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "linkedin", title: "Twin", content: "An update about something new", timezone: zone,
    });
    expect((await f.confirm((await f.read()).reviewed!)).outcome).toBe("scheduled");
    const hold = () => f.t.run(async (ctx) => publicationHold(ctx, (await ctx.db.get(twin))!));
    expect(await hold()).toMatchObject({ code: "asked" });
    await f.t.run(async (ctx) => {
      await ctx.db.patch((await ctx.db.query("v2PublishAttempts").first())!._id, { status: "permanent-failure" });
      await ctx.db.patch((await ctx.db.query("v2ProviderStates").first())!._id, { status: "failed" });
    });
    expect(await hold()).toBeNull();
    // Without the same Buffer post on both, nothing proves which send failed.
    await f.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("v2ProviderStates").first())!._id, { providerPostId: undefined }));
    expect(await hold()).toMatchObject({ code: "asked" });
  });

  it("lets nobody else send to an account that is linked for its owner", async () => {
    const f = await fixture();
    const mine = await f.read();
    expect(mine).toMatchObject({ ready: true, route: { routable: true } });
    // The page never gets the name of the channel, whoever asks.
    expect(mine.route).not.toHaveProperty("channelName");
    // Anyone who signs in can join a brand. The account belongs to the person it was linked for.
    await f.t.run(async (ctx) => {
      const link = (await ctx.db.query("linkedInAccounts").first())!;
      await ctx.db.patch(link._id, { userId: "owner" });
      const row = (await ctx.db.query("linkedInPosts").collect());
      expect(row).toEqual([]);
    });
    await f.publish("Theirs, about something else");
    await f.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("linkedInPosts").first())!._id, { userId: "owner" }));
    const readiness = await f.read();
    expect(readiness.ready).toBe(false);
    expect(readiness.checks.find((check) => check.id === "already-published"))
      .toMatchObject({ result: "fail", sentence: expect.stringMatching(/belongs to another workspace/) });
    expect(await f.t.mutation(internal.publishing.claimBufferSubmission, { postId: f.postId, userId: f.userId }))
      .toMatchObject({ eligible: false, reason: expect.stringMatching(/another workspace/) });
    expect((await f.confirm()).outcome).not.toBe("scheduled");
    expect(f.service.creates).toEqual([]);
    const page = await f.user.query(api.feed.overview, { brandId: "corvo" });
    expect(page).toMatchObject({ sendable: false, linked: false, buffer: null, accountName: null });
    expect(await f.t.run((ctx) => queueCapacity(ctx, { userId: f.userId, brandId: "corvo", channelId: "linkedin" })))
      .toMatchObject({ claims: [], destination: null, snapshot: null, projection: { unknown: expect.stringMatching(/another workspace/) } });
    expect(page.items.map((item) => item.kind)).toEqual(["post"]);
    // The other screens read the same account, and may not say which one it is either.
    const saved = await f.user.query(api.bufferDestinations.get, { brandId: "corvo" });
    expect(saved).toMatchObject({ error: expect.stringMatching(/another workspace/) });
    expect(saved!.destination).toBeUndefined();
    expect(readiness.route).toMatchObject({ kind: "brand-route", routable: false });
    // Nothing here is worth a request to Buffer either.
    expect(readiness.checks.find((check) => check.id === "route")).toMatchObject({ result: "fail" });
    expect(JSON.stringify([readiness.route, await f.user.action(api.bufferLive.refreshCapacity, { brandId: "corvo" })])).not.toMatch(/org|page/);
  });

  it("sends nothing to an account that is linked for another brand", async () => {
    const f = await fixture();
    await f.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("linkedInAccounts").first())!._id, { brandId: "personal" }));
    expect((await f.confirm()).outcome).not.toBe("scheduled");
    expect(f.service.creates).toEqual([]);
    expect(await f.user.query(api.feed.overview, { brandId: "corvo" })).toMatchObject({ sendable: false, accountName: null });
  });

  it("stops at the last check when the account is linked for someone else after the claim", async () => {
    const f = await fixture();
    f.service.beforeCreate = () => f.t.run(async (ctx) =>
      ctx.db.patch((await ctx.db.query("linkedInAccounts").first())!._id, { userId: "owner" }));
    expect((await f.confirm((await f.read()).reviewed!)).outcome).not.toBe("scheduled");
    expect(f.service.creates).toEqual([]);
  });

  it("can still take a mark back after a send that was stopped", async () => {
    const f = await fixture();
    const text = "An update about something new";
    await f.t.run((ctx) => ctx.db.patch(f.postId, { content: text }));
    let row!: Id<"linkedInPosts">;
    f.service.beforeCreate = async () => { row = await f.publish(text); };
    await f.confirm((await f.read()).reviewed!);
    await f.mark(f.postId, { publishedId: row });
    const marked = await f.read();
    expect(marked.recovery).toMatchObject({ nextAction: "hold" });
    // The schedule review shows this check beside the recovery.
    expect(marked.checks.find((check) => check.id === "already-published")).toMatchObject({ result: "fail" });
    await f.undo(f.postId);
    expect((await f.read()).recovery).toMatchObject({ nextAction: "review" });
  });

  it.each(["a new membership", "another Buffer account"])("sends nothing when the linked account no longer matches: %s", async (change) => {
    const f = await fixture();
    expect((await f.read()).ready).toBe(true);
    await f.t.run(async (ctx) => {
      const link = (await ctx.db.query("linkedInAccounts").first())!;
      if (change === "another Buffer account") return ctx.db.patch(link._id, { channelId: "other" });
      const { _id, _creationTime, ...rest } = f.membership;
      await ctx.db.delete(_id);
      return ctx.db.insert("v2BrandMemberships", rest);
    });
    const readiness = await f.read();
    expect(readiness.checks.find((check) => check.id === "already-published")).toMatchObject({ result: "fail", sentence: expect.stringMatching(/linked again/) });
    expect((await f.confirm()).outcome).not.toBe("scheduled");
    expect(f.service.creates).toEqual([]);
  });

  it("does not mark a post whose send was never settled", async () => {
    const f = await fixture();
    // The worker stops after the claim, so no answer is ever recorded.
    await f.t.mutation(internal.publishing.claimBufferSubmission, { postId: f.postId, userId: f.userId, reviewed: f.reviewed });
    const [attempt] = (await f.state()).attempts;
    expect(await f.user.query(api.feed.detail, { id: f.postId })).toMatchObject({ status: "sending", canMove: false });
    vi.useFakeTimers({ toFake: ["Date"], now: attempt.createdAt + 600_000 });
    await f.user.mutation(api.publishing.settleUnknownSend, { postId: f.postId, attemptId: attempt._id });
    expect(await f.user.query(api.feed.detail, { id: f.postId })).toMatchObject({ status: "needs-check", canMove: false });
    await expect(f.mark(f.postId, { at: Date.now() - DAY })).rejects.toEqual(refusal(/record of sending/));
  });
});
