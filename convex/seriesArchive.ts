import { ConvexError } from "convex/values";
import { dispatchClass } from "../lib/postDispatchState";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { loadDispatchEvidence } from "./postDispatchEvidence";

type Series = Doc<"postSeries">;
type Post = Doc<"v2Posts">;
export const ARCHIVED_MESSAGE = "This series is archived. Restore it before continuing.";

export function requireActiveSeries(series: Series) {
  if (series.archivedAt !== undefined) throw new ConvexError(ARCHIVED_MESSAGE);
}

export async function archivedCampaignSeries(ctx: QueryCtx, campaign: Doc<"campaigns">) {
  // Older campaign bridges only set the forward pointer.
  if (campaign.seriesId) {
    const series = await ctx.db.get(campaign.seriesId);
    if (series?.archivedAt !== undefined) return series;
  }
  return archivedSource(ctx, campaign.userId, campaign._id);
}

function archivedSource(ctx: QueryCtx, userId: string, campaignId: Id<"campaigns">) {
  return ctx.db
    .query("postSeries")
    .withIndex("by_user_campaign_archive", (q) =>
      q.eq("userId", userId).eq("campaignId", campaignId).gt("archivedAt", undefined),
    )
    .first();
}

export async function archivedSeriesId(ctx: QueryCtx, post: Post) {
  if (post.sourceCampaignId) {
    const series = await archivedSource(ctx, post.userId, post.sourceCampaignId);
    if (series) return series._id;
  }
  const links = await ctx.db
    .query("seriesPostLinks")
    .withIndex("by_post", (q) => q.eq("postId", post._id))
    .take(101);
  if (links.length > 100) throw new ConvexError("Too many series memberships to verify this post.");
  for (const link of links) {
    const series = await ctx.db.get(link.seriesId);
    if (series?.userId === post.userId && series.archivedAt !== undefined) return series._id;
  }
  return null;
}

export async function requireActivePost(ctx: QueryCtx, post: Post) {
  if (await archivedSeriesId(ctx, post)) throw new ConvexError(ARCHIVED_MESSAGE);
}

// Working lists already have their posts. Saved queue snapshots contain only
// IDs, so for those we also load campaign membership through its index.
export async function archivedPostIds(ctx: QueryCtx, userId: string, posts?: Post[]) {
  const blocked = new Map<Post["_id"], Series["_id"]>();
  const archived = await ctx.db
    .query("postSeries")
    .withIndex("by_user_archive", (q) => q.eq("userId", userId).gt("archivedAt", undefined))
    .take(501);
  if (archived.length > 500) throw new ConvexError(overflowMessage);
  const campaigns = new Map<Id<"campaigns">, Series["_id"]>();
  let remaining = 5000;
  for (const series of archived) {
    const links = await ctx.db
      .query("seriesPostLinks")
      .withIndex("by_series", (q) => q.eq("seriesId", series._id))
      .take(remaining + 1);
    remaining -= links.length;
    if (remaining < 0) throw new ConvexError(overflowMessage);
    for (const link of links) blocked.set(link.postId, series._id);
    if (!series.campaignId) continue;
    campaigns.set(series.campaignId, series._id);
    if (!posts) {
      const drafts = await ctx.db
        .query("v2Posts")
        .withIndex("by_user_and_campaign", (q) =>
          q.eq("userId", userId).eq("sourceCampaignId", series.campaignId),
        )
        .take(remaining + 1);
      remaining -= drafts.length;
      if (remaining < 0) throw new ConvexError(overflowMessage);
      for (const post of drafts) blocked.set(post._id, series._id);
    }
  }
  if (posts && campaigns.size)
    for (const post of posts) {
      const id = post.sourceCampaignId && campaigns.get(post.sourceCampaignId);
      if (id) blocked.set(post._id, id);
    }
  return blocked;
}

const overflowMessage = "Too many series memberships to safely filter these posts.";

// A shared post stays visible, but dispatch remains blocked until all of
// its series are active. No reverse lookup per calendar or queue candidate.
export async function archiveVisibility(ctx: QueryCtx, userId: string, posts: Post[]) {
  const blocked = await archivedPostIds(ctx, userId, posts);
  const hidden = new Set(posts.filter((p) => blocked.has(p._id)).map((p) => p._id));
  if (!hidden.size) return { blocked, hidden };
  const current = await ctx.db
    .query("postSeries")
    .withIndex("by_user_archive", (q) => q.eq("userId", userId).eq("archivedAt", undefined))
    .take(501);
  if (current.length > 500) throw new ConvexError(overflowMessage);
  const campaigns = new Set(current.map((s) => s.campaignId));
  for (const post of posts)
    if (post.sourceCampaignId && campaigns.has(post.sourceCampaignId)) hidden.delete(post._id);
  let remaining = 5000;
  for (const series of current) {
    if (!hidden.size) break;
    const links = await ctx.db
      .query("seriesPostLinks")
      .withIndex("by_series", (q) => q.eq("seriesId", series._id))
      .take(remaining + 1);
    remaining -= links.length;
    if (remaining < 0) throw new ConvexError(overflowMessage);
    for (const link of links) hidden.delete(link.postId);
  }
  return { blocked, hidden };
}

export async function assertArchivable(ctx: QueryCtx, series: Series) {
  const overflow = "Cannot archive this series because there are too many records to verify safely.";
  const { campaignId, userId } = series;
  const campaigns = await ctx.db
    .query("campaigns")
    .withIndex("by_series", (q) => q.eq("seriesId", series._id))
    .take(2);
  if (campaigns.length > 1)
    throw new ConvexError("Cannot archive this series because its campaigns disagree.");
  const draftCampaigns = new Set([campaignId, campaigns[0]?._id]);
  for (const campaignId of draftCampaigns) {
    if (!campaignId) continue;
    const runs = await ctx.db
      .query("seriesDraftRuns")
      .withIndex("by_campaign", (q) => q.eq("campaignId", campaignId))
      .take(101);
    if (runs.length > 100) throw new ConvexError(overflow);
    // An interrupted run keeps this status, but cannot save after its lease.
    if (runs.some((r) => r.status === "running" && r.leaseUntil > Date.now()))
      throw new ConvexError("Cannot archive this series while a drafting run is in progress.");
  }
  const links = await ctx.db
    .query("seriesPostLinks")
    .withIndex("by_series", (q) => q.eq("seriesId", series._id))
    .take(201);
  const drafts = campaignId
    ? await ctx.db
        .query("v2Posts")
        .withIndex("by_user_and_campaign", (q) => q.eq("userId", userId).eq("sourceCampaignId", campaignId))
        .take(201)
    : [];
  const posts = new Map(drafts.map((post) => [post._id, post]));
  const ids = new Set([...posts.keys(), ...links.map((link) => link.postId)]);
  if (links.length > 200 || ids.size > 200) throw new ConvexError(overflow);
  let remaining = 5000;
  for (const id of ids) {
    const post = posts.get(id) ?? (await ctx.db.get(id));
    if (!post || post.userId !== userId || post.brandId !== series.brandId)
      throw new ConvexError("Cannot archive this series because a post could not be verified.");
    const evidence = await loadDispatchEvidence(ctx, post, Math.min(remaining, 100));
    const { intents, attempts, providerStates, claims, reservations } = evidence;
    remaining -=
      intents.length + attempts.length + providerStates.length + claims.length + reservations.length;
    if (remaining < 0) throw new ConvexError(overflow);
    const state = dispatchClass(evidence);
    if (state === "reserved" || reservations.some((r) => r.status === "reserved"))
      throw new ConvexError(
        "Cannot archive this series while a post has a queue reservation. Release the reservation first.",
      );
    // New drafts get an empty not-submitted row. Only an explicitly simulated
    // receipt can explain a submitted/published status without a real send.
    const simulated =
      state === "simulated" &&
      providerStates.some((s) => s.simulated && s.providerId === "mock" && s.status === post.status);
    if (
      (state !== "unsent" && state !== "simulated") ||
      (!["draft", "approved"].includes(post.status) &&
        !(simulated && ["submitted", "published"].includes(post.status))) ||
      attempts.some((a) => a.providerId !== "mock" || a.bufferReceipt || a.outcome === "unknown") ||
      claims.some((c) => c.providerPostId) ||
      reservations.some((r) => r.providerPostId) ||
      providerStates.some(
        (s) =>
          s.lastReceipt ||
          s.publishedAt ||
          s.publishedUrl ||
          s.prUrl ||
          (!(s.simulated && s.providerId === "mock") &&
            (s.status !== "not-submitted" || s.lastAttemptId || s.providerPostId || s.dueAt)),
      ) ||
      post.blogArtifact ||
      post.blogPrNumber !== undefined ||
      post.branchName ||
      post.blogPrStatus ||
      (await ctx.db
        .query("articlePublications")
        .withIndex("by_post_and_time", (q) => q.eq("postId", id))
        .first())
    )
      throw new ConvexError(
        "Cannot archive this series because a post is scheduled, has publishing history, or may still be sending.",
      );
  }
}
