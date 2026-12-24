import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { deliverySummary } from "../../lib/deliverySummary";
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
  const detail = (postId: Id<"v2Posts">) => user.query(api.feed.detail, { id: postId });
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
  /** Leaving a brand and joining again, which anyone can do. */
  const rejoin = () => t.run(async (ctx) => {
    const old = (await ctx.db.query("v2BrandMemberships").collect()).find((row) => row.userId === "owner" && row.brandId === "corvo")!;
    const { _id, _creationTime, ...rest } = old;
    await ctx.db.delete(_id);
    await ctx.db.insert("v2BrandMemberships", rest);
  });
  return { t, user, add, article, publish, detail, move, accept, overview, get, dates, importPosts, runImport, rejoin, ...answers };
}
type PublishedId = Id<"linkedInPosts"> | Id<"manualPublications">;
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
    const evidence = (availability: string) => f.t.run(async (ctx) => {
      await ctx.db.patch(article, { blogPrStatus: "merged" });
      await ctx.db.insert("articlePublications", { postId: article, userId: "owner", key: availability, evidence: {
        checkedAt: Date.now(), editorialVersion: "e", artifactVersion: "a", prState: "merged", deploymentState: "success", availability,
      } } as never);
    });
    await evidence("blocked");
    const page = await f.overview();
    expect(page.suggestions).toEqual([]);
    expect(page.items.find((i) => i.id === postId)).toMatchObject({ article: { live: false } });
    // The article's own date has passed too, so it promises nothing.
    await expect(f.accept(await f.move(postId, "2026-03-03"))).rejects.toEqual(refusal(/will not be live/));
    await evidence("verified");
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
    await f.mark(postId, { url: "https://linkedin.com/feed/update/urn:li:share:7/?utm=1" });
    expect(await f.get(postId)).toMatchObject({ status: "published" });
    expect(await f.t.run((ctx) => ctx.db.get(rowId))).toMatchObject({ postId });
    await expect(f.accept(await f.move(postId, "2026-03-03"))).rejects.toEqual(refusal(/already sent/));
    await expect(f.user.mutation(api.publishing.deletePost, { postId })).rejects.toThrow(/record must be kept/);
    await f.undo(postId);
    expect(await f.get(postId)).toMatchObject({ status: "scheduled", approvalState: "approved" });
    expect((await f.t.run((ctx) => ctx.db.get(rowId)))?.postId).toBeUndefined();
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

  it("joins the post when the import finds it later, by its address or by its words around that day", async () => {
    const f = await setup();
    const text = "We rebuilt the whole intake flow in a week and here is exactly what broke along the way";
    const [byUrl, byText, far] = [await f.add(), await f.add({ content: text }), await f.add({ content: `${text} again and again` })];
    await f.mark(byUrl, { at: NOW - DAY, url: "https://www.linkedin.com/feed/update/urn:li:share:1" });
    await f.mark(byText, { at: NOW - 2 * DAY });
    await f.mark(far, { at: NOW - 60 * DAY });
    const rows = await f.importPosts(
      { providerPostId: "one", text: "Other words entirely", sentAt: NOW - DAY / 2, url: "https://www.linkedin.com/feed/update/urn:li:share:1/" },
      { providerPostId: "two", text, sentAt: NOW - 3 * DAY },
    );
    expect(Object.fromEntries(rows.map((row) => [row.providerPostId, row.postId]))).toEqual({ one: byUrl, two: byText });
    const page = await f.overview();
    expect(page.items.map((i) => [i.id, i.kind, i.at])).toEqual([
      [far, "post", NOW - 60 * DAY], [byText, "post", NOW - 3 * DAY], [byUrl, "post", NOW - DAY / 2],
    ]);
    // Undoing it also breaks a join the import made because of it, for good.
    await f.undo(byUrl);
    expect((await f.importPosts({ providerPostId: "one", text: "Other words entirely", sentAt: NOW - DAY / 2 }))
      .find((row) => row.providerPostId === "one")?.postId).toBeUndefined();
  });

  const intake = "We rebuilt the whole intake flow in a week and here is exactly what broke along the way";
  const share = (id: number) => `https://www.linkedin.com/feed/update/urn:li:share:${id}`;
  const joins = (rows: { providerPostId: string; postId?: string }[]) => Object.fromEntries(rows.map((row) => [row.providerPostId, row.postId]));

  it("never joins a post the owner told apart, and lets the typed address decide", async () => {
    const f = await setup();
    const monday = { providerPostId: "monday", text: `${intake} on Monday`, sentAt: NOW - 3 * DAY, url: share(1) };
    const tuesday = { providerPostId: "tuesday", text: `${intake} on Tuesday`, sentAt: NOW - 2 * DAY, url: share(2) };
    const [row] = await f.importPosts(monday);
    const postId = await f.add({ content: `${intake} on Tuesday` });
    await f.keep(postId, row._id);
    await f.mark(postId, { at: NOW - 2 * DAY, url: tuesday.url });
    expect(joins(await f.importPosts(monday))).toEqual({ monday: undefined });
    expect(await f.detail(postId)).toMatchObject({ url: tuesday.url, at: NOW - 2 * DAY });
    expect(joins(await f.importPosts(monday, tuesday))).toEqual({ monday: undefined, tuesday: postId });
    // The same without an address: what was told apart stays apart.
    const other = await f.add({ content: `${intake} on Monday` });
    // It resembles both, so both are asked about.
    await f.keep(other, (await f.detail(other))!.question!.id);
    await f.keep(other, (await f.detail(other))!.question!.id);
    await f.mark(other, { at: NOW - 3 * DAY });
    expect(joins(await f.importPosts(monday, tuesday))).toEqual({ monday: undefined, tuesday: postId });
  });

  it("replaces a guess once the typed address turns up, and guesses nothing from half an import", async () => {
    const f = await setup();
    const postId = await f.add({ content: intake });
    // LinkedIn numbers a post differently as an activity, so this address cannot rule the first post out.
    await f.mark(postId, { at: NOW - 2 * DAY, url: "https://www.linkedin.com/posts/me_we-share-3-tips-activity-77-AbCd" });
    const look = { providerPostId: "look", text: intake, sentAt: NOW - 3 * DAY, url: share(1) };
    expect(joins(await f.runImport([look], true))).toEqual({ look: undefined });
    expect(joins(await f.importPosts(look))).toEqual({ look: postId });
    const real = { providerPostId: "real", text: `${intake} again`, sentAt: NOW - 2 * DAY, url: "https://www.linkedin.com/feed/update/urn:li:activity:77/" };
    expect(joins(await f.runImport([look, real], true))).toEqual({ look: undefined, real: postId });
    expect(await f.detail(postId)).toMatchObject({ at: NOW - 2 * DAY, url: real.url });
    await f.undo(postId);
    expect(joins(await f.importPosts(look, real))).toEqual({ look: undefined, real: undefined });
  });

  it("does not guess a post whose address says it is another one", async () => {
    const f = await setup();
    const postId = await f.add({ content: intake });
    await f.mark(postId, { at: NOW - 2 * DAY, url: share(2) });
    expect(joins(await f.importPosts({ providerPostId: "look", text: intake, sentAt: NOW - 2 * DAY, url: share(1) }))).toEqual({ look: undefined });
    expect(await f.detail(postId)).toMatchObject({ url: share(2) });
  });

  it("joins nothing when one marked post could be two imported ones", async () => {
    const f = await setup();
    await f.mark(await f.add({ content: intake }), { at: NOW - 2 * DAY });
    expect(joins(await f.importPosts(
      { providerPostId: "a", text: intake, sentAt: NOW - 2 * DAY }, { providerPostId: "b", text: `${intake} today`, sentAt: NOW - DAY },
    ))).toEqual({ a: undefined, b: undefined });
  });

  it("asks about a draft with the same text as a marked post, and remembers both answers", async () => {
    const f = await setup();
    const [out, twin, repeat] = [
      await f.add({ content: intake, title: "The original" }), await f.add({ content: intake, day: "2026-03-04" }), await f.add({ content: intake, day: "2026-03-05" }),
    ];
    await f.mark(out, { at: NOW - DAY });
    const { question } = (await f.detail(twin))!;
    expect(question).toMatchObject({ text: intake, at: NOW - DAY, from: "The original" });
    await f.keep(repeat, question!.id);
    expect(await f.detail(repeat)).toMatchObject({ question: null, status: "not-confirmed" });
    await f.mark(twin, { publishedId: question!.id });
    // One publication, shown once. The repeat has nothing left to do.
    expect(await f.get(twin)).toMatchObject({ status: "published" });
    expect((await f.overview()).items.map((i) => i.id)).toEqual([out, repeat]);
    const calendar = (postId: Id<"v2Posts">) => f.user.query(api.publishing.getCalendarItem, { postId });
    expect(await calendar(out)).toMatchObject({ postedAt: NOW - DAY, postedCopy: false });
    expect(await calendar(twin)).toMatchObject({ postedAt: NOW - DAY, postedCopy: true });
    // The import finds the original. Neither answer is asked for again.
    expect(joins(await f.importPosts({ providerPostId: "one", text: intake, sentAt: NOW - DAY }))).toEqual({ one: out });
    expect(await f.detail(repeat)).toMatchObject({ question: null });
    expect((await f.overview()).items.map((i) => i.id)).toEqual([out, repeat]);
    // Without the original there is nothing to repeat.
    await f.undo(out);
    expect(await f.get(twin)).toMatchObject({ status: "scheduled" });
    expect((await f.detail(twin))!.question).toMatchObject({ text: intake });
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

  it("is out on the older screens too, and takes no place in the queue plan", async () => {
    const f = await setup();
    const postId = await f.add({ day: "2026-03-04", approved: true });
    const plan = async () => (await f.user.query(api.queuePlanning.plan, { brandId: "corvo" })).candidates[0];
    expect((await plan()).hold).not.toMatch(/already published/);
    await f.mark(postId, { at: NOW - DAY });
    expect(await plan()).toMatchObject({ eligible: false, hold: expect.stringMatching(/already published/) });
    const item = (await f.user.query(api.publishing.getCalendarItem, { postId }))!;
    expect(deliverySummary([item as never])).toMatchObject({ published: 1, notSubmitted: 0 });
    expect(deliverySummary([{ ...item, postedCopy: true } as never])).toMatchObject({ published: 0, notSubmitted: 0 });
  });

  it("joins nothing when two marked posts could be the one", async () => {
    const f = await setup();
    const text = "We rebuilt the whole intake flow in a week and here is exactly what broke along the way";
    for (const content of [text, `${text} today`]) await f.mark(await f.add({ content }), { at: NOW - DAY });
    expect((await f.importPosts({ providerPostId: "one", text, sentAt: NOW - DAY }))[0].postId).toBeUndefined();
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

  it("does not undo, or answer, through an account link that has lapsed", async () => {
    const f = await setup();
    const postId = await f.add({ content: "The same words" });
    const linkedInPostId = await f.publish({ text: "The same words" });
    await f.mark(postId, { publishedId: linkedInPostId });
    await f.rejoin();
    expect(await f.overview()).toMatchObject({ linked: false, linkAgain: true });
    await expect(f.undo(postId)).rejects.toEqual(refusal(/not on this account/));
    expect(await f.get(postId)).toMatchObject({ status: "published" });
    await f.t.mutation(internal.linkedInHistory.bind, {
      userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", channelName: "fixture", kind: "page",
    });
    await f.undo(postId);
    expect(await f.get(postId)).toMatchObject({ status: "draft" });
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
