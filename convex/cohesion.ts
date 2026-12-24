import { archivedCampaignSeries, ARCHIVED_MESSAGE } from "./seriesArchive";
import { assertPostTransition } from "./postSave";
import { requireCitations } from "./sourceAccess";
import { v } from "convex/values";
import { refuseSequence } from "./shapes";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import {
  audit,
  getOwnedCampaign,
  requireUserId,
} from "./campaignAccess";
import {
  applyRegeneratedOpener,
  computeBotLikelihood,
  computeSeoAeo,
  runCohesionChecks,
  type CohesionCheck,
  type CohesionDraftInput,
} from "@/lib/cohesion";
import { composePlaceholderDraft } from "@/lib/campaignDrafts";
import { extractSourceMarkers } from "@/lib/publishableText";
import { fingerprintPostContent } from "@/lib/domain";
import { isUnsent } from "@/lib/postDispatchState";
import { loadDispatchEvidence } from "./postDispatchEvidence";
import { draftSetFingerprint } from "@/lib/draftSetFingerprint";

/** The same dispatch and approval checks protect both cleanup and opener edits. */
async function prepareDraftForChecks(ctx: MutationCtx, post: Doc<"v2Posts">, now: number) {
  if (post.approvalState !== "unapproved" || post.status === "approved" || post.archivedAt !== undefined) return false;
  const evidence = await loadDispatchEvidence(ctx, post);
  if (!isUnsent(evidence) || evidence.latestIntent?.approvalState === "approved") return false;

  const title = extractSourceMarkers(post.title);
  const content = extractSourceMarkers(post.content);
  if (title.cleanText !== post.title || content.cleanText !== post.content) {
    const citations = [...title.citations, ...content.citations];
    await requireCitations(ctx, post.userId, citations);
    const copy = { title: title.cleanText, content: content.cleanText };
    const patch = {
      ...copy,
      contentFingerprint: fingerprintPostContent({ ...copy, linkedinFirstComment: post.linkedinFirstComment }),
      sourceExcerptIds: [...new Set([...(post.sourceExcerptIds ?? []), ...citations])],
      updatedAt: now,
    };
    await ctx.db.patch(post._id, patch);
    // Use the same clean copy for the checks, any fixes and the set fingerprint.
    Object.assign(post, patch);
  }
  return true;
}

export const runCohesionGate = mutation({
  args: { campaignId: v.id("campaigns") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const campaign = await getOwnedCampaign(ctx, userId, args.campaignId);
    if (await archivedCampaignSeries(ctx, campaign)) throw new Error(ARCHIVED_MESSAGE);
    await refuseSequence(ctx, campaign._id);

    const materialization = (
      await ctx.db
        .query("materializations")
        .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
        .collect()
    ).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!materialization) {
      throw new Error("Generate the draft set before running the cohesion gate.");
    }

    const shape = await ctx.db.get(materialization.shapeId);
    if (!shape) throw new Error("Shape for this draft set is missing.");

    const now = Date.now();
    const editable = new Set<string>();
    const collectState = async () => {
      const slots = (
        await ctx.db
          .query("campaignSlots")
          .withIndex("by_shape", (q) => q.eq("shapeId", shape._id))
          .collect()
      ).sort((a, b) => a.seq - b.seq);
      const posts = await ctx.db
        .query("v2Posts")
        .withIndex("by_user_and_campaign", (q) =>
          q.eq("userId", userId).eq("sourceCampaignId", campaign._id)
        )
        .collect();
      const draftInputs: CohesionDraftInput[] = [];
      for (const post of posts) {
        await requireCitations(ctx, userId, post.sourceExcerptIds);
        const slot = slots.find(
          (candidate) => String(candidate._id) === String(post.sourceSlotId)
        );
        if (!slot) continue;
        if (await prepareDraftForChecks(ctx, post, now)) editable.add(post._id);
        draftInputs.push({
          postId: String(post._id),
          slotId: String(slot._id),
          seq: slot.seq,
          role: slot.role,
          title: post.title,
          content: post.content,
          excerptCitations: post.sourceExcerptIds,
        });
      }
      return { slots, posts, draftInputs };
    };

    const { slots, posts, draftInputs } = await collectState();

    const report = runCohesionChecks(draftInputs);
    const autoFixLog: { checkId: string; note: string; fixedAt: number }[] = [];

    for (const fix of report.autoFixes) {
      if (fix.action.type === "add-cta-slot") {
        const nextSeq = slots.length + 1;
        // D-7/D-11: the auto-created CTA slot links a working-set idea so the
        // shape stays complete for materialization.
        const memberJoin = (
          await ctx.db
            .query("campaignIdeas")
            .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
            .collect()
        )
          .filter((join) => join.state === "member")
          .sort((a, b) => a.addedAt - b.addedAt)[0];
        const ctaIdea = memberJoin ? await ctx.db.get(memberJoin.ideaId) : null;
        await requireCitations(ctx, userId, ctaIdea?.excerptCitations);
        const slotId = await ctx.db.insert("campaignSlots", {
          shapeId: shape._id,
          seq: nextSeq,
          channel: "linkedin",
          mediaType: "post",
          role: "cta",
          title: "The ask — follow the build",
          ideaId: ctaIdea ? ctaIdea._id : undefined,
        });
        const idea = draftInputs[0];
        // Keep the writing prompt, with source links only in sourceExcerptIds.
        const draft = composePlaceholderDraft({
          seq: nextSeq,
          role: "cta",
          channel: "linkedin",
          mediaType: "post",
          title: "The ask — follow the build",
          angle: "name the single action this campaign drives",
          ideaText: ctaIdea?.text ?? idea?.content,
        });
        const postId = await ctx.db.insert("v2Posts", {
          userId,
          brandId: campaign.brandId,
          channelId: "linkedin",
          platformId: "linkedin",
          title: draft.title,
          content: draft.content,
          status: "draft",
          approvalState: "unapproved",
          timezone: "America/Los_Angeles",
          sourceCampaignId: campaign._id,
          sourceSlotId: slotId,
          sourceExcerptIds: ctaIdea?.excerptCitations ?? idea?.excerptCitations,
          contentFingerprint: fingerprintPostContent(draft),
          createdAt: now,
          updatedAt: now,
        });
        slots.push({
          _id: slotId,
          _creationTime: now,
          shapeId: shape._id,
          seq: nextSeq,
          channel: "linkedin",
          mediaType: "post",
          role: "cta",
          title: draft.title,
          angle: undefined,
          ideaId: ctaIdea ? ctaIdea._id : undefined,
        });
        draftInputs.push({
          postId: String(postId),
          slotId: String(slotId),
          seq: nextSeq,
          role: "cta",
          title: draft.title,
          content: draft.content,
          excerptCitations: ctaIdea?.excerptCitations ?? idea?.excerptCitations,
        });
        autoFixLog.push({ checkId: fix.checkId, note: fix.note, fixedAt: now });
      } else if (fix.action.type === "regenerate-opener") {
        const openerPostId = fix.action.postId;
        const post = posts.find(
          (candidate) => String(candidate._id) === openerPostId
        );
        if (
          post &&
          (!editable.has(post._id) || post.status !== "draft")
        ) {
          // The post already advanced past the working set (human-approved or
          // materialized/scheduled): an auto-fix must never silently rewrite
          // it back to draft. Leave it untouched; the verification pass below
          // still blocks if the violation persists.
          autoFixLog.push({
            checkId: fix.checkId,
            note: `${fix.note} (skipped — post is ${post.status}/${post.approvalState})`,
            fixedAt: now,
          });
        } else if (post) {
          await assertPostTransition(ctx, post);
          const updated = applyRegeneratedOpener(post.content, fix.action.opener);
          await ctx.db.patch(post._id, {
            content: updated,
            approvalState: "unapproved",
            status: "draft",
            contentFingerprint: fingerprintPostContent({ ...post, content: updated }),
            updatedAt: now,
          });
          post.content = updated;
          const input = draftInputs.find((entry) => entry.postId === openerPostId);
          if (input) input.content = updated;
          autoFixLog.push({ checkId: fix.checkId, note: fix.note, fixedAt: now });
        }
      }
    }

    // Verification pass (D-13): fixes are asserted, not trusted. Re-run the
    // checks against the post-fix state — a mechanical fix can reintroduce a
    // violation (e.g. the regenerated-opener pool repeating) and then the run
    // blocks instead of reporting a false pass.
    const verification = runCohesionChecks(draftInputs);
    const checks: CohesionCheck[] = verification.checks;
    const blockingFailures = checks.filter(
      (check) => !check.passed && check.blocking
    );
    const passed = blockingFailures.length === 0;

    const previousRuns = await ctx.db
      .query("cohesionRuns")
      .withIndex("by_materialization", (q) =>
        q.eq("materializationId", materialization._id)
      )
      .collect();
    const runNumber = previousRuns.length + 1;

    const runId = await ctx.db.insert("cohesionRuns", {
      materializationId: materialization._id,
      checks,
      autoFixLog,
      passed,
      draftSetFingerprint: draftSetFingerprint(
        draftInputs.map(({ postId, seq, title, content }) => ({
          postId,
          seq,
          title,
          content,
        }))
      ),
      createdAt: now,
    });

    await audit(ctx, {
      userId,
      brandId: campaign.brandId,
      action: "campaign.cohesion_gate",
      summary: `Cohesion gate run #${runNumber}: ${passed ? "passing" : "blocking"} — ${autoFixLog.length} auto-fix(es) applied.`,
      metadata: {
        campaignId: String(campaign._id),
        runId: String(runId),
        passed,
        autoFixCount: autoFixLog.length,
      },
    });

    return {
      runId: String(runId),
      runNumber,
      passed,
      checks,
      autoFixLog,
      blockingFailures,
    };
  },
});

export const getReviewPasses = query({
  args: { campaignId: v.id("campaigns") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const campaign = await getOwnedCampaign(ctx, userId, args.campaignId);

    const materialization = (
      await ctx.db
        .query("materializations")
        .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
        .collect()
    ).sort((a, b) => b.createdAt - a.createdAt)[0];

    if (!materialization) {
      return { campaign, materialization: null, latestRun: null, seoAeo: [], botLikelihood: [] };
    }

    const shape = await ctx.db.get(materialization.shapeId);
    const slots = shape
      ? (
          await ctx.db
            .query("campaignSlots")
            .withIndex("by_shape", (q) => q.eq("shapeId", shape._id))
            .collect()
        ).sort((a, b) => a.seq - b.seq)
      : [];

    const posts = await ctx.db
      .query("v2Posts")
      .withIndex("by_user_and_campaign", (q) =>
        q.eq("userId", userId).eq("sourceCampaignId", campaign._id)
      )
      .collect();

    const draftInputs: CohesionDraftInput[] = [];
    for (const post of posts) {
      await requireCitations(ctx, userId, post.sourceExcerptIds);
      const slot = slots.find(
        (candidate) => String(candidate._id) === String(post.sourceSlotId)
      );
      if (!slot) continue;
      draftInputs.push({
        postId: String(post._id),
        slotId: String(slot._id),
        seq: slot.seq,
        role: slot.role,
        title: post.title,
        firstComment: post.linkedinFirstComment,
        content: post.content,
        excerptCitations: post.sourceExcerptIds,
      });
    }
    draftInputs.sort((a, b) => a.seq - b.seq);

    const latestRun = (
      await ctx.db
        .query("cohesionRuns")
        .withIndex("by_materialization", (q) =>
          q.eq("materializationId", materialization._id)
        )
        .collect()
    ).sort((a, b) => b.createdAt - a.createdAt)[0];

    return {
      campaign,
      materialization,
      latestRun: latestRun ?? null,
      seoAeo: computeSeoAeo(draftInputs),
      botLikelihood: computeBotLikelihood(draftInputs, campaign.brandId),
      draftCount: draftInputs.length,
    };
  },
});
