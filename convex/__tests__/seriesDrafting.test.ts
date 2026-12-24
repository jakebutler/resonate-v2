import { findUnpublishable } from "../../lib/publishableText";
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
  vi.stubEnv(grantSetting, JSON.stringify([{ subject: userId, capability: "source:github-import", scope }, {subject: userId, capability: "voice:edit", scope: brandId}]));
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
    spentCents: 0, outlineEstimateCents: 4, draftingEstimateCents: 40, limitCents: 100,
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
  network.mockImplementationOnce(async () => response(f.answer.map(() => ({ title: "New", angle: "Changed", citations: [f.citation] }))));
  expect(await f.propose()).toMatchObject({ ok: true });
  expect((await f.plan()).parts).toEqual(before.parts.map(part => ({
    ...part, title: "New", angle: "Changed", excerptCitations: [f.citation],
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

function useDirectDrafting() {
  vi.stubEnv("CORTEX_API_KEY", "");
  vi.stubEnv("OPENAI_API_KEY", "fixture-credential");
  vi.stubEnv("CAMPAIGN_DRAFT_MODEL", "");
}

it("budgets and sends the strict outline contract and restores only offered citations", async () => {
  const f = await fixture();
  useDirectDrafting();
  const cost = await f.cost();
  network.mockResolvedValueOnce(response(f.answer.map(part => ({ ...part, citations: [1] }))));
  expect(await f.propose()).toMatchObject({ ok: true });
  expect(network).toHaveBeenCalledTimes(1);
  const body = String(network.mock.calls[0][1]?.body);
  const wire = JSON.parse(body);
  expect(cost.input.requestBytes).toEqual([Buffer.byteLength(body)]);
  expect(wire.response_format).toMatchObject({ type: "json_schema", json_schema: { strict: true,
    schema: { additionalProperties: false, required: ["parts"], properties: { parts: {
      minItems: 5, maxItems: 5, items: { additionalProperties: false, required: ["title", "angle", "citations"],
        properties: { citations: { minItems: 1, items: { type: "integer", minimum: 1, maximum: 1 } } } },
    } } } } });
  expect(body).not.toContain(f.citation);
  expect(JSON.parse(wire.messages[1].content).passages).toEqual([{ citation: 1, text: "A silver kite", provenance: "Field report" }]);
  expect((await f.plan()).parts.map(p => p.excerptCitations)).toEqual(f.answer.map(() => [f.citation]));
});

it.each(["cortex", "override"])("preserves the original wire format for %s", async route => {
  const f = await fixture();
  if (route === "override") useDirectDrafting();
  vi.stubEnv("CAMPAIGN_DRAFT_MODEL", route === "cortex" ? "gpt-4o" : "example-model");
  expect(await f.propose()).toMatchObject({ ok: true });
  const wire = JSON.parse(String(network.mock.calls[0][1]?.body));
  expect(wire.response_format).toBeUndefined();
  expect(JSON.parse(wire.messages[1].content).passages[0].citation).toBe(f.citation);
});

it.each([0, -1, 1.5, "1", null])("rejects invalid numeric citation %j without coercion", async ref => {
  const f = await fixture();
  useDirectDrafting();
  const before = await f.plan();
  network.mockResolvedValueOnce(response(f.answer.map(part => ({ ...part, citations: [1, ref] }))));
  expect(await f.propose()).toMatchObject({ code: "invalid-outline" });
  expect(await f.plan()).toEqual(before);
  expect(await f.history()).toMatchObject([{ status: "failed", failureCategory: "citation", callsMade: 1 }]);
});

it.each(["http-rejected", "rate-limit", "service-error", "transport", "refusal", "truncated", "invalid-json", "citation", "validation"] as const)(
  "keeps only a safe %s category for an unsuccessful outline", async category => {
    const f = await fixture();
    useDirectDrafting();
    const before = await f.plan();
    const secret = "sensitive gateway diagnostic";
    const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
    network.mockImplementationOnce(async () => {
      if (category === "transport") throw new Error(secret);
      if (category === "rate-limit" || category === "http-rejected" || category === "service-error") {
        return new Response(secret, { status: category === "rate-limit" ? 429 : category === "service-error" ? 503 : 400 });
      }
      const parts = f.answer.map(part => ({ ...part, citations: [category === "citation" ? 2 : 1] }));
      if (category === "validation") parts.pop();
      const content = category === "invalid-json" ? secret : JSON.stringify({ parts });
      return Response.json({ choices: [{ finish_reason: category === "truncated" ? "length" : "stop",
        message: { content, refusal: category === "refusal" ? secret : null } }] });
    });
    const result = await f.propose();
    expect(result.ok).toBe(false);
    expect(network).toHaveBeenCalledTimes(1);
    expect(await f.plan()).toEqual(before);
    const cost = await f.cost();
    expect(cost).toMatchObject({ spentCents: 4, latestRun: { status: "failed", callsMade: 1, failureCategory: category } });
    const audit = await f.t.run(ctx => ctx.db.query("v2AuditEvents").collect());
    expect(JSON.stringify([result, cost, await f.history(), audit, logs.map(log => log.mock.calls)]))
      .not.toMatch(/sensitive gateway diagnostic|fixture-credential|silver kite|Fixture voice/);
  },
);

it.each([401, 403])("reports HTTP %i without treating rejected credentials as a malformed outline", async status => {
  const f = await fixture();
  vi.stubEnv("CORTEX_API_KEY", "");
  vi.stubEnv("OPENAI_API_KEY", "fixture-credential");
  const before = await f.plan();
  const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
  const rejected = new Response("Confidential fixture-credential", { status });
  network.mockResolvedValueOnce(rejected);
  const result = await f.propose();
  const message = "The drafting service denied the request. Ask a workspace owner to check the connection before trying again.";
  expect(result).toEqual({ ok: false, code: "drafting-auth-failed", message });
  expect(rejected.bodyUsed).toBe(false);
  expect(network).toHaveBeenCalledTimes(1);
  expect(await f.plan()).toEqual(before);
  const cost = await f.cost();
  expect(cost).toMatchObject({ effectiveRunning: false, spentCents: 4,
    latestRun: { status: "failed", reason: "drafting-auth-failed", callsMade: 1, message } });
  const audit = await f.t.run(ctx => ctx.db.query("v2AuditEvents").collect());
  expect(JSON.stringify([cost, await f.history(), audit, logs.map(log => log.mock.calls)]))
    .not.toMatch(/Confidential|fixture-credential|silver kite|Fixture voice/);
  vi.stubEnv("OPENAI_API_KEY", "replacement");
  network.mockResolvedValueOnce(response(f.answer.map(part => ({ ...part, citations: [1] }))));
  expect(await f.propose()).toMatchObject({ ok: true });
  expect(network).toHaveBeenCalledTimes(2);
  expect(await f.cost()).toMatchObject({ spentCents: 8, latestRun: { status: "stored", message: null } });
});

it.each(["count", "empty", "uncited", "bare-title", "unoffered", "placeholder", "exception"])("fails unusable %s without saving or leaking details", async issue => {
  const f = await fixture();
  const before = await f.plan();
  const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
  if (issue === "uncited") f.answer[1].citations = [];
  if (issue === "bare-title") f.answer[1].title = "Wind " + f.citation;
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

it.each(["gateway", "structured"])("matches the %s wire-size limit exactly and refuses one extra byte without a claim", async mode => {
  const f = await fixture();
  if (mode === "structured") {
    useDirectDrafting();
    network.mockResolvedValueOnce(response(f.answer.map(part => ({ ...part, citations: [1] }))));
  }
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
  expect(cost.draftingEstimateCents).toBe(48);
  expect(cost.input.requestBytes).toHaveLength(6);
  expect(Math.max(...cost.input.requestBytes)).toBeLessThan(200_000);
  expect(cost.input.totalBytes).toBeGreaterThan(1_000_000);
  expect(await f.user.action(series.draftParts, { campaignId: f.campaignId })).toMatchObject({ code: "input-too-large" });
  expect(cost.refusal).toMatchObject({ code: "input-too-large" });
  expect(await f.history()).toEqual([]);
  expect(network).not.toHaveBeenCalled();
});

function draftResponse(content = "Fly over the hill.", extra: object = {}) {
  const answer = { content, citations: [], ...extra };
  return Response.json({ choices: [{ message: { content: JSON.stringify(answer) } }] });
}

async function accepted() {
  const f = await fixture();
  const args = { campaignId: f.campaignId };
  const { parts } = await f.plan();
  const excluded = f.citation.replace("excerpt-1", "excerpt-2");
  const third = f.citation.replace("excerpt-1", "excerpt-3");
  await f.t.run(async ({ db }) => {
    const source = await db.get(f.excerpt);
    await db.insert("corpusExcerpts", {
      corpusId: f.corpusId, documentId: source!.documentId, seq: 3, text: "The red tail", provenance: "Drawing",
      sensitivity: "public-safe", reviewState: "accepted",
    });
    for (const part of parts) {
      const mixed = part.seq === 2;
      await db.patch(part._id, {
        title: mixed ? "Excluded title" : "Wind " + part.seq,
        angle: mixed ? "Excluded angle" : "Reading " + part.seq,
        excerptCitations: mixed ? [excluded, f.citation] : part.seq === 1 ? [third, f.citation]
          : part.seq === 5 ? [] : [third],
      });
    }
  });
  await f.user.mutation(api.shapes.acceptShape, { shapeId: f.shapeId });
  network.mockImplementation(async (_, init) => {
    const { partNumber } = JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
    return draftResponse("Flying " + partNumber + (partNumber === 1 ? " [" + third + "]" : "") + ".", {
      citations: partNumber === 2 ? [f.citation] : [],
    });
  });
  const output = () => f.t.run(async ({ db }) => ({
    posts: await db.query("v2Posts").collect(),
    intents: await db.query("v2PublishingIntents").collect(),
    states: await db.query("v2ProviderStates").collect(),
    materializations: await db.query("materializations").collect(),
    cohesion: await db.query("cohesionRuns").collect(),
    entries: await db.query("seriesEntries").collect(),
    reservations: await db.query("queueReservations").collect(),
    audit: await db.query("v2AuditEvents").collect(),
  }));
  return {
    ...f, args, parts, excludedRef: excluded, third, output,
    draft: () => f.user.action(series.draftParts, args),
    read: () => f.user.query(series.getDrafting, args),
    reopen: () => f.user.mutation(series.reopenUndraftedOutline, args),
    claimDraft: () => f.user.mutation(runs.claimDraftRun, { ...args, kind: "drafts" }),
  };
}

it("claims one five-part run, dispatches safe requests in order and stores one editable unplaced set", async () => {
  const f = await accepted();
  const before = await f.output();
  const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
  const results = await Promise.all([f.draft(), f.draft()]);
  expect(results).toContainEqual(expect.objectContaining({ ok: true }));
  expect(results).toContainEqual(expect.objectContaining({ code: "already-running" }));
  expect(network).toHaveBeenCalledTimes(5);
  for (const [i, [, init]] of network.mock.calls.entries()) {
    const body = String(init?.body);
    expect(body).not.toMatch(/Excluded|excerpt-2|Never borrow/);
    const prompt = JSON.parse(JSON.parse(body).messages[1].content);
    expect(prompt).toMatchObject({ title: "Storms", channel: "x", voice, partNumber: i + 1, partCount: 5 });
    expect(prompt.outline[1]).toEqual({ partId: f.parts[1].partId, seq: 2, citations: [f.citation] });
    expect(prompt.outline[4]).toMatchObject({ title: "Wind 5", angle: "Reading 5", citations: [] });
    expect(prompt.passages.map((p: { text: string }) => p.text)).toEqual([
      ["A silver kite", "The red tail"], ["A silver kite"], ["The red tail"], ["The red tail"], [],
    ][i]);
  }
  const [run] = await f.history();
  expect(run).toMatchObject({ kind: "drafts", status: "stored", callsMade: 5, spentCents: 20, voiceVersion: 3 });
  expect(run.leaseUntil - run.claimedAt).toBe(900_000);
  const state = await f.read();
  expect(state).toMatchObject({ planStatus: "accepted", effectiveRunning: false, canReopenUndraftedOutline: false,
    reopenRefusal: { code: "already-drafted" }, blocked: false, partCount: 5 });
  expect(state.parts).toEqual(await f.user.query(api.seriesPlacement.listParts, f.args));
  expect(state.parts.map(row => row.partId)).toEqual(f.parts.map(p => p.partId));
  const output = await f.output();
  expect(output.materializations).toMatchObject([{ mode: "live", shapeId: f.shapeId, campaignId: f.campaignId }]);
  expect([output.cohesion, output.entries, output.reservations]).toEqual([[], [], []]);
  expect(output.audit).toHaveLength(before.audit.length + 1);
  expect(JSON.stringify([logs.map(log => log.mock.calls), run, output.audit.at(-1)]))
    .not.toMatch(/Flying|Storms|silver kite|Fixture voice|fixture-credential|Wind 1|excerpt-/);
  expect(output.states).toHaveLength(5);
  for (const [i, { post, intent, placed }] of state.parts.entries()) {
    if (i === 1) expect(post.title).not.toContain("Excluded title");
    expect(placed).toBe(false);
    expect(post).toMatchObject({ content: "Flying " + (i + 1) + ".", status: "draft", approvalState: "unapproved",
      sourceExcerptIds: i === 0 ? [f.third] : i === 1 ? [f.citation] : [] });
    expect(findUnpublishable(post.content)).toEqual([]);
    expect(intent).toMatchObject({ placement: "unplaced", postId: post._id, approvalState: "unapproved" });
    expect([post.scheduledDate, post.scheduledTime, intent?.scheduledDate, intent?.scheduledTime]).toEqual(Array(4).fill(undefined));
    expect(await f.user.query(api.publishing.getCalendarItem, { postId: post._id })).toBeNull();
  }
  expect(await f.user.query(api.publishing.listCalendarItems, {})).toEqual([]);
  expect(await f.draft()).toMatchObject({ code: "already-drafted" });
  expect(network).toHaveBeenCalledTimes(5);
  expect(state.notes.filter(note => note.code === "no-passage-cited")).toHaveLength(3);
  const row = state.parts[0];
  await f.user.mutation(api.publishing.updateContent, {
    postId: row.post._id, content: "Change [TODO: here]", expectedSaveVersion: row.saveVersion,
  });
  expect(await f.read()).toMatchObject({ blocked: true, notes: expect.arrayContaining([
    expect.objectContaining({ partId: row.partId, code: "placeholder-text" }),
  ]) });
  expect(await f.history()).toEqual([run]);
});

it.each([
  "campaign-not-found", "brand-access-denied", "no-outline", "outline-not-accepted", "already-drafted",
  "voice-not-chosen", "drafting-not-set-up", "source-access-denied", "no-usable-passages", "part-without-passages",
  "input-too-large", "over-limit", "already-running",
])("drafts refuse %s without a request, charge or writes", async code => {
  const f = await accepted();
  if (code === "brand-access-denied") await f.t.run(ctx => ctx.db.patch(f.membership, { role: "viewer" }));
  if (code === "no-outline") await f.t.run(ctx => ctx.db.delete(f.shapeId));
  if (code === "outline-not-accepted") await f.t.run(ctx => ctx.db.patch(f.shapeId, { status: "proposed" }));
  if (code === "already-drafted") await f.user.mutation(api.seriesPlacement.createEmptyParts, f.args);
  if (code === "voice-not-chosen") await f.t.run(ctx => ctx.db.patch(f.voiceId, { chosen: false }));
  if (code === "drafting-not-set-up") vi.stubEnv("CORTEX_API_KEY", "");
  if (code === "source-access-denied") vi.stubEnv(grantSetting, "[]");
  if (code === "no-usable-passages") await f.t.run(ctx => ctx.db.patch(f.campaignId, { corpusIds: [] }));
  if (code === "part-without-passages") await f.t.run(ctx => ctx.db.patch(f.excerpt, { sensitivity: "internal-only" }));
  if (code === "input-too-large") await f.t.run(ctx => ctx.db.patch(f.excerpt, { text: "a".repeat(200_000) }));
  if (code === "over-limit") vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "19");
  if (code === "already-running") expect(await f.claimDraft()).toMatchObject({ ok: true });
  const before = [await f.output(), await f.history(), await f.plan()];
  const actor = code === "campaign-not-found" ? f.other : f.user;
  const result = await actor.action(series.draftParts, f.args);
  expect(result).toMatchObject({ ok: false, code });
  if (code === "part-without-passages") expect(result).toMatchObject({ message: "Part 2 has no usable passage left." });
  if (["campaign-not-found", "brand-access-denied"].includes(code)) {
    await expect(actor.query(series.getDrafting, f.args)).rejects.toThrow();
    expect(await actor.mutation(series.reopenUndraftedOutline, f.args)).toMatchObject({ code });
  }
  if (code === "source-access-denied") {
    expect(await f.read()).toMatchObject({ parts: [], refusal: { code }, canReopenUndraftedOutline: false });
    expect(await f.reopen()).toMatchObject({ code });
  }
  expect([await f.output(), await f.history(), await f.plan()]).toEqual(before);
  expect(network).not.toHaveBeenCalled();
});

it("maps numeric references separately for each draft and does not offer other parts' passages", async () => {
  const f = await accepted();
  useDirectDrafting();
  network.mockImplementation(async (_, init) => {
    const wire = JSON.parse(String(init?.body));
    const { passages } = JSON.parse(wire.messages[1].content);
    return draftResponse("Flying.", { citations: passages.length ? [passages.length] : [] });
  });
  expect(await f.draft()).toMatchObject({ ok: true });
  expect(network).toHaveBeenCalledTimes(5);
  for (const [, init] of network.mock.calls) {
    const wire = JSON.parse(String(init?.body));
    expect(wire.response_format.json_schema.schema).toMatchObject({ required: ["content", "citations"], additionalProperties: false });
    expect(String(init?.body)).not.toMatch(/corpus:\/\/|Excluded text/);
  }
  expect((await f.read()).parts.map(row => row.post.sourceExcerptIds)).toEqual([[f.third], [f.citation], [f.third], [f.third], []]);
});

it("stops on a credential rejection mid-series without storing partial drafts", async () => {
  const f = await accepted();
  const before = await f.output();
  network.mockResolvedValueOnce(draftResponse()).mockResolvedValueOnce(new Response("private", { status: 401 }));
  expect(await f.draft()).toMatchObject({ ok: false, code: "drafting-auth-failed" });
  expect(network).toHaveBeenCalledTimes(2);
  expect(await f.read()).toMatchObject({ latestRun: { status: "failed", callsMade: 2, reason: "drafting-auth-failed",
    message: expect.stringContaining("check the connection") }, spentCents: 8 });
  expect(await f.output()).toEqual(before);
});

it.each(["other-part", "empty", "placeholder", "finder", "exception"])("fails part two atomically on %s", async issue => {
  const f = await accepted();
  const before = await f.output();
  const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
  network.mockResolvedValueOnce(draftResponse()).mockImplementationOnce(async () => {
    if (issue === "exception") throw new Error("Confidential fixture-credential");
    if (issue === "other-part") return draftResponse("Fly.", { firstComment: "[" + f.third + "]" });
    return draftResponse(issue === "empty" ? " " : issue === "placeholder" ? "[TODO: fill]" : "See {{brief}}");
  });
  const message = "Part 2 could not be drafted. Nothing was saved. Try again.";
  expect(await f.draft()).toMatchObject({ ok: false, code: "invalid-draft", message });
  expect(await f.read()).toMatchObject({ latestRun: { status: "failed", callsMade: 2, message }, spentCents: 8 });
  expect(network).toHaveBeenCalledTimes(2);
  expect(await f.output()).toEqual(before);
  expect(JSON.stringify([await f.history(), logs.map(log => log.mock.calls)])).not.toMatch(/Confidential|fixture-credential|silver kite/);
});

it.each(["voice", "classification", "passage", "grant", "editor", "title", "brand", "part", "manual", "storage"])(
  "discards paid drafts after a change to %s without sending another request or storing partial results", async change => {
    const f = await accepted();
    let expected = await f.output();
    const calls = change === "storage" ? 5 : 1;
    for (let i = 1; i < calls; i++) network.mockResolvedValueOnce(draftResponse());
    network.mockImplementationOnce(async () => {
      if (change === "manual") {
        await f.user.mutation(api.seriesPlacement.createEmptyParts, f.args);
        expected = await f.output();
      }
      await f.t.run(async ({ db }) => {
        if (change === "voice") await db.patch(f.voiceId, { version: 4 });
        if (change === "classification") await db.patch(f.excerpt, { sensitivity: "internal-only" });
        if (change === "passage" || change === "storage") await db.patch(f.excerpt, { text: "Edited" });
        if (change === "grant") vi.stubEnv(grantSetting, "[]");
        if (change === "editor") await db.patch(f.membership, { role: "viewer" });
        if (change === "title") await db.patch(f.seriesId, { title: "Clouds" });
        if (change === "brand") await db.patch(f.seriesId, { brandId: "personal" });
        if (change === "part") await db.patch(f.parts[4]._id, { angle: "Different" });
      });
      return draftResponse();
    });
    expect(await f.draft()).toMatchObject({ code: "stale", message: "The series changed while the drafts were being written, so they were not used." });
    expect(await f.history()).toMatchObject([{ status: "discarded", spentCents: calls * 4, callsMade: calls }]);
    expect(network).toHaveBeenCalledTimes(calls);
    expect(await f.output()).toEqual(expected);
  },
);

it.each(["replace", "reopen", "expire"])("settles an interruption after two calls and rejects late replies on %s", async step => {
  const f = await accepted();
  const before = await f.plan();
  const output = await f.output();
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  network.mockResolvedValueOnce(draftResponse()).mockImplementationOnce(async () => {
    started.resolve();
    await finish.promise;
    return draftResponse();
  });
  const pending = f.draft();
  await Promise.race([started.promise, pending.then(() => { throw new Error("Run ended before part 2"); })]);
  try {
    const [run] = await f.history();
    expect(await f.read()).toMatchObject({ effectiveRunning: true, canReopenUndraftedOutline: false,
      activeRun: { runId: run._id, callsMade: 2 }, reopenRefusal: { code: "already-running" } });
    expect(await f.user.mutation(runs.authorizeDraftCall, { runId: run._id, callIndex: 1 })).toMatchObject({ code: "invalid-call" });
    expect(await f.reopen()).toMatchObject({ code: "already-running" });
    expect(await f.propose()).toMatchObject({ ok: false });
    expect(await f.history()).toEqual([run]);
    await f.t.run(ctx => ctx.db.patch(run._id, { leaseUntil: 1 }));
    expect(await f.read()).toMatchObject({ effectiveRunning: false, activeRun: null, canReopenUndraftedOutline: true,
      latestRun: { status: "running", leaseUntil: 1, message: "Drafting was interrupted. Nothing was saved." },
      serverNow: expect.any(Number), budgetRefusal: null, spentCents: 8 });
    if (step === "replace") expect(await f.claimDraft()).toMatchObject({ ok: true });
    if (step === "reopen") {
      expect(await f.reopen()).toEqual({ ok: true, nextStep: "outline" });
      expect(await f.draft()).toMatchObject({ code: "outline-not-accepted" });
      expect(await f.plan()).toMatchObject({ shape: { status: "proposed", revision: before.shape!.revision! + 1 }, parts: before.parts });
    }
    if (step !== "expire") expect((await f.history())[0]).toMatchObject({ status: "failed", reason: "expired" });
  } finally {
    finish.resolve();
  }
  expect(await pending).toMatchObject({ ok: false, code: "expired" });
  expect((await f.history())[0]).toMatchObject({ status: "failed", callsMade: 2, spentCents: 8 });
  expect(await f.output()).toEqual(output);
  expect(network).toHaveBeenCalledTimes(2);
});

it("preserves discarded and failed spend when reopening after refusal and never offers a paid retry over budget", async () => {
  const f = await accepted();
  network.mockResolvedValueOnce(draftResponse("")).mockImplementationOnce(async () => {
    await f.t.run(ctx => ctx.db.patch(f.voiceId, { version: 4 }));
    return draftResponse();
  });
  expect(await f.draft()).toMatchObject({ code: "invalid-draft" });
  expect(await f.draft()).toMatchObject({ code: "stale" });
  vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "8");
  expect(await f.draft()).toMatchObject({ code: "over-limit" });
  expect(await f.read()).toMatchObject({ canReopenUndraftedOutline: true, spentCents: 8, limitCents: 8,
    budgetRefusal: { code: "over-limit" }, refusal: { code: "over-limit" } });
  const history = await f.history();
  const before = await f.plan();
  expect(await f.reopen()).toEqual({ ok: true, nextStep: "outline" });
  expect(await f.plan()).toMatchObject({ shape: { status: "proposed", revision: before.shape!.revision! + 1 }, parts: before.parts });
  expect(await f.reopen()).toMatchObject({ code: "outline-not-accepted" });
  expect(await f.propose()).toMatchObject({ code: "over-limit" });
  expect(await f.history()).toEqual(history);
  expect(network).toHaveBeenCalledTimes(2);
});

it.each(["materialization", "posts", "outline"])("refuses recovery without writes while blocked by %s", async obstacle => {
  const f = await accepted();
  if (obstacle === "posts") await f.user.mutation(api.seriesPlacement.createEmptyParts, f.args);
  if (obstacle === "materialization") await f.t.run(ctx => ctx.db.insert("materializations", {
    campaignId: f.campaignId, shapeId: f.shapeId, mode: "live", createdAt: 1,
  }));
  if (obstacle === "outline") {
    await f.reopen();
    expect(await f.claim()).toMatchObject({ ok: true });
    await f.user.mutation(api.shapes.acceptShape, { shapeId: f.shapeId });
  }
  const code = obstacle === "outline" ? "already-running" : "already-drafted";
  const before = [await f.output(), await f.plan(), await f.history()];
  expect(await f.read()).toMatchObject({ canReopenUndraftedOutline: false, reopenRefusal: { code } });
  expect(await f.reopen()).toMatchObject({ code });
  expect(await f.draft()).toMatchObject({ code });
  expect([await f.output(), await f.plan(), await f.history()]).toEqual(before);
  expect(network).not.toHaveBeenCalled();
});

it("ignores the refresh key in lease and budget calculations and reports an older active run", async () => {
  const f = await accepted();
  expect(await f.claimDraft()).toMatchObject({ ok: true });
  const [active] = await f.history();
  const latest = await f.t.run(({ db }) => db.insert("seriesDraftRuns", {
    campaignId: f.campaignId, userId, kind: "outline", status: "failed", reason: "invalid-outline",
    snapshot: "fixture", voiceProfileId: f.voiceId, voiceVersion: 3, estimateCents: 4, spentCents: 4,
    callsMade: 1, claimedAt: active.claimedAt, leaseUntil: 1, finishedAt: 2,
  }));
  for (const refreshKey of [0, active.leaseUntil + 10]) {
    const args = { ...f.args, refreshKey };
    for (const state of [await f.user.query(series.getDrafting, args), await f.user.query(series.getDraftingCost, args)]) {
      expect(state).toMatchObject({
        effectiveRunning: true, latestRun: { runId: latest }, activeRun: { runId: active._id },
        leaseUntil: active.leaseUntil, spentCents: 4, draftingEstimateCents: 40,
      });
    }
  }
  expect(network).not.toHaveBeenCalled();
});

it("allows only one of a concurrent retry and recovery to win after expiry", async () => {
  const f = await accepted();
  const first = await f.claimDraft();
  if (!first.ok) throw new Error("Expected draft claim");
  await f.t.run(ctx => ctx.db.patch(first.runId, { leaseUntil: 1 }));
  const [reopened, retried] = await Promise.all([f.reopen(), f.draft()]);
  expect([reopened.ok, retried.ok].filter(Boolean)).toHaveLength(1);
  expect((await f.history())[0]).toMatchObject({ reason: "expired", status: "failed" });
  expect(await f.read()).toMatchObject({ planStatus: reopened.ok ? "proposed" : "accepted" });
  expect((await f.output()).posts).toHaveLength(reopened.ok ? 0 : 5);
  expect(await f.user.mutation(runs.storeDrafts, { runId: first.runId, drafts: [] })).toMatchObject({ code: "expired" });
  if (reopened.ok) {
    expect(await f.user.mutation(api.shapes.updateSlot, {
      shapeId: f.shapeId, slotId: f.parts[0]._id, title: "A different wind",
    })).toMatchObject({ updated: true });
  }
});

it("cleans the outline title for publication without counting it as a returned draft citation and hides drafts on revocation", async () => {
  const f = await accepted();
  const title = "Wind [" + f.citation + "]";
  await f.t.run(ctx => ctx.db.patch(f.parts[0]._id, { title }));
  expect(await f.draft()).toMatchObject({ ok: true });
  expect((await f.read()).parts[0]).toMatchObject({
    part: { title }, post: { title: "Wind", sourceExcerptIds: [f.third] },
  });
  vi.stubEnv(grantSetting, "[]");
  const state = await f.read();
  expect(state).toMatchObject({ parts: [], notes: [], refusal: { code: "source-access-denied" } });
  expect(JSON.stringify(state)).not.toMatch(/Flying|silver kite|excerpt-/);
});

it("checks the full drafting budget before acceptance, separately from the outline price", async () => {
  const f = await fixture();
  vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "10");
  expect((await f.cost()).refusal).toBeNull();
  const preview = await f.user.query(series.getDrafting, { campaignId: f.campaignId });
  expect(preview.budgetRefusal?.code).toBe("over-limit");
  expect(preview.refusal?.code).toBe("over-limit");
  expect(network).not.toHaveBeenCalled();
});

it("identifies an unusable inherited title before claiming or paying for any draft", async () => {
  const f = await accepted();
  await f.t.run(ctx => ctx.db.patch(f.parts[1]._id, {title:"A {{missing}} link"}));
  expect(await f.draft()).toMatchObject({ ok:false, code:"invalid-title", message:expect.stringMatching(/Part 2/) });
  expect(network).not.toHaveBeenCalled();
  expect((await f.cost()).spentCents).toBe(0);
});

it("refuses paid use of private voice text without a deployment grant even with editor and source access", async () => {
  const f = await fixture();
  vi.stubEnv(grantSetting, JSON.stringify([{ subject: userId, capability: "source:github-import", scope }]));
  expect(await f.propose()).toMatchObject({ok:false, code:"voice-permission-required"});
  expect(network).not.toHaveBeenCalled();
  expect(await f.history()).toEqual([]);
});

it("shows validated previews only while the same authorized inputs are current", async () => {
  const f = await accepted();
  const observations: unknown[] = [];
  network.mockImplementation(async () => {
    if (network.mock.calls.length === 2) {
      const before = await f.read();
      observations.push(before.previews, before.parts);
      await f.t.run(ctx => ctx.db.patch(f.voiceId, { version: 4 }));
      observations.push((await f.read()).previews);
    }
    return draftResponse("Preview " + network.mock.calls.length);
  });
  expect(await f.draft()).toMatchObject({ code: "stale" });
  expect(observations).toEqual([["Preview 1"], [], []]);
  expect(network).toHaveBeenCalledTimes(2);
  expect((await f.output()).posts).toEqual([]);
  expect(await f.t.run(ctx => ctx.db.query("seriesDraftPreviews").collect())).toEqual([]);
});

it("admits the worst case but charges clean drafts only once", async () => {
  const f = await accepted();
  vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "39");
  expect(await f.read()).toMatchObject({ draftingEstimateCents: 40, budgetRefusal: { code: "over-limit" } });
  expect(await f.draft()).toMatchObject({ code: "over-limit" });
  expect(network).not.toHaveBeenCalled();
  vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "40");
  expect(await f.draft()).toMatchObject({ ok: true });
  expect(network).toHaveBeenCalledTimes(5);
  expect(await f.history()).toMatchObject([{ estimateCents: 40, spentCents: 20, callsMade: 5 }]);
});

const flagged = "The revolutionary kite climbed 12 meters before the wind died.";
const edited = "The silver kite climbed 12 meters before the wind died.";
const editList = [{ ruleId: "promotion", before: "revolutionary", after: "silver" }];
function editResponse(text = edited) {
  return Response.json({ choices: [{ message: { content: JSON.stringify({ text, changes: editList }) } }] });
}

it.each(["gateway", "direct"])("authorizes one structured %s edit with the same voice and keeps original passages", async route => {
  const f = await accepted();
  if (route === "direct") useDirectDrafting();
  const during: unknown[] = [];
  network.mockResolvedValueOnce(draftResponse(flagged, { citations: route === "direct" ? [1] : [f.citation] }))
    .mockImplementationOnce(async () => {
      const state = await f.read();
      during.push(state.previews, state.previewStatuses, state.parts, state.activeRun?.partsStarted);
      return editResponse();
    }).mockImplementationOnce(async () => {
      const state = await f.read();
      during.push(state.previews, state.previewStatuses, state.parts, state.activeRun?.partsStarted);
      return draftResponse();
    }).mockImplementation(async () => draftResponse());
  expect(await f.draft()).toMatchObject({ ok: true });
  expect(during).toEqual([[flagged], ["Drafted"], [], 1, [edited], ["Edited for AI patterns"], [], 2]);
  expect(network).toHaveBeenCalledTimes(6);
  const [[url, init], [endpoint, options]] = network.mock.calls;
  const wire = JSON.parse(String(options?.body));
  expect(endpoint).toBe(url);
  expect(wire.model).toBe(JSON.parse(String(init?.body)).model);
  expect(wire.response_format.json_schema).toMatchObject({ strict: true, schema: { required: ["text", "changes"] } });
  expect(JSON.parse(wire.messages[1].content)).toMatchObject({
    voice, draft: flagged, findings: [{ ruleId: "promotion", excerpt: "revolutionary" }],
  });
  expect(String(options?.body)).not.toMatch(/corpus:\/\/|Excluded|Never borrow/);
  const { posts } = await f.output();
  expect(posts[0]).toMatchObject({ content: edited, sourceExcerptIds: [f.citation],
    humanizer: { applied: true, changes: editList, rulesVersion: expect.any(String), after: { score: 0 } } });
  expect(posts[1]).toMatchObject({ humanizer: { applied: false, changes: [] } });
  expect(await f.history()).toMatchObject([{ callsMade: 6, spentCents: 24, status: "stored" }]);
});

it.each(["changed fact", "bad JSON", "unpublishable", "blocked"])("retains each original after one rejected edit for %s", async issue => {
  const f = await accepted();
  network.mockImplementation(async () => {
    if (network.mock.calls.length % 2) return draftResponse(flagged);
    if (issue === "bad JSON") return Response.json({ choices: [{ message: { content: "untrusted response" } }] });
    return editResponse(issue === "changed fact" ? edited.replace("12", "13") :
      issue === "blocked" ? edited.replace("silver", "game-changing") : edited.replace("wind", "{{wind}}"));
  });
  expect(await f.draft()).toMatchObject({ ok: true });
  expect(network).toHaveBeenCalledTimes(10);
  expect(await f.history()).toMatchObject([{ callsMade: 10, spentCents: 40 }]);
  const { posts } = await f.output();
  expect(posts).toHaveLength(5);
  for (const post of posts) expect(post).toMatchObject({ content: flagged,
    humanizer: { applied: false, rejectedReason: expect.any(String), changes: [] } });
  expect(JSON.stringify(posts)).not.toContain("untrusted response");
});

it.each(["budget", "grant", "voice", "editor", "during final edit"])("stops the whole run on %s changes around an edit", async step => {
  const f = await accepted();
  const before = await f.output();
  network.mockImplementation(async () => {
    if (step === "during final edit" && network.mock.calls.length < 5) return draftResponse();
    if (step === "budget") vi.stubEnv("CAMPAIGN_DRAFT_RUN_CEILING_CENTS", "39");
    if (step === "grant") vi.stubEnv(grantSetting, "[]");
    if (step === "editor") await f.t.run(ctx => ctx.db.patch(f.membership, { role: "viewer" }));
    if (step === "voice" || network.mock.calls.length === 6) await f.t.run(ctx => ctx.db.patch(f.voiceId, { version: 4 }));
    return network.mock.calls.length === 6 ? editResponse() : draftResponse(flagged);
  });
  expect(await f.draft()).toMatchObject({ code: step === "budget" ? "over-limit" : "stale" });
  const calls = step === "during final edit" ? 6 : 1;
  expect(network).toHaveBeenCalledTimes(calls);
  expect(await f.history()).toMatchObject([{ callsMade: calls, spentCents: calls * 4 }]);
  expect(await f.output()).toEqual(before);
  expect(await f.t.run(ctx => ctx.db.query("seriesDraftPreviews").collect())).toEqual([]);
});

it("rejects a duplicate edit reservation, then reports failure by part rather than call number", async () => {
  const f = await accepted();
  let duplicate;
  network.mockResolvedValueOnce(draftResponse(flagged)).mockImplementationOnce(async () => {
    const [run] = await f.history();
    duplicate = await f.user.mutation(runs.authorizeDraftCall, {
      runId: run._id, callIndex: 0, revision: { content: flagged, citations: [] },
    });
    return editResponse();
  }).mockResolvedValueOnce(draftResponse(""));
  expect(await f.draft()).toMatchObject({ code: "invalid-draft", message: expect.stringContaining("Part 2") });
  expect(duplicate).toMatchObject({ code: "invalid-call" });
  expect(await f.read()).toMatchObject({ spentCents: 12, latestRun: { message: expect.stringContaining("Part 2") }, parts: [] });
});

it("includes revision schema and findings in the input ceiling before charging", async () => {
  const f = await accepted();
  network.mockResolvedValueOnce(draftResponse("revolutionary ".repeat(4000)));
  expect(await f.draft()).toMatchObject({ code: "input-too-large" });
  expect(network).toHaveBeenCalledTimes(1);
  expect(await f.history()).toMatchObject([{ callsMade: 1, spentCents: 4, status: "failed" }]);
  expect((await f.output()).posts).toEqual([]);
});

it("cleans hidden marks before deciding on edits and keeps specificity advisory", async () => {
  const f = await accepted();
  const copy = "“We’ll try again,” and that was the only answer we got when we asked the crew how they planned to get the boat back before dark.";
  network.mockImplementation(async () => draftResponse(copy.replace("again", "ag\u200bain").replace("the boat", "the\u202fboat")));
  expect(await f.draft()).toMatchObject({ ok: true });
  expect(network).toHaveBeenCalledTimes(5);
  for (const post of (await f.output()).posts) {
    expect(post).toMatchObject({ content: copy, humanizer: {
      applied: false, rulesVersion: "4", before: { bySeverity: { revise: 0 }, byFamily: { specificity: 1 } },
    } });
  }
});

it("cleans hidden marks in edits before checking protected numbers, including the fallback", async () => {
  const f = await accepted();
  const original = flagged.replace("revolutionary", "revo\u2060lutionary").replace("12 meters", "12\u00a0meters");
  network.mockResolvedValueOnce(draftResponse(original))
    .mockResolvedValueOnce(editResponse(edited.replace("12 meters", "1\u200b2\u2009meters")))
    .mockResolvedValueOnce(draftResponse(original))
    .mockResolvedValueOnce(editResponse(edited.replace("12", "1\u200b3")))
    .mockImplementation(async () => draftResponse());
  expect(await f.draft()).toMatchObject({ ok: true });
  expect(network).toHaveBeenCalledTimes(7);
  const { posts } = await f.output();
  expect(posts[0]).toMatchObject({ content: edited, humanizer: { applied: true } });
  expect(posts[1]).toMatchObject({ content: flagged, humanizer: { applied: false, rejectedReason: expect.stringMatching(/measurement/) } });
});

it.each([true, false])("excludes archive and draft claims in both directions with reverse link %s", async reverse => {
  const { user, t, seriesId, campaignId, claim } = await fixture();
  if (reverse) await t.run(ctx => ctx.db.patch(seriesId, {campaignId}));
  await user.mutation(api.series.archive, {seriesId});
  expect(await claim()).toMatchObject({ok:false,message:expect.stringMatching(/series is archived/i)});
  await user.mutation(api.series.restore, {seriesId});
  expect(await claim()).toMatchObject({ok:true});
  await expect(user.mutation(api.series.archive, {seriesId})).rejects.toThrow(/drafting/i);
  // An interrupted run keeps its running status after its lease ends.
  await t.run(async ctx => {
    for (const run of await ctx.db.query("seriesDraftRuns").collect()) await ctx.db.patch(run._id, {leaseUntil: Date.now() - 1});
  });
  await user.mutation(api.series.archive, {seriesId});
  expect((await user.query(api.series.get, {seriesId})).archivedAt).toEqual(expect.any(Number));
});
