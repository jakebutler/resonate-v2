import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const NOW = Date.parse("2026-02-02T16:00:00Z");
const DAY = 86_400_000;
const VOICE = "# Voice\n\nNever ask a question at the end.\nWe were founded by the pier.";
const words = (word: string) => `I stood on the ${word} pier. ${Array.from({ length: 40 }, (_, i) => `${word}${i}`).join(" ")}\nWhat would your log say?`;
const names = ["tide", "gull", "rope", "crane", "buoy", "sail"];
const quotes = [{ post: 1, text: "I stood on the tide pier." }, { post: 2, text: "I stood on the gull pier." }];
const add = { find: "", text: "Open with where you stood.", why: "Posts begin at a place.", quotes };
const change = { ...add, find: "Never ask a question at the end.", text: "End with one question." };

async function setup() {
  const t = convexTest(schema, modules);
  const [user, other] = ["owner", "other"].map((subject) => t.withIdentity({ subject }));
  for (const who of [user, other]) await who.mutation(api.publishing.seedMvpWorkspace, {});
  const profileId = await t.run((ctx) => ctx.db.insert("voiceProfiles", {
    brandId: "corvo", name: "Harbor", markdown: VOICE, version: 3, chosen: true, savedAt: 1, savedBy: "owner", versions: [{ name: "Harbor", markdown: VOICE, version: 3, savedAt: 1, savedBy: "owner" }],
  }));
  await t.mutation(internal.linkedInHistory.bind, { userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", channelName: "fixture", kind: "page" });
  let count = 0;
  const publish = (over: Record<string, unknown>) => t.run((ctx) => ctx.db.insert("linkedInPosts", {
    userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", providerPostId: `hand-${++count}`, origin: "linkedin",
    text: "Something by hand.", sentAt: NOW - DAY, links: [], linksPending: false, ...over,
  } as never)) as Promise<Id<"linkedInPosts">>;
  const ids: Id<"linkedInPosts">[] = [];
  for (const [i, name] of names.entries()) ids.push(await publish({ text: words(name), sentAt: NOW - (i + 1) * DAY, url: i ? undefined : "https://example.com/1" }));
  const write = async (content: string) => (await user.mutation(api.publishing.createPostWithIntent, { brandId: "corvo", channelId: "linkedin", title: "Post", content, timezone: "UTC" })).postId;
  const asked: { model: string; messages: { content: string }[] }[] = [];
  /** What the writing service says next, and what happens before it does. */
  const answers: (() => Response | Promise<Response>)[] = [];
  const say = (...suggestions: unknown[]) => Response.json({ choices: [{ message: { content: JSON.stringify({ suggestions }) } }] });
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    return (answers.shift() ?? (() => new Response(null, { status: 500 })))();
  });
  let request = 0;
  const compare = (over: { version?: number; requestId?: string } = {}, who = user) =>
    who.action(api.voiceComparison.compare, { profileId, version: 3, requestId: `r${++request}`, ...over });
  const state = (who = user) => who.query(api.voiceComparison.state, { profileId });
  const ready = async (...suggestions: unknown[]) => {
    answers.push(() => say(...suggestions));
    await compare();
    return (await state()).result!;
  };
  const save = (runId: Id<"voiceComparisons">, chosen: string[], who = user) => who.mutation(api.voiceComparison.save, { runId, ids: chosen });
  const voice = async () => (await t.run((ctx) => ctx.db.get(profileId)))!;
  const runs = () => t.run((ctx) => ctx.db.query("voiceComparisons").collect());
  return { t, user, other, profileId, ids, publish, write, asked, answers, say, compare, state, ready, save, voice, runs };
}
type Fixture = Awaited<ReturnType<typeof setup>>;
const refusal = (message: RegExp) => expect.objectContaining({ data: expect.objectContaining({ code: "FEED_REFUSED", message: expect.stringMatching(message) }) });
const grant = (...subjects: string[]) =>
  vi.stubEnv("RESONATE_ACCESS_GRANTS", JSON.stringify(subjects.map((subject) => ({ subject, capability: "voice:edit", scope: "corvo" }))));
const unlink = (f: Fixture) => f.t.run(async (ctx) => { for (const row of await ctx.db.query("linkedInAccounts").collect()) await ctx.db.delete(row._id); });
const edit = (f: Fixture, markdown = `${VOICE}\nMore.`) => f.user.mutation(api.voice.saveProfile, { profileId: f.profileId, name: "Harbor", markdown, expectedVersion: 3 });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  grant("owner");
  vi.stubEnv("CORTEX_API_KEY", "");
  vi.stubEnv("OPENAI_API_KEY", "test-only");
  vi.stubEnv("CAMPAIGN_DRAFT_MODEL", "");
  vi.stubEnv("CAMPAIGN_DRAFT_COST_PER_DRAFT_CENTS", "4");
  vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "20");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("comparing a voice with published posts", () => {
  it("says first what it will do, and then asks once", async () => {
    const f = await setup();
    expect(await f.state()).toEqual({ refusal: null, posts: 6, since: NOW - 6 * DAY, cost: { estimate: 8, used: 0, limit: 20 }, latest: null, result: null });
    const result = await f.ready(add, change);
    expect(f.asked).toHaveLength(1);
    expect(JSON.parse(f.asked[0].messages[1].content)).toEqual({ voice: VOICE, posts: names.map((name, i) => ({ post: i + 1, text: words(name) })) });
    expect(result).toMatchObject({ version: 3, posts: 6, from: NOW - 6 * DAY, to: NOW - DAY, comparedAt: NOW, outdated: 0, suggestions: [
      { id: "1", find: "", text: add.text, why: add.why, quotes: [
        { text: quotes[0].text, sentAt: NOW - DAY, url: "https://example.com/1" }, { text: quotes[1].text, sentAt: NOW - 2 * DAY, url: null }] },
      { id: "2", find: change.find, text: change.text },
    ] });
    // Nothing changed.
    expect(await f.voice()).toMatchObject({ markdown: VOICE, version: 3 });
    expect((await f.state()).cost).toEqual({ estimate: 8, used: 8, limit: 20 });
  });

  it("only takes what was not written with Resonate", async () => {
    const f = await setup();
    const joined = await f.write("Any other text about something else that was planned here.");
    await f.t.run((ctx) => ctx.db.patch(f.ids[0], { postId: joined }));
    // Pasted by hand, and since then put away.
    const pasted = await f.write(words("gull"));
    await f.user.mutation(api.postArchive.archive, { postId: pasted });
    const marked = await f.write("What it said before the owner wrote it again on LinkedIn itself.");
    await f.t.run((ctx) => ctx.db.insert("manualPublications", {
      userId: "owner", brandId: "corvo", postId: marked, text: words("rope"), at: NOW, publishedId: f.ids[3], previousStatus: "draft",
    }));
    await f.publish({ text: "Too short to say anything." });
    await f.publish({ text: words("elsewhere"), channelId: "profile" });
    await f.publish({ text: words("somebody"), userId: "other" });
    expect(await f.state()).toMatchObject({ posts: 2, refusal: expect.stringMatching(/^There are too few posts to compare with: 2 of at least 5\./) });
    await expect(f.compare()).rejects.toEqual(refusal(/too few posts/));
    expect(f.asked).toEqual([]);
  });

  it("says that nothing stood out, which is an answer too", async () => {
    const f = await setup();
    expect(await f.ready()).toMatchObject({ posts: 6, suggestions: [] });
    expect((await f.state()).latest).toBeNull();
  });
});

describe("paying", () => {
  it("does not pay twice for one click, for two tabs, or for the same question", async () => {
    const f = await setup();
    f.answers.push(async () => {
      expect((await f.state()).latest).toEqual({ state: "comparing" });
      await f.user.mutation(api.voiceComparison.close, { runId: (await f.runs())[0]._id });
      expect((await f.state()).latest).toEqual({ state: "comparing" });
      await expect(f.compare({ requestId: "one" })).rejects.toEqual(refusal(/still running/));
      await expect(f.compare()).rejects.toEqual(refusal(/is being compared/));
      return f.say(add);
    });
    await f.compare({ requestId: "one" });
    await f.compare({ requestId: "one" });
    await f.compare();
    expect(f.asked).toHaveLength(1);
    // Another post makes it another question.
    await f.publish({ text: words("wharf"), sentAt: NOW });
    const { runId } = await f.ready({ ...add, quotes: [{ post: 1, text: "I stood on the wharf pier." }, { post: 2, text: quotes[0].text }] });
    expect(f.asked).toHaveLength(2);
    expect((await f.runs()).filter(({ closed }) => !closed).map(({ _id }) => _id)).toEqual([runId]);
  });

  it("shares one sum for the day, and one place, with the drafts", async () => {
    const f = await setup();
    const draft = (over: Record<string, unknown>) => f.t.run(async (ctx) => ctx.db.insert("articlePostRuns", {
      userId: "owner", brandId: "corvo", articleId: await f.write("Any article at all that somebody drafted for the harbor.").then((id) => id), start: { kind: "section", key: "a" }, note: "",
      requestId: "d", snapshot: "s", status: "stored", startedAt: NOW - 1000, leaseUntil: NOW + 60_000, spentCents: 13, calls: 1, ...over,
    } as never)) as Promise<Id<"articlePostRuns">>;
    const running = await draft({ status: "running", spentCents: 4 });
    await expect(f.compare()).rejects.toEqual(refusal(/^Another draft is being written/));
    // It broke off. What it cost counts, and it stands in nobody's way.
    await f.t.run((ctx) => ctx.db.patch(running, { leaseUntil: NOW - 1, spentCents: 13 }));
    expect(await f.state()).toMatchObject({ refusal: "A comparison costs up to $0.08, and $0.13 of the $0.20 for one day is used. Try again tomorrow.", cost: { used: 13 } });
    await expect(f.compare()).rejects.toEqual(refusal(/for one day is used/));
    vi.setSystemTime(NOW + DAY);
    f.answers.push(() => f.say(add));
    await f.compare();
    expect(f.asked).toHaveLength(1);
  });

  it("ends one that broke off, and lets the next one begin", async () => {
    const f = await setup();
    const { runId } = (await f.user.mutation(internal.voiceComparison.claim, { profileId: f.profileId, version: 3, requestId: "gone" }))!;
    vi.setSystemTime(NOW + 3 * 60_000);
    expect((await f.state()).latest).toEqual({ state: "failed", runId, problem: "The comparison was interrupted. Nothing was changed. Try again." });
    await expect(f.compare({ requestId: "gone" })).rejects.toEqual(refusal(/interrupted/));
    await f.user.mutation(api.voiceComparison.close, { runId });
    expect((await f.state()).latest).toBeNull();
    // An answer that comes after all does not count.
    expect(await f.user.mutation(internal.voiceComparison.store, { runId, value: { suggestions: [add] } })).toEqual({ refused: expect.stringMatching(/interrupted/) });
    await f.ready(add);
    await expect(f.user.mutation(internal.voiceComparison.store, { runId, value: { suggestions: [change] } })).rejects.toEqual(refusal(/interrupted/));
    expect((await f.state()).result!.suggestions).toMatchObject([{ text: add.text }]);
  });

  it.each<[string, () => Response | Promise<Response>, RegExp]>([
    ["no answer", () => new Response(null, { status: 500 }), /^The comparison did not work\. Nothing was changed\./],
    ["too many requests", () => new Response(null, { status: 429 }), /busy/],
    ["a refusal", () => Response.json({ choices: [{ message: { refusal: "No." } }] }), /would not compare these/],
    ["something else than asked for", () => Response.json({ choices: [{ message: { content: '{"suggestions":[{"text":"Do."}]}' } }] }), /did not hold up/],
  ])("says so after %s, asks nothing more, and keeps what was there", async (_, answer, message) => {
    const f = await setup();
    await f.ready(add);
    await f.publish({ text: words("wharf"), sentAt: NOW });
    f.answers.push(answer);
    await expect(f.compare()).rejects.toEqual(refusal(message));
    expect(f.asked).toHaveLength(2);
    const { latest, result } = await f.state();
    expect(latest).toMatchObject({ state: "failed", problem: expect.stringMatching(message) });
    expect(result!.suggestions).toHaveLength(1);
    await f.user.mutation(api.voiceComparison.close, { runId: (latest as { runId: Id<"voiceComparisons"> }).runId });
    expect(await f.state()).toMatchObject({ latest: null, result: { suggestions: [{ id: "1" }] } });
  });
});

describe("saving suggestions", () => {
  it("writes one version with the chosen ones, and uses the result up", async () => {
    const f = await setup();
    const { runId } = await f.ready(add, change, { ...add, text: "Close with a question." });
    expect(await f.save(runId, ["2", "1"])).toEqual({ version: 4 });
    const markdown = "# Voice\n\nEnd with one question.\nWe were founded by the pier.\n\n## Observed in published posts\n\n- Open with where you stood.";
    const { versions, ...now } = await f.voice();
    expect(now).toMatchObject({ name: "Harbor", markdown, version: 4, savedAt: NOW, savedBy: "owner", chosen: true });
    expect(versions.map((one) => [one.version, one.markdown])).toEqual([[3, VOICE], [4, markdown]]);
    expect(await f.state()).toMatchObject({ result: null, latest: null });
    await expect(f.save(runId, ["3"])).rejects.toEqual(refusal(/changed in the meantime/));
    expect((await f.voice()).version).toBe(4);
  });

  it("is refused once the voice is another one, and then shows nothing old", async () => {
    const f = await setup();
    const { runId } = await f.ready(add);
    await edit(f);
    await expect(f.save(runId, ["1"])).rejects.toEqual(refusal(/changed in the meantime/));
    expect((await f.state()).result).toBeNull();
    await expect(f.compare()).rejects.toEqual(refusal(/changed somewhere else/));
    expect(await f.voice()).toMatchObject({ version: 4, markdown: `${VOICE}\nMore.` });
  });

  it("drops an answer about a voice that changed while it was asked", async () => {
    const f = await setup();
    f.answers.push(async () => { await edit(f); return f.say(add); });
    await expect(f.compare()).rejects.toEqual(refusal(/changed in the meantime/));
    expect(await f.state()).toMatchObject({ result: null });
  });

  it("drops an answer about posts that changed while it was asked", async () => {
    const f = await setup();
    f.answers.push(async () => { await f.t.run((ctx) => ctx.db.patch(f.ids[4], { text: words("wharf") })); return f.say(add); });
    await expect(f.compare()).rejects.toEqual(refusal(/^One of the posts changed in the meantime/));
    expect(await f.state()).toMatchObject({ result: null, latest: { state: "failed" } });
  });

  it("refuses nothing, something unknown, and more than fits", async () => {
    const f = await setup();
    const { runId } = await f.ready(add, change);
    await expect(f.save(runId, [])).rejects.toEqual(refusal(/at least one/));
    for (const ids of [["9"], ["1", "9"]]) await expect(f.save(runId, ids)).rejects.toEqual(refusal(/Look at what is left/));
    // The first alone would be too much, the second makes room for nothing.
    await f.t.run((ctx) => ctx.db.patch(f.profileId, { markdown: VOICE + "a".repeat(40_000 - VOICE.length) }));
    await expect(f.save(runId, ["1", "2"])).rejects.toEqual(refusal(/longer than 40,000 characters/));
    expect((await f.voice()).version).toBe(3);
    expect(await f.save(runId, ["2"])).toEqual({ version: 4 });
  });

  it("keeps the rest of the voice as it was, around everything that is saved", async () => {
    const f = await setup();
    const voice = (one: string, two: string) => `# Voice\n\n${one}\n\n## Observed in published posts\n\n${two}\n\n## Beliefs\n\nPiers matter.`;
    await f.t.run((ctx) => ctx.db.patch(f.profileId, { markdown: voice(change.find, "- Short lines.") }));
    const { runId } = await f.ready(add, change, { ...add, find: "- Short lines.", text: "- Short lines, one thought each." },
      { ...add, find: "- Short lines.\n\n## Beliefs\n\nPiers matter.", text: "Nothing." });
    await f.save(runId, ["1", "2", "3"]);
    expect((await f.voice()).markdown).toBe(voice(change.text, `- Short lines, one thought each.\n- ${add.text}`));
  });

  it("does not hold on to a quote that a post does not say any more", async () => {
    const f = await setup();
    const { runId } = await f.ready(add, { ...change, quotes: [quotes[1], { post: 3, text: "I stood on the rope pier." }] });
    // The owner rewrote it on LinkedIn, and the import brought that in.
    await f.t.run((ctx) => ctx.db.patch(f.ids[0], { text: words("tide").replace("I stood", "We sat") }));
    const { result } = await f.state();
    expect(result).toMatchObject({ outdated: 1, suggestions: [{ id: "2" }] });
    await expect(f.save(runId, ["1", "2"])).rejects.toEqual(refusal(/^A post that was quoted has changed since then/));
    expect((await f.voice()).version).toBe(3);
    // It is another question now.
    await f.ready({ ...add, quotes: [quotes[1], { post: 1, text: "We sat on the tide pier." }] });
    expect(f.asked).toHaveLength(2);
    expect((await f.state()).result).toMatchObject({ outdated: 0, suggestions: [{ quotes: [{ text: quotes[1].text }, { text: "We sat on the tide pier." }] }] });
  });

  it("puts it away when the owner wants none", async () => {
    const f = await setup();
    const { runId } = await f.ready(add);
    await f.other.mutation(api.voiceComparison.close, { runId });
    expect((await f.state()).result).not.toBeNull();
    await f.user.mutation(api.voiceComparison.close, { runId });
    expect(await f.state()).toMatchObject({ result: null, latest: null });
    await expect(f.save(runId, ["1"])).rejects.toEqual(refusal(/changed in the meantime/));
    // Asked again, it is asked again.
    await f.ready(change);
    expect(f.asked).toHaveLength(2);
  });
});

describe("whose voice and whose posts", () => {
  const closed = { posts: 0, since: null, cost: null, latest: null, result: null };

  it("shows a result to nobody else, also when they may change the voice", async () => {
    const f = await setup();
    grant("owner", "other");
    const { runId } = await f.ready(add);
    expect(await f.state(f.other)).toEqual({ refusal: "No LinkedIn account is linked to you for this brand, so there are no posts to compare with.", ...closed });
    await expect(f.compare({}, f.other)).rejects.toEqual(refusal(/No LinkedIn account is linked to you/));
    await expect(f.save(runId, ["1"], f.other)).rejects.toEqual(refusal(/not there any more/));
    expect(f.asked).toHaveLength(1);
  });

  it.each<[string, (f: Fixture) => unknown, RegExp]>([
    ["permission", () => grant(), /needs the workspace owner’s permission/],
    ["link", unlink, /No LinkedIn account is linked/],
  ])("asks for the %s again at every step", async (_, lose, message) => {
    const f = await setup();
    const { runId } = await f.ready(add);
    await f.publish({ text: words("wharf"), sentAt: NOW });
    f.answers.push(async () => { await lose(f); return f.say(add); });
    await expect(f.compare()).rejects.toEqual(refusal(message));
    expect(await f.state()).toEqual({ refusal: expect.stringMatching(message), ...closed });
    await expect(f.save(runId, ["1"])).rejects.toEqual(refusal(message));
    await expect(f.compare()).rejects.toEqual(refusal(message));
    expect(f.asked).toHaveLength(2);
    expect((await f.voice()).version).toBe(3);
  });

  it("does not save what another account's posts said", async () => {
    const f = await setup();
    const { runId } = await f.ready(add);
    await unlink(f);
    await f.t.mutation(internal.linkedInHistory.bind, { userId: "owner", brandId: "corvo", organizationId: "org", channelId: "new", channelName: "fixture", kind: "page" });
    expect((await f.state()).result).toMatchObject({ suggestions: [], outdated: 1 });
    await expect(f.save(runId, ["1"])).rejects.toEqual(refusal(/has changed since then/));
  });

  it("does nothing without a writing service, and says so", async () => {
    const f = await setup();
    vi.stubEnv("OPENAI_API_KEY", "");
    expect((await f.state()).refusal).toBe("Comparing is not set up yet.");
    await expect(f.compare()).rejects.toEqual(refusal(/not set up yet/));
  });
});
