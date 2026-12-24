import { listPartsForCampaign } from "./seriesPlacement";
import { v } from "convex/values";
import { mutation, query, type QueryCtx, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { audit, brandIdValidator, requireBrandAccess, requireUserId, type BrandId } from "./campaignAccess";
import { ownedSeries } from "./series";
import { voiceForBrand } from "./voice";
import { eligiblePassagesForCampaign } from "./seriesSources";

import { formatForSeries, seriesFormats, type SeriesFormat } from "../lib/seriesFormat";

const formatValidator = v.optional(v.union(v.literal("linkedin"), v.literal("corvo-blog"), v.literal("linkedin-article")));
function formatFields(channel: SeriesFormat) {
  return { channel, mediaType: channel === "linkedin" ? "post" as const : "article" as const };
}
function checkFormat(brand: BrandId, format: SeriesFormat) {
  if (format === "corvo-blog" && brand !== "corvo") throw new Error("Only Corvo Labs has a blog destination.");
}
const steps = ["basics", "sources", "outline", "drafts", "schedule", "done"] as const;
const stepValidator = v.union(v.literal("basics"), v.literal("sources"), v.literal("outline"), v.literal("drafts"), v.literal("schedule"), v.literal("done"));
type Context = QueryCtx | MutationCtx;
function validBasics(title: string, partCount: number) {
  if (!title.trim() || title.length > 120) throw new Error("Give the series a title of 1 to 120 characters.");
  if (!Number.isInteger(partCount) || partCount < 2 || partCount > 12) throw new Error("Choose 2 to 12 parts.");
}
async function requireEditor(ctx: Context, userId: string, brandId: BrandId) {
  if ((await requireBrandAccess(ctx, userId, brandId)).role === "viewer") throw new Error("Series editing requires an editor.");
}
/** Shared ownership and linked-plan contract for subsequent setup steps. */
export async function ownedSetup(ctx: Context, userId: string, seriesId: Id<"postSeries">, edit = false) {
  const series = await ownedSeries(ctx, userId, seriesId, edit);
  if (series.kind !== "sequence" || !series.campaignId || !series.setupStep) throw new Error("Series setup not found.");
  const campaign = await ctx.db.get(series.campaignId);
  if (!campaign || campaign.userId !== userId || campaign.brandId !== series.brandId || campaign.seriesId !== seriesId) throw new Error("Series setup not found.");
  const shape = await ctx.db.query("campaignShapes").withIndex("by_campaign", q => q.eq("campaignId", campaign._id)).unique();
  if (!shape || shape.preset !== "sequence") throw new Error("Series outline not found.");
  const parts = (await ctx.db.query("campaignSlots").withIndex("by_shape", q => q.eq("shapeId", shape._id)).collect()).sort((a, b) => a.seq - b.seq);
  return { series, campaign, shape, parts };
}
async function insertPart(ctx: MutationCtx, shapeId: Id<"campaignShapes">, seq: number, format: SeriesFormat) {
  const slotId = await ctx.db.insert("campaignSlots", { shapeId, seq, ...formatFields(format), role: "part", title: "", angle: "" });
  await ctx.db.patch(slotId, { partId: String(slotId) });
}
export const start = mutation({
  args: { brandId: brandIdValidator, title: v.string(), partCount: v.number(), format: formatValidator },
  handler: async (ctx, { brandId, title, partCount, format = "linkedin" }) => {
    const userId = await requireUserId(ctx);
    await requireEditor(ctx, userId, brandId);
    validBasics(title, partCount);
    checkFormat(brandId, format);
    const now = Date.now();
    const seriesId = await ctx.db.insert("postSeries", { userId, brandId, title: title.trim(), kind: "sequence", setupStep: "basics", revision: 0, createdAt: now, updatedAt: now });
    const campaignId = await ctx.db.insert("campaigns", { userId, brandId, title: title.trim(), status: "active", corpusIds: [], seriesId, createdAt: now, updatedAt: now });
    await ctx.db.patch(seriesId, { campaignId });
    const shapeId = await ctx.db.insert("campaignShapes", { campaignId, preset: "sequence", revision: 1, status: "proposed", createdAt: now, updatedAt: now });
    for (let seq = 1; seq <= partCount; seq++) await insertPart(ctx, shapeId, seq, format);
    await audit(ctx, { userId, brandId, action: "series.start_setup", summary: `Started series “${title.trim()}” with ${partCount} ${seriesFormats[format]}.`, metadata: { seriesId, campaignId, shapeId } });
    return seriesId;
  },
});
export const saveBasics = mutation({
  args: { seriesId: v.id("postSeries"), title: v.string(), brandId: brandIdValidator, partCount: v.number(), format: formatValidator },
  handler: async (ctx, { seriesId, title, brandId, partCount, format: requested }) => {
    const userId = await requireUserId(ctx);
    const { series, campaign, shape, parts } = await ownedSetup(ctx, userId, seriesId, true);
    validBasics(title, partCount);
    const previous = formatForSeries(parts[0]?.channel);
    const format = requested ?? previous;
    checkFormat(brandId, format);
    const reformat = previous !== format;
    if (brandId !== series.brandId) {
      await requireEditor(ctx, userId, brandId);
      if (campaign.corpusIds.length) throw new Error("The brand cannot change after a source has been added.");
    }
    if (parts.some(part => part.title?.trim()) || shape.status === "accepted") {
      if (reformat) throw new Error("The format cannot change after an outline exists.");
      if (partCount !== parts.length) throw new Error("Change the number of parts in Outline after an outline exists.");
    }
    if ((reformat || partCount !== parts.length) && shape.revision === undefined) throw new Error("The outline revision is missing.");
    const trimmedTitle = title.trim();
    if (!reformat && series.title === trimmedTitle && series.brandId === brandId && partCount === parts.length) return null;
    const now = Date.now();
    if (reformat || partCount !== parts.length) {
      if (reformat) for (const part of parts.slice(0, partCount)) await ctx.db.patch(part._id, formatFields(format));
      for (let i = parts.length; i < partCount; i++) await insertPart(ctx, shape._id, i + 1, format);
      for (const part of parts.slice(partCount)) await ctx.db.delete(part._id);
      await ctx.db.patch(shape._id, { revision: shape.revision! + Number(reformat) + Math.abs(partCount - parts.length), updatedAt: now });
    }
    await ctx.db.patch(seriesId, { title: trimmedTitle, brandId, updatedAt: now, revision: series.revision + 1 });
    await ctx.db.patch(campaign._id, { title: trimmedTitle, brandId, updatedAt: now });
    await audit(ctx, { userId, brandId, action: "series.save_basics", summary: "Saved the series basics.", metadata: { seriesId, campaignId: campaign._id, partCount } });
    return null;
  },
});
export const setStep = mutation({
  args: { seriesId: v.id("postSeries"), step: stepValidator },
  handler: async (ctx, { seriesId, step }) => {
    const userId = await requireUserId(ctx);
    const { series, campaign, shape, parts } = await ownedSetup(ctx, userId, seriesId, true);
    const current = steps.indexOf(series.setupStep!);
    if (steps.indexOf(step) > current + 1) throw new Error("Complete the current step before moving on.");
    if (current === 0 && step === "sources") validBasics(series.title, parts.length);
    if (series.setupStep === "sources" && step === "outline" && !(await eligiblePassagesForCampaign(ctx, userId, campaign._id)).length) throw new Error("Add a source with at least one passage that can be used before continuing.");
    if (steps.indexOf(step) > current && steps.indexOf(step) >= steps.indexOf("drafts")) {
      if (shape.status !== "accepted") throw new Error("Accept the outline before drafting.");
      if (step !== "drafts") {
        const rows = await listPartsForCampaign(ctx, campaign);
        if (!parts.length || rows.length !== parts.length) throw new Error("Create a draft for every part before choosing dates.");
        if (step === "done" && !rows.every(row => row.placed)) throw new Error("Add every part to the calendar before finishing.");
      }
    }
    if (step !== series.setupStep) await ctx.db.patch(seriesId, { setupStep: step, updatedAt: Date.now() });
    return null;
  },
});
export const get = query({
  args: { seriesId: v.string() },
  handler: async (ctx, { seriesId }) => {
    const userId = await requireUserId(ctx);
    const id = ctx.db.normalizeId("postSeries", seriesId);
    if (!id) return null;
    // A missing or inaccessible setup is intentionally indistinguishable in links.
    let setup;
    try { setup = await ownedSetup(ctx, userId, id); } catch { return null; }
    const { series, campaign, shape, parts } = setup;
    const resolved = await voiceForBrand(ctx, series.brandId);
    const voice = resolved.state === "chosen" ? { state: resolved.state, name: resolved.name, version: resolved.version } : { state: resolved.state };
    const channels = await ctx.db.query("v2Channels").withIndex("by_brand", q => q.eq("brandId", series.brandId)).collect();
    const account = channels.find(channel => channel.channelId === "linkedin" && channel.routable);
    let step = series.setupStep!;
    if (step === "drafts" && shape.status === "proposed") {
      const materialization = await ctx.db.query("materializations").withIndex("by_campaign", q => q.eq("campaignId", campaign._id)).first();
      const linkedPost = await ctx.db.query("seriesPostLinks").withIndex("by_series", q => q.eq("seriesId", id)).first();
      const campaignPost = await ctx.db.query("v2Posts").withIndex("by_user_and_campaign", q => q.eq("userId", userId).eq("sourceCampaignId", campaign._id)).first();
      if (!materialization && !linkedPost && !campaignPost) step = "outline";
    }
    const access = await requireBrandAccess(ctx, userId, series.brandId);
    return { series: { ...series, canEdit: access.role !== "viewer" }, campaignId: campaign._id, step,
      basics: { format: formatForSeries(parts[0]?.channel), title: series.title, brandId: series.brandId, partCount: parts.length, brandLocked: campaign.corpusIds.length > 0, partCountLocked: shape.status === "accepted" || parts.some(part => !!part.title?.trim()) },
      voice, modelActionsDisabled: voice.state !== "chosen",
      account: account ? { name: account.socialAccountLabel || account.label, channelId: account.channelId } : null };
  },
});
export const listInSetup = query({
  args: {},
  handler: async ctx => {
    const userId = await requireUserId(ctx);
    const rows = await ctx.db.query("postSeries").withIndex("by_user_archive", q => q.eq("userId", userId).eq("archivedAt", undefined)).order("desc").collect();
    const visible = [];
    for (const row of rows) {
      if (row.kind !== "sequence" || !row.setupStep || row.setupStep === "done") continue;
      try { const access = await requireBrandAccess(ctx, userId, row.brandId); visible.push({...row, canEdit: access.role !== "viewer"}); } catch { /* Revoked brands are omitted. */ }
    }
    return visible;
  },
});
