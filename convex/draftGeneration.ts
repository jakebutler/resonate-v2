import { archivedCampaignSeries, ARCHIVED_MESSAGE } from "./seriesArchive";
import { requireCitations } from "./sourceAccess";
// Live campaign draft generation (real LLM drafting over the citation
// plumbing). The mock-gated placeholder path stays in convex/draftSet.ts,
// still behind its server-issued acknowledgment token; this action activates
// exactly where the live tier already activates — a verified gateway
// credential (Cortex with the OpenAI-compatible fallback, per the answer
// engine) and a user-triggered call.
//
// L8: generation only. Every draft lands unapproved; nothing here approves,
// schedules, or publishes.

import { v } from "convex/values";
import { refuseSequence } from "./shapes";
import { action, internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { internal, api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  audit,
  getOwnedCampaign,
  requireUserId,
} from "./campaignAccess";
import { extractSourceMarkers } from "@/lib/publishableText";
import { assertGroundingAllowed } from "@/lib/campaignGrounding";
import { eligiblePassages } from "./sourceEligibility";
import {
  budgetRefusalMessage,
  campaignDraftingCredential,
  campaignDraftingRunLimits,
  composeSlotDraft,
  planDraftGenerationRun,
  type DraftingSlotInput,
} from "@/lib/campaignDrafting";

// A completed set can include an automatically added part without an idea.
// Refuse a repeat before preparing model input, and again inside the write.
async function requireUndraftedShape(ctx: QueryCtx, shapeId: Id<"campaignShapes">) {
  const existing = await ctx.db.query("materializations")
    .withIndex("by_shape", (q) => q.eq("shapeId", shapeId))
    .first();
  if (existing) throw new Error("Drafts for this outline are already generated.");
}

/** Slots + grounding excerpts for one live generation run. */
export const loadLiveDraftContext = internalQuery({
  args: {
    campaignId: v.id("campaigns"),
    userId: v.string(),
    slotId: v.optional(v.id("campaignSlots")),
  },
  returns: v.object({
    brandId: v.string(),
    shapeId: v.id("campaignShapes"),
    slots: v.array(
      v.object({
        slotId: v.id("campaignSlots"),
        seq: v.number(),
        role: v.string(),
        channel: v.union(
          v.literal("linkedin"),
          v.literal("x"),
          v.literal("youtube"),
          v.literal("instagram"),
          v.literal("tiktok"),
          v.literal("reddit"),
          v.literal("corvo-blog")
        ),
        mediaType: v.string(),
        title: v.optional(v.string()),
        angle: v.optional(v.string()),
        ideaText: v.optional(v.string()),
        excerptCitations: v.optional(v.array(v.string())),
        excerpts: v.array(
          v.object({
            citation: v.string(),
            text: v.string(),
            provenance: v.string(),
          })
        ),
      })
    ),
  }),
  handler: async (ctx, args) => {
    const campaign = await getOwnedCampaign(ctx, args.userId, args.campaignId);
    if (await archivedCampaignSeries(ctx, campaign)) throw new Error(ARCHIVED_MESSAGE);
    await refuseSequence(ctx, campaign._id);

    const shape = await ctx.db
      .query("campaignShapes")
      .withIndex("by_campaign_and_status", (q) =>
        q.eq("campaignId", campaign._id).eq("status", "accepted")
      )
      .first();
    if (!shape) {
      throw new Error("Accept a complete shape before generating the draft set.");
    }

    await requireUndraftedShape(ctx, shape._id);
    const slots = (
      await ctx.db
        .query("campaignSlots")
        .withIndex("by_shape", (q) => q.eq("shapeId", shape._id))
        .collect()
    ).sort((a, b) => a.seq - b.seq);

    const slotInputs = [] as (DraftingSlotInput & {
      slotId: Id<"campaignSlots">;
      channel: "linkedin" | "x" | "youtube" | "instagram" | "tiktok" | "reddit" | "corvo-blog";
    })[];
    for (const slot of slots) {
      if (args.slotId && slot._id !== args.slotId) continue;
      if (slot.channel === "linkedin-article") throw new Error("Draft LinkedIn articles in series setup.");
      const idea = slot.ideaId ? await ctx.db.get(slot.ideaId) : undefined;
      const citations = [...new Set([
        ...(idea?.excerptCitations ?? []), ...(slot.excerptCitations ?? []),
      ])];
      await requireCitations(ctx, args.userId, citations);
      const passages = await eligiblePassages(ctx, campaign.corpusIds, citations);
      const excerpts = passages
        .filter((passage) => passage.brandId === campaign.brandId)
        .map(({ citation, text, provenance }) => ({ citation, text, provenance }));
      // Derived text belongs to the entire grounding set, even if a single
      // cited passage is missing, reclassified, or no longer attached.
      const keepDerived = excerpts.length === citations.length;
      const ideaText = keepDerived ? idea?.text : undefined;
      if (!ideaText?.trim() && !excerpts.length) {
        throw new Error(`Part ${slot.seq} needs an idea or a usable passage before drafting.`);
      }

      slotInputs.push({
        seq: slot.seq,
        slotId: slot._id,
        role: slot.role,
        channel: slot.channel,
        mediaType: slot.mediaType,
        title: keepDerived ? slot.title : undefined,
        angle: keepDerived ? slot.angle : undefined,
        ideaText,
        excerptCitations: excerpts.map(({ citation }) => citation),
        excerpts,
      });
    }

    return {
      brandId: campaign.brandId,
      shapeId: shape._id,
      slots: slotInputs,
    };
  },
});

/**
 * Materialize the composed live draft set. Re-verifies ownership and the
 * one-set-per-shape rule inside the transactional write, so a concurrent
 * generation can never double-materialize.
 */
export const recordLiveDraftSet = internalMutation({
  args: {
    campaignId: v.id("campaigns"),
    userId: v.string(),
    model: v.string(),
    estimatedCostCents: v.number(),
    drafts: v.array(
      v.object({
        seq: v.number(),
        slotId: v.id("campaignSlots"),
        // Mirrors the private v2ChannelId union in schema.ts (convex schema
        // files export only their default; this is the same literal set).
        slotChannel: v.union(
          v.literal("linkedin"),
          v.literal("x"),
          v.literal("youtube"),
          v.literal("instagram"),
          v.literal("tiktok"),
          v.literal("reddit"),
          v.literal("corvo-blog")
        ),
        title: v.string(),
        content: v.string(),
        excerptCitations: v.optional(v.array(v.string())),
      })
    ),
  },
  returns: v.object({
    materializationId: v.id("materializations"),
    draftCount: v.number(),
    brandId: v.string(),
  }),
  handler: async (ctx, args) => {
    const campaign = await getOwnedCampaign(ctx, args.userId, args.campaignId);
    if (await archivedCampaignSeries(ctx, campaign)) throw new Error(ARCHIVED_MESSAGE);
    await refuseSequence(ctx, campaign._id);

    const shape = await ctx.db
      .query("campaignShapes")
      .withIndex("by_campaign_and_status", (q) =>
        q.eq("campaignId", campaign._id).eq("status", "accepted")
      )
      .first();
    if (!shape) {
      throw new Error("Accept a complete shape before generating the draft set.");
    }

    await requireUndraftedShape(ctx, shape._id);

    const now = Date.now();
    // mode "live": no mockAcknowledged token exists or applies here — the
    // grounding gate verified the provider credential instead (D-21).
    const materializationId = await ctx.db.insert("materializations", {
      campaignId: campaign._id,
      shapeId: shape._id,
      mode: "live",
      createdAt: now,
    });

    for (const draft of args.drafts) {
      // Keep the validated citations from the entire raw answer, even if a
      // reference appeared only in another output field.
      const title = extractSourceMarkers(draft.title).cleanText;
      const content = extractSourceMarkers(draft.content).cleanText;
      // L8: every draft lands unapproved; approval stays human-gated.
      await ctx.db.insert("v2Posts", {
        userId: args.userId,
        brandId: campaign.brandId,
        channelId: draft.slotChannel,
        platformId: draft.slotChannel,
        title,
        content,
        status: "draft",
        approvalState: "unapproved",
        timezone: "America/Los_Angeles",
        sourceCampaignId: campaign._id,
        sourceSlotId: draft.slotId,
        sourceExcerptIds: draft.excerptCitations,
        contentFingerprint: `${title.trim()}\n${content.trim()}`,
        createdAt: now,
        updatedAt: now,
      });
    }

    await audit(ctx, {
      userId: args.userId,
      brandId: campaign.brandId,
      action: "campaign.generate_draft_set_live",
      summary: `Generated a ${args.drafts.length}-draft AI set for "${campaign.title}" through the Cortex gateway (${args.model}) — every draft unapproved; the cohesion gate runs next.`,
      metadata: {
        campaignId: String(campaign._id),
        materializationId: String(materializationId),
        draftCount: args.drafts.length,
        mode: "live",
        model: args.model,
        estimatedCostCents: args.estimatedCostCents,
      },
    });

    return {
      materializationId,
      draftCount: args.drafts.length,
      brandId: campaign.brandId,
    };
  },
});

/**
 * User-triggered live generation: composes every slot of the accepted shape
 * through the gateway, then materializes the whole set in one write. Drafts
 * are composed before anything persists — a failed slot refuses the entire
 * run, so a campaign never receives a partial draft set.
 */
// The explicit outcome type breaks the self-referential inference cycle that
// internal.draftGeneration.* calls would otherwise create (answer-engine
// precedent).
type LiveDraftSetOutcome = {
  materializationId: Id<"materializations">;
  draftCount: number;
  cohesionPassed: boolean;
  cohesionRunNumber: number;
};

export const generateLiveDraftSet = action({
  args: { campaignId: v.id("campaigns") },
  returns: v.object({
    materializationId: v.id("materializations"),
    draftCount: v.number(),
    cohesionPassed: v.boolean(),
    cohesionRunNumber: v.number(),
  }),
  handler: async (ctx, args): Promise<LiveDraftSetOutcome> => {
    const userId = await requireUserId(ctx);

    const { slots, brandId } = await ctx.runQuery(
      internal.draftGeneration.loadLiveDraftContext,
      { campaignId: args.campaignId, userId }
    );

    // Grounding gate (D-21), live branch: fail closed without a verified
    // provider, exactly as the mock branch fails closed without an
    // acknowledgment token.
    const liveConfigured = campaignDraftingCredential(process.env) !== null;
    assertGroundingAllowed({
      mode: "live",
      mockAcknowledged: false,
      liveConfigured,
    });

    // Budget admission before any dispatch: refuse with a clear message when
    // the estimate exceeds the ceiling — nothing has been written or spent.
    const plan = planDraftGenerationRun({
      draftCount: slots.length,
      limits: campaignDraftingRunLimits(process.env),
    });
    if (!plan.ok) {
      throw new Error(budgetRefusalMessage(plan));
    }

    const composed: {
      seq: number;
      slotId: Id<"campaignSlots">;
      slotChannel: "linkedin" | "x" | "youtube" | "instagram" | "tiktok" | "reddit" | "corvo-blog";
      title: string;
      content: string;
      excerptCitations?: string[];
    }[] = [];
    for (const [index, original] of slots.entries()) {
      // Review state can change while the preceding request is in flight.
      const slot = index === 0 ? original : (await ctx.runQuery(
        internal.draftGeneration.loadLiveDraftContext,
        { campaignId: args.campaignId, userId, slotId: original.slotId }
      )).slots[0];
      if (!slot) throw new Error("The outline changed. Please start drafting again.");
      const draft = await composeSlotDraft({ env: process.env }, { ...slot, brandId });
      if (!draft.ok) {
        throw new Error(
          `Could not draft part #${slot.seq}. ${draft.reason} No drafts were saved.`
        );
      }
      composed.push({
        seq: slot.seq,
        slotId: slot.slotId,
        slotChannel: slot.channel,
        title: draft.title,
        content: draft.content,
        excerptCitations: draft.citations,
      });
    }

    const result = await ctx.runMutation(
      internal.draftGeneration.recordLiveDraftSet,
      {
        campaignId: args.campaignId,
        userId,
        model: campaignDraftingCredential(process.env)?.model ?? "",
        estimatedCostCents: plan.estimatedCostCents,
        drafts: composed,
      }
    );

    // The existing cohesion gate fires on the new set, same as the mock path;
    // identity propagates through runMutation and the gate re-verifies ownership.
    const cohesion = (await ctx.runMutation(api.cohesion.runCohesionGate, {
      campaignId: args.campaignId,
    })) as { runNumber: number; passed: boolean };

    return {
      materializationId: result.materializationId,
      draftCount: result.draftCount,
      cohesionPassed: cohesion.passed,
      cohesionRunNumber: cohesion.runNumber,
    };
  },
});
