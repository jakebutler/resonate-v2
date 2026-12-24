import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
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
  channels?: unknown[];
  pages?: Record<string, unknown[][]>;
  failPage?: number;
  headers?: Record<string, string>;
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
    const json = (data: unknown) => Response.json({ data }, { headers: options.headers });
    if (query.includes("organizations")) return calls.push("account"), json({ account: { organizations: [{ id: "org" }] } });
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
    world({ pages: { "page-1": [[node("a", { metrics: [{ type: "impressions", value: 40 }] }), node("b")]] } });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    world({ pages: { "page-1": [[node("a", { externalLink: null, metrics: null, text: "Edited on LinkedIn" })]] } });
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    const saved = await rows();
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({ text: "Edited on LinkedIn", metrics: { impressions: 40 }, url: expect.stringContaining("linkedin.com") });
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

  it("stops before reading posts when the monthly allowance is nearly gone", async () => {
    const { owner } = await setup();
    const { calls } = world({ headers: { ratelimit: `"15m"; r=140; t=600, "30d"; r=120; t=${20 * 86400}` } });
    expect(await owner.action(api.linkedInImport.importNow, { brandId: "corvo" }))
      .toMatchObject({ ok: false, reason: expect.stringContaining("monthly") });
    expect(calls).not.toContain("posts");
  });

  it("respects Buffer’s wait and a status check that is already running", async () => {
    const { t, owner } = await setup();
    await t.mutation(internal.bufferDelivery.claimPoll, {});
    const { fetchImpl } = world();
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).reason).toMatch(/busy/);
    await t.mutation(internal.bufferDelivery.finishPoll, { backoffUntil: Date.now() + DAY });
    expect((await owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).reason).toMatch(/busy/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("releases the Buffer lock and its own run when a save throws", async () => {
    const { t, owner } = await setup();
    world({ pages: { "page-1": [[node("a")]] } });
    // A newer run took over between the read and the save.
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
      if (String(init.body).includes("BufferHistory"))
        await t.run(async (ctx) => {
          const row = (await ctx.db.query("linkedInAccounts").first())!;
          await ctx.db.patch(row._id, { runId: "newer" });
        });
      return real(input, init);
    });
    await expect(owner.action(api.linkedInImport.importNow, { brandId: "corvo" })).rejects.toThrow(/newer/);
    expect(await t.mutation(internal.bufferDelivery.claimPoll, {})).toBe(true);
    expect((await t.run((ctx) => ctx.db.query("linkedInAccounts").first()))?.runId).toBe("newer");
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
});

describe("who may read or import", () => {
  it("gives another member of the same brand nothing", async () => {
    const { t, owner, other } = await setup();
    world();
    await owner.action(api.linkedInImport.importNow, { brandId: "corvo" });
    const { fetchImpl } = world();
    expect(await other.query(api.linkedInHistory.status, { brandId: "corvo" })).toBeNull();
    expect(await other.query(api.linkedInHistory.published, { from: 0, to: 0 + DAY })).toEqual([]);
    expect(await other.query(api.linkedInHistory.published, { from: T - DAY, to: T + DAY })).toEqual([]);
    expect(await owner.query(api.linkedInHistory.published, { from: T - DAY, to: T + DAY })).toHaveLength(1);
    expect(await other.action(api.linkedInImport.importNow, { brandId: "corvo" })).toMatchObject({ ok: false });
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
  it("stops the daily run for someone who lost access", async () => {
    const { t } = await setup();
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query("v2BrandMemberships").collect())
        if (row.userId === "owner") await ctx.db.delete(row._id);
    });
    const { fetchImpl } = world();
    await t.action(internal.linkedInImport.runDaily, {});
    expect(fetchImpl).not.toHaveBeenCalled();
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
  expect(list.map((r) => r.text)).toEqual(["Fixture early", "Fixture late"]);
  expect(await owner.query(api.linkedInHistory.published, { from: T, to: T + DAY, brandIds: ["personal"] })).toEqual([]);
  await expect(owner.query(api.linkedInHistory.published, { from: 0, to: T })).rejects.toThrow(/100 days/);
});
