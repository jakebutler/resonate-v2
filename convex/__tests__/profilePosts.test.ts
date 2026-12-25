import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const zone = "America/Los_Angeles";
// A Monday morning in Los Angeles.
const NOW = Date.parse("2026-02-02T16:00:00Z");
const DAY = 86_400_000;
type Brand = "corvo" | "personal";
const part = (subject: string) => Array.from({ length: 12 }, (_, i) => `The ${subject} matters in week ${i + 1} of winter.`).join(" ");
const draft = (subject: string) => `I looked at the ${subject} again this winter — it was not what anyone on the pier had expected. The plan said one thing and the water said another. So I wrote down what I saw, week by week, until the plan had to give way.\n\nThat took 12 weeks, and it was worth every one of them.\n\n#Harbor #Tides`;

async function setup() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "owner" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  let count = 0;
  const link = (brandId: Brand) => t.mutation(internal.linkedInHistory.bind, {
    userId: "owner", brandId, organizationId: "org", channelId: brandId, channelName: brandId, kind: brandId === "corvo" ? "page" : "profile",
  });
  await link("corvo");
  await link("personal");
  await t.run((ctx) => ctx.db.insert("voiceProfiles", {
    brandId: "personal", name: "Robin", markdown: "Plain words.", version: 1, chosen: true, savedAt: 1, savedBy: "owner", versions: [],
  } as never));
  const article = async (slug: string, { live = true, day = "2026-01-05", userId = "owner" } = {}) => {
    const { postId } = await user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "corvo-blog", title: `About the ${slug}`, scheduledDate: day, scheduledTime: "09:00", timezone: zone,
      content: `The ${slug}.\n\n## The first ${slug}\n${part(`first ${slug}`)}\n\n## The second ${slug}\n${part(`lantern ${slug}`)}`,
    });
    await t.run(async (ctx) => {
      await ctx.db.patch(postId, { userId, status: "published", blogArtifact: {
        repository: "fixture/blog", prNumber: 1, branchName: "fixture", mdxPath: "a.mdx", canonicalUrl: `https://example.com/${slug}`,
      } } as never);
      if (live) await ctx.db.insert("articlePublications", { postId, userId, key: `k${++count}`, evidence: {
        checkedAt: NOW - DAY, editorialVersion: "e", artifactVersion: "a", prState: "merged", mergeSha: "m", deploymentState: "success",
        deploymentContainsArticle: true, deploymentSha: "d", articleBlobSha: "b", availability: "verified",
      } } as never);
    });
    return postId;
  };
  const post = async (brandId: Brand, articlePostId: Id<"v2Posts"> | null, day?: string, over: Record<string, unknown> = {}) => {
    const { postId } = await user.mutation(api.publishing.createPostWithIntent, {
      brandId, channelId: "linkedin", title: `Post ${++count}`, content: `Fixture number ${count} has its own words`, timezone: zone,
      ...(day ? { scheduledDate: day, scheduledTime: "09:00" } : {}),
    });
    await t.run((ctx) => ctx.db.patch(postId, {
      ...(articlePostId ? { companionLink: { articlePostId, placement: "body" as const, canonicalUrl: "https://example.com/a", resolvedPlacement: "body" as const } } : {}), ...over,
    }));
    return postId;
  };
  const publish = (brandId: Brand, text: string, sentAt: number) => t.run((ctx) => ctx.db.insert("linkedInPosts", {
    userId: "owner", brandId, organizationId: "org", channelId: brandId, providerPostId: `p${++count}`, origin: "linkedin", text, sentAt, links: [], linksPending: false,
  } as never));
  const asked: { messages: { content: string }[] }[] = [];
  const answers: unknown[] = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    return Response.json({ choices: [{ message: { content: JSON.stringify(answers.shift()) } }] });
  });
  const mark = (articleId: Id<"v2Posts">, marked = true, who = user) => who.mutation(api.feed.markArticle, { brandId: "personal", articleId, marked });
  const overview = (brandId: Brand = "personal") => user.query(api.feed.overview, { brandId, timezone: zone });
  const write = async (articleId: Id<"v2Posts">, over: { day?: string; campaign?: boolean; note?: string } = {}) => {
    const { sections } = await user.query(api.articlePosts.options, { brandId: "personal", articleId, timezone: zone });
    return user.action(api.articlePosts.write, {
      brandId: "personal", articleId, start: { kind: "section", key: sections[0].key }, note: "", timezone: zone, requestId: `r${++count}`, ...over,
    });
  };
  const get = (postId: Id<"v2Posts">) => t.run((ctx) => ctx.db.get(postId));
  const accept = async (brandId: Brand, postId: Id<"v2Posts">, scheduledDate: string) => user.mutation(api.feed.acceptDates, { brandId, timezone: zone, moves: [{
    postId, scheduledDate, scheduledTime: "09:00", expectedVersion: (await user.query(api.feed.detail, { id: postId }))!.version!,
  }] });
  const leave = (brandId: Brand) => t.run(async (ctx) => {
    for (const row of await ctx.db.query("v2BrandMemberships").collect()) if (row.brandId === brandId) await ctx.db.delete(row._id);
  });
  return { t, user, article, post, publish, asked, answers, mark, overview, write, get, accept, leave };
}
type Page = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["overview"]>>;
const refusal = (message: RegExp) => expect.objectContaining({ data: expect.objectContaining({ code: "FEED_REFUSED", message: expect.stringMatching(message) }) });
const daysOf = (page: Page, at: readonly number[]) => page.weeks.flatMap(({ days }) => days.filter((day) => day.at !== null && at.includes(day.at)).map(({ day }) => day));
const open = (page: Page) => page.weeks.flatMap(({ days }) => days.filter(({ state }) => state === "open").map(({ day }) => day));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubEnv("RESONATE_ACCESS_GRANTS", JSON.stringify([{ subject: "owner", capability: "voice:edit", scope: "personal" }]));
  vi.stubEnv("CORTEX_API_KEY", "");
  vi.stubEnv("OPENAI_API_KEY", "test-only");
  vi.stubEnv("CAMPAIGN_DRAFT_MODEL", "");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("the queue of the personal profile", () => {
  it("offers the company's live articles, and suggests only the marked ones", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const gulls = await f.article("gulls", { day: "2026-01-20" });
    await f.article("draft", { live: false });
    let page = await f.overview();
    expect(page.marks).toEqual([{ id: gulls, title: "About the gulls", marked: false }, { id: tide, title: "About the tide", marked: false }]);
    expect(page).toMatchObject({ articles: [], writing: [], sendable: false });
    await f.mark(tide);
    await f.mark(tide);
    page = await f.overview();
    expect(page.marks!.map(({ marked }) => marked)).toEqual([false, true]);
    expect(page.articles).toMatchObject([{ id: tide, lastAt: null, waiting: 0, together: [] }]);
    // The next post about the same article has to wait 60 days.
    expect(page.writing).toMatchObject([{ candidateId: tide, kind: "promote" }]);
    await f.mark(tide, false);
    expect((await f.overview()).articles).toEqual([]);
    expect((await f.overview("corvo")).marks).toBeNull();
    expect((await f.overview("corvo")).articles.map(({ id }) => id).sort()).toEqual([tide, gulls].sort());
  });

  it("marks nothing that is not this person's to promote", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const foreign = await f.article("foreign", { userId: "someone" });
    const post = await f.post("corvo", tide);
    for (const id of [foreign, post]) await expect(f.mark(id)).rejects.toEqual(refusal(/cannot be marked/));
    await expect(f.user.mutation(api.feed.markArticle, { brandId: "corvo", articleId: tide, marked: true })).rejects.toEqual(refusal(/cannot be marked/));
    await expect(f.mark(tide, true, f.t.withIdentity({ subject: "stranger" }))).rejects.toThrow(/Brand access denied/);
    await f.leave("corvo");
    await expect(f.mark(tide)).rejects.toThrow(/Brand access denied/);
    expect(await f.overview()).toMatchObject({ marks: [], articles: [] });
  });

  it("asks for one post a week about an article, never on a Tuesday, whatever else is posted", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    await f.publish("personal", "A song for the harbor.", Date.parse("2026-02-02T15:00:00Z"));
    await f.post("personal", null, "2026-02-04");
    let page = await f.overview();
    expect(page.cadence).toMatchObject({ perWeek: 1, weekdays: [3, 4], saved: false });
    // Wednesday holds a post about something else. The rhythm is not about that one, but its day is taken.
    expect(open(page)).toEqual(["2026-02-05", "2026-02-11", "2026-02-18"]);
    expect(page.weeks[0]).toMatchObject({ covered: 0, needsYou: 0, open: 1 });
    await f.post("personal", tide, "2026-02-05");
    page = await f.overview();
    expect(open(page)).toEqual(["2026-02-11", "2026-02-18"]);
    expect(page.weeks[0]).toMatchObject({ needsYou: 1, open: 0 });
    // Not linked, so nobody asked for a rhythm.
    await f.t.run(async (ctx) => { for (const row of await ctx.db.query("linkedInAccounts").collect()) await ctx.db.delete(row._id); });
    expect((await f.overview()).cadence.perWeek).toBe(0);
  });
});

describe("two accounts about one article", () => {
  it("keep two weeks between them, and each its own 60 days", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    await f.mark(tide);
    await f.publish("corvo", "Read this: https://example.com/tide", NOW - 20 * DAY);
    let page = await f.overview();
    expect(page.articles).toMatchObject([{ lastAt: null, together: [] }]);
    expect(daysOf(page, page.articles[0].days)).toEqual(["2026-02-04", "2026-02-11", "2026-02-18"]);
    await f.post("corvo", tide, "2026-02-12");
    page = await f.overview();
    expect(daysOf(page, page.articles[0].days)).toEqual([]);
    expect(daysOf(page, page.articles[0].together)).toEqual(["2026-02-04", "2026-02-11", "2026-02-18"]);
    expect(page.writing).toEqual([]);
    await expect(f.write(tide, { day: "2026-02-11" })).rejects.toEqual(refusal(/on the Corvo Labs page less than two weeks/));
    expect(f.asked).toEqual([]);
    // Two weeks after it is far enough.
    f.answers.push({ content: draft("first tide") });
    const { postId, dated } = await f.write(tide, { day: "2026-02-26" });
    expect(dated).toBe(true);
    expect((await f.get(postId))!.joinsCampaign).toBeUndefined();
    // And the page stays away from what the profile posts by itself.
    const later = await f.post("corvo", tide);
    await expect(f.accept("corvo", later, "2026-03-04")).rejects.toEqual(refusal(/on your own profile within two weeks/));
    await expect(f.accept("corvo", later, "2026-03-12")).resolves.toEqual({ moved: 1 });
  });

  it("can post on the same day when their posts belong together", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    await f.mark(tide);
    await f.post("corvo", tide, "2026-02-11");
    f.answers.push({ content: draft("first tide") });
    const { postId, dated } = await f.write(tide, { day: "2026-02-11", campaign: true });
    expect(dated).toBe(true);
    expect(await f.get(postId)).toMatchObject({ brandId: "personal", joinsCampaign: true, scheduledDate: "2026-02-11" });
    expect((await f.user.query(api.articlePosts.orders, {}))[0].args).toMatchObject({ day: "2026-02-11", campaign: true });
    // It stays together with them when either gets another date.
    await expect(f.accept("personal", postId, "2026-02-19")).resolves.toEqual({ moved: 1 });
    const other = await f.post("corvo", tide);
    await expect(f.accept("corvo", other, "2026-02-26")).resolves.toEqual({ moved: 1 });
    // The 60 days on the profile itself are not waived.
    await expect(f.write(tide, { day: "2026-04-15", campaign: true })).rejects.toEqual(refusal(/less than 60 days/));
  });

  it("do not matter to someone who is only in one of them", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    await f.post("personal", tide, "2026-02-11");
    expect((await f.overview("corvo")).articles[0].together).not.toEqual([]);
    await f.leave("personal");
    expect((await f.overview("corvo")).articles[0].together).toEqual([]);
  });
});

describe("a draft for the personal profile", () => {
  it("is asked for in the first person, and comes back without hashtags or long dashes", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    f.answers.push({ content: draft("first tide") });
    const { postId, dated } = await f.write(tide, { note: "My daughter held the lamp." });
    expect(dated).toBe(false);
    const system = f.asked[0].messages[0].content;
    expect(system).toMatch(/120 to 200 words/);
    expect(system).toMatch(/Only ownerNote knows what the owner went through/);
    expect(system).not.toMatch(/End with one or two hashtags|founder/);
    expect(JSON.parse(f.asked[0].messages[1].content)).toMatchObject({ voice: "Plain words.", ownerNote: "My daughter held the lamp." });
    const saved = (await f.get(postId))!;
    expect(saved.content).toBe(`${draft("first tide").replace(" — ", " - ").replace("\n\n#Harbor #Tides", "")}\n\nhttps://example.com/tide`);
    expect(saved).toMatchObject({ approvalState: "unapproved", repeatsArticle: true, companionLink: { articlePostId: tide } });
  });

  it("belongs to its article in the editor too", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    f.answers.push({ content: draft("first tide") });
    const { postId } = await f.write(tide);
    const details = await f.user.query(api.articleDependencies.details, { postId });
    expect(details.article._id).toBe(tide);
    expect(String(details.hold)).not.toMatch(/inaccessible/);
    expect((await f.user.query(api.articleDependencies.candidates, { postId })).posts).toMatchObject([{ _id: tide }]);
    await expect(f.user.mutation(api.articleDependencies.link, { postId, articlePostId: tide, placement: "body", expectedVersion: details.version })).resolves.toBeNull();
    // Another brand has no business with it.
    const { postId: stranger } = await f.user.mutation(api.publishing.createPostWithIntent, { brandId: "freshproof", channelId: "linkedin", title: "Bread", content: "Bread.", timezone: zone });
    const { version } = await f.user.query(api.articleDependencies.details, { postId: stranger });
    await expect(f.user.mutation(api.articleDependencies.link, { postId: stranger, articlePostId: tide, placement: "body", expectedVersion: version })).rejects.toThrow(/brand mismatch/);
    await f.leave("corvo");
    await expect(f.user.query(api.articleDependencies.details, { postId })).rejects.toThrow(/Brand access denied/);
  });
});
