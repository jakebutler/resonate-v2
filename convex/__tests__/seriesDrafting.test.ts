import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { sourceInputDigest } from "../seriesSources";

const modules = import.meta.glob("../**/*.ts");
const userId = "writer";
const scope = "fixture/kites";
const grantSetting = "RESONATE_ACCESS_GRANTS";
const network = vi.fn<typeof fetch>();
const times = { createdAt: 1, updatedAt: 1 };
const brandId = "corvo";
const voice = "Fixture voice: describe the wind.";
const gateway = "https://gateway.invalid";
const series = api.seriesDrafting;
const runs = internal.seriesDrafting;

beforeEach(() => {
  vi.stubGlobal("fetch", network.mockReset());
  vi.stubEnv(grantSetting, JSON.stringify([{ subject: userId, capability: "source:github-import", scope }]));
  vi.stubEnv("CORTEX_API_KEY", "fixture-credential");
  vi.stubEnv("CORTEX_BASE_URL", gateway);
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.stubEnv("CAMPAIGN_DRAFT_COST_PER_DRAFT_CENTS", "4");
  vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "100");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function response(parts: unknown[]) {
  return Response.json({ choices: [{ message: { content: JSON.stringify({ parts }) } }] });
}

async function fixture() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: userId });
  const other = t.withIdentity({ subject: "other" });
  const ids = await user.run(async ctx => {
    await ctx.db.insert("v2Brands", { brandId, name: "Kites", description: "Test", ...times });
    const membership = await ctx.db.insert("v2BrandMemberships", { userId, brandId, role: "editor", ...times });
    await ctx.db.insert("v2BrandMemberships", { userId: "other", brandId, role: "owner", ...times });
    const profile = { name: "Writer", markdown: voice, version: 3, chosen: true, savedAt: 1, savedBy: userId, versions: [] };
    const voiceId = await ctx.db.insert("voiceProfiles", { ...profile, brandId });
    await ctx.db.insert("voiceProfiles", { ...profile, brandId: "personal", markdown: "Never borrow" });
    await ctx.db.insert("voiceProfiles", { ...profile, brandId, chosen: false, startingKey: "personal" });
    const corpusId = await ctx.db.insert("corpora", {
      brandId, origin: "github-issue", sourceRepo: scope, sourceIssueNumber: 5,
      version: 1, status: "active", createdAt: 1,
    });
    const documentId = await ctx.db.insert("corpusDocuments", { corpusId, kind: "md", name: "Notes" });
    const row = { corpusId, documentId, reviewState: "accepted", sensitivity: "public-safe" } as const;
    const excerpt = await ctx.db.insert("corpusExcerpts", {
      ...row, seq: 1, text: "A silver kite", provenance: "Field report",
    });
    const excluded = await ctx.db.insert("corpusExcerpts", {
      ...row, seq: 2, text: "Excluded text", provenance: "Excluded provenance", sensitivity: "internal-only",
    });
    const seriesId = await ctx.db.insert("postSeries", {
      userId, brandId, kind: "sequence", title: "Storms", revision: 1, ...times,
    });
    const campaignId = await ctx.db.insert("campaigns", {
      userId, brandId, title: "Notes", status: "active", corpusIds: [corpusId], seriesId, ...times,
    });
    return { campaignId, voiceId, membership, corpusId, seriesId, excerpt, excluded };
  });
  const { campaignId } = ids;
  const { shapeId } = await user.mutation(api.shapes.createSequencePlan, { campaignId, partCount: 5, channel: "x" });
  const plan = () => t.run(async ctx => ({
    shape: await ctx.db.get(shapeId),
    parts: await ctx.db.query("campaignSlots").withIndex("by_shape", q => q.eq("shapeId", shapeId)).collect(),
  }));
  const citation = "corpus://corvo/" + ids.corpusId + "#excerpt-1";
  const answer = Array.from({ length: 5 }, (_, i) => ({
    title: "Wind " + i, angle: "Angle " + i, citations: [citation],
  }));
  network.mockImplementation(async () => response(answer));
  return {
    ...ids, shapeId, t, user, other, plan, citation, answer,
    propose: () => user.action(series.proposeOutline, { campaignId }),
    cost: () => user.query(series.getDraftingCost, { campaignId }),
    history: () => t.run(ctx => ctx.db.query("seriesDraftRuns").collect()),
    claim: () => user.mutation(runs.claimDraftRun, { campaignId, kind: "outline" }),
  };
}

it("stores in place, replaces on retry, counts before dispatch and reports live costs without calling out", async () => {
  const f = await fixture();
  const before = await f.plan();
  const cost = await f.cost();
  expect(cost).toMatchObject({
    spentCents: 0, outlineEstimateCents: 4, draftingEstimateCents: 20, limitCents: 100,
    voice: { name: "Writer", version: 3 }, draftingSetUp: true, effectiveRunning: false,
  });
  expect(network).not.toHaveBeenCalled();
  let during;
  network.mockImplementationOnce(async () => {
    during = await f.cost();
    return response(f.answer);
  });
  expect(await f.propose()).toMatchObject({ ok: true });
  expect(during).toMatchObject({ effectiveRunning: true, spentCents: 4, latestRun: { callsMade: 1 } });
  const [url, init] = network.mock.calls[0];
  expect(url).toBe(gateway + "/v1/chat/completions");
  const body = String(init?.body);
  expect(body).toContain(voice);
  expect(body).toContain("A silver kite");
  expect(body).toContain("Storms");
  expect(body).toContain("Field report");
  expect(body).not.toMatch(/Excluded|Never borrow|excerpt-2/);
  expect(cost.input.requestBytes).toEqual([Buffer.byteLength(body)]);
  const after = await f.plan();
  expect(after.shape?.revision).toBe(2);
  expect(after.parts).toEqual(before.parts.map((part, index) => ({
    ...part, title: "Wind " + index, angle: "Angle " + index, excerptCitations: [f.citation],
  })));
  expect(await f.history()).toMatchObject([{
    status: "stored", kind: "outline", callsMade: 1, voiceVersion: 3, voiceProfileId: f.voiceId,
    snapshot: expect.stringMatching(/^series-v1:[a-f0-9]{64}$/), spentCents: 4, estimateCents: 4,
  }]);
  network.mockImplementationOnce(async () => response(f.answer.map(() => ({ title: "New", angle: "Changed", citations: [] }))));
  expect(await f.propose()).toMatchObject({ ok: true });
  expect((await f.plan()).parts).toEqual(before.parts.map(part => ({
    ...part, title: "New", angle: "Changed", excerptCitations: [],
  })));
  expect((await f.plan()).shape?.revision).toBe(3);
  expect(await f.cost()).toMatchObject({ spentCents: 8, effectiveRunning: false });
  expect(network).toHaveBeenCalledTimes(2);
});

it.each([
  "campaign-not-found", "brand-access-denied", "no-outline", "outline-accepted", "voice-not-chosen",
  "drafting-not-set-up", "source-access-denied", "no-usable-passages", "over-limit", "already-running",
])("refuses %s without changing the plan, spending or dispatching", async code => {
  const f = await fixture();
  if (code === "brand-access-denied") await f.t.run(ctx => ctx.db.patch(f.membership, { role: "viewer" }));
  if (code === "no-outline") await f.t.run(ctx => ctx.db.delete(f.shapeId));
  if (code === "outline-accepted") await f.t.run(ctx => ctx.db.patch(f.shapeId, { status: "accepted" }));
  if (code === "voice-not-chosen") await f.t.run(ctx => ctx.db.patch(f.voiceId, { chosen: false }));
  if (code === "drafting-not-set-up") vi.stubEnv("CORTEX_API_KEY", "");
  if (code === "source-access-denied" || code === "drafting-not-set-up") vi.stubEnv(grantSetting, "[]");
  if (code === "no-usable-passages") await f.t.run(ctx => ctx.db.patch(f.excerpt, { sensitivity: "internal-only" }));
  if (code === "over-limit") vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "3");
  if (code === "already-running") expect(await f.claim()).toMatchObject({ ok: true });
  const before = await f.plan();
  const history = await f.history();
  const result = code === "campaign-not-found"
    ? await f.other.action(series.proposeOutline, { campaignId: f.campaignId }) : await f.propose();
  expect(result).toMatchObject({ ok: false, code, message: expect.any(String) });
  if (code === "voice-not-chosen") expect(result).toMatchObject({ message: "No voice set up yet for Kites. Choose one on the Voice page." });
  if (code === "brand-access-denied" || code === "campaign-not-found") {
    const actor = code === "campaign-not-found" ? f.other : f.user;
    await expect(actor.query(series.getDraftingCost, { campaignId: f.campaignId })).rejects.toThrow();
  }
  expect(await f.plan()).toEqual(before);
  expect(await f.history()).toEqual(history);
  expect(network).not.toHaveBeenCalled();
});

it("refuses ten 400 KB sources before spending with bounded digests, exact totals and actionable guidance", async () => {
  const f = await fixture();
  await f.t.run(async ctx => {
    const ids = [];
    for (let i = 0; i < 10; i++) {
      const corpusId = await ctx.db.insert("corpora", { brandId, origin: "paste", status: "active", version: 1, createdAt: 1 });
      ids.push(corpusId);
      const documentId = await ctx.db.insert("corpusDocuments", { corpusId, kind: "md", name: "Field" });
      await ctx.db.insert("corpusExcerpts", {
        corpusId, documentId, seq: 1, text: "🌿".repeat(100_000), provenance: "Field",
        sensitivity: "public-safe", reviewState: "accepted",
      });
    }
    await ctx.db.patch(f.campaignId, { corpusIds: ids });
  });
  expect(await f.user.run(ctx => sourceInputDigest(ctx, userId, f.campaignId))).toHaveLength(64);
  const before = await f.plan();
  const cost = await f.cost();
  expect(cost.input.totalBytes).toBeGreaterThan(4_000_000);
  expect(cost.refusal).toMatchObject({ code: "input-too-large", message: expect.stringContaining("Remove a source") });
  expect(await f.propose()).toMatchObject(cost.refusal!);
  expect(await f.history()).toEqual([]);
  expect(await f.plan()).toEqual(before);
  expect(network).not.toHaveBeenCalled();
});

it.each(["part", "voice", "classification", "grant", "passage", "excluded", "title", "campaign", "brand", "editor"])(
  "discards a paid answer after a mid-call change to %s", async change => {
    const f = await fixture();
    const first = (await f.plan()).parts[0];
    let edited;
    network.mockImplementationOnce(async () => {
      await f.t.run(async ctx => {
        if (change === "part") await ctx.db.patch(first._id, { title: "My edit" });
        if (change === "voice") await ctx.db.patch(f.voiceId, { version: 4 });
        if (change === "classification") await ctx.db.patch(f.excerpt, { sensitivity: "internal-only" });
        if (change === "passage") await ctx.db.patch(f.excerpt, { text: "New content" });
        if (change === "excluded") await ctx.db.patch(f.excluded, { provenance: "Still excluded" });
        if (change === "title") await ctx.db.patch(f.seriesId, { title: "Rain" });
        if (change === "brand") await ctx.db.patch(f.campaignId, { brandId: "personal" });
        if (change === "campaign") await ctx.db.patch(f.campaignId, { title: "Revised" });
        if (change === "editor") await ctx.db.patch(f.membership, { role: "viewer" });
        if (change === "grant") vi.stubEnv(grantSetting, "");
      });
      edited = await f.plan();
      return response(f.answer);
    });
    expect(await f.propose()).toMatchObject({ ok: false, code: "stale" });
    expect(await f.plan()).toEqual(edited);
    expect(await f.history()).toMatchObject([{ status: "discarded", spentCents: 4 }]);
  },
);

it.each(["count", "empty", "unoffered", "placeholder", "exception"])("fails unusable %s without saving or leaking details", async issue => {
  const f = await fixture();
  const before = await f.plan();
  const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
  if (issue === "count") f.answer.pop();
  if (issue === "empty") f.answer[1].title = "";
  if (issue === "unoffered") f.answer[3].angle = "corpus://corvo/other#excerpt-7";
  if (issue === "placeholder") f.answer[4].title = "[TITLE: write]";
  if (issue === "exception") network.mockRejectedValueOnce(new Error("Provider leaked fixture-credential"));
  expect(await f.propose()).toMatchObject({
    ok: false, code: "invalid-outline", message: "The outline came back in a form that could not be used. Ask again.",
  });
  expect(await f.history()).toMatchObject([{ status: "failed", spentCents: 4 }]);
  expect(await f.plan()).toEqual(before);
  const audit = await f.t.run(ctx => ctx.db.query("v2AuditEvents").collect());
  expect(JSON.stringify([await f.history(), audit, logs.map(log => log.mock.calls)]))
    .not.toMatch(/fixture-credential|silver kite|Wind 0|Fixture voice|Provider leaked|excerpt-7/);
});

it("prevents parallel calls and duplicate authorizations while the first request is outstanding", async () => {
  const f = await fixture();
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  network.mockImplementationOnce(async () => {
    started.resolve();
    await finish.promise;
    return response(f.answer);
  });
  const first = f.propose();
  await started.promise;
  try {
    expect(await f.propose()).toMatchObject({ code: "already-running" });
    const [run] = await f.history();
    expect(run.leaseUntil - run.claimedAt).toBe(300_000);
    expect(await f.user.mutation(runs.authorizeDraftCall, { runId: run._id, callIndex: 0 })).toMatchObject({ ok: false });
    expect(await f.history()).toMatchObject([{ callsMade: 1, spentCents: 4 }]);
  } finally {
    finish.resolve();
  }
  expect(await first).toMatchObject({ ok: true });
  expect(network).toHaveBeenCalledTimes(1);
});

it.each([true, false])("rejects expired answers and exposes effective expiry (replacement %s)", async replace => {
  const f = await fixture();
  const before = await f.plan();
  let state, replacement;
  network.mockImplementationOnce(async () => {
    const [run] = await f.history();
    await f.t.run(ctx => ctx.db.patch(run._id, { leaseUntil: 1 }));
    state = await f.cost();
    if (replace) replacement = await f.claim();
    return response(f.answer);
  });
  expect(await f.propose()).toMatchObject({ ok: false });
  expect(state).toMatchObject({ effectiveRunning: false, leaseUntil: 1, serverNow: expect.any(Number), latestRun: { status: "running" } });
  if (replace) expect(replacement).toMatchObject({ ok: true });
  expect((await f.history())[0]).toMatchObject({ status: "failed", spentCents: 4 });
  expect(await f.plan()).toEqual(before);
});

it.each(["editor", "grant", "digest", "expired", "budget"])("rechecks %s at the authorization boundary before charging", async change => {
  const f = await fixture();
  const claim = await f.claim();
  if (!claim.ok) throw new Error("Expected a claim");
  const runId = claim.runId;
  expect(await f.other.mutation(runs.authorizeDraftCall, { runId, callIndex: 0 })).toMatchObject({ ok: false });
  if (change === "editor") await f.t.run(ctx => ctx.db.patch(f.membership, { role: "viewer" }));
  if (change === "grant") vi.stubEnv(grantSetting, "[]");
  if (change === "digest") await f.t.run(ctx => ctx.db.patch(f.excerpt, { text: "Edited" }));
  if (change === "expired") await f.t.run(ctx => ctx.db.patch(runId, { leaseUntil: 1 }));
  if (change === "budget") vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "2");
  expect(await f.user.mutation(runs.authorizeDraftCall, { runId, callIndex: 0 })).toMatchObject({ ok: false });
  expect(await f.history()).toMatchObject([{
    callsMade: 0, spentCents: 0, status: ["expired", "budget"].includes(change) ? "failed" : "discarded",
  }]);
  expect(network).not.toHaveBeenCalled();
});

it("retains failed and discarded spend, admits the exact ceiling and refuses the next request", async () => {
  const f = await fixture();
  vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "8");
  network.mockImplementationOnce(async () => response([])).mockImplementationOnce(async () => {
    await f.t.run(ctx => ctx.db.patch(f.voiceId, { version: 4 }));
    return response(f.answer);
  });
  expect(await f.propose()).toMatchObject({ code: "invalid-outline" });
  expect(await f.propose()).toMatchObject({ code: "stale" });
  expect(await f.propose()).toMatchObject({ code: "over-limit", message: expect.stringContaining("$0.08") });
  expect(await f.cost()).toMatchObject({ spentCents: 8, limitCents: 8 });
  expect(network).toHaveBeenCalledTimes(2);
});

it("matches the wire-size limit exactly and refuses one extra byte without a claim", async () => {
  const f = await fixture();
  const text = 'A silver kite🌿"';
  await f.t.run(ctx => ctx.db.patch(f.excerpt, { text }));
  const padding = 200_000 - (await f.cost()).input.totalBytes;
  const full = text + "x".repeat(padding);
  await f.t.run(ctx => ctx.db.patch(f.excerpt, { text: full + "!" }));
  expect((await f.cost()).input).toMatchObject({ requestBytes: [200_001], tooLarge: true });
  expect(await f.propose()).toMatchObject({ code: "input-too-large" });
  expect(await f.history()).toEqual([]);
  expect(network).not.toHaveBeenCalled();
  await f.t.run(ctx => ctx.db.patch(f.excerpt, { text: full }));
  expect(await f.propose()).toMatchObject({ ok: true });
  expect(Buffer.byteLength(String(network.mock.calls[0][1]?.body))).toBe(200_000);
});

it("counts repeated safe context for every part when previewing accepted plans", async () => {
  const f = await fixture();
  await f.user.mutation(api.shapes.addPart, { shapeId: f.shapeId });
  const parts = (await f.plan()).parts;
  await f.t.run(async ctx => {
    for (const part of parts) await ctx.db.patch(part._id, { title: "Kite", excerptCitations: [f.citation] });
    await ctx.db.patch(f.shapeId, { status: "accepted" });
    await ctx.db.patch(f.excerpt, { text: "🌿".repeat(43_000) });
  });
  const cost = await f.cost();
  expect(cost.draftingEstimateCents).toBe(24);
  expect(cost.input.requestBytes).toHaveLength(6);
  expect(Math.max(...cost.input.requestBytes)).toBeLessThan(200_000);
  expect(cost.input.totalBytes).toBeGreaterThan(1_000_000);
  expect(cost.refusal).toMatchObject({ code: "input-too-large" });
  expect(await f.history()).toEqual([]);
  expect(network).not.toHaveBeenCalled();
});
