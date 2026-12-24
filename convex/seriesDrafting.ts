import { archivedCampaignSeries, ARCHIVED_MESSAGE } from "./seriesArchive";
import { detect, HUMANIZER_RULES_VERSION } from "../lib/humanizer/patterns";
import { reviewRevision, type ReviewedDraft } from "../lib/humanizer/guard";
import { humanizerStatus, revisionBody } from "../lib/humanizer/revision";
import { humanizerValidator } from "../lib/humanizer/validator";
import { v } from "convex/values";
import { campaignDraftingCredential, campaignDraftingRunLimits } from "../lib/campaignDrafting";
import {
  buildSeriesRequests, callSeriesGateway, inputBudget, parseDraft, parseOutline, requestVersion,
  type DraftKind,
} from "../lib/seriesDrafting";
import { draftFailureCategory, SeriesDraftFailure, type DraftFailureCategory } from "../lib/seriesDraftFailure";
import { containsPlaceholderTokens } from "../lib/campaignDrafts";
import { extractSourceMarkers, findUnpublishable } from "../lib/publishableText";
import { corvoWritingIssue } from "../lib/corvoWriting";
import { checkSequence } from "../lib/sequenceChecks";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { audit, requireBrandAccess, requireUserId } from "./campaignAccess";
import { sha256 } from "./queueDispatch";
import { createUnplacedPart, listPartsForCampaign, sequenceCheckInput } from "./seriesPlacement";
import { hasGrant } from "./accessGrants";
import { eligiblePassagesForCampaign, SourceReadLimitError } from "./seriesSources";
import { loadSequencePlan } from "./shapes";
import { sourceDenied, visibleSources } from "./sourceAccess";
import { voiceForBrand } from "./voice";

const campaignArgs = { campaignId: v.id("campaigns") };
// A new key refreshes the subscription at lease expiry. Only server time determines the lease.
const readArgs = { ...campaignArgs, refreshKey: v.optional(v.number()) };
const runIdArg = v.id("seriesDraftRuns");
type Run = Doc<"seriesDraftRuns">;
type Campaign = Doc<"campaigns">;
type Refusal = { ok: false; code: string; message: string };
type RunResult = { ok: true; runId: Run["_id"] } | Refusal;

function refuse(code: string, message: string): Refusal {
  return { ok: false, code, message };
}

const missing = refuse("campaign-not-found", "Campaign not found");
const denied = refuse("brand-access-denied", "You don't have access to edit this brand.");
const invalid = refuse("invalid-outline", "The outline came back in a form that could not be used. Ask again.");
const authFailed = refuse("drafting-auth-failed", "The drafting service denied the request. Ask a workspace owner to check the connection before trying again.");
const large = refuse("input-too-large", "These sources and this outline are too large to draft together. Remove a source, shorten the voice or outline, or use fewer parts, then try again.");
const notAccepted = refuse("outline-not-accepted", "Accept the outline before drafting.");
const drafted = refuse("already-drafted", "This series is already drafted.");

function interrupted(kind: DraftKind) {
  return refuse("expired", kind === "outline" ? "The outline was interrupted. Try again."
    : "Drafting was interrupted. Nothing was saved.");
}

function invalidDraft(part: number) {
  return refuse("invalid-draft", "Part " + part + " could not be drafted. Nothing was saved. Try again.");
}

const busy = refuse("already-running", "An outline is already being written.");

function stale(kind: DraftKind) {
  return refuse("stale", kind === "outline"
    ? "The outline changed while this was being written, so the result was not used."
    : "The series changed while the drafts were being written, so they were not used.");
}

function maxCalls(kind: DraftKind, parts: number) {
  return kind === "drafts" ? 2 * parts : 1;
}

function budgetRefusal(estimate: number, spent: number, limit: number) {
  const money = (cents: number) => "$" + (cents / 100).toFixed(2);
  return spent + estimate > limit
    ? refuse("over-limit", "This would cost about " + money(estimate) + ". This series has used " +
        money(spent) + " of its " + money(limit) + " limit.")
    : null;
}

// getOwnedCampaign also reads grants. Check just ownership and role here so
// the missing-plan, voice and configuration refusals precede source access.
export async function editableCampaign(ctx: QueryCtx, userId: string, campaignId: Campaign["_id"]) {
  const campaign = await ctx.db.get(campaignId);
  if (!campaign || campaign.userId !== userId) return missing;
  const membership = await requireBrandAccess(ctx, userId, campaign.brandId).catch(() => null);
  if (!membership || !["owner", "editor"].includes(membership.role)) return denied;
  const series = campaign.seriesId ? await ctx.db.get(campaign.seriesId) : null;
  if (campaign.seriesId && (!series || series.userId !== userId || series.brandId !== campaign.brandId ||
      ("campaignId" in series && series.campaignId && series.campaignId !== campaignId))) return missing;
  return { ok: true, campaign, series } as const;
}

export async function hasDrafts(ctx: QueryCtx, campaign: Campaign, shapeId: Id<"campaignShapes">) {
  const post = await ctx.db.query("v2Posts").withIndex("by_user_and_campaign", q =>
    q.eq("userId", campaign.userId).eq("sourceCampaignId", campaign._id)).first();
  const materialization = await ctx.db.query("materializations")
    .withIndex("by_shape", q => q.eq("shapeId", shapeId)).first();
  return Boolean(post || materialization);
}

function planHeader(ctx: QueryCtx, campaignId: Campaign["_id"]) {
  return ctx.db.query("campaignShapes").withIndex("by_campaign", q => q.eq("campaignId", campaignId)).unique();
}

// This value stays inside the transaction. Only an authorized single request
// can leave it for the action. Cost previews receive byte counts only.
export async function buildSeriesDraftInput(
  ctx: QueryCtx, userId: string, campaignId: Campaign["_id"], kind: DraftKind,
  previewBeforeAcceptance = false,
) {
  const access = await editableCampaign(ctx, userId, campaignId);
  if (!access.ok) return access;
  const { campaign, series } = access;
  if (await archivedCampaignSeries(ctx, campaign)) return refuse("archived", ARCHIVED_MESSAGE);
  const header = await planHeader(ctx, campaignId);
  if (header?.preset !== "sequence") return refuse("no-outline", "This series has no outline to fill yet.");
  if (kind === "outline" && header.status === "accepted") {
    return refuse("outline-accepted", "This outline is already accepted.");
  }
  if (kind === "drafts" && header.status !== "accepted" && !previewBeforeAcceptance) {
    return notAccepted;
  }
  if (await hasDrafts(ctx, campaign, header._id)) return drafted;
  const voice = await voiceForBrand(ctx, campaign.brandId);
  if (voice.state !== "chosen") {
    const brand = await ctx.db.query("v2Brands").withIndex("by_brand_id", q => q.eq("brandId", campaign.brandId)).first();
    return refuse("voice-not-chosen", "No voice set up yet for " + (brand?.name ?? campaign.brandId) +
      ". Choose one on the Voice page.");
  }
  const config = campaignDraftingCredential(process.env);
  if (!config) return refuse("drafting-not-set-up", "Drafting is not set up yet.");

  try {
    const plan = await loadSequencePlan(ctx, campaignId);
    if (!plan || !plan.parts.length || plan.shape.revision === undefined) {
      return refuse("no-outline", "This series has no outline to fill yet.");
    }
    const { parts, shape } = plan;
    const { passages, digest: sources } = await eligiblePassagesForCampaign(ctx, userId, campaignId, { includeDigest: true });
    // MVP membership is self-service. Never send private voice text to a
    // paid model on that authority alone, even for pasted sources.
    if (!await hasGrant(ctx, userId, "voice:edit", campaign.brandId)) {
      return refuse("voice-permission-required", "Ask the workspace owner for permission to draft with this brand’s voice.");
    }
    if (!passages.length) return refuse("no-usable-passages",
      "None of this series' sources has a passage that can be used. Add a source, or write the outline yourself.");
    const requests = buildSeriesRequests({
      brandId: campaign.brandId, title: series?.title ?? campaign.title, channel: parts[0].channel, model: config.model,
      structured: config.baseUrl === "https://api.openai.com" && config.model === "gpt-4o",
      voice: voice.markdown, parts, passages,
    }, kind);
    if (kind === "drafts") {
      for (const [i, part] of parts.entries()) {
        const { cleanText } = extractSourceMarkers(part.title ?? "");
        const issue = corvoWritingIssue(campaign.brandId, cleanText);
        if (issue?.blocks) return refuse("invalid-title", "Part " + (i + 1) + " title. " + issue.message);
        if ((!!part.title && !cleanText.trim()) || containsPlaceholderTokens(cleanText) || findUnpublishable(cleanText).length) {
          return refuse("invalid-title", "Part " + (i + 1) + " needs a finished title. Edit it in the outline before drafting.");
        }
      }
      const offered = new Set(passages.map(p => p.citation));
      const index = parts.findIndex(part =>
        part.excerptCitations?.length && !part.excerptCitations.some(ref => offered.has(ref)));
      if (index >= 0) return refuse("part-without-passages", "Part " + (index + 1) + " has no usable passage left.");
    }
    const input = inputBudget(requests);
    if (input.tooLarge) return { ...large, input };
    const digest = await sha256(JSON.stringify({
      format: requestVersion, kind, campaignId, userId, title: campaign.title, brand: campaign.brandId,
      seriesId: campaign.seriesId, seriesTitle: series?.title, seriesBrand: series?.brandId,
      shapeId: shape._id, revision: shape.revision, state: shape.status, hasDrafts: false,
      parts: parts.map(p => [p._id, p.partId, p.seq, p.channel, p.mediaType, p.role, p.ideaId, p.title, p.angle, p.excerptCitations]),
      humanizer: kind === "drafts" ? HUMANIZER_RULES_VERSION : undefined, provider: config.baseUrl,
      sources, voice: [voice.profileId, voice.version, voice.markdown],
      requests: requests.map(r => r.numbered ? [r.body, r.offered] : r.body),
    }));
    return {
      ok: true as const, snapshot: requestVersion + ":" + digest, requests, input,
      campaign, shape, revision: plan.shape.revision, parts, voice, model: config.model,
    };
  } catch (error) {
    if (error instanceof SourceReadLimitError) return large;
    if (error instanceof Error && [sourceDenied, "Brand access denied", "Ambiguous brand membership"].includes(error.message)) {
      return refuse("source-access-denied", sourceDenied);
    }
    throw error;
  }
}

function runSummary(run: Run | undefined, serverNow: number) {
  if (!run) return null;
  const { _id, kind, status, callsMade, reason, leaseUntil } = run;
  let message: string | null = null;
  if (reason === "expired" || (status === "running" && leaseUntil <= serverNow)) message = interrupted(kind).message;
  else if (reason === "stale") message = stale(kind).message;
  else if (reason === "invalid-draft") message = invalidDraft(run.failedPart ?? run.partsStarted ?? callsMade).message;
  else if (reason === "invalid-outline") message = invalid.message;
  else if (reason === authFailed.code) message = authFailed.message;
  return { runId: _id, kind, status, callsMade, partsStarted: run.partsStarted ?? callsMade, reason, leaseUntil, message, failureCategory: run.failureCategory };
}

export async function runState(ctx: QueryCtx, campaignId: Campaign["_id"]) {
  const all = await ctx.db.query("seriesDraftRuns").withIndex("by_campaign", q =>
    q.eq("campaignId", campaignId)).order("desc").collect();
  const serverNow = Date.now();
  const active = all.find(r => r.status === "running" && r.leaseUntil > serverNow);
  return {
    expired: all.filter(r => r.status === "running" && r.leaseUntil <= serverNow),
    latestRun: runSummary(all[0], serverNow), activeRun: runSummary(active, serverNow), effectiveRunning: !!active, serverNow,
    leaseUntil: (active ?? all[0])?.leaseUntil ?? null,
    spentCents: all.reduce((total, r) => total + r.spentCents, 0),
  };
}

async function draftingPreview(ctx: QueryCtx, campaignId: Campaign["_id"], forDrafts = false) {
  const userId = await requireUserId(ctx);
  const access = await editableCampaign(ctx, userId, campaignId);
  if (!access.ok) throw new Error(access.message);
  const header = await planHeader(ctx, campaignId);
  const kind = forDrafts || header?.status === "accepted" ? "drafts" : "outline";
  const preview = await buildSeriesDraftInput(ctx, userId, campaignId, kind, forDrafts);
  const voice = await voiceForBrand(ctx, access.campaign.brandId);
  const count = header?.preset === "sequence" ? (await ctx.db.query("campaignSlots")
    .withIndex("by_shape", q => q.eq("shapeId", header._id)).collect()).length : 0;
  const { latestRun, activeRun, serverNow, effectiveRunning, spentCents, leaseUntil } = await runState(ctx, campaignId);
  const { costPerDraftCents, runCeilingCents: limitCents } = campaignDraftingRunLimits(process.env);
  const draftingEstimateCents = maxCalls("drafts", count) * costPerDraftCents;
  const budget = budgetRefusal(kind === "outline" ? costPerDraftCents : draftingEstimateCents, spentCents, limitCents);
  const refusal = preview.ok
    ? budget ?? (effectiveRunning ? busy : null)
    : { code: preview.code, message: preview.message };
  const cost = {
    latestRun, activeRun, serverNow, effectiveRunning, leaseUntil,
    spentCents, limitCents, outlineEstimateCents: costPerDraftCents, draftingEstimateCents,
    draftingSetUp: !!campaignDraftingCredential(process.env),
    voice: voice.state === "chosen" ? { name: voice.name, version: voice.version } : null,
    input: "input" in preview ? preview.input : inputBudget([]), refusal,
  };
  return { cost, campaign: access.campaign, header, partCount: count, budget, preview };
}

export const getDraftingCost = query({
  args: readArgs,
  handler: async (ctx, { campaignId }) => (await draftingPreview(ctx, campaignId)).cost,
});

async function reopenBlock(
  ctx: QueryCtx, campaign: Campaign, header: Doc<"campaignShapes"> | null, effectiveRunning: boolean,
) {
  if (await archivedCampaignSeries(ctx, campaign)) return refuse("archived", ARCHIVED_MESSAGE);
  if (!await visibleSources(ctx, campaign.userId, campaign.corpusIds)) return refuse("source-access-denied", sourceDenied);
  if (header?.preset !== "sequence" || header.status !== "accepted" || header.revision === undefined) return notAccepted;
  if (await hasDrafts(ctx, campaign, header._id)) return drafted;
  return effectiveRunning ? busy : null;
}

export const getDrafting = query({
  args: readArgs,
  handler: async (ctx, { campaignId }) => {
    const { cost, campaign, header, partCount, budget, preview } = await draftingPreview(ctx, campaignId, true);
    const reopenRefusal = await reopenBlock(ctx, campaign, header, cost.effectiveRunning);
    const hidden = reopenRefusal?.code === "source-access-denied";
    const parts = hidden ? [] : await listPartsForCampaign(ctx, campaign);
    // Never disclose a preview after a grant, source, voice or outline change.
    const run = !hidden && preview.ok && cost.activeRun?.kind === "drafts"
      ? await ctx.db.get(cost.activeRun.runId) : null;
    const progress = run && run.userId === campaign.userId && preview.ok && preview.snapshot === run.snapshot
      ? await previewFor(ctx, run._id) : null;
    return {
      ...cost, partCount, previews: progress?.lines ?? [], previewStatuses: progress?.statuses ?? [],
      budgetRefusal: budget, refusal: hidden ? reopenRefusal : cost.refusal,
      planStatus: header?.preset === "sequence" ? header.status : null,
      canReopenUndraftedOutline: !reopenRefusal, reopenRefusal, parts,
      ...checkSequence(parts.map(sequenceCheckInput), { sourced: campaign.corpusIds.length > 0, brandId: campaign.brandId }),
    };
  },
});

export const reopenUndraftedOutline = mutation({
  args: campaignArgs,
  handler: async (ctx, { campaignId }) => {
    const access = await editableCampaign(ctx, await requireUserId(ctx), campaignId);
    if (!access.ok) return access;
    const header = await planHeader(ctx, campaignId);
    const state = await runState(ctx, campaignId);
    const refusal = await reopenBlock(ctx, access.campaign, header, state.effectiveRunning);
    if (refusal) return refusal;
    if (header?.revision === undefined) return notAccepted;
    for (const run of state.expired) await endRun(ctx, run, "failed", interrupted(run.kind));
    await ctx.db.patch(header._id, { status: "proposed", revision: header.revision + 1, updatedAt: Date.now() });
    return { ok: true, nextStep: "outline" } as const;
  },
});

function previewFor(ctx: QueryCtx, runId: Run["_id"]) {
  return ctx.db.query("seriesDraftPreviews").withIndex("by_run", q => q.eq("runId", runId)).unique();
}

async function clearPreview(ctx: MutationCtx, runId: Run["_id"]) {
  const row = await previewFor(ctx, runId);
  if (row) await ctx.db.delete(row._id);
}

// Clean up even when the action itself was interrupted and cannot run finally.
export const expirePreview = internalMutation({
  args: { runId: runIdArg },
  handler: async (ctx, { runId }) => { await clearPreview(ctx, runId); },
});

async function endRun(ctx: MutationCtx, run: Run, status: "failed" | "discarded", refusal: Refusal, failedPart?: number,
  failureCategory?: DraftFailureCategory) {
  if (run.kind === "drafts") await clearPreview(ctx, run._id);
  await ctx.db.patch(run._id, { status, reason: refusal.code, failedPart, failureCategory, finishedAt: Date.now() });
  return refusal;
}

export const claimDraftRun = internalMutation({
  args: { ...campaignArgs, kind: v.union(v.literal("outline"), v.literal("drafts")) },
  handler: async (ctx, { campaignId, kind }) => {
    const userId = await requireUserId(ctx);
    const built = await buildSeriesDraftInput(ctx, userId, campaignId, kind);
    if (!built.ok) return refuse(built.code, built.message);
    const state = await runState(ctx, campaignId);
    for (const run of state.expired) await endRun(ctx, run, "failed", interrupted(run.kind));
    const { costPerDraftCents, runCeilingCents } = campaignDraftingRunLimits(process.env);
    const estimateCents = maxCalls(kind, built.requests.length) * costPerDraftCents;
    const refusal = budgetRefusal(estimateCents, state.spentCents, runCeilingCents);
    if (refusal) return refusal;
    if (state.effectiveRunning) return busy;
    const claimedAt = state.serverNow;
    const runId = await ctx.db.insert("seriesDraftRuns", {
      campaignId, kind, userId, status: "running", snapshot: built.snapshot, claimedAt,
      voiceProfileId: built.voice.profileId, voiceVersion: built.voice.version,
      leaseUntil: claimedAt + (kind === "outline" ? 5 : 15) * 60_000,
      estimateCents, callsMade: 0, spentCents: 0,
    });
    return { ok: true as const, runId, callCount: built.requests.length, partCount: built.parts.length };
  },
});

// Bind the caller before mutating even an expired run. The digest binds the
// campaign and kind as well as every ordered input, including excluded rows.
export async function currentInput(ctx: MutationCtx, runId: Run["_id"], kind: DraftKind) {
  const userId = await requireUserId(ctx);
  const run = await ctx.db.get(runId);
  if (!run || run.userId !== userId || run.kind !== kind) return missing;
  if (run.status !== "running") return run.reason === "expired" ? interrupted(kind) : stale(kind);
  if (run.leaseUntil <= Date.now()) return endRun(ctx, run, "failed", interrupted(run.kind));
  const built = await buildSeriesDraftInput(ctx, userId, run.campaignId, kind);
  if (!built.ok || built.snapshot !== run.snapshot) return endRun(ctx, run, "discarded", stale(kind));
  return { ...built, run };
}

async function previewPart(ctx: MutationCtx, run: Run, index: number, text: string, status: string) {
  const row = await previewFor(ctx, run._id);
  const lines = row?.lines ?? [];
  const statuses = row?.statuses ?? [];
  lines[index] = Array.from(text).slice(0, 240).join("");
  statuses[index] = status;
  if (row) await ctx.db.patch(row._id, { lines, statuses });
  else {
    await ctx.db.insert("seriesDraftPreviews", { runId: run._id, lines, statuses });
    await ctx.scheduler.runAt(run.leaseUntil, internal.seriesDrafting.expirePreview, { runId: run._id });
  }
}

export const authorizeDraftCall = internalMutation({
  args: {
    runId: runIdArg, callIndex: v.number(),
    previous: v.optional(v.object({ line: v.string(), status: v.string() })),
    revision: v.optional(v.object({ content: v.string(), citations: v.array(v.string()) })),
  },
  handler: async (ctx, { runId, callIndex, previous, revision }) => {
    const run = await ctx.db.get(runId);
    if (!run) return missing;
    const current = await currentInput(ctx, runId, run.kind);
    if (!current.ok) return current;
    // Part position and paid calls diverge as soon as an edit is attempted.
    // Only the most recently reserved part can receive its single revision.
    const started = run.partsStarted ?? run.callsMade;
    const request = current.requests[callIndex];
    const invalidCall = refuse("invalid-call", "This call cannot be made again.");
    if (!request || (revision
      ? run.kind !== "drafts" || callIndex !== started - 1 || run.lastRevisionPart === started
      : callIndex !== started)) return invalidCall;

    const brand = current.campaign.brandId;
    let body = request.body;
    let revisionBytes = run.revisionBytes ?? 0;
    if (revision) {
      const checked = parseDraft(revision, request.offered);
      if (!checked || checked.content !== revision.content) return invalidCall;
      const findings = detect(checked.content, { brand });
      if (!findings.some(f => f.severity !== "note")) return invalidCall;
      body = revisionBody(current.model, current.voice.markdown, checked.content, findings);
      const bytes = inputBudget([{ body }]);
      revisionBytes += bytes.totalBytes;
      if (bytes.tooLarge || current.input.totalBytes + revisionBytes > current.input.runLimitBytes) {
        return endRun(ctx, run, "failed", large);
      }
    }
    const { costPerDraftCents, runCeilingCents } = campaignDraftingRunLimits(process.env);
    const { spentCents } = await runState(ctx, run.campaignId);
    const remaining = maxCalls(run.kind, current.requests.length - callIndex) - (revision ? 1 : 0);
    const refusal = budgetRefusal(remaining * costPerDraftCents, spentCents, runCeilingCents);
    if (refusal) return endRun(ctx, run, "failed", refusal);
    if (revision) await previewPart(ctx, run, callIndex, revision.content, "Drafted");
    else if (run.kind === "drafts" && callIndex > 0 && previous) {
      await previewPart(ctx, run, callIndex - 1, previous.line, previous.status);
    }
    await ctx.db.patch(runId, {
      callsMade: run.callsMade + 1, spentCents: run.spentCents + costPerDraftCents,
      partsStarted: callIndex + 1,
      ...(revision ? { lastRevisionPart: started, revisionBytes } : {}),
    });
    return { ok: true as const, ...request, body, brand };
  },
});

export const failDraftRun = internalMutation({
  args: { runId: runIdArg, reason: v.union(v.literal("invalid-outline"), v.literal("invalid-draft"), v.literal("drafting-auth-failed")),
    failureCategory: v.optional(draftFailureCategory) },
  handler: async (ctx, { runId, reason, failureCategory }) => {
    const run = await ctx.db.get(runId);
    if (!run || run.userId !== await requireUserId(ctx)) return missing;
    if (run.status !== "running") return run.reason === "expired" ? interrupted(run.kind) : stale(run.kind);
    const failure = reason === authFailed.code ? authFailed
      : run.kind === "outline" ? invalid : invalidDraft(Math.max(1, run.partsStarted ?? run.callsMade));
    if (run.leaseUntil <= Date.now()) return endRun(ctx, run, "failed", interrupted(run.kind));
    return endRun(ctx, run, "failed", failure, undefined, failureCategory);
  },
});

export const storeOutline = internalMutation({
  args: { runId: runIdArg, parts: v.array(v.object({
    title: v.string(), angle: v.string(), citations: v.array(v.string()),
  })) },
  handler: async (ctx, { runId, parts }) => {
    const current = await currentInput(ctx, runId, "outline");
    if (!current.ok) return current;
    const checked = parseOutline({ parts }, current.parts.length, current.requests[0].offered);
    if (!checked || current.run.callsMade !== 1) return endRun(ctx, current.run, "failed", invalid);
    for (const [index, part] of checked.entries()) {
      await ctx.db.patch(current.parts[index]._id, {
        title: part.title, angle: part.angle, excerptCitations: part.citations,
      });
    }
    await ctx.db.patch(current.shape._id, { revision: current.revision + 1, updatedAt: Date.now() });
    await ctx.db.patch(runId, { status: "stored", finishedAt: Date.now() });
    return { ok: true as const, runId };
  },
});

export const proposeOutline = action({
  args: campaignArgs,
  handler: async (ctx, { campaignId }): Promise<RunResult> => {
    const api = internal.seriesDrafting;
    const claim = await ctx.runMutation(api.claimDraftRun, { campaignId, kind: "outline" });
    if (!claim.ok) return claim;
    const { runId } = claim;
    let failureCategory: DraftFailureCategory = "validation";
    try {
      const call = await ctx.runMutation(api.authorizeDraftCall, { runId, callIndex: 0 });
      if (!call.ok) return call;
      const parts = parseOutline(await callSeriesGateway(call, "outline"), claim.partCount, call.offered);
      if (parts) return await ctx.runMutation(api.storeOutline, { runId, parts });
    } catch (error) {
      failureCategory = error instanceof SeriesDraftFailure ? error.category : "internal";
    }
    return ctx.runMutation(api.failDraftRun, { runId, failureCategory,
      reason: failureCategory === "auth" ? "drafting-auth-failed" : "invalid-outline" });
  },
});

export const storeDrafts = internalMutation({
  args: { runId: runIdArg, drafts: v.array(v.object({
    content: v.string(), citations: v.array(v.string()), humanizer: humanizerValidator,
  })) },
  handler: async (ctx, { runId, drafts }) => {
    const current = await currentInput(ctx, runId, "drafts");
    if (!current.ok) return current;
    const { campaign, parts, requests, run, shape } = current;
    if (run.partsStarted !== parts.length || drafts.length !== parts.length) {
      return endRun(ctx, run, "failed", invalidDraft(Math.min(parts.length, (run.partsStarted ?? 0) + 1)));
    }
    // Validate the entire set before the first write. Any exception from the
    // placement helper rolls back this mutation, including all previous parts.
    const checked = [];
    for (const [i, draft] of drafts.entries()) {
      const { humanizer, ...copy } = draft;
      const result = parseDraft(copy, requests[i].offered);
      // The post inherits the accepted title. Its outline markers are not
      // citations returned by this draft and must not enter sourceExcerptIds.
      const { cleanText: title } = extractSourceMarkers(requests[i].includeTitle ? parts[i].title ?? "" : "Part " + (i + 1));
      if (!result || containsPlaceholderTokens(title) || findUnpublishable(title).length) {
        return endRun(ctx, run, "failed", invalidDraft(i + 1), i + 1);
      }
      checked.push({ part: { ...parts[i], title }, ...result, humanizer });
    }
    await clearPreview(ctx, runId);
    const postIds = [];
    for (const { part, content, citations, humanizer } of checked) {
      postIds.push(await createUnplacedPart(ctx, campaign, part, content, citations, humanizer));
    }
    const materializationId = await ctx.db.insert("materializations", {
      campaignId: campaign._id, shapeId: shape._id, mode: "live", createdAt: Date.now(),
    });
    await ctx.db.patch(runId, { status: "stored", finishedAt: Date.now() });
    await audit(ctx, {
      userId: run.userId, brandId: campaign.brandId, action: "series.draft_parts",
      summary: "Drafted the series.", metadata: {
        campaignId: campaign._id, shapeId: shape._id, runId, materializationId, postIds, partCount: postIds.length,
      },
    });
    return { ok: true as const, runId };
  },
});

export const draftParts = action({
  args: campaignArgs,
  handler: async (ctx, { campaignId }): Promise<RunResult> => {
    const api = internal.seriesDrafting;
    const claim = await ctx.runMutation(api.claimDraftRun, { campaignId, kind: "drafts" });
    if (!claim.ok) return claim;
    const { runId, callCount } = claim;
    const drafts: ReviewedDraft[] = [];
    let failureCategory: DraftFailureCategory = "validation";
    try {
      for (let callIndex = 0; callIndex < callCount; callIndex++) {
        const previous = drafts[callIndex - 1];
        const call = await ctx.runMutation(api.authorizeDraftCall, {
          runId, callIndex, ...(previous ? { previous: {
            line: Array.from(previous.content).slice(0, 240).join(""), status: humanizerStatus(previous.humanizer),
          } } : {}),
        });
        if (!call.ok) return call;
        const draft = parseDraft(await callSeriesGateway(call, "drafts"), call.offered);
        if (!draft) break;
        let candidate: unknown;
        if (detect(draft.content, { brand: call.brand }).some(f => f.severity !== "note")) {
          const revision = await ctx.runMutation(api.authorizeDraftCall, { runId, callIndex, revision: draft });
          if (!revision.ok) return revision;
          try {
            candidate = await callSeriesGateway(revision, "revision");
          } catch (error) {
            // An unusable edit cannot invalidate a checked draft. Authentication
            // and transport failures still halt the run as in primary drafting.
            if (!(error instanceof SeriesDraftFailure) ||
                !["invalid-json", "refusal", "truncated"].includes(error.category)) throw error;
          }
        }
        drafts.push(reviewRevision(draft, candidate, call.brand, call.offered));
      }
      if (drafts.length === callCount) return await ctx.runMutation(api.storeDrafts, { runId, drafts });
    } catch (error) {
      failureCategory = error instanceof SeriesDraftFailure ? error.category : "internal";
    }
    return ctx.runMutation(api.failDraftRun, { runId, failureCategory,
      reason: failureCategory === "auth" ? "drafting-auth-failed" : "invalid-draft" });
  },
});
