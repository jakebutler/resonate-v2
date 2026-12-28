import { ARCHIVED_MESSAGE } from "./seriesArchive";
import { refuseUnplaced, UNPLACED_MESSAGE } from "./intentPlacement";
import { postedByHand } from "./markedByHand";
import { requireCitations, requireSourceAccess } from "./sourceAccess";
import { ConvexError, v } from "convex/values";
import {
  query,
  mutation,
  type QueryCtx,
  type MutationCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { audit, requireUserId } from "./campaignAccess";
import { ownedSeries, seriesPost } from "./series";
import { latestIntent, applyEditorialApproval, assertPostPublishable, currentVisualApprovalSignature } from "./publishing";
import { approvalArticleSignature } from "../lib/publicationReview";
import { routeRefusal } from "../lib/publishRoute";
import { brandTarget, readPublishRoute } from "./bufferDestinations";
import { destinationHold } from "../lib/bufferContracts";
import {
  blogEditorialFingerprint,
  missingBlogEditorialFields,
} from "../lib/blogContract";
import {
  linkedInPayload,
  socialReleaseVersion,
  postScheduleVersion,
} from "../lib/socialPayload";
import { scheduleToUtcIso } from "../lib/schedules";
import { parseCorpusCitation } from "../lib/campaignGrounding";
import {
  companionSubmissionHold,
  latestPublication,
} from "./articleDependencies";
import { queueCapacity } from "./queuePlanning";
type Ctx = QueryCtx | MutationCtx;

/**
 * Signatures binding a packet row to the exact article and visual snapshots the
 * composer reviewed, mirroring the single-post approval model (getApprovalReview
 * → setApproval). Stored at prepare time so approve can prove nothing changed
 * between review and batch approval; assertReviewedApproval fails closed when a
 * required signature is missing.
 */
async function reviewSignatures(ctx: Ctx, post: Doc<"v2Posts">) {
  const signatures: { articleSignature?: string; visualSignature?: string } = {
    articleSignature: approvalArticleSignature(post),
  };
  if (post.channelId === "corvo-blog") {
    try {
      signatures.visualSignature = await currentVisualApprovalSignature(ctx, post);
    } catch {
      // Incomplete visual snapshot: approve must fail closed on the missing signature.
    }
  }
  return signatures;
}

export function editorialVersion(post: Doc<"v2Posts">) {
  return post.channelId === "corvo-blog"
    ? blogEditorialFingerprint(post)
    : socialReleaseVersion(post);
}
async function selected(ctx: Ctx, userId: string, seriesId: Id<"postSeries">) {
  return ctx.db
    .query("seriesReviewSelections")
    .withIndex("by_user_and_series", (q) =>
      q.eq("userId", userId).eq("seriesId", seriesId),
    )
    .first();
}
async function membership(
  ctx: Ctx,
  userId: string,
  series: Doc<"postSeries">,
  id: Id<"v2Posts">,
  requirePlacement = false,
) {
  const post = await seriesPost(ctx, userId, series.brandId, id);
  if (requirePlacement) refuseUnplaced(await latestIntent(ctx, id));
  if (
    !(await ctx.db
      .query("seriesPostLinks")
      .withIndex("by_series_and_post", (q) =>
        q.eq("seriesId", series._id).eq("postId", id),
      )
      .first())
  )
    throw new Error("Post is no longer a selected series member");
  return post;
}
export async function sourceWarnings(ctx: Ctx, post: Doc<"v2Posts">) {
  const warnings: string[] = [];
  const citations = post.sourceExcerptIds ?? [];
  if (citations.length)
    warnings.push(
      "Review the cited excerpts against the complete final copy; citation IDs do not prove every claim.",
    );
  if (post.sourceResearchBriefId) {
    const id = ctx.db.normalizeId(
      "v2ResearchBriefs",
      post.sourceResearchBriefId,
    );
    const brief = id ? await ctx.db.get(id) : null;
    if (
      !brief ||
      brief.userId !== post.userId ||
      brief.brandId !== post.brandId
    )
      warnings.push(
        "Research brief is unavailable in this authorized workspace; review the original evidence.",
      );
    else {
      if (brief.warning) warnings.push(brief.warning);
      const sources = await ctx.db
        .query("v2ResearchSources")
        .withIndex("by_brief", (q) => q.eq("researchBriefId", brief._id))
        .take(101);
      if (sources.length > 100)
        warnings.push(
          "Source review exceeds this bounded packet; inspect the research workspace.",
        );
      if (sources.some((s) => s.status !== "accepted"))
        warnings.push("Research sources include items not accepted for use.");
    }
  }
  const markerConfirmation = post.content.includes("[EVIDENCE:") ||
    post.content.includes("[SOURCE:");
  if (markerConfirmation)
    warnings.push(
      "Evidence markers remain in the final copy. Check the source passages and publication formatting.",
    );
  if (!citations.length && !post.sourceResearchBriefId)
    warnings.push(
      "No stored research/citation receipt: independently review factual claims before approving.",
    );
  return {
    warnings,
    // Promoted from an advisory warning to a hold: a batch approval must not
    // silently absorb rows whose final copy still contains evidence markers.
    requiresMarkerConfirmation: markerConfirmation,
    citations,
    sourceIdeaId: post.sourceIdeaId ?? null,
    sourceResearchBriefId: post.sourceResearchBriefId ?? null,
    sourceCampaignId: post.sourceCampaignId ?? null,
  };
}
export async function reviewRow(
  ctx: Ctx,
  post: Doc<"v2Posts">,
  capacity?: Awaited<ReturnType<typeof queueCapacity>>,
) {
  const holds: string[] = [];
  let dueAt: string | null = null;
  if (post.scheduledDate && post.scheduledTime) {
    try {
      dueAt = scheduleToUtcIso({
        scheduledDate: post.scheduledDate,
        scheduledTime: post.scheduledTime,
        timezone: post.timezone,
      });
    } catch {
      holds.push("Invalid date, IANA timezone or DST time.");
    }
  } else holds.push("Exact schedule is incomplete.");
  let approvalError: string | null = post.blogExportClaimKey
    ? "Blog export is pending; reconcile before approval."
    : null;
  const intent = await latestIntent(ctx, post._id);
  if (!intent) approvalError = "Publishing intent is missing.";
  if (post.channelId === "corvo-blog") {
    const missing = missingBlogEditorialFields(post);
    if (missing.length)
      approvalError = `Review blog metadata: ${missing.join(", ")}`;
  }
  const { route, row } = await readPublishRoute(ctx, post);
  const destination = row?.destination ?? null;
  let articleReceipt: Doc<"articlePublications"> | null = null;
  if (post.companionLink)
    articleReceipt = await latestPublication(
      ctx,
      post.companionLink.articlePostId as Id<"v2Posts">,
    );
  if (post.channelId === "linkedin") {
    const dependency = await companionSubmissionHold(ctx, post);
    if (dependency) holds.push(dependency);
    const d = route.kind !== "brand-route" ? routeRefusal(route) : destinationHold(
      destination,
      Boolean(post.linkedinFirstComment?.trim()),
    );
    if (d) holds.push(d);
    const c = route.kind === "brand-route" ? capacity ?? await queueCapacity(ctx, post) : null;
    if (c?.projection.unknown) holds.push(c.projection.unknown);
    else if (c && (c.projection.availableForBacklog ?? 0) <= 0)
      holds.push(
        "Queue capacity is full or reserved; editorial approval does not dispatch this post.",
      );
  }
  const source = await sourceWarnings(ctx, post);
  if (source.requiresMarkerConfirmation)
    holds.push(
      "Evidence markers remain in the final copy; confirm each affected row explicitly before approving.",
    );
  const state = await ctx.db
    .query("v2ProviderStates")
    .withIndex("by_post", (q) => q.eq("postId", post._id))
    .order("desc")
    .first();
  const posted = await postedByHand(ctx, post);
  const snapshot = {
    post,
    finalContent:
      post.channelId === "linkedin"
        ? linkedInPayload(post.content, post.platformSettings)
        : post.content,
    destination,
    dueAt,
    articleReceipt,
    holds,
    approvalError,
    ...source,
    providerState: state,
    ...posted,
  };
  const reviewVersion = JSON.stringify([
    postScheduleVersion(post),
    destination,
    articleReceipt
      ? {
          id: articleReceipt._id,
          key: articleReceipt.key,
          checkedAt: articleReceipt.evidence.checkedAt,
        }
      : null,
    source,
    approvalError,
    holds,
    // Always there, so a packet from before a withdrawn approval counted is read again.
    { approvalWithdrawnAt: post.approvalWithdrawnAt ?? null },
    // Only there when it was marked, so reviews of other posts stay valid.
    ...(posted.postedAt === null ? [] : [posted]),
  ]);
  return { snapshot, editorialVersion: editorialVersion(post), reviewVersion };
}
/**
 * Human-readable labels for the review packet read path. Display-only:
 * these labels never join the stored snapshot or the reviewVersion
 * fingerprint, so resolving (or renaming) them cannot stale a packet.
 */
export type ReviewRowDisplay = {
  campaignTitle: string | null;
  ideaTitle: string | null;
  briefTopic: string | null;
  citations: {
    citation: string;
    documentName: string | null;
    text: string | null;
  }[];
};
export async function rowDisplay(
  ctx: Ctx,
  series: Doc<"postSeries">,
  snapshot: Awaited<ReturnType<typeof reviewRow>>["snapshot"],
): Promise<ReviewRowDisplay> {
  const post = snapshot.post;
  const campaign = post.sourceCampaignId
    ? await ctx.db.get(post.sourceCampaignId)
    : null;
  const campaignTitle =
    campaign &&
    campaign.userId === post.userId &&
    campaign.brandId === series.brandId
      ? campaign.title
      : null;
  const ideaId = post.sourceIdeaId
    ? ctx.db.normalizeId("ideas", post.sourceIdeaId)
    : null;
  const idea = ideaId ? await ctx.db.get(ideaId) : null;
  await requireCitations(ctx, series.userId, idea?.excerptCitations);
  const ideaTitle =
    idea && idea.userId === post.userId
      ? (idea.title ?? idea.text.slice(0, 80))
      : null;
  const briefId = post.sourceResearchBriefId
    ? ctx.db.normalizeId("v2ResearchBriefs", post.sourceResearchBriefId)
    : null;
  const brief = briefId ? await ctx.db.get(briefId) : null;
  const briefTopic =
    brief && brief.userId === post.userId && brief.brandId === post.brandId
      ? brief.topic
      : null;
  const citations: ReviewRowDisplay["citations"] = [];
  for (const citation of snapshot.citations) {
    let documentName: string | null = null;
    let text: string | null = null;
    const parsed = parseCorpusCitation(citation);
    const corpusId = parsed
      ? ctx.db.normalizeId("corpora", parsed.corpusId)
      : null;
    const corpus = corpusId ? await ctx.db.get(corpusId) : null;
    if (parsed && corpus && corpus.brandId === series.brandId) {
      await requireSourceAccess(ctx, series.userId, corpus);
      const excerpt = await ctx.db
        .query("corpusExcerpts")
        .withIndex("by_corpus_and_seq", (q) =>
          q.eq("corpusId", corpus._id).eq("seq", parsed.seq),
        )
        .first();
      if (excerpt) {
        text = excerpt.text;
        const document = await ctx.db.get(excerpt.documentId);
        documentName = document?.corpusId === corpus._id ? document.name : null;
      }
    }
    citations.push({ citation, documentName, text });
  }
  return { campaignTitle, ideaTitle, briefTopic, citations };
}

export const selection = query({
  args: { seriesId: v.id("postSeries") },
  returns: v.any(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    await ownedSeries(ctx, userId, args.seriesId);
    return selected(ctx, userId, args.seriesId);
  },
});
export const select = mutation({
  args: {
    seriesId: v.id("postSeries"),
    postIds: v.array(v.id("v2Posts")),
    expectedRevision: v.number(),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const series = await ownedSeries(ctx, userId, args.seriesId, true);
    const old = await selected(ctx, userId, args.seriesId);
    if ((old?.revision ?? 0) !== args.expectedRevision)
      throw new Error("Selection changed in another view; reload it.");
    if (
      args.postIds.length > 50 ||
      new Set(args.postIds).size !== args.postIds.length
    )
      throw new Error("Select at most 50 distinct series posts.");
    for (const id of args.postIds) {
      await membership(ctx, userId, series, id, true);
    }
    const data = {
      userId,
      seriesId: series._id,
      postIds: args.postIds,
      revision: (old?.revision ?? 0) + 1,
      updatedAt: Date.now(),
    };
    return old
      ? (await ctx.db.patch(old._id, data), old._id)
      : ctx.db.insert("seriesReviewSelections", data);
  },
});
export const prepare = mutation({
  args: { seriesId: v.id("postSeries"), expectedRevision: v.number() },
  returns: v.id("seriesReviewPackets"),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const series = await ownedSeries(ctx, userId, args.seriesId, true);
    const selection = await selected(ctx, userId, series._id);
    if (
      !selection?.postIds.length ||
      selection.revision !== args.expectedRevision
    )
      throw new Error("Select and review the current posts first.");
    const capacity = await queueCapacity(ctx, brandTarget(userId, series.brandId));
    const rows = [];
    let bytes = 0;
    for (const id of selection.postIds) {
      const post = await membership(ctx, userId, series, id, true);
      const row = await reviewRow(ctx, post, capacity);
      const signatures = await reviewSignatures(ctx, post);
      const size = new TextEncoder().encode(JSON.stringify(row)).length;
      if (size > 300000)
        throw new Error(
          `Post ${id} exceeds the bounded review size; review it individually.`,
        );
      bytes += size;
      if (bytes > 6000000)
        throw new Error("Review packet exceeds 6 MB; select fewer posts.");
      rows.push({ postId: id, ...row, ...signatures });
    }
    const packetId = await ctx.db.insert("seriesReviewPackets", {
      userId,
      seriesId: series._id,
      selectionId: selection._id,
      selectionRevision: selection.revision,
      seriesRevision: series.revision,
      status: "reviewed",
      createdAt: Date.now(),
    });
    for (const row of rows)
      await ctx.db.insert("seriesReviewRows", { packetId, ...row });
    return packetId;
  },
});
async function ownPacket(
  ctx: Ctx,
  userId: string,
  id: Id<"seriesReviewPackets">,
) {
  const packet = await ctx.db.get(id);
  if (!packet || packet.userId !== userId)
    throw new Error("Review packet not found");
  await ownedSeries(ctx, userId, packet.seriesId);
  return packet;
}
export const packet = query({
  args: {
    seriesId: v.id("postSeries"),
    packetId: v.optional(v.id("seriesReviewPackets")),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const series = await ownedSeries(ctx, userId, args.seriesId);
    const packet = args.packetId
      ? await ownPacket(ctx, userId, args.packetId)
      : await ctx.db
          .query("seriesReviewPackets")
          .withIndex("by_user_and_series", (q) =>
            q.eq("userId", userId).eq("seriesId", series._id),
          )
          .order("desc")
          .first();
    if (!packet) return null;
    if (packet.seriesId !== series._id)
      throw new Error("Review series mismatch");
    const selection = await selected(ctx, userId, series._id);
    const rows = await ctx.db
      .query("seriesReviewRows")
      .withIndex("by_packet", (q) => q.eq("packetId", packet._id))
      .take(51);
    let stale =
      selection?.revision !== packet.selectionRevision ||
      series.revision !== packet.seriesRevision;
    const capacity = await queueCapacity(ctx, brandTarget(userId, series.brandId));
    const current = [];
    for (const row of rows) {
      // It was archived by itself, so it is on no list. That already made this packet old.
      if ((await ctx.db.get(row.postId))?.archivedAt !== undefined) continue;
      let reason: string | null = null;
      try {
        const post = await membership(ctx, userId, series, row.postId);
        const fresh = await reviewRow(ctx, post, capacity);
        if (fresh.editorialVersion !== row.editorialVersion)
          reason = "Content or editorial metadata changed.";
        else if (fresh.reviewVersion !== row.reviewVersion)
          reason =
            "Schedule, destination, evidence or readiness changed; refresh this packet.";
      } catch {
        reason = "Post is inaccessible or no longer a series member.";
      }
      if (reason) stale = true;
      current.push({
        ...row,
        staleReason: reason,
        heroUrl: row.snapshot.post.preparedHero
          ? await ctx.storage.getUrl(row.snapshot.post.preparedHero.storageId)
          : row.snapshot.post.heroImageStorageId
            ? await ctx.storage.getUrl(row.snapshot.post.heroImageStorageId)
            : (row.snapshot.post.heroImageUrl ?? null),
        display: await rowDisplay(ctx, series, row.snapshot),
      });
    }
    return { packet, rows: current, stale };
  },
});
export const approve = mutation({
  args: {
    packetId: v.id("seriesReviewPackets"),
    expectedSelectionRevision: v.number(),
    // Rows whose final copy still contains evidence markers may only be
    // approved when the reviewer explicitly confirms them; the list is the
    // per-row confirmation the review panel collects.
    markerConfirmations: v.optional(v.array(v.id("v2Posts"))),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const packet = await ownPacket(ctx, userId, args.packetId);
    const series = await ownedSeries(ctx, userId, packet.seriesId, true);
    const selection = await selected(ctx, userId, series._id);
    const rows = await ctx.db
      .query("seriesReviewRows")
      .withIndex("by_packet", (q) => q.eq("packetId", packet._id))
      .take(51);
    if (
      !selection ||
      selection.revision !== packet.selectionRevision ||
      selection.revision !== args.expectedSelectionRevision ||
      series.revision !== packet.seriesRevision ||
      rows.length !== selection.postIds.length ||
      rows.some((row) => !selection.postIds.includes(row.postId))
    )
      return {
        approved: false,
        errors: [
          {
            postId: null,
            reason:
              "Selection or series membership changed; prepare a new packet.",
          },
        ],
      };
    const errors: { postId: Id<"v2Posts">; reason: string }[] = [];
    const capacity = await queueCapacity(ctx, brandTarget(userId, series.brandId));
    const posts = [];
    for (const row of rows) {
      try {
        const post = await membership(ctx, userId, series, row.postId);
        if ((await latestIntent(ctx, post._id))?.placement === "unplaced") {
          errors.push({ postId: row.postId, reason: UNPLACED_MESSAGE });
          continue;
        }
        const fresh = await reviewRow(ctx, post, capacity);
        const reason =
          fresh.editorialVersion !== row.editorialVersion
            ? "Content or editorial metadata changed."
            : fresh.reviewVersion !== row.reviewVersion
              ? "Schedule, destination, evidence or readiness changed; refresh the packet."
              : fresh.snapshot.approvalError;
        if (reason) errors.push({ postId: row.postId, reason });
        else if (
          fresh.snapshot.requiresMarkerConfirmation &&
          !(args.markerConfirmations ?? []).includes(row.postId)
        )
          errors.push({
            postId: row.postId,
            reason:
              "Evidence markers remain in the final copy; confirm this row explicitly to approve it.",
          });
        else await assertPostPublishable(ctx, post);
        posts.push(post);
      } catch (error) {
        errors.push({
          postId: row.postId,
          reason: error instanceof ConvexError && error.data === ARCHIVED_MESSAGE
            ? ARCHIVED_MESSAGE
            : error instanceof ConvexError && error.data?.code === "UNPUBLISHABLE_TEXT"
              ? error.data.message
              : "Post is inaccessible or no longer selected.",
        });
      }
    }
    if (errors.length) return { approved: false, errors };
    if (packet.status === "approved")
      return { approved: true, alreadyApproved: true };
    const now = Date.now();
    for (let i = 0; i < posts.length; i++) {
      await applyEditorialApproval(ctx, userId, posts[i], "approved", {
        expectedArticleSignature: rows[i].articleSignature,
        expectedVisualSignature: rows[i].visualSignature,
      });
      await ctx.db.patch(rows[i]._id, { approvedAt: now, actor: userId });
    }
    await ctx.db.patch(packet._id, {
      status: "approved",
      approvedAt: now,
      actor: userId,
    });
    await audit(ctx, {
      userId,
      brandId: series.brandId,
      action: "series.batch_approval",
      summary: `Approved exactly ${posts.length} reviewed editorial versions; no release authorization or dispatch.`,
      metadata: {
        packetId: packet._id,
        postIds: posts.map((p) => p._id),
        actor: userId,
        approvedAt: now,
      },
    });
    return { approved: true, postIds: posts.map((p) => p._id) };
  },
});
