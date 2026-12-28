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
const part = (subject: string) => Array.from({ length: 12 }, (_, i) => `The ${subject} matters in week ${i + 1} of winter.`).join(" ");
const text = (subject: string) => `We looked at the ${subject} again this winter, and it was not what anyone on the pier had expected. The plan said one thing and the water said another. So we wrote down what we saw, week by week, until the plan had to give way. That took 12 weeks, and it was worth every one of them.\n\nWhat would your own log say?\n\n#Harbor`;

async function setup() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "owner" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  await user.mutation(api.feed.saveCadence, { brandId: "corvo", cadence: { perWeek: 3, weekdays: [2, 3, 4], time: "09:00", timezone: zone } });
  const voiceId = await t.run((ctx) => ctx.db.insert("voiceProfiles", {
    brandId: "corvo", name: "Harbor", markdown: "Plain words.", version: 1, chosen: true, savedAt: 1, savedBy: "owner", versions: [],
  } as never)) as Id<"voiceProfiles">;
  let count = 0;
  const article = async (slug: string, { live = true, day = "2026-01-05", content }: { live?: boolean; day?: string; content?: string } = {}) => {
    const { postId } = await user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "corvo-blog", title: `About the ${slug}`, scheduledDate: day, scheduledTime: "09:00", timezone: zone,
      content: content ?? `The ${slug}.\n\n## The first ${slug}\n${part(`first ${slug}`)}\n\n## The second ${slug}\n${part(`lantern ${slug}`)}`,
    });
    await t.run(async (ctx) => {
      await ctx.db.patch(postId, { status: "published", blogArtifact: {
        repository: "fixture/blog", prNumber: 1, branchName: "fixture", mdxPath: "a.mdx", canonicalUrl: `https://example.com/${slug}`,
      } } as never);
      if (live) await ctx.db.insert("articlePublications", { postId, userId: "owner", key: `k${++count}`, evidence: {
        checkedAt: NOW - DAY, editorialVersion: "e", artifactVersion: "a", prState: "merged", mergeSha: "m", deploymentState: "success",
        deploymentContainsArticle: true, deploymentSha: "d", articleBlobSha: "b", availability: "verified",
      } } as never);
    });
    return postId;
  };
  const post = async (articlePostId: Id<"v2Posts">, content: string, day?: string) => {
    const { postId } = await user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "linkedin", title: `Post ${++count}`, content, timezone: zone, ...(day ? { scheduledDate: day, scheduledTime: "09:00" } : {}),
    });
    await t.run((ctx) => ctx.db.patch(postId, { companionLink: { articlePostId, placement: "body", canonicalUrl: "https://example.com/a", resolvedPlacement: "body" } }));
    return postId;
  };
  const idea = (over: Record<string, unknown> = {}, content = "The gulls knew it 9 days before we did.") => t.run(async (ctx) => {
    const ideaId = await ctx.db.insert("capturedIdeas", {
      userId: "owner", brandId: "corvo", status: "inbox", tags: [], latestEntryPreview: content, lastCapturedAt: NOW, createdAt: NOW, updatedAt: NOW, ...over,
    } as never) as Id<"capturedIdeas">;
    await ctx.db.insert("capturedIdeaEntries", { ideaId, userId: "owner", content, captureChannel: "web", createdAt: NOW });
    return ideaId;
  });
  /** What the writing service was asked, and what it says next. */
  const asked: { body: { model: string; messages: { content: string }[]; response_format?: { json_schema: { name: string } } }; url: string }[] = [];
  const answers: (() => Response | Promise<Response>)[] = [];
  const say = (value: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    asked.push({ url, body: JSON.parse(String(init.body)) });
    return (answers.shift() ?? (() => new Response(null, { status: 500 })))();
  });
  const link = () => t.mutation(internal.linkedInHistory.bind, { userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", channelName: "fixture", kind: "page" });
  const publish = (over: Record<string, unknown>) => t.run((ctx) => ctx.db.insert("linkedInPosts", {
    userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", providerPostId: `hand-${++count}`, origin: "linkedin",
    text: "Something by hand.", sentAt: NOW - DAY, links: [], linksPending: false, ...over,
  } as never));
  let request = 0;
  type Start = Parameters<typeof write>[1];
  const write = (articleId: Id<"v2Posts">, start?: { kind: "section"; key: string } | { kind: "idea"; ideaId: Id<"capturedIdeas"> } | { kind: "article"; articleId: Id<"v2Posts"> },
    over: { note?: string; day?: string; requestId?: string } = {}, who = user) =>
    who.action(api.articlePosts.write, {
      brandId: "corvo", articleId, start: start ?? { kind: "section", key: "" }, note: "", timezone: zone, requestId: `r${++request}`, ...over,
    });
  const options = (articleId: Id<"v2Posts">, who = user) => who.query(api.articlePosts.options, { brandId: "corvo", articleId, timezone: zone });
  /** The first part no post has told yet. */
  const first = async (articleId: Id<"v2Posts">): Promise<NonNullable<Start>> => ({ kind: "section", key: (await options(articleId)).sections[0].key });
  const posts = () => t.run(async (ctx) => (await ctx.db.query("v2Posts").collect()).filter((row) => row.channelId === "linkedin"));
  const runs = () => t.run((ctx) => ctx.db.query("articlePostRuns").collect());
  const overview = () => user.query(api.feed.overview, { brandId: "corvo" });
  /** What was refused is remembered with what was typed, and was never paid for. */
  const paidNothing = async (orders: number) => {
    expect(asked).toEqual([]);
    expect((await runs()).map(({ status, spentCents, calls }) => [status, spentCents, calls])).toEqual(Array(orders).fill(["failed", 0, 0]));
  };
  return { paidNothing, t, user, voiceId, article, post, link, publish, idea, asked, answers, say, write, options, first, posts, runs, overview };
}
const refusal = (message: RegExp) => expect.objectContaining({ data: expect.objectContaining({ code: "FEED_REFUSED", message: expect.stringMatching(message) }) });
const grant = (subject = "owner") => vi.stubEnv("RESONATE_ACCESS_GRANTS", JSON.stringify([{ subject, capability: "voice:edit", scope: "corvo" }]));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  grant();
  vi.stubEnv("CORTEX_API_KEY", "");
  vi.stubEnv("OPENAI_API_KEY", "test-only");
  vi.stubEnv("CAMPAIGN_DRAFT_MODEL", "");
  vi.stubEnv("CAMPAIGN_DRAFT_COST_PER_DRAFT_CENTS", "4");
  vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "20");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("writing a draft", () => {
  it("saves an unapproved draft with the article's address on the chosen day", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    f.answers.push(() => f.say({ content: text("first tide") }));
    const { postId, dated } = await f.write(tide, await f.first(tide), { day: "2026-02-04", note: "Say it kindly." });
    expect(dated).toBe(true);
    const saved = (await f.t.run((ctx) => ctx.db.get(postId)))!;
    expect(saved).toMatchObject({
      brandId: "corvo", channelId: "linkedin", approvalState: "unapproved", scheduledDate: "2026-02-04", scheduledTime: "09:00", timezone: zone,
      companionLink: { articlePostId: tide, placement: "body", canonicalUrl: "https://example.com/tide", resolvedPlacement: "body" },
    });
    expect(saved.title).toMatch(/^We looked at the first tide again/);
    expect(saved.content).toBe(text("first tide").replace("#Harbor", "https://example.com/tide\n\n#Harbor"));
    expect((await f.overview()).items.find((item) => item.id === postId)).toMatchObject({ status: "not-confirmed", need: "approve", article: { id: tide } });
    expect(f.asked).toHaveLength(1);
    expect(f.asked[0]).toMatchObject({ url: "https://api.openai.com/v1/chat/completions", body: { model: "gpt-4o", response_format: { json_schema: { name: "linkedin_post" } } } });
    expect(JSON.parse(f.asked[0].body.messages[1].content)).toMatchObject({ voice: "Plain words.", ownerNote: "Say it kindly.", startFrom: { title: "The first tide" }, earlierPosts: [] });
    expect(await f.runs()).toMatchObject([{ status: "stored", postId, dated: true, spentCents: 4 }]);
  });

  it("starts from a newer article or an idea, and marks the idea as used", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const gulls = await f.article("gulls", { day: "2026-01-20" });
    f.answers.push(() => f.say({ content: text("gulls") }), () => f.say({ content: "Birds read the weather before any of us do. " + part("feather").replace("week 1 ", "the first ").replace(/week \d+/g, "this") + " They were 9 days early." }));
    await f.write(tide, { kind: "article", articleId: gulls });
    expect(JSON.parse(f.asked[0].body.messages[1].content).startFrom).toMatchObject({ kind: "article", title: "About the gulls" });
    const ideaId = await f.idea();
    const { postId, dated } = await f.write(tide, { kind: "idea", ideaId });
    expect(dated).toBe(false);
    expect((await f.t.run((ctx) => ctx.db.get(postId)))!.scheduledDate).toBeUndefined();
    expect(await f.t.run((ctx) => ctx.db.get(ideaId))).toMatchObject({ status: "used" });
    expect(await f.t.run((ctx) => ctx.db.query("capturedIdeaV2PostLinks").collect())).toMatchObject([{ ideaId, postId }]);
    // Once used, or someone else's, or for another brand, it is no choice any more.
    const before = f.asked.length;
    for (const other of [ideaId, await f.idea({ userId: "other" }), await f.idea({ brandId: "personal" }), await f.idea({}, " ")])
      await expect(f.write(tide, { kind: "idea", ideaId: other })).rejects.toEqual(refusal(/Choose again/));
    expect(f.asked).toHaveLength(before);
  });

  it("edits once what sounds like a machine, and keeps the first draft when the edit is no good", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const plain = text("first tide");
    const loud = plain.replace("it was worth every one of them", "it was a game-changer for every one of them");
    f.answers.push(() => f.say({ content: loud }), () => f.say({ text: plain, changes: [] }));
    const one = await f.write(tide, await f.first(tide));
    expect(f.asked.map(({ body }) => body.response_format!.json_schema.name)).toEqual(["linkedin_post", "series_revision"]);
    expect((await f.t.run((ctx) => ctx.db.get(one.postId)))!).toMatchObject({ content: expect.not.stringContaining("game-changer"), humanizer: { applied: true } });
    expect((await f.runs())[0].spentCents).toBe(8);
    const lamp = await f.article("lamp");
    const flawed = loud.replaceAll("tide", "lamp");
    f.answers.push(() => f.say({ content: flawed }), () => new Response(null, { status: 503 }));
    const two = await f.write(lamp, await f.first(lamp));
    expect((await f.t.run((ctx) => ctx.db.get(two.postId)))!.content).toContain("game-changer");
    // An edit may be good English and still leave too little to post.
    const mast = await f.article("mast");
    const short = "It was a game-changer for the crew. The mast came down at noon and nobody on the pier had asked for it. We kept the log, and the log kept us honest until the plan gave way. What would your own log have said by then?";
    expect(short.length).toBeGreaterThan(200);
    const shorter = short.replace("It was a game-changer for the crew. ", "It helped. ");
    expect(shorter.length).toBeLessThan(200);
    f.answers.push(() => f.say({ content: short }), () => f.say({ text: shorter, changes: [] }));
    vi.setSystemTime(NOW + 2 * DAY);
    const three = await f.write(mast, await f.first(mast));
    expect((await f.t.run((ctx) => ctx.db.get(three.postId)))!.content).toContain("game-changer");
  });
});

describe("a draft that cannot be used", () => {
  it.each([
    ["a new number", { content: text("tide").replace("12", "13") }, /the number 13, which could not be found/],
    ["an address", { content: `${text("tide")}\nhttps://elsewhere.example` }, /an address in it/],
    ["another shape", { post: "x" }, /Nothing usable/],
  ])("is written once more for %s, and after that nothing is saved", async (_name, value, message) => {
    const f = await setup();
    const tide = await f.article("tide");
    f.answers.push(() => f.say(value), () => f.say(value));
    await expect(f.write(tide, await f.first(tide))).rejects.toEqual(refusal(message));
    expect(await f.posts()).toEqual([]);
    expect(f.asked).toHaveLength(2);
    expect(JSON.stringify(f.asked[1].body.messages.at(-1))).toMatch(message);
    expect(await f.runs()).toMatchObject([{ status: "failed", spentCents: 8, calls: 2, problem: expect.stringMatching(/Nothing was saved/) }]);
  });
  it("is saved when the second try is good, and is not edited after that", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const second = text("first tide").replace("it was worth every one of them", "it was a game-changer for every one of them");
    f.answers.push(() => f.say({ content: "Too short." }), () => f.say({ content: second }));
    const { postId } = await f.write(tide, await f.first(tide));
    expect((await f.t.run((ctx) => ctx.db.get(postId)))!.content).toContain("game-changer");
    expect(f.asked).toHaveLength(2);
    expect(await f.runs()).toMatchObject([{ status: "stored", spentCents: 8, calls: 2 }]);
  });
  it.each([
    [401, /connection has to be checked/], [429, /busy/], [500, /could not be written/],
  ])("explains an answer of %i without the words of the service", async (status, message) => {
    const f = await setup();
    const tide = await f.article("tide");
    f.answers.push(() => new Response("secret words", { status }));
    await expect(f.write(tide, await f.first(tide))).rejects.toEqual(refusal(message));
    expect(await f.posts()).toEqual([]);
    // The next try is not blocked by it.
    f.answers.push(() => f.say({ content: text("tide") }));
    await f.write(tide, await f.first(tide));
    expect(await f.posts()).toHaveLength(1);
  });
  it("does not say again what a post already said", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    await f.post(tide, text("first tide"));
    f.answers.push(() => f.say({ content: text("first tide") }), () => f.say({ content: text("first tide") }));
    await expect(f.write(tide, await f.first(tide))).rejects.toEqual(refusal(/too much like an earlier post/));
    expect(JSON.parse(f.asked[0].body.messages[1].content).earlierPosts).toEqual([text("first tide")]);
  });
  it.each([
    ["the article", async (f: Awaited<ReturnType<typeof setup>>, tide: Id<"v2Posts">) => f.t.run((ctx) => ctx.db.patch(tide, { title: "Another title" })), /changed in the meantime/],
    ["the voice", async (f: Awaited<ReturnType<typeof setup>>) => f.t.run((ctx) => ctx.db.patch(f.voiceId, { version: 2 })), /changed in the meantime/],
    ["the permission", async () => grant("someone"), /permission/],
    ["the time", async () => { vi.setSystemTime(NOW + 4 * 60_000); }, /interrupted/],
    ["the run", async (f: Awaited<ReturnType<typeof setup>>) => f.t.run(async (ctx) => {
      for (const run of await ctx.db.query("articlePostRuns").collect()) await ctx.db.patch(run._id, { status: "failed", problem: "Closed by another try." });
    }), /Closed by another try/],
  ])("is dropped when %s changed meanwhile", async (_name, change, message) => {
    const f = await setup();
    const tide = await f.article("tide");
    const start = await f.first(tide);
    f.answers.push(async () => { await change(f, tide); return f.say({ content: text("first tide") }); });
    await expect(f.write(tide, start)).rejects.toEqual(refusal(message));
    expect(await f.posts()).toEqual([]);
    expect(await f.runs()).toMatchObject([{ status: "failed" }]);
  });
  it("keeps a paid draft without a date when its day was taken meanwhile", async () => {
    const f = await setup();
    const [tide, lamp] = [await f.article("tide"), await f.article("lamp")];
    f.answers.push(async () => { await f.post(lamp, "Something else for this day.", "2026-02-04"); return f.say({ content: text("first tide") }); });
    const { postId, dated } = await f.write(tide, await f.first(tide), { day: "2026-02-04" });
    expect(dated).toBe(false);
    expect((await f.t.run((ctx) => ctx.db.get(postId)))!).toMatchObject({ status: "draft" });
  });
  it("keeps its 60 days when it gets a date later, unlike a post that was never sent", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    f.answers.push(async () => { await f.post(tide, "Planned in another tab.", "2026-02-25"); return f.say({ content: text("first tide") }); });
    const { postId, dated } = await f.write(tide, await f.first(tide), { day: "2026-02-04" });
    expect(dated).toBe(false);
    await f.t.run((ctx) => ctx.db.patch(postId, { approvalState: "approved", status: "approved" }));
    expect((await f.overview()).suggestions).toEqual([]);
    const original = await f.post(tide, "The post that came with the article.");
    const move = async (id: Id<"v2Posts">, scheduledDate: string) => f.user.mutation(api.feed.acceptDates, { brandId: "corvo", timezone: zone, moves: [{
      postId: id, expectedVersion: (await f.user.query(api.feed.detail, { id }))!.version!, scheduledDate, scheduledTime: "09:00",
    }] });
    await expect(move(postId, "2026-02-03")).rejects.toEqual(refusal(/same article within 60 days/));
    await expect(move(original, "2026-02-12")).rejects.toEqual(refusal(/within two weeks/));
    await expect(move(original, "2026-02-03")).resolves.toEqual({ moved: 1 });
    await expect(move(postId, "2026-04-28")).resolves.toEqual({ moved: 1 });
  });
  it("never proposes a plan that is refused, also when a repeat and an original both missed their day", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const again = await f.post(tide, "The repeat.", "2026-01-13");
    await f.t.run((ctx) => ctx.db.patch(again, { repeatsArticle: true }));
    const original = await f.post(tide, "The original.", "2026-01-20");
    const { suggestions } = await f.overview();
    expect(suggestions.map(({ candidateId }) => candidateId)).toEqual([again]);
    const day = (at: number) => new Date(at).toISOString().slice(0, 10);
    const moves = async (days: [Id<"v2Posts">, string][]) => f.user.mutation(api.feed.acceptDates, { brandId: "corvo", timezone: zone, moves: await Promise.all(days.map(async ([id, scheduledDate]) => ({
      postId: id, expectedVersion: (await f.user.query(api.feed.detail, { id }))!.version!, scheduledDate, scheduledTime: "09:00",
    }))) });
    await expect(moves([[again, "2026-02-03"], [original, "2026-02-24"]])).rejects.toEqual(refusal(/within 60 days/));
    await expect(moves([[again, day(suggestions[0].at)]])).resolves.toEqual({ moved: 1 });
    // The original has to stay away from it too, now that it has a date.
    await expect(moves([[original, "2026-02-24"]])).rejects.toEqual(refusal(/within 60 days/));
    await expect(moves([[original, "2026-04-14"]])).resolves.toEqual({ moved: 1 });
  });
  it("reads the newest words of a long idea, and notices new ones", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const ideaId = await f.idea({}, `The old start. ${"A pasted page. ".repeat(1_500)}`);
    const add = (content: string) => f.t.run((ctx) => ctx.db.insert("capturedIdeaEntries", { ideaId, userId: "owner", content, captureChannel: "web", createdAt: NOW }));
    await add("A correction: it was the wind.");
    f.answers.push(async () => { await add("And another one."); return f.say({ content: text("wind") }); });
    await expect(f.write(tide, { kind: "idea", ideaId })).rejects.toEqual(refusal(/changed in the meantime/));
    const { startFrom } = JSON.parse(f.asked[0].body.messages[1].content);
    expect(startFrom.text).toMatch(/^The old start[\s\S]*A correction: it was the wind\.$/);
    expect(startFrom.text.length).toBeLessThan(20_010);
    expect(await f.t.run((ctx) => ctx.db.get(ideaId))).toMatchObject({ status: "inbox" });
  });
});

describe("before anything is paid for", () => {
  it("refuses a day that cannot be used", async () => {
    const f = await setup();
    const [tide, lamp] = [await f.article("tide"), await f.article("lamp")];
    const start = await f.first(tide);
    await f.post(lamp, "Something else.", "2026-02-04");
    await expect(f.write(tide, start, { day: "2026-02-04" })).rejects.toEqual(refusal(/Another post already goes out/));
    await expect(f.write(tide, start, { day: "2026-02-01" })).rejects.toEqual(refusal(/passed/));
    await expect(f.write(tide, start, { day: "soon" })).rejects.toEqual(refusal(/passed/));
    await f.post(tide, "Words about it.", "2026-02-10");
    await expect(f.write(tide, start, { day: "2026-02-05" })).rejects.toEqual(refusal(/less than 60 days/));
    await f.paidNothing(4);
    // A form that is opened again can show each day that was kept.
    expect((await f.t.run((ctx) => ctx.db.query("articlePostRuns").collect())).map((run) => run.day)).toEqual(["2026-02-04", "2026-02-01", undefined, "2026-02-05"]);
  });
  it("needs a live article, an editor, a voice, its permission and a service", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const start = await f.first(tide);
    const tries: [RegExp, () => unknown][] = [
      [/not set up/, () => vi.stubEnv("OPENAI_API_KEY", "")],
      [/permission/, () => grant("someone")],
      [/no voice yet/, () => f.t.run((ctx) => ctx.db.patch(f.voiceId, { chosen: false }))],
      [/editor/, () => f.t.run(async (ctx) => {
        for (const row of await ctx.db.query("v2BrandMemberships").collect()) await ctx.db.patch(row._id, { role: "viewer" });
      })],
    ];
    for (const [message, change] of tries) {
      await change();
      await expect(f.write(tide, start)).rejects.toEqual(refusal(message));
      expect((await f.options(tide)).refusal).toMatch(message);
    }
    expect((await f.overview()).articles).toEqual([]);
    const g = await setup();
    const dark = await g.article("dark", { live: false });
    await expect(g.write(dark, { kind: "section", key: "1:The first dark" })).rejects.toEqual(refusal(/not confirmed as live/));
    const stranger = g.t.withIdentity({ subject: "stranger" });
    await stranger.mutation(api.publishing.seedMvpWorkspace, {});
    const mine = await g.article("mine");
    await expect(g.write(mine, await g.first(mine), {}, stranger)).rejects.toEqual(refusal(/not confirmed as live/));
    expect([f.asked, g.asked]).toEqual([[], []]);
  });
  it("refuses a start that is not there, and material that is too long", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    await expect(f.write(tide, { kind: "section", key: "9:Gone" })).rejects.toEqual(refusal(/Choose again/));
    // One that is not live, one that is older, and the article itself.
    for (const articleId of [await f.article("dark", { live: false, day: "2026-01-20" }), await f.article("old", { day: "2026-01-02" }), tide])
      await expect(f.write(tide, { kind: "article", articleId })).rejects.toEqual(refusal(/Choose again/));
    const long = await f.article("long", { content: `## One\n${part("harbor")}\n\n## Two\n${"A long story about water. ".repeat(9_000)}` });
    await expect(f.write(long, await f.first(long))).rejects.toEqual(refusal(/too long to write from/));
    await f.paidNothing(5);
    expect((await f.options(tide)).cost).toMatchObject({ used: 0 });
  });
  it("saves nothing into another person's run", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const stranger = f.t.withIdentity({ subject: "stranger" });
    await stranger.mutation(api.publishing.seedMvpWorkspace, {});
    let refused: unknown[] = [];
    f.answers.push(async () => {
      const [{ _id: runId }] = await f.runs();
      refused = await Promise.all([
        stranger.mutation(internal.articlePosts.check, { runId, value: { content: text("first tide") } }).catch((error) => error),
        stranger.mutation(internal.articlePosts.store, { runId, content: text("first tide") }).catch((error) => error),
        stranger.mutation(internal.articlePosts.fail, { runId, category: "internal" }),
      ]);
      return f.say({ content: text("first tide") });
    });
    await f.write(tide, await f.first(tide));
    expect(refused).toEqual([refusal(/interrupted/), refusal(/interrupted/), { refused: expect.stringMatching(/interrupted/) }]);
    expect(await f.posts()).toHaveLength(1);
  });
  it("writes one at a time, and never pays twice for one click", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const start = await f.first(tide);
    let [second, again]: unknown[] = [];
    f.answers.push(async () => {
      second = await f.write(tide, start).catch((error) => error);
      again = await f.write(tide, start, { requestId: "click" }).catch((error) => error);
      return f.say({ content: text("first tide") });
    });
    const done = await f.write(tide, start, { requestId: "click" });
    expect(second).toEqual(refusal(/Another draft is being written/));
    // The screen repeats the click only when it is told that this one still runs.
    expect(again).toMatchObject({ data: { running: true, message: expect.stringMatching(/still being written/) } });
    expect(await f.write(tide, start, { requestId: "click" })).toEqual(done);
    expect(f.asked).toHaveLength(1);
    f.answers.push(() => new Response(null, { status: 500 }));
    await expect(f.write(tide, start, { requestId: "bad" })).rejects.toEqual(refusal(/could not be written/));
    await expect(f.write(tide, start, { requestId: "bad" })).rejects.toEqual(refusal(/could not be written/));
    expect(f.asked).toHaveLength(2);
    // One that broke off stays broken off, however often and late it is asked again.
    const [{ _id: runId }] = (await f.runs()).filter(({ requestId }) => requestId === "bad");
    await f.t.run((ctx) => ctx.db.patch(runId, { status: "running", problem: undefined, leaseUntil: NOW - 1 }));
    for (const later of [0, 2 * DAY]) {
      vi.setSystemTime(NOW + later);
      const error = await f.write(tide, start, { requestId: "bad" }).catch((error) => error);
      expect(error).toEqual(refusal(/interrupted. Nothing was saved/));
      expect(error.data.running).toBeUndefined();
    }
    expect(f.asked).toHaveLength(2);
  });
  it("stops at the limit for one day, and goes on after one that broke off", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const start = await f.first(tide);
    const { userId, ...rest } = { userId: "owner", brandId: "corvo" as const, articleId: tide, start, note: "", snapshot: "s", status: "running" as const, spentCents: 12, calls: 1 };
    const runId = await f.t.run((ctx) => ctx.db.insert("articlePostRuns", { userId, ...rest, requestId: "old", startedAt: NOW - 10 * 60_000, leaseUntil: NOW - 60_000 }));
    expect((await f.options(tide)).cost).toEqual({ estimate: 8, used: 12, limit: 20 });
    f.answers.push(() => f.say({ content: text("first tide") }));
    await f.write(tide, start);
    expect(await f.t.run((ctx) => ctx.db.get(runId))).toMatchObject({ status: "failed" });
    await expect(f.write(tide, start)).rejects.toEqual(refusal(/costs up to \$0\.08, and \$0\.16 of the \$0\.20/));
    expect((await f.options(tide)).refusal).toMatch(/Try again tomorrow/);
    vi.setSystemTime(NOW + DAY - 5 * 60_000);
    expect((await f.options(tide)).refusal).toBeNull();
    await expect(f.write(tide, start, { note: "x".repeat(1001) })).rejects.toEqual(refusal(/under 1,000 characters/));
  });
});

describe("what became of an order", () => {
  it("is told until the owner has dealt with it, to nobody else", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const start = await f.first(tide);
    const orders = (who = f.user) => who.query(api.articlePosts.orders, {});
    const states = async () => (await orders()).map((order) => [order.args.requestId, order.state]);
    f.answers.push(() => f.say({ content: text("first tide") }));
    const { postId } = await f.write(tide, start, { day: "2026-02-04", note: " Say it kindly. ", requestId: "one" });
    expect(await orders()).toEqual([{
      args: { brandId: "corvo", articleId: tide, start, note: "Say it kindly.", day: "2026-02-04", timezone: zone, requestId: "one" },
      title: expect.any(String), state: "written", postId, dated: true,
    }]);
    // Refused before anything was paid for. The page may be loaded again before anyone read why.
    await expect(f.write(tide, start, { day: "2020-01-01", note: "Mind the gulls.", requestId: "never" })).rejects.toEqual(refusal(/has passed/));
    expect((await orders()).find(({ args }) => args.requestId === "never")).toEqual({
      args: { brandId: "corvo", articleId: tide, start, note: "Mind the gulls.", day: "2020-01-01", timezone: zone, requestId: "never" },
      title: "About the tide", state: "failed", problem: "This day has passed. Choose another one.",
    });
    await expect(f.write(tide, start, { day: "2026-02-10", requestId: "never" })).rejects.toEqual(refusal(/has passed/));
    expect(f.asked).toHaveLength(1);
    await f.user.mutation(api.articlePosts.close, { requestId: "never" });
    // The writing service does not answer.
    vi.setSystemTime(NOW + 1_000);
    await expect(f.write(tide, start, { note: "A long thought.", requestId: "two" })).rejects.toEqual(refusal(/Nothing was saved/));
    expect((await orders())[0]).toMatchObject({ args: { requestId: "two", note: "A long thought." }, state: "failed", problem: "The draft could not be written. Nothing was saved. Try again." });
    expect((await orders())[0].args.day).toBeUndefined();
    const run = (await f.runs()).find(({ requestId }) => requestId === "two")!;
    await f.t.run((ctx) => ctx.db.patch(run._id, { status: "running", problem: undefined }));
    expect(await states()).toEqual([["two", "writing"], ["one", "written"]]);
    vi.setSystemTime(run.leaseUntil);
    expect((await orders())[0]).toMatchObject({ state: "failed", problem: expect.stringMatching(/interrupted/) });

    const stranger = f.t.withIdentity({ subject: "stranger" });
    expect(await orders(stranger)).toEqual([]);
    await stranger.mutation(api.articlePosts.close, { requestId: "two" });
    // Naming someone else's article in an order does not tell its title.
    await stranger.mutation(api.publishing.seedMvpWorkspace, {});
    await expect(f.write(tide, start, {}, stranger)).rejects.toEqual(refusal(/not confirmed as live/));
    expect(await orders(stranger)).toMatchObject([{ title: "an article" }]);
    expect(await states()).toHaveLength(2);
    await f.user.mutation(api.articlePosts.close, { requestId: "one" });
    await f.user.mutation(api.articlePosts.close, { requestId: "unknown" });
    expect(await states()).toEqual([["two", "failed"]]);
    // Closing says it was read. The same click still gives the same draft.
    expect(await f.write(tide, start, { requestId: "one" })).toMatchObject({ postId });
    // However many came after it.
    await f.t.run(async (ctx) => {
      const copy = Object.fromEntries(Object.entries((await ctx.db.get(run._id))!).filter(([key]) => !key.startsWith("_"))) as typeof run;
      for (let n = 0; n < 60; n++) await ctx.db.insert("articlePostRuns", { ...copy, requestId: `later-${n}`, startedAt: copy.startedAt + 1, closed: true });
    });
    expect(await states()).toEqual([["two", "failed"]]);
    vi.setSystemTime(NOW + 8 * 86_400_000);
    expect(await states()).toEqual([]);
  });
});

describe("what is offered", () => {
  it("puts the parts first that no post told yet", async () => {
    const f = await setup();
    const tide = await f.article("tide", { content: `Intro.\n\n## Keel\nBallast and keel. ${part("harbor")}\n\n## Sail\nCanvas and rigging. ${part("harbor")}` });
    const names = async () => (await f.options(tide)).sections.map(({ heading, told }) => [heading, told]);
    expect(await names()).toEqual([["Keel", false], ["Sail", false]]);
    await f.post(tide, "Our keel holds the ballast.");
    expect(await names()).toEqual([["Sail", false], ["Keel", true]]);
  });
  it("knows what was told in posts written on LinkedIn itself", async () => {
    const f = await setup();
    const tide = await f.article("tide", { content: `Intro.\n\n## Keel\nBallast and keel. ${part("harbor")}\n\n## Sail\nCanvas and rigging. ${part("harbor")}` });
    await f.link();
    await f.publish({ text: "The keel holds the ballast. https://example.com/tide", sentAt: NOW - 90 * DAY });
    expect((await f.options(tide)).sections.map(({ heading, told }) => [heading, told])).toEqual([["Sail", false], ["Keel", true]]);
  });
  it("goes by what LinkedIn shows when a post was changed on its way out", async () => {
    const f = await setup();
    const tide = await f.article("tide", { content: `Intro.\n\n## Keel\nBallast and keel. ${part("harbor")}\n\n## Sail\nCanvas and rigging. ${part("harbor")}` });
    const names = async () => (await f.options(tide)).sections.map(({ heading, told }) => [heading, told]);
    const postId = await f.post(tide, "Our keel holds the ballast.");
    await f.link();
    const url = "https://www.linkedin.com/feed/update/urn:li:share:7000000000000000001";
    const shown = `Canvas and rigging, all in this. ${text("canvas rigging")}`;
    const row = await f.publish({ text: shown, url, sentAt: NOW - 90 * DAY }) as Id<"linkedInPosts">;
    expect(await names()).toEqual([["Sail", false], ["Keel", true]]);
    await f.user.mutation(api.feed.markPosted, { postId, seen: (await f.user.query(api.feed.detail, { id: postId }))!.seen!, at: NOW - 90 * DAY, url });
    expect((await f.overview()).items).toMatchObject([{ id: postId, status: "live" }]);
    expect(await names()).toEqual([["Keel", false], ["Sail", true]]);
    f.answers.push(() => f.say({ content: shown }), () => f.say({ content: shown }));
    await expect(f.write(tide, await f.first(tide))).rejects.toEqual(refusal(/too much like an earlier post/));
    expect(JSON.parse(f.asked[0].body.messages[1].content).earlierPosts).toEqual([shown]);
    // An import without its words leaves only the ones written here.
    await f.t.run((ctx) => ctx.db.patch(row, { text: "" }));
    expect(await names()).toEqual([["Sail", false], ["Keel", true]]);
  });
  it("does not count a post that was put away, unless it went out", async () => {
    const f = await setup();
    const tide = await f.article("tide", { content: `Intro.\n\n## Keel\nBallast and keel. ${part("harbor")}\n\n## Sail\nCanvas and rigging. ${part("harbor")}` });
    const told = async () => (await f.options(tide)).sections.some((section) => section.told);
    const postId = await f.post(tide, "Our keel holds the ballast.");
    const change = (over: Record<string, unknown>) => f.t.run((ctx) => ctx.db.patch(postId, over as never));
    // One that still waits for a yes is there.
    await change({ variantReviewStatus: "pending" });
    expect(await told()).toBe(true);
    await change({ variantReviewStatus: "rejected" });
    expect(await told()).toBe(false);
    await change({ variantReviewStatus: undefined, status: "cancelled" });
    expect(await told()).toBe(false);
    await change({ status: "draft" });
    expect(await told()).toBe(true);
    const seriesId = await f.user.mutation(api.series.create, { brandId: "corvo", title: "Articles", kind: "article" }) as Id<"postSeries">;
    await f.user.mutation(api.series.attach, { seriesId, key: "one", articlePostId: tide, companionPostIds: [postId] });
    expect(await told()).toBe(true);
    await f.t.run((ctx) => ctx.db.patch(seriesId, { archivedAt: NOW }));
    expect(await told()).toBe(false);
    // Buffer sent it before its series was put away.
    await change({ status: "published", scheduledDate: "2025-11-04", scheduledTime: "09:00" });
    expect(await told()).toBe(true);
    await change({ status: "draft" });
    expect(await told()).toBe(false);
    await f.link();
    await f.publish({ postId, text: "Our keel holds the ballast.", sentAt: NOW - 90 * DAY });
    expect(await told()).toBe(true);
  });
  it("lists newer articles about the same thing, and ideas that are still free", async () => {
    const f = await setup();
    const about = (subject: string, other: string) => `## One\n${part(subject)} ${other}`;
    const same = "barnacle estuary salinity current ebb neap spring slack brackish delta silt mudflat";
    const tide = await f.article("tide", { content: about("tidal gauge", same) });
    await f.article("lamp", { day: "2026-01-20", content: about("lighthouse", "keeper prism") });
    const gauge = await f.article("gauge", { day: "2026-01-21", content: about("tidal gauge", same) });
    await f.article("older", { day: "2026-01-02", content: about("tidal gauge", same) });
    const [free, shared] = [await f.idea(), await f.idea({ brandId: undefined, sourceTitle: "A page about gulls" })];
    await f.idea({ status: "used" });
    await f.idea({ status: "archived" });
    await f.idea({ userId: "other" });
    const { newer, ideas } = await f.options(tide);
    expect(newer).toEqual([{ id: gauge, title: "About the gauge" }]);
    expect(ideas).toEqual([{ id: shared, title: "A page about gulls" }, { id: free, title: "The gulls knew it 9 days before we did." }]);
  });
  it("only counts what is known to be out as the last post about an article", async () => {
    const f = await setup();
    const [tide, lamp] = [await f.article("tide", { day: "2025-10-01" }), await f.article("lamp", { day: "2025-10-02" })];
    const said = async () => {
      const { writing, articles } = await f.overview();
      return [writing.map(({ candidateId, reason }) => [candidateId, reason]), articles.map(({ lastAt }) => lastAt)];
    };
    const unknown = { code: "no-known-post" };
    // Buffer took it, and then nobody saw it go out.
    const lost = await f.post(tide, "Words that may never have gone out.", "2025-11-20");
    await f.t.run(async (ctx) => {
      const intentId = (await ctx.db.query("v2PublishingIntents").withIndex("by_post", (q) => q.eq("postId", lost)).first())!._id;
      await ctx.db.patch(lost, { status: "submitted" });
      await ctx.db.insert("v2PublishAttempts", {
        userId: "owner", postId: lost, intentId, providerId: "buffer", status: "ambiguous", idempotencyKey: "k", retryCount: 0, sanitizedResponse: {}, providerPostId: "sent",
        createdAt: NOW - 74 * DAY, updatedAt: NOW - 74 * DAY, submissionSnapshot: { postId: lost, brandId: "corvo", channelId: "linkedin", title: "", content: "Words", timezone: zone },
      } as never);
    });
    expect((await f.overview()).items.find(({ id }) => id === lost)).toMatchObject({ status: "needs-check" });
    expect(await said()).toEqual([[[tide, unknown], [lamp, unknown]], [null, null]]);
    // It may be out, so another one keeps its distance.
    await f.t.run((ctx) => ctx.db.patch(lost, { scheduledDate: "2025-12-30" }));
    expect((await said())[0]).toEqual([[lamp, unknown]]);
    await f.t.run((ctx) => ctx.db.patch(lost, { scheduledDate: "2025-11-20" }));
    // LinkedIn shows it after all.
    await f.link();
    const sentAt = Date.parse("2025-11-20T17:00:00Z");
    await f.publish({ postId: lost, providerPostId: "sent", text: "Words", sentAt });
    expect(await said()).toEqual([[[lamp, unknown], [tide, { code: "last-promoted", days: 73 }]], [sentAt, null]]);
    // A plan for May says nothing about what came before.
    await f.post(lamp, "Planned for May.", "2026-05-05");
    expect(await said()).toEqual([[[lamp, unknown], [tide, { code: "last-promoted", days: 73 }]], [sentAt, Date.parse("2026-05-05T16:00:00Z")]]);
  });
  it("remembers what LinkedIn showed long ago", async () => {
    const f = await setup();
    const tide = await f.article("tide", { day: "2025-05-01", content: `Intro.\n\n## Keel\nBallast and keel. ${part("harbor")}\n\n## Sail\nCanvas and rigging. ${part("harbor")}` });
    const lamp = await f.article("lamp", { day: "2025-06-01" });
    await f.link();
    const sentAt = NOW - 250 * DAY;
    await f.publish({ text: "The keel holds the ballast. https://example.com/tide", sentAt });
    const page = await f.overview();
    expect(page.articles.map(({ id, lastAt }) => [id, lastAt])).toEqual([[tide, sentAt], [lamp, null]]);
    expect(page.writing.map(({ candidateId, reason }) => [candidateId, reason.code])).toEqual([[lamp, "no-known-post"], [tide, "last-promoted"]]);
    expect((await f.options(tide)).sections.map(({ heading, told }) => [heading, told])).toEqual([["Sail", false], ["Keel", true]]);
  });
  it("says from when it knows, once LinkedIn has more old posts than it reads", async () => {
    const f = await setup();
    const tide = await f.article("tide", { day: "2024-05-01" });
    const lamp = await f.article("lamp", { day: "2024-05-01" });
    await f.link();
    await f.publish({ text: "Long before. https://example.com/tide", sentAt: NOW - 700 * DAY });
    await f.publish({ text: "https://example.com/lamp", sentAt: NOW - 200 * DAY });
    const fill = (count: number) => f.t.run(async (ctx) => {
      const { _id, _creationTime, ...row } = (await ctx.db.query("linkedInPosts").first())!;
      for (let n = 0; n < count; n++) await ctx.db.insert("linkedInPosts", { ...row, providerPostId: `old-${count}-${n}`, text: "Something else.", sentAt: NOW - 400 * DAY });
    });
    await fill(998);
    const known = async () => Object.fromEntries((await f.overview()).articles.map(({ id, lastAt, outSince }) => [id, [lastAt, outSince]]));
    expect(await known()).toEqual({ [tide]: [NOW - 700 * DAY, null], [lamp]: [NOW - 200 * DAY, null] });
    // One more, and the oldest is not read any more.
    await fill(1);
    expect(await known()).toEqual({ [tide]: [null, NOW - 400 * DAY], [lamp]: [NOW - 200 * DAY, null] });
    // What is not read is far older than any article rests, so every day can still be filled.
    expect((await f.overview()).complete).toBe(true);
  });
  it("counts the newest time a post went out, also when the first one was long ago", async () => {
    const f = await setup();
    const tide = await f.article("tide", { day: "2025-05-01" });
    const postId = await f.post(tide, "The same words, sent twice.", "2025-05-10", { status: "published" });
    await f.link();
    for (const daysAgo of [100, 250, 70]) await f.publish({ postId, text: "The same words, sent twice.", sentAt: NOW - daysAgo * DAY });
    const page = await f.overview();
    expect(page.articles).toMatchObject([{ id: tide, lastAt: NOW - 70 * DAY }]);
  });
  it("counts a draft that the owner called the same as another post on the day that one went out", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    f.answers.push(() => f.say({ content: text("first tide") }));
    const { postId: draft } = await f.write(tide, await f.first(tide));
    // The same words, written before by hand. Nothing in it names the article.
    const { postId: own } = await f.user.mutation(api.publishing.createPostWithIntent, { brandId: "corvo", channelId: "linkedin", title: "Own", content: text("first tide"), timezone: zone });
    const seen = async (id: Id<"v2Posts">) => (await f.user.query(api.feed.detail, { id }))!;
    const sentAt = NOW - 3 * DAY;
    await f.user.mutation(api.feed.markPosted, { postId: own, seen: (await seen(own)).seen!, at: sentAt });
    const { question } = await seen(draft);
    await f.user.mutation(api.feed.markPosted, { postId: draft, seen: question!.seen, publishedId: question!.id });
    const page = await f.overview();
    expect(page.items.map(({ id }) => id)).toEqual([own]);
    expect(page.articles).toMatchObject([{ id: tide, lastAt: sentAt }]);
    // The draft was written to promote it once more, so all of the days within 60 are too soon.
    expect(page.articles[0].days).toEqual([]);
    await f.post(tide, "A post from before, with its own words.", "2026-01-20");
    expect((await f.overview()).suggestions).toEqual([]);
    await expect(f.write(tide, await f.first(tide), { day: "2026-02-04" })).rejects.toEqual(refusal(/less than 60 days/));
    f.answers.push(() => f.say({ content: text("lantern tide") }), () => f.say({ content: text("lantern tide") }));
    await expect(f.write(tide, await f.first(tide))).rejects.toEqual(refusal(/too much like an earlier post/));
    expect(JSON.parse(f.asked[1].body.messages[1].content).earlierPosts).toEqual([text("first tide").replace("#Harbor", "https://example.com/tide\n\n#Harbor"), "A post from before, with its own words."]);
  });
  it("counts an import that belongs to a draft the list does not show", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const postId = await f.post(tide, "Our keel holds the ballast.", "2026-02-11");
    await f.t.run((ctx) => ctx.db.patch(postId, { variantReviewStatus: "pending" }));
    const [before] = (await f.overview()).articles;
    expect([before.lastAt, before.days.length > 5]).toEqual([null, true]);
    await f.link();
    await f.publish({ postId, text: "Our keel holds.", sentAt: NOW - 5 * DAY });
    expect((await f.overview()).articles).toMatchObject([{ id: tide, lastAt: NOW - 5 * DAY, days: [] }]);
    // Neither does putting its series away take back that it went out.
    const own = await f.post(tide, "Sails and rigging.");
    await f.user.mutation(api.feed.markPosted, { postId: own, seen: (await f.user.query(api.feed.detail, { id: own }))!.seen!, at: NOW - DAY });
    const seriesId = await f.user.mutation(api.series.create, { brandId: "corvo", title: "Articles", kind: "article" }) as Id<"postSeries">;
    await f.user.mutation(api.series.attach, { seriesId, key: "one", articlePostId: tide, companionPostIds: [own] });
    await f.t.run((ctx) => ctx.db.patch(seriesId, { archivedAt: NOW }));
    expect((await f.overview()).articles).toMatchObject([{ id: tide, lastAt: NOW - DAY }]);
  });
  it("offers and writes nothing for an account that cannot be read as a whole", async () => {
    const f = await setup();
    const tide = await f.article("tide");
    const start = await f.first(tide);
    await f.t.run(async (ctx) => {
      const [post] = await ctx.db.query("v2Posts").collect();
      const { _id, _creationTime, blogArtifact, ...rest } = post;
      void [_id, _creationTime, blogArtifact];
      for (let i = 0; i < 301; i++) await ctx.db.insert("v2Posts", { ...rest, channelId: "linkedin", status: "draft", title: `Draft ${i}`, content: `Subject ${i}` });
    });
    const page = await f.overview();
    expect([page.complete, page.writing, page.articles]).toEqual([false, [], []]);
    expect((await f.options(tide)).refusal).toMatch(/more posts than can be checked/);
    await expect(f.write(tide, start)).rejects.toEqual(refusal(/not known when an article was last promoted/));
    expect(f.asked).toEqual([]);
  });
  it("suggests an article only where no waiting post fits", async () => {
    const f = await setup();
    const [tide, lamp] = [await f.article("tide"), await f.article("lamp", { day: "2026-01-20" })];
    await f.article("dark", { live: false });
    let page = await f.overview();
    expect(page.writing.map(({ candidateId, reason }) => [candidateId, reason.code])).toEqual([[tide, "no-known-post"], [lamp, "no-known-post"]]);
    expect(page.suggestions).toEqual([]);
    expect(page.articles.map(({ id, waiting, lastAt, days }) => [id, waiting, lastAt, days.length > 5])).toEqual([[tide, 0, null, true], [lamp, 0, null, true]]);
    // A missed post about it is used first.
    const missed = await f.post(tide, "Words about it.", "2026-01-13");
    page = await f.overview();
    expect(page.suggestions.map(({ candidateId }) => candidateId)).toEqual([missed]);
    expect(page.writing.map(({ candidateId }) => candidateId)).toEqual([lamp]);
    expect(page.writing[0].at).toBeGreaterThan(page.suggestions[0].at);
    expect(page.articles.find(({ id }) => id === tide)).toMatchObject({ waiting: 1, lastAt: null });
    // So is a draft, also when nobody approved it yet.
    await f.post(lamp, "A draft about the lamp.");
    expect((await f.overview()).writing).toEqual([]);
    // One that is planned rests the article.
    await f.post(lamp, "Words about the lamp.", "2026-02-12");
    page = await f.overview();
    expect(page.writing).toEqual([]);
    expect(page.articles.find(({ id }) => id === lamp)).toMatchObject({ days: [], waiting: 1, lastAt: Date.parse("2026-02-12T17:00:00Z") });
  });
});
