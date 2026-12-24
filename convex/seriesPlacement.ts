import { archivedCampaignSeries, requireActivePost, ARCHIVED_MESSAGE } from "./seriesArchive";
import { postScheduleVersion } from "../lib/socialPayload";
import { ConvexError, v } from "convex/values";
import { CadenceError, type Cadence } from "../lib/cadence";
import { cadenceValidator } from "./cadenceValidator";
import { cadenceParts } from "./seriesCadence";
import { allowedTransition } from "../lib/postDispatchState";
import { postSaveVersion } from "../lib/postVersion";
import { scheduleToUtcIso } from "../lib/schedules";
import { checkSequence, type SequencePart } from "../lib/sequenceChecks";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { audit, getOwnedCampaign, requireBrandAccess, requireUserId } from "./campaignAccess";
import { latestIntent } from "./intentPlacement";
import { loadDispatchEvidence } from "./postDispatchEvidence";
import { createCanonicalPost } from "./publishing";
import { attachSequencePart, ownedSeries, readEntry } from "./series";
import { loadSequencePlan } from "./shapes";

type Campaign = Doc<"campaigns">;
type Part = Doc<"campaignSlots">;
type Post = Doc<"v2Posts">;
type Intent = Doc<"v2PublishingIntents">;
const campaignArgs = { campaignId: v.id("campaigns") };

class PlacementError extends Error {}

async function acceptedPlan(ctx: QueryCtx, campaignId: Campaign["_id"]) {
  const userId = await requireUserId(ctx);
  const campaign = await getOwnedCampaign(ctx, userId, campaignId);
  if ((await requireBrandAccess(ctx, userId, campaign.brandId)).role === "viewer")
    throw new PlacementError("Series editing requires an editor.");
  if (await archivedCampaignSeries(ctx, campaign)) throw new PlacementError(ARCHIVED_MESSAGE);
  const plan = await loadSequencePlan(ctx, campaignId);
  if (!plan || plan.shape.status !== "accepted")
    throw new PlacementError("Accept the series outline first.");
  return { campaign, parts: plan.parts };
}

// Both callers check the accepted plan, editor and absence of drafts in the
// same mutation. They each record a single audit event for the entire set.
export async function createUnplacedPart(
  ctx: MutationCtx, campaign: Campaign, part: Part, content: string, sourceExcerptIds: string[] = [],
  humanizer?: Post["humanizer"],
) {
  const { postId } = await createCanonicalPost(ctx, campaign.userId, {
    brandId: campaign.brandId, channelId: part.channel, title: part.title ?? "", content,
  }, { sourceCampaignId: campaign._id, sourceSlotId: part._id, sourceExcerptIds, humanizer });
  return postId;
}

function campaignPosts(ctx: QueryCtx, campaign: Campaign) {
  return ctx.db.query("v2Posts").withIndex("by_user_and_campaign", q =>
    q.eq("userId", campaign.userId).eq("sourceCampaignId", campaign._id)).collect();
}

export const createEmptyParts = mutation({
  args: campaignArgs,
  handler: async (ctx, { campaignId }) => {
    const { campaign, parts } = await acceptedPlan(ctx, campaignId);
    const posts = await campaignPosts(ctx, campaign);
    if (parts.some(part => posts.some(post => post.sourceSlotId === part._id)))
      throw new Error("This series already has drafts.");
    const postIds = [];
    for (const part of parts) postIds.push(await createUnplacedPart(ctx, campaign, part, ""));
    await audit(ctx, {
      userId: campaign.userId, brandId: campaign.brandId, action: "series.create_empty_parts",
      summary: "Created empty drafts for the series.", metadata: { campaignId, postIds },
    });
    return { postIds };
  },
});

function partRow(part: Part, post: Post, intent: Intent | null) {
  return {
    part, partId: part.partId!, post, intent,
    placed: !!post.scheduledDate && !!intent && intent.placement !== "unplaced" && postScheduleVersion(post) === postScheduleVersion(intent),
    saveVersion: postSaveVersion({ post, intent }),
  };
}
type PartRow = ReturnType<typeof partRow>;

export function sequenceCheckInput({ part, partId, post }: PartRow): SequencePart {
  return {
    partId, seq: part.seq, title: post.title, content: post.content,
    firstComment: post.linkedinFirstComment, citations: post.sourceExcerptIds ?? [],
  };
}

function samePublisher(campaign: Campaign, post: Post, intent: Intent | null) {
  return post.brandId === campaign.brandId && post.userId === campaign.userId &&
    (!intent || (intent.userId === post.userId && intent.brandId === post.brandId));
}

export async function listPartsForCampaign(ctx: QueryCtx, campaign: Campaign): Promise<PartRow[]> {
  const plan = await loadSequencePlan(ctx, campaign._id);
  if (!plan) return [];
  const posts = await campaignPosts(ctx, campaign);
  const rows = [];
  for (const part of plan.parts) {
    const post = posts.find(p => p.sourceSlotId === part._id);
    if (!post || !part.partId) continue;
    const intent = await latestIntent(ctx, post._id);
    if (samePublisher(campaign, post, intent)) rows.push(partRow(part, post, intent));
  }
  return rows;
}

export const listParts = query({
  args: campaignArgs,
  handler: async (ctx, { campaignId }) => {
    const userId = await requireUserId(ctx);
    const campaign = await getOwnedCampaign(ctx, userId, campaignId).catch(() => null);
    return campaign ? listPartsForCampaign(ctx, campaign) : [];
  },
});

export const getPart = query({
  args: { postId: v.id("v2Posts") },
  handler: async (ctx, { postId }) => {
    const userId = await requireUserId(ctx);
    const post = await ctx.db.get(postId);
    if (post?.userId !== userId || !post.sourceCampaignId || !post.sourceSlotId) return null;
    const campaign = await getOwnedCampaign(ctx, userId, post.sourceCampaignId).catch(() => null);
    if (!campaign) return null;
    const plan = await loadSequencePlan(ctx, campaign._id);
    const part = plan?.parts.find(p => p._id === post.sourceSlotId);
    if (!part?.partId) return null;
    const intent = await latestIntent(ctx, postId);
    return samePublisher(campaign, post, intent) ? partRow(part, post, intent) : null;
  },
});

async function placementRows(ctx: QueryCtx, campaign: Campaign, parts: Part[]) {
  const posts = await campaignPosts(ctx, campaign);
  const rows = [];
  for (const part of parts) {
    const matches = posts.filter(post => post.sourceSlotId === part._id);
    if (matches.length !== 1)
      throw new PlacementError(`Part ${part.seq} needs exactly one draft.`);
    const post = matches[0];
    const evidence = await loadDispatchEvidence(ctx, post);
    const intent = evidence.latestIntent;
    const inconsistent = new PlacementError(`Part ${part.seq} has conflicting schedule records. Check the part before adding the series.`);
    if (!part.partId || post.channelId !== part.channel || !intent ||
        !samePublisher(campaign, post, intent) || intent.channelId !== post.channelId)
      throw inconsistent;
    const row = partRow(part, post, intent);
    if (!row.placed && (post.scheduledDate !== undefined || intent.scheduledDate !== undefined ||
        !allowedTransition("place", evidence).allowed || post.status !== "draft" ||
        post.approvalState !== "unapproved" || intent.approvalState !== "unapproved"))
      throw inconsistent;
    rows.push({ ...row, intent });
  }
  return rows;
}

type Placement = { partId: string; scheduledDate: string; scheduledTime: string };

function datesForParts(rows: PartRow[], placements: Placement[], timezone: string, now: number) {
  const dates = new Map<string, { scheduledDate: string; scheduledTime: string; timezone: string }>();
  if (placements.some(p => !rows.some(row => row.partId === p.partId)))
    throw new PlacementError("A date belongs to an unknown part.");
  for (const { part, partId, placed } of rows) {
    if (placed) continue;
    const matches = placements.filter(p => p.partId === partId);
    if (matches.length !== 1) throw new PlacementError(`Choose one date and time for part ${part.seq}.`);
    const { scheduledDate, scheduledTime } = matches[0];
    const date = { scheduledDate, scheduledTime, timezone };
    let due: number;
    try {
      due = Date.parse(scheduleToUtcIso(date));
    } catch {
      throw new PlacementError(`Choose a valid local date, time and time zone for part ${part.seq}.`);
    }
    if (due <= now) throw new PlacementError(`Choose a future date and time for part ${part.seq}.`);
    dates.set(partId, date);
  }
  return dates;
}

// An existing entry must agree with the plan and its reverse link. Never
// paper over a broken link by adding another membership.
async function currentEntries(ctx: QueryCtx, campaign: Campaign, rows: PartRow[]) {
  const entries = new Map<string, Doc<"seriesEntries">>();
  const { seriesId, userId } = campaign;
  if (!seriesId) return entries;
  const series = await ownedSeries(ctx, userId, seriesId, true);
  if (series.kind !== "sequence" || series.brandId !== campaign.brandId ||
      (series.campaignId && series.campaignId !== campaign._id))
    throw new PlacementError("This series does not belong to this outline.");
  const existing = await ctx.db.query("seriesEntries")
    .withIndex("by_series_and_sequence", q => q.eq("seriesId", seriesId)).take(rows.length + 1);
  const links = await ctx.db.query("seriesPostLinks")
    .withIndex("by_series", q => q.eq("seriesId", seriesId)).take(rows.length + 1);
  const conflict = new PlacementError("Check the existing series links before adding these parts.");
  if (existing.length !== links.length || existing.length > rows.length) throw conflict;
  for (const entry of existing) {
    const parsed = readEntry(series, entry);
    const row = rows.find(r => r.partId === entry.partId);
    if (parsed.kind !== "sequence" || !row || parsed.postId !== row.post._id ||
        !links.some(link => link.entryId === entry._id && link.postId === row.post._id) ||
        entries.has(row.partId)) throw conflict;
    entries.set(row.partId, entry);
  }
  return entries;
}

async function placementPlan(ctx: QueryCtx, campaignId: Campaign["_id"]) {
  const { campaign, parts } = await acceptedPlan(ctx, campaignId);
  const rows = await placementRows(ctx, campaign, parts);
  for (const row of rows) await requireActivePost(ctx, row.post);
  const { notes } = checkSequence(rows.map(sequenceCheckInput), { sourced: campaign.corpusIds.length > 0, brandId: campaign.brandId });
  const blocking = notes.find(note => note.blocks && rows.some(row => row.partId === note.partId && !row.placed));
  return { campaign, rows, blocking, now: Date.now() };
}

async function writePlacement(
  ctx: MutationCtx,
  { campaign, rows, now }: Awaited<ReturnType<typeof placementPlan>>,
  dates: ReturnType<typeof datesForParts>,
  entries: Awaited<ReturnType<typeof currentEntries>>,
  cadence?: Cadence,
) {
  const { userId, brandId, _id: campaignId } = campaign;
  const result = { placed: dates.size, alreadyPlaced: rows.length - dates.size };
  let seriesId = campaign.seriesId;
  if (!seriesId) {
    seriesId = await ctx.db.insert("postSeries", {
      userId, brandId, title: campaign.title, kind: "sequence", campaignId,
      revision: 0, createdAt: now, updatedAt: now, ...(cadence && { cadence }),
    });
    await ctx.db.patch(campaignId, { seriesId, updatedAt: now });
  } else if (cadence && dates.size) {
    await ctx.db.patch(seriesId, { cadence, updatedAt: now });
  }
  let reordered = false;
  for (const { partId, part, post, intent } of rows) {
    const date = dates.get(partId);
    // Clear the marker inside this transaction before calling the shared
    // membership guard. No standalone attachment can bypass that guard.
    if (date) {
      await ctx.db.patch(post._id, { ...date, updatedAt: now });
      await ctx.db.patch(intent._id, { ...date, placement: undefined, updatedAt: Math.max(now, intent.updatedAt) });
    }
    const entry = entries.get(partId);
    if (!entry) {
      await attachSequencePart(ctx, userId, seriesId, partId, post._id, { sequence: part.seq });
    } else if (entry.sequence !== part.seq) {
      await ctx.db.patch(entry._id, { sequence: part.seq });
      reordered = true;
    }
  }
  if (reordered && entries.size === rows.length) {
    const series = await ctx.db.get(seriesId);
    await ctx.db.patch(seriesId, { revision: series!.revision + 1, updatedAt: now });
  }
  if (dates.size || entries.size !== rows.length || reordered) {
    await audit(ctx, {
      userId, brandId, action: "series.place_sequence",
      summary: "Added the series to the calendar.", metadata: { campaignId, seriesId, ...result },
    });
  }
  return result;
}

export const placeSequence = mutation({
  args: {
    ...campaignArgs,
    placements: v.array(v.object({ partId: v.string(), scheduledDate: v.string(), scheduledTime: v.string() })),
    timezone: v.string(),
  },
  handler: async (ctx, { campaignId, placements, timezone }) => {
    const plan = await placementPlan(ctx, campaignId);
    const { campaign, rows, blocking, now } = plan;
    if (blocking) throw new PlacementError(blocking.message);
    const dates = datesForParts(rows, placements, timezone, now);
    const entries = await currentEntries(ctx, campaign, rows);
    return writePlacement(ctx, plan, dates, entries);
  },
});

const cadenceArgs = { ...campaignArgs, cadence: cadenceValidator };

async function cadencePlan(ctx: QueryCtx, campaignId: Campaign["_id"], cadence: Cadence) {
  const plan = await placementPlan(ctx, campaignId);
  const { campaign, rows, blocking, now } = plan;
  const proposal = await cadenceParts(ctx, campaign.userId, rows, cadence, now);
  const dates = datesForParts(rows, proposal.parts, cadence.timezone, now);
  const entries = await currentEntries(ctx, campaign, rows);
  const clash = proposal.parts.find(part => part.clash)?.clash;
  const reason = clash?.message ?? blocking?.message;
  const preview = { ...proposal, canPlace: !reason, ...(reason ? { reason } : {}) };
  return { plan, dates, entries, preview, clash };
}

async function withCadenceErrors<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ConvexError) throw error;
    if (error instanceof CadenceError)
      throw new ConvexError({ code: "invalid-cadence", field: error.field, message: error.message });
    const message = error instanceof PlacementError ? error.message :
      "Unable to add this series to the calendar. Check your access and try again.";
    throw new ConvexError({ code: "cadence-blocked", message });
  }
}

export const previewCadence = query({
  // A different key creates a fresh subscription when time alone invalidates
  // a preview; Convex queries do not react to the passage of wall-clock time.
  args: { ...cadenceArgs, refreshKey: v.optional(v.string()) },
  handler: (ctx, { campaignId, cadence }) => withCadenceErrors(async () =>
    (await cadencePlan(ctx, campaignId, cadence)).preview),
});

export const placeByCadence = mutation({
  args: { ...cadenceArgs, expectedDates: v.optional(v.array(v.object({
    partId: v.string(), scheduledDate: v.string(), scheduledTime: v.string(), timezone: v.string(),
  }))) },
  handler: (ctx, { campaignId, cadence, expectedDates }) => withCadenceErrors(async () => {
    const { plan, dates, entries, preview, clash } = await cadencePlan(ctx, campaignId, cadence);
    if (expectedDates) {
      const expected = new Map(expectedDates.map(part => [part.partId, part]));
      if (expected.size !== expectedDates.length || expected.size !== preview.parts.length || preview.parts.some(part => {
        const shown = expected.get(part.partId);
        return !shown || shown.scheduledDate !== part.scheduledDate || shown.scheduledTime !== part.scheduledTime || shown.timezone !== part.timezone;
      })) throw new ConvexError({ code: "cadence-blocked", field: "preview",
        message: "The preview dates have changed. Refresh dates and check them before adding the drafts." });
    }
    if (clash) throw new ConvexError(clash);
    if (preview.reason) throw new PlacementError(preview.reason);
    return writePlacement(ctx, plan, dates, entries, cadence);
  }),
});
