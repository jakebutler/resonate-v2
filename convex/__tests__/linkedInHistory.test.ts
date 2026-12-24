import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const DAY = 86_400_000;
const T = Date.parse("2026-05-04T16:00:00.000Z");

const channelRow = (over: Record<string, unknown> = {}) => ({
  id: "page-1", name: "corvo-labs-us", displayName: "Fixture", organizationId: "org", type: "page",
  service: "linkedin", isDisconnected: false, isLocked: false, isQueuePaused: false, ...over,
});
const node = (id: string, over: Record<string, unknown> = {}) => ({
  id, channelId: "page-1", status: "sent", via: "network", text: `Fixture ${id}`,
  sentAt: new Date(T).toISOString(), externalLink: "https://www.linkedin.com/feed/update/1", metrics: [], ...over,
});

/** A small stand-in for Buffer and lnkd.in. */
function world(options: {
  organizations?: string[];
  channels?: unknown[];
  pages?: Record<string, unknown[][]>;
  failPage?: number;
  /** Defaults to plenty of requests left. */
  headers?: Record<string, string>;
  /** Send `headers` with this many answers only. */
  headersFor?: number;
  links?: Record<string, string>;
} = {}) {
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://lnkd.in/")) {
      calls.push("link");
      const target = options.links?.[url];
      return new Response(target ? `<a data-tracking-control-name="external_url_click" href="${target}">` : "", {
        status: target ? 200 : 429,
      });
    }
    const { query, variables } = JSON.parse(String(init?.body));
    if (/mutation/i.test(query)) throw new Error("The import must never write to Buffer");
    const json = (data: unknown) =>
      Response.json({ data }, {
        headers: calls.length <= (options.headersFor ?? Infinity) ? (options.headers ?? { ratelimit: `"30d"; r=2900; t=864000` }) : undefined,
      });
    if (query.includes("organizations")) return calls.push("account"), json({ account: { organizations: (options.organizations ?? ["org"]).map((id) => ({ id })) } });
    if (query.includes("channels(")) return calls.push("channels"), json({ channels: options.channels ?? [channelRow()] });
    calls.push("posts");
    const pages = options.pages?.[variables.input.filter.channelIds[0]] ?? [[node("a")]];
    const index = Number(variables.after ?? 0);
    if (options.failPage === index) return new Response("no", { status: 502 });
    return json({
      posts: {
        edges: pages[index].map((row) => ({ node: row })),
        pageInfo: { hasNextPage: index + 1 < pages.length, endCursor: String(index + 1) },
      },
    });
  });
  vi.stubGlobal("fetch", fetchImpl);
  return { fetchImpl, calls };
}

async function setup(link = true) {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "owner" });
  const other = t.withIdentity({ subject: "other" });
  await owner.mutation(api.publishing.seedMvpWorkspace, {});
  await other.mutation(api.publishing.seedMvpWorkspace, {});
  const bind = (userId: string, brandId: "corvo" | "personal" = "corvo", channelId = "page-1") =>
    t.mutation(internal.linkedInHistory.bind, {
      userId, brandId, organizationId: "org", channelId, channelName: "corvo-labs-us", kind: "page",
    });
  if (link) await bind("owner");
  const rows = () => t.run((ctx) => ctx.db.query("linkedInPosts").collect());
  return { t, owner, other, bind, rows };
}

beforeEach(() => {
  vi.stubEnv("BUFFER_API_KEY", "fixture-secret");
  vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", "approved");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("importing what was published", () => {
  it("saves every page once, and a second run adds nothing", async () => {
    const { owner, rows } = await setup();
    world({ pages: { "page-1": [[node("a")], [node("b", { via: "api" })]] } });
    expect(await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).toEqual({ ok: true, added: 2 });
    expect(await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).toEqual({ ok: true, added: 0 });
    expect((await rows()).map((r) => [r.providerPostId, r.origin])).toEqual([["a", "linkedin"], ["b", "buffer"]]);
    expect(await owner.query(api.linkedInHistory.status, { brandId: "corvo" })).toMatchObject({
      running: false, problem: null, completeAt: expect.any(Number),
    });
  });

  it("works with sending switched off, and never calls Buffer without a key", async () => {
    const { owner } = await setup();
    vi.stubEnv("BUFFER_LIVE_SUBMISSION", "off");
    world();
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).ok).toBe(true);
    vi.stubEnv("BUFFER_API_KEY", "");
    const { fetchImpl } = world();
    expect(await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).toMatchObject({ ok: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("keeps the first page when a later one fails, says so, and does not claim a complete look", async () => {
    const { owner, rows } = await setup();
    world({ pages: { "page-1": [[node("a")], [node("b")]] }, failPage: 1 });
    expect(await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).toMatchObject({ ok: false, added: 1 });
    expect(await rows()).toHaveLength(1);
    expect(await owner.query(api.linkedInHistory.status, { brandId: "corvo" }))
      .toMatchObject({ problem: "provider", completeAt: null });
  });

  it("keeps posts, links and numbers that a later answer leaves out", async () => {
    const { owner, rows } = await setup();
    const metric = (type: string, value: number) => ({ type, value });
    world({ pages: { "page-1": [[node("a", { metrics: [metric("impressions", 40), metric("reactions", 2)] }), node("b")]] } });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    world({ pages: { "page-1": [[node("a", { externalLink: null, metrics: [metric("reactions", 5)], text: "Edited on LinkedIn" })]] } });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    const saved = await rows();
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({
      text: "Edited on LinkedIn", metrics: { impressions: 40, reactions: 5 }, url: expect.stringContaining("linkedin.com"),
    });
  });

  it("keeps the text and its looked-up link when Buffer leaves the text out, and says the look was partial", async () => {
    const { owner, rows } = await setup();
    const short = "https://lnkd.in/abc";
    world({ pages: { "page-1": [[node("a", { text: `Read ${short}` })]] }, links: { [short]: "https://example.com/a" } });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    const before = (await rows())[0];
    // Not returned at all, or none, as for a post with only an image.
    for (const [text, ok] of [[undefined, false], [null, true]] as const) {
      world({ pages: { "page-1": [[node("a", { text })]] } });
      expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).ok).toBe(ok);
      expect((await rows())[0]).toEqual(before);
    }
    world({ pages: { "page-1": [[node("a", { text: "" })]] } });
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).ok).toBe(true);
    expect((await rows())[0]).toMatchObject({ text: "", links: [] });
  });

  it("reports a disconnected or replaced account instead of an empty history", async () => {
    const { owner } = await setup();
    for (const channels of [[channelRow({ isDisconnected: true })], [channelRow({ id: "page-2" })], []]) {
      const { calls } = world({ channels });
      expect(await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).toMatchObject({
        ok: false, reason: expect.stringContaining("no longer connected"),
      });
      expect(calls).not.toContain("posts");
    }
  });

  const balance = (t: Awaited<ReturnType<typeof setup>>["t"]) =>
    t.run(async (ctx) => (await ctx.db.query("bufferPollControl").first())?.monthly?.remaining);
  const long = { "page-1": Array.from({ length: 30 }, (_, i) => [node(`p${i}`)]) };

  it("keeps the monthly reserve for sending, and remembers it without asking again", async () => {
    const { t, owner } = await setup();
    const low = (r: number, hours: number) => ({ ratelimit: `"15m"; r=140; t=600, "24h"; r=500; t=3600, "30d"; r=${r}; t=${hours * 3600}` });
    const first = world({ headers: low(120, 36) });
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).reason).toMatch(/monthly/);
    expect(first.calls).toEqual(["account"]);
    const second = world();
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).reason).toMatch(/monthly/);
    expect(second.calls).toEqual([]);
    // The window resets, so the old number no longer counts.
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("bufferPollControl").first())!;
      await ctx.db.patch(row._id, { monthly: { remaining: 10, resetsAt: Date.now() - 1 } });
    });
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).ok).toBe(true);
  });

  it("stops at the reserve in the middle of a long read, and counts requests Buffer says nothing about", async () => {
    const { t, owner, rows } = await setup();
    const pages = { "page-1": Array.from({ length: 9 }, (_, i) => [node(`p${i}`)]) };
    const { calls } = world({ pages, headers: { ratelimit: `"3000-in-30days"; r=304; t=864000` } });
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).reason).toMatch(/monthly/);
    // Buffer repeats the same number, but our own count still goes down.
    expect(calls).toHaveLength(5);
    expect(await balance(t)).toBe(300);
    expect((await rows()).length).toBeGreaterThan(0);
    const again = world({ pages, headers: { ratelimit: `"3000-in-30days"; r=304; t=864000` } });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect(again.calls).toHaveLength(0);
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("bufferPollControl").first())!;
      await ctx.db.patch(row._id, { monthly: { remaining: 900, resetsAt: Date.now() + 5 * DAY } });
    });
    const quiet = world({ headersFor: 0 });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect((await t.run((ctx) => ctx.db.query("bufferPollControl").first()))?.monthly?.remaining).toBe(900 - quiet.calls.length);
  });

  it("spends only what is left above the reserve when Buffer reports no limits", async () => {
    const { t, owner } = await setup();
    await t.run((ctx) => ctx.db.insert("bufferPollControl", {
      key: "buffer", monthly: { remaining: 301, resetsAt: Date.now() + 5 * DAY },
    }));
    const { calls } = world({ pages: long, headersFor: 0 });
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).reason).toMatch(/monthly/);
    expect(calls).toHaveLength(1);
    expect(await balance(t)).toBe(300);
    const next = world({ pages: long });
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).reason).toMatch(/monthly/);
    expect(next.calls).toHaveLength(0);
  });

  it("keeps counting when Buffer reports its limits once and then goes quiet", async () => {
    const { t, owner } = await setup();
    const { calls } = world({ pages: long, headers: { ratelimit: `"30d"; r=304; t=864000` }, headersFor: 1 });
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).reason).toMatch(/monthly/);
    expect(calls).toHaveLength(5);
    expect(await balance(t)).toBe(300);
    const next = world({ pages: long });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect(next.calls).toHaveLength(0);
  });

  it("stops after the account lookup when nobody knows how many requests are left, then waits an hour", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { owner, rows } = await setup();
    const run = async (headersFor: number) => {
      const { calls } = world({ headersFor });
      return { result: await owner.action(api.linkedInImport.importNow, { brandId: "corvo" }), calls };
    };
    const first = await run(0);
    expect(first.result.reason).toMatch(/did not report/);
    expect(first.calls).toEqual(["account", "channels"]);
    expect((await run(9)).calls).toEqual([]);
    vi.setSystemTime(Date.now() + 61 * 60_000);
    expect((await run(9)).result.ok).toBe(true);
    expect(await rows()).toHaveLength(1);
  });

  it("spends two requests at most while the number is unknown, however many organizations there are", async () => {
    const { owner } = await setup();
    const orgs = ["org", "org-2", "org-3", "org-4"];
    const { calls } = world({ headersFor: 0, organizations: orgs });
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).ok).toBe(false);
    expect(calls).toHaveLength(2);
    // Once Buffer reports the number, the next run can look at all of them.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61 * 60_000 });
    world({ organizations: orgs });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    const last = world({ organizations: orgs });
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).ok).toBe(true);
    expect(last.calls).toEqual(["account", "channels", "channels", "channels", "channels", "posts"]);
  });

  it("counts down over short runs even when Buffer keeps repeating one number", async () => {
    const { t, owner } = await setup();
    for (const left of [303, 301]) {
      world({ headers: { ratelimit: `"30d"; r=304; t=864000` }, channels: [] });
      await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
      expect(await balance(t)).toBe(left);
    }
    const { calls } = world({ headers: { ratelimit: `"30d"; r=304; t=864000` }, channels: [] });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect(calls).toHaveLength(1);
    expect(await balance(t)).toBe(300);
  });

  it("lowers the remembered number until its window ends, and never raises it", async () => {
    const { t } = await setup();
    const resetsAt = Date.now() + 5 * DAY;
    const finish = (token: string, remaining?: number) => t.mutation(internal.bufferDelivery.finishPoll, {
      token, requests: 3, ...(remaining === undefined ? {} : { monthly: { remaining, resetsAt } }),
    });
    await t.run((ctx) => ctx.db.insert("bufferPollControl", {
      key: "buffer", claimToken: "newer", claimedUntil: Date.now() + DAY, monthly: { remaining: 400, resetsAt },
    }));
    await finish("late", 900);
    expect(await balance(t)).toBe(397);
    await finish("late", 350);
    expect(await balance(t)).toBe(350);
    await finish("newer", 900);
    expect(await balance(t)).toBe(347);
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("bufferPollControl").first())!;
      await ctx.db.patch(row._id, { monthly: { remaining: 347, resetsAt: Date.now() - 1 } });
    });
    await finish("newer", 900);
    expect(await balance(t)).toBe(900);
  });

  it("lets a check that started before the deploy finish, without freeing a newer lock", async () => {
    const { t } = await setup();
    const control = () => t.run((ctx) => ctx.db.query("bufferPollControl").first());
    await t.run((ctx) => ctx.db.insert("bufferPollControl", { key: "buffer", claimedUntil: Date.now() + DAY }));
    const wait = Date.now() - 1;
    await t.mutation(internal.bufferDelivery.finishPoll, { backoffUntil: wait });
    expect(await control()).toMatchObject({ backoffUntil: wait });
    expect((await control())?.claimedUntil).toBeUndefined();
    expect(await t.mutation(internal.bufferDelivery.claimPoll, { token: "new" })).toBe(true);
    const longer = Date.now() + DAY;
    await t.mutation(internal.bufferDelivery.finishPoll, { backoffUntil: longer });
    expect(await control()).toMatchObject({ claimToken: "new", claimedUntil: expect.any(Number), backoffUntil: longer });
  });

  it("respects Buffer’s wait and a status check that is already running", async () => {
    const { t, owner } = await setup();
    await t.mutation(internal.bufferDelivery.claimPoll, { token: "status" });
    const { fetchImpl } = world();
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).reason).toMatch(/busy/);
    await t.mutation(internal.bufferDelivery.finishPoll, { token: "status", backoffUntil: Date.now() + DAY });
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).reason).toMatch(/busy/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("never releases a Buffer lock someone else has taken since, but still passes on the wait", async () => {
    const { t } = await setup();
    expect(await t.mutation(internal.bufferDelivery.claimPoll, { token: "slow" })).toBe(true);
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("bufferPollControl").first())!;
      await ctx.db.patch(row._id, { claimedUntil: Date.now() - 1 });
    });
    expect(await t.mutation(internal.bufferDelivery.claimPoll, { token: "next" })).toBe(true);
    const wait = Date.now() + 1000;
    await t.mutation(internal.bufferDelivery.finishPoll, { token: "slow", backoffUntil: wait });
    expect(await t.run((ctx) => ctx.db.query("bufferPollControl").first())).toMatchObject({ claimToken: "next", backoffUntil: wait });
    await t.mutation(internal.bufferDelivery.finishPoll, { token: "next" });
    expect((await t.run((ctx) => ctx.db.query("bufferPollControl").first()))?.claimedUntil).toBeUndefined();
  });

  it("cleans up after itself when a save fails", async () => {
    const { t, owner, rows } = await setup();
    world({ pages: { "page-1": [[node("a", { channelId: "page-1" })]] } });
    const real = globalThis.fetch;
    const during = (change: (account: Doc<"linkedInAccounts">) => Partial<Doc<"linkedInAccounts">>) =>
      vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
        if (String(init.body).includes("BufferHistory"))
          await t.run(async (ctx) => {
            const row = (await ctx.db.query("linkedInAccounts").first())!;
            await ctx.db.patch(row._id, change(row));
          });
        return real(input, init);
      });
    // The account changed under a run that still owns its claim: the post no longer fits it.
    during(() => ({ channelId: "page-9" }));
    await expect(owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).rejects.toThrow(/another account/);
    expect(await t.run((ctx) => ctx.db.query("linkedInAccounts").first())).toMatchObject({ problem: "provider" });
    expect((await t.run((ctx) => ctx.db.query("linkedInAccounts").first()))?.runId).toBeUndefined();
    expect(await t.mutation(internal.bufferDelivery.claimPoll, { token: "free" })).toBe(true);
    await t.mutation(internal.bufferDelivery.finishPoll, { token: "free" });
    // A newer run took over: this one saves nothing and leaves the newer claim alone.
    during(() => ({ channelId: "page-1", runId: "newer" }));
    await t.run(async (ctx) => ctx.db.patch((await ctx.db.query("linkedInAccounts").first())!._id, { channelId: "page-1" }));
    await expect(owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).rejects.toThrow(/newer/);
    expect((await t.run((ctx) => ctx.db.query("linkedInAccounts").first()))?.runId).toBe("newer");
    expect(await rows()).toEqual([]);
  });

  it("shows an abandoned run as interrupted and lets the next one start", async () => {
    const { t, owner } = await setup();
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("linkedInAccounts").first())!;
      await ctx.db.patch(row._id, { runId: "dead", startedAt: Date.now() - 11 * 60_000 });
    });
    expect(await owner.query(api.linkedInHistory.status, { brandId: "corvo" })).toMatchObject({ running: false, problem: "interrupted" });
    world();
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).ok).toBe(true);
  });
});

describe("links", () => {
  const short = "https://lnkd.in/abc";
  it("stores the real address once and does not ask again", async () => {
    const { owner, rows } = await setup();
    const setupWorld = () => world({
      pages: { "page-1": [[node("a", { text: `Read ${short}` }), node("b", { text: `Again ${short}` })]] },
      links: { [short]: "https://example.com/blog/a" },
    });
    setupWorld();
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect((await rows()).map((r) => r.links)).toEqual(
      Array(2).fill([{ url: short, tries: 1, target: "https://example.com/blog/a" }]));
    const { calls } = setupWorld();
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect(calls).not.toContain("link");
    expect((await rows())[0].links[0].target).toBe("https://example.com/blog/a");
  });
  it("gives up after three refusals and still counts the import as good", async () => {
    const { owner } = await setup();
    let asked = 0;
    for (let run = 0; run < 5; run++) {
      const { calls } = world({ pages: { "page-1": [[node("a", { text: short })]] } });
      expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).ok).toBe(true);
      asked += calls.filter((c) => c === "link").length;
    }
    expect(asked).toBe(3);
  });
  it("looks up every waiting link over several runs, however many there are", async () => {
    const { owner, rows } = await setup();
    const url = (i: number) => `https://lnkd.in/l${i}`;
    const posts = Array.from({ length: 90 }, (_, i) => node(`p${i}`, { text: url(i) }));
    const options = {
      pages: { "page-1": [posts.slice(0, 50), posts.slice(50)] },
      links: Object.fromEntries(posts.map((_, i) => [url(i), `https://example.com/${i}`])),
    };
    for (const left of [50, 10, 0]) {
      world(options);
      await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
      expect((await rows()).filter((row) => row.linksPending)).toHaveLength(left);
    }
    expect((await rows()).every((row) => row.links[0].target)).toBe(true);
  });
});

describe("linking to Resonate posts", () => {
  async function sent(t: Awaited<ReturnType<typeof setup>>["t"], subject: string, over: Record<string, unknown> = {}) {
    const { postId, intentId } = await t.withIdentity({ subject }).mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "linkedin", title: "Fixture", content: "Exact copy", timezone: "UTC",
    });
    await t.run((ctx) => ctx.db.insert("v2ProviderStates", {
      postId, intentId, providerId: "buffer", status: "published", providerPostId: "a", createdAt: 1, updatedAt: 1, ...over,
    }));
    return postId;
  }
  it("joins by Buffer’s id only, never by wording, a simulated send or another person’s post", async () => {
    const { t, owner, rows } = await setup();
    await sent(t, "other");
    await sent(t, "owner", { simulated: true });
    world({ pages: { "page-1": [[node("a", { text: "Exact copy" })]] } });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect((await rows())[0].postId).toBeUndefined();
    const postId = await sent(t, "owner");
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect((await rows())[0].postId).toBe(postId);
  });
  it("joins nothing when two posts claim the same id, or the record names another account", async () => {
    const destination = (channelId: string) => ({
      channelId, organizationId: "org", displayName: "Fixture", handle: "fixture", accountType: "page",
      disconnected: false, locked: false, queuePaused: false, flagsVerified: true, checkedAt: 1,
      firstComment: { value: "unknown" as const, source: "unknown" as const, checkedAt: 1, evidence: "Fixture" },
    });
    const { t, owner, rows } = await setup();
    await sent(t, "owner", { destination: destination("page-7") });
    world();
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect((await rows())[0].postId).toBeUndefined();
    await sent(t, "owner", { destination: destination("page-1") });
    await sent(t, "owner");
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect((await rows())[0].postId).toBeUndefined();
  });
  it("undoes a join when the record turns out to name another account", async () => {
    const { t, owner, rows } = await setup();
    const postId = await sent(t, "owner");
    world();
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect((await rows())[0].postId).toBe(postId);
    await t.run(async (ctx) => {
      const state = (await ctx.db.query("v2ProviderStates").collect()).find((row) => row.providerPostId === "a")!;
      await ctx.db.patch(state._id, { destination: {
        channelId: "page-7", organizationId: "org", displayName: "Fixture", handle: "fixture", accountType: "page",
        disconnected: false, locked: false, queuePaused: false, flagsVerified: true, checkedAt: 1,
        firstComment: { value: "unknown", source: "unknown", checkedAt: 1, evidence: "Fixture" },
      } });
    });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    expect((await rows())[0].postId).toBeUndefined();
  });
  it("undoes a join when a second record contradicts it, and keeps it when the post was sent again", async () => {
    const { t, owner, rows } = await setup();
    const postId = await sent(t, "owner");
    const load = async () => {
      world();
      await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
      return (await rows())[0].postId;
    };
    expect(await load()).toBe(postId);
    await t.run(async (ctx) => {
      const state = (await ctx.db.query("v2ProviderStates").collect()).find((row) => row.postId === postId)!;
      await ctx.db.patch(state._id, { providerPostId: "sent-again" });
    });
    expect(await load()).toBe(postId);
    await sent(t, "owner");
    const second = await load();
    expect(second).not.toBe(postId);
    await sent(t, "owner");
    expect(await load()).toBeUndefined();
  });
});

describe("who may read or import", () => {
  it("gives another member of the same brand nothing", async () => {
    const { t, owner, other } = await setup();
    world();
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    const { fetchImpl } = world();
    expect(await other.query(api.linkedInHistory.status, { brandId: "corvo" })).toBeNull();
    const range = { from: T - DAY, to: T + DAY };
    expect((await other.query(api.linkedInHistory.published, range)).posts).toEqual([]);
    expect((await owner.query(api.linkedInHistory.published, range)).posts).toHaveLength(1);
    const lock = () => t.run((ctx) => ctx.db.query("bufferPollControl").first());
    const before = await lock();
    expect(await other.action(api.linkedInImport.importNow, { brandId: "corvo" })).toMatchObject({ ok: false });
    expect(await lock()).toEqual(before);
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(t.query(api.linkedInHistory.status, { brandId: "corvo" })).rejects.toThrow(/Unauthorized/);
  });
  it("refuses to bind one account twice, or to swap a brand’s account", async () => {
    const { bind } = await setup();
    await expect(bind("other")).rejects.toThrow(/already linked elsewhere/);
    await expect(bind("owner", "personal")).rejects.toThrow(/already linked elsewhere/);
    await expect(bind("owner", "corvo", "page-2")).rejects.toThrow(/different LinkedIn account/);
    await bind("owner");
  });
  it("lets only one of two people linking an account at the same moment have it", async () => {
    const { t, bind } = await setup(false);
    const results = await Promise.allSettled([bind("owner"), bind("other")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await t.run((ctx) => ctx.db.query("linkedInAccounts").collect())).toHaveLength(1);
  });
  async function removeOwner(t: Awaited<ReturnType<typeof setup>>["t"]) {
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query("v2BrandMemberships").collect())
        if (row.userId === "owner") await ctx.db.delete(row._id);
    });
  }
  it("gives nothing back to a removed member who joins again, until the operator links them", async () => {
    const { t, owner, bind } = await setup();
    world();
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    await removeOwner(t);
    const { fetchImpl } = world();
    await t.action(internal.linkedInImport.runDaily, {});
    await owner.mutation(api.publishing.seedMvpWorkspace, {});
    await t.action(internal.linkedInImport.runDaily, {});
    expect(await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).toMatchObject({ ok: false });
    expect(await owner.query(api.linkedInHistory.status, { brandId: "corvo" })).toBeNull();
    expect((await owner.query(api.linkedInHistory.published, { from: T - DAY, to: T + DAY })).posts).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
    await bind("owner");
    expect((await owner.query(api.linkedInHistory.published, { from: T - DAY, to: T + DAY })).posts).toHaveLength(1);
  });
  it("saves nothing more once access is removed during a run", async () => {
    const { t, owner, rows } = await setup();
    world();
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
      if (String(init.body).includes("BufferHistory")) await removeOwner(t);
      return real(input, init);
    });
    await expect(owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).rejects.toThrow(/removed/);
    expect(await rows()).toEqual([]);
    expect(await t.mutation(internal.bufferDelivery.claimPoll, { token: "free" })).toBe(true);
  });
  it("links accounts by name and kind, and reports what is missing", async () => {
    const { t } = await setup(false);
    world({ channels: [channelRow(), channelRow({ id: "me", name: "someone", type: "profile" })] });
    expect(await t.action(internal.linkedInImport.linkAccounts, { userId: "owner", brandIds: ["corvo", "personal", "lower-db"] }))
      .toEqual([
        { brandId: "corvo", result: "linked" },
        { brandId: "personal", result: "linked" },
        { brandId: "lower-db", result: "not-connected" },
      ]);
  });
  it("links under the same request limit and lock as an import, and frees the lock", async () => {
    const { t } = await setup(false);
    const link = () => t.action(internal.linkedInImport.linkAccounts, { userId: "owner", brandIds: ["corvo"] });
    const control = () => t.run((ctx) => ctx.db.query("bufferPollControl").first());
    world();
    await link();
    expect(await control()).toMatchObject({ monthly: { remaining: 2899 } });
    expect((await control())?.claimedUntil).toBeUndefined();
    await t.mutation(internal.bufferDelivery.claimPoll, { token: "status" });
    const quiet = world();
    await expect(link()).rejects.toThrow(/busy/);
    await t.mutation(internal.bufferDelivery.finishPoll, {
      token: "status", monthly: { remaining: 300, resetsAt: Date.now() + DAY },
    });
    await expect(link()).rejects.toThrow(/nearly used up/);
    expect(quiet.calls).toEqual([]);
  });
});

it("returns only posts Resonate does not already show, oldest first, inside the range", async () => {
  const { t, owner } = await setup();
  world({ pages: { "page-1": [[
    node("late", { sentAt: new Date(T + 2 * DAY).toISOString() }), node("early"),
    node("outside", { sentAt: new Date(T + 40 * DAY).toISOString() }), node("linked"),
  ]] } });
  await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
  const { postId } = await owner.mutation(api.publishing.createPostWithIntent, {
    brandId: "corvo", channelId: "linkedin", title: "Fixture", content: "Copy", timezone: "UTC",
  });
  await t.run(async (ctx) => {
    const row = (await ctx.db.query("linkedInPosts").collect()).find((r) => r.providerPostId === "linked")!;
    await ctx.db.patch(row._id, { postId });
  });
  const list = await owner.query(api.linkedInHistory.published, { from: T, to: T + 7 * DAY });
  expect(list.posts.map((r) => r.text)).toEqual(["Fixture early", "Fixture late"]);
  expect(list.partial).toBe(false);
  expect((await owner.query(api.linkedInHistory.published, { from: T, to: T + DAY, brandIds: ["personal"] })).posts).toEqual([]);
  await expect(owner.query(api.linkedInHistory.published, { from: 0, to: T })).rejects.toThrow(/100 days/);
});

it("counts only posts it can list, and says when there are more", async () => {
  const { t, owner } = await setup();
  await t.run(async (ctx) => {
    for (let i = 0; i < 301; i++)
      await ctx.db.insert("linkedInPosts", {
        userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page-1", providerPostId: `x${i}`,
        origin: "linkedin", text: `x${i}`, sentAt: T + i, links: [], linksPending: false,
      });
  });
  const list = await owner.query(api.linkedInHistory.published, { from: T, to: T + DAY });
  expect([list.posts.length, list.partial]).toEqual([300, true]);
});
