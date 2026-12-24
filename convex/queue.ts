import { archiveVisibility, archivedCampaignSeries, blockedMessage, ARCHIVED_MESSAGE } from "./seriesArchive";
import { normalizeScheduledDate } from "../lib/calendarDates";
import { UNPLACED_MESSAGE } from "./intentPlacement";
import { requireSourceAccess } from "./sourceAccess";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import {
  audit,
  getOwnedCampaign,
  requireUserId,
} from "./campaignAccess";
import { findUnpublishable } from "@/lib/publishableText";
import { parseCorpusCitation } from "@/lib/campaignGrounding";
import { ensureCampaignSeries } from "./campaignSeries";
import {
  countIncompleteSlots,
  isShapeComplete,
} from "@/lib/campaignShapes";
import { draftSetFingerprint } from "@/lib/draftSetFingerprint";
import { formatYmdFromOffset } from "@/lib/formatYmd";
import { loadDispatchEvidence } from "./postDispatchEvidence";
import { dispatchClass } from "@/lib/postDispatchState";
import { decideCalendarTransition } from "@/lib/calendarTransition";
import { fingerprintPostContent } from "@/lib/domain";

const SCHEDULE_TIMES = ["09:00", "13:30", "16:00"];

/**
 * D-17: distinct citations in the batch whose target excerpt is still marked
 * "unreviewed". Used at materialize time for the audit record and by
 * getCampaignQueue for the persistent warning banner (so the warning survives
 * reloads and clears itself once sensitivities are fixed).
 */
async function countUnreviewedCitations(
  ctx: Parameters<typeof getOwnedCampaign>[0],
  drafts: Awaited<ReturnType<typeof loadCampaignDrafts>>["drafts"]
): Promise<number> {
  const unreviewedCitations = new Set<string>();
  for (const draft of drafts) {
    for (const citation of draft.post.sourceExcerptIds ?? []) {
      const parsed = parseCorpusCitation(citation);
      if (!parsed) continue;
      const corpusId = ctx.db.normalizeId("corpora", parsed.corpusId);
      if (!corpusId) continue;
      const source = await ctx.db.get(corpusId);
      if (!source) continue;
      await requireSourceAccess(ctx, draft.post.userId, source);
      const excerpt = await ctx.db
        .query("corpusExcerpts")
        .withIndex("by_corpus_and_seq", (q) =>
          q.eq("corpusId", corpusId).eq("seq", parsed.seq)
        )
        .first();
      if (excerpt && excerpt.sensitivity === "unreviewed") {
        unreviewedCitations.add(citation);
      }
    }
  }
  return unreviewedCitations.size;
}

async function loadCampaignDrafts(
  ctx: Parameters<typeof getOwnedCampaign>[0],
  campaignId: string,
  userId: string
) {
  const shape = (
    await ctx.db
      .query("campaignShapes")
      .withIndex("by_campaign_and_status", (q) =>
        q.eq("campaignId", campaignId as never).eq("status", "accepted")
      )
      .first()
  ) as Doc<"campaignShapes"> | null;
  if (!shape) return { shape: null, slots: [], drafts: [] };

  const slots = (
    await ctx.db
      .query("campaignSlots")
      .withIndex("by_shape", (q) => q.eq("shapeId", shape._id))
      .collect()
  ).sort((a, b) => a.seq - b.seq);

  const posts = await ctx.db
    .query("v2Posts")
    .withIndex("by_user_and_campaign", (q) =>
      q.eq("userId", userId).eq("sourceCampaignId", campaignId as never)
    )
    .collect();

  const drafts: { post: Doc<"v2Posts">; seq: number; role: string; mediaType: string }[] = [];
  for (const post of posts) {
    const slot = slots.find(
      (candidate) => String(candidate._id) === String(post.sourceSlotId)
    );
    if (!slot) continue;
    drafts.push({ post, seq: slot.seq, role: slot.role, mediaType: slot.mediaType });
  }
  drafts.sort((a, b) => a.seq - b.seq);
  return { shape, slots, drafts };
}

async function calendarPlan(
  ctx: Parameters<typeof loadDispatchEvidence>[0],
  post: Doc<"v2Posts">
) {
  const evidence = await loadDispatchEvidence(ctx, post);
  const intent = evidence.latestIntent;
  const contentFingerprint = fingerprintPostContent(post);
  const decision = decideCalendarTransition(post, intent, dispatchClass(evidence), contentFingerprint);
  return { post, intent, contentFingerprint, decision };
}

const refusalMessages = {
  unplaced: `${UNPLACED_MESSAGE} Open the Series screen to choose dates.`,
  unknown: "We can’t tell whether this post was sent.",
  inconsistent: "The sending records disagree about this post’s status.",
  "dates-disagree": "The post and calendar dates, times or time zones don’t match.",
};

export const materializeDraftSet = mutation({
  args: { campaignId: v.id("campaigns") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const campaign = await getOwnedCampaign(ctx, userId, args.campaignId);
    if (await archivedCampaignSeries(ctx, campaign)) throw new Error(ARCHIVED_MESSAGE);

    const plan = await ctx.db.query("campaignShapes")
      .withIndex("by_campaign", q => q.eq("campaignId", campaign._id))
      .filter(q => q.eq(q.field("preset"), "sequence")).first();
    if (plan) throw new Error(UNPLACED_MESSAGE);

    const materialization = (
      await ctx.db
        .query("materializations")
        .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
        .collect()
    ).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!materialization) {
      throw new Error("Generate the draft set before materializing.");
    }

    // The cohesion gate blocks materialization (D-13): the latest run must pass.
    const latestRun = (
      await ctx.db
        .query("cohesionRuns")
        .withIndex("by_materialization", (q) =>
          q.eq("materializationId", materialization._id)
        )
        .collect()
    ).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!latestRun || !latestRun.passed) {
      throw new Error(
        "Cohesion gate is blocking — run the gate and resolve the failures to materialize."
      );
    }

    const { shape, slots, drafts } = await loadCampaignDrafts(
      ctx,
      campaign._id,
      userId
    );
    const { blocked } = await archiveVisibility(ctx, userId, drafts.map(d => d.post));
    const archived = blockedMessage(blocked, drafts.map(d => d.post._id));
    if (archived) throw new Error(archived);
    if (drafts.length === 0) {
      throw new Error("No drafts found for this campaign.");
    }

    // Gate freshness: the passing run must describe the drafts as they are
    // right now. Any post-gate edit (content change, added or removed draft)
    // stales the run and forces a re-run — the gate result never outlives the
    // content it checked.
    const currentFingerprint = draftSetFingerprint(
      drafts.map((draft) => ({
        postId: String(draft.post._id),
        seq: draft.seq,
        title: draft.post.title,
        content: draft.post.content,
      }))
    );
    if (
      !latestRun.draftSetFingerprint ||
      latestRun.draftSetFingerprint !== currentFingerprint
    ) {
      throw new Error(
        "The drafts changed after the last cohesion gate run — run the gate again to materialize."
      );
    }

    // D-11: slot completeness is re-checked at materialization, not only at
    // accept — a slot can lose its linked idea after the shape was accepted.
    if (shape) {
      const incomplete = countIncompleteSlots(slots);
      if (incomplete > 0 || !isShapeComplete(slots)) {
        throw new Error(
          `${incomplete} slot(s) incomplete — every slot needs a linked idea before the batch can be scheduled.`
        );
      }
    }

    const plans = await Promise.all(drafts.map(({ post }) => calendarPlan(ctx, post)));
    const refusals = plans.flatMap(({ post, decision }) =>
      decision.action === "refuse"
        ? [`${findUnpublishable(post.title).length ? "Post" : post.title} (${post._id}) — ${refusalMessages[decision.reason]}`]
        : []
    );
    for (const { post, decision } of plans) {
      if (decision.action !== "schedule" && decision.action !== "refresh") continue;
      const fields = [post.title, post.content, post.linkedinFirstComment];
      const field = fields.findIndex(text => text && findUnpublishable(text).some(finding => finding.kind === "source-marker"));
      if (field >= 0) {
        refusals.push("Post " + post._id + " still has a source marker in its " +
          ["title", "text", "first comment"][field] + ". Remove it by hand and run the checks again.");
      }
    }
    const totals = {
      draftCount: drafts.length,
      unreviewedExcerptCount: await countUnreviewedCitations(ctx, drafts),
    };
    if (refusals.length) {
      return {
        materialized: false,
        seriesId: campaign.seriesId ?? null,
        reason: refusals.join("\n"),
        ...totals,
        scheduledCount: 0,
        refreshedCount: 0,
        skippedCount: drafts.length,
      };
    }

    // All refusals precede the first write. Bridge failures must roll back.
    const seriesId = await ensureCampaignSeries(ctx, userId, campaign, drafts);
    const idsFor = (action: "schedule" | "refresh" | "keep") =>
      plans.filter(plan => plan.decision.action === action).map(plan => plan.post._id);
    const scheduledPostIds = idsFor("schedule");
    const refreshedPostIds = idsFor("refresh");
    const skippedPostIds = idsFor("keep");
    const counts = {
      ...totals,
      scheduledCount: scheduledPostIds.length,
      refreshedCount: refreshedPostIds.length,
      skippedCount: skippedPostIds.length,
    };
    if (counts.skippedCount === drafts.length) {
      return { materialized: false, reason: "already materialized", seriesId, ...counts };
    }

    const now = Date.now();
    const timezone = "America/Los_Angeles";
    // Compare civil days, then advance in UTC to avoid DST shifts.
    const today = formatYmdFromOffset(0, now, timezone);
    const lastDay = plans.reduce((latest, { intent }) => {
      const day = normalizeScheduledDate(intent?.scheduledDate);
      return day && day > latest ? day : latest;
    }, today);
    const base = Date.parse(lastDay + "T00:00:00Z");
    let index = 0;
    for (const { post, intent, contentFingerprint, decision } of plans) {
      if (decision.action === "keep") continue;
      if (decision.action === "refresh" && intent) {
        await ctx.db.patch(intent._id, { contentFingerprint, updatedAt: now });
        await ctx.db.patch(post._id, {
          status: "scheduled",
          scheduledDate: intent.scheduledDate,
          scheduledTime: intent.scheduledTime,
          timezone: intent.timezone,
          updatedAt: now,
        });
        continue;
      }
      if (decision.action !== "schedule") throw new Error("Invalid calendar decision");
      const schedule = {
        scheduledDate: formatYmdFromOffset(1 + Math.floor(index / SCHEDULE_TIMES.length), base, "UTC"),
        scheduledTime: SCHEDULE_TIMES[index % SCHEDULE_TIMES.length]!,
        timezone,
        updatedAt: now,
      };
      index++;
      if (intent) {
        await ctx.db.patch(intent._id, { ...schedule, contentFingerprint });
      } else {
        const intentId = await ctx.db.insert("v2PublishingIntents", {
          postId: post._id,
          userId,
          brandId: campaign.brandId,
          channelId: post.channelId,
          platformId: post.platformId,
          ...schedule,
          approvalState: "unapproved",
          contentFingerprint,
          createdAt: now,
        });
        await ctx.db.insert("v2ProviderStates", {
          postId: post._id,
          intentId,
          status: "not-submitted",
          createdAt: now,
          updatedAt: now,
        });
      }
      await ctx.db.patch(post._id, { ...schedule, status: "scheduled" });
    }

    await audit(ctx, {
      userId,
      brandId: campaign.brandId,
      action: "campaign.materialize",
      summary: `${counts.scheduledCount} scheduled-but-unapproved, ${counts.refreshedCount} refreshed and ${counts.skippedCount} unchanged for "${campaign.title}".${counts.unreviewedExcerptCount > 0 ? ` Warning: ${counts.unreviewedExcerptCount} cited passage(s) are still marked unreviewed.` : ""}`,
      metadata: {
        campaignId: String(campaign._id),
        materializationId: String(materialization._id),
        ...counts,
        scheduledPostIds,
        refreshedPostIds,
        skippedPostIds,
      },
    });

    return {
      materialized: true,
      reason: undefined,
      ...counts,
      seriesId,
    };
  },
});

export const getCampaignQueue = query({
  args: { campaignId: v.id("campaigns") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const campaign = await getOwnedCampaign(ctx, userId, args.campaignId);

    const loaded = await loadCampaignDrafts(ctx, campaign._id, userId);
    const { hidden } = await archiveVisibility(ctx, userId, loaded.drafts.map(d => d.post));
    const drafts = loaded.drafts.filter(d => !hidden.has(d.post._id));

    const queue = [];
    let unplacedCount = 0;
    for (const draft of drafts) {
      const { intent, decision } = await calendarPlan(ctx, draft.post);
      if (decision.action === "schedule") unplacedCount++;
      queue.push({
        postId: String(draft.post._id),
        seq: draft.seq,
        role: draft.role,
        mediaType: draft.mediaType,
        channel: draft.post.channelId,
        title: draft.post.title,
        content: draft.post.content,
        approvalState: draft.post.approvalState,
        status: draft.post.status,
        scheduledDate: intent?.scheduledDate ?? draft.post.scheduledDate ?? null,
        scheduledTime: intent?.scheduledTime ?? draft.post.scheduledTime ?? null,
      });
    }

    const approvedCount = queue.filter((entry) => entry.approvalState === "approved").length;
    const nextUnapproved = queue.find((entry) => entry.approvalState !== "approved");
    const unreviewedCitationCount = await countUnreviewedCitations(ctx, drafts);

    return {
      campaign,
      seriesId: campaign.seriesId ?? null,
      queue,
      approvedCount,
      totalCount: queue.length,
      unplacedCount,
      nextSeq: nextUnapproved?.seq ?? null,
      allApproved: queue.length > 0 && approvedCount === queue.length,
      materialized: queue.some((entry) => entry.status === "scheduled"),
      unreviewedCitationCount,
    };
  },
});
