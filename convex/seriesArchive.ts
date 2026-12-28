import { ConvexError } from "convex/values";
import { dispatchClass } from "../lib/postDispatchState";
import { lateFrom } from "../lib/schedules";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { loadDispatchEvidence } from "./postDispatchEvidence";

type Series = Doc<"postSeries">;
type Post = Doc<"v2Posts">;
export const ARCHIVED_MESSAGE = "This series is archived. Restore it before continuing.";
export const ARCHIVED_POST_MESSAGE = "This post is archived. Restore it before continuing.";
export const isArchiveMessage = (value: unknown): value is string =>
  value === ARCHIVED_MESSAGE || value === ARCHIVED_POST_MESSAGE;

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

/** Why nothing may be done with this post, or null. It can be archived by itself, or with its series. */
export async function archiveHold(ctx: QueryCtx, post: Post) {
  if (post.archivedAt !== undefined) return ARCHIVED_POST_MESSAGE;
  return (await archivedSeriesId(ctx, post)) ? ARCHIVED_MESSAGE : null;
}

export async function requireActivePost(ctx: QueryCtx, post: Post) {
  const hold = await archiveHold(ctx, post);
  if (hold) throw new ConvexError(hold);
}

/**
 * Asked before a post comes back from the archive or leaves a series, because
 * after that nobody can tell: was it out of sight when its date passed? One
 * that is also in an active series stays on the page. The first answer stays.
 */
export async function settleMissed(ctx: MutationCtx, post: Post, now: number) {
  const at = lateFrom(post);
  if (at === null || at > now || post.missed?.at === at) return;
  const away = (row: Post | Series | null) => row?.archivedAt !== undefined && row.archivedAt <= at;
  const [links, drafted] = await Promise.all([
    ctx.db.query("seriesPostLinks").withIndex("by_post", (q) => q.eq("postId", post._id)).collect(),
    post.sourceCampaignId ? ctx.db.query("postSeries").withIndex("by_user_campaign_archive", (q) =>
      q.eq("userId", post.userId).eq("campaignId", post.sourceCampaignId)).collect() : [],
  ]);
  const homes = [...drafted, ...await Promise.all(links.map(({ seriesId }) => ctx.db.get(seriesId)))];
  // What is put away after the date can never have hidden it, so then there is nothing to keep.
  if (away(post) || homes.some(away)) await ctx.db.patch(post._id, { missed: { at, inArchive: away(post) || homes.every(away) } });
}

export async function bringPostBack(ctx: MutationCtx, post: Post, now: number) {
  await settleMissed(ctx, post, now);
  await ctx.db.patch(post._id, { archivedAt: undefined, updatedAt: now });
}

export async function bringSeriesBack(ctx: MutationCtx, series: Series, now: number) {
  const { _id, userId, campaignId } = series;
  // An archived series never has more than 200 posts, and gets no new ones.
  const [links, drafts] = await Promise.all([
    ctx.db.query("seriesPostLinks").withIndex("by_series", (q) => q.eq("seriesId", _id)).collect(),
    campaignId ? ctx.db.query("v2Posts").withIndex("by_user_and_campaign", (q) => q.eq("userId", userId).eq("sourceCampaignId", campaignId)).collect() : [],
  ]);
  const posts = new Map(drafts.map((post) => [post._id, post]));
  for (const { postId } of links) {
    const post = posts.get(postId) ?? await ctx.db.get(postId);
    if (post) posts.set(postId, post);
  }
  for (const post of posts.values()) await settleMissed(ctx, post, now);
  await ctx.db.patch(_id, { archivedAt: undefined, updatedAt: now, revision: series.revision + 1 });
}

/** The archived series of each post that is held, or null for a post that was archived by itself. */
type Blocked = Map<Post["_id"], Series["_id"] | null>;
/** The same for a list: why it cannot go on, or null. */
export function blockedMessage(blocked: Blocked, ids: Iterable<Post["_id"]>) {
  for (const id of ids) if (blocked.has(id)) return blocked.get(id) ? ARCHIVED_MESSAGE : ARCHIVED_POST_MESSAGE;
  return null;
}

// Working lists already have their posts. Saved queue snapshots contain only
// IDs, so for those we also load campaign membership through its index.
export async function archivedPostIds(ctx: QueryCtx, userId: string, posts?: Post[]) {
  const blocked: Blocked = new Map();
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
  // Last, because restoring its series does not bring such a post back.
  const alone = posts?.filter((post) => post.archivedAt !== undefined) ?? await ctx.db
    .query("v2Posts")
    .withIndex("by_user_and_archived", (q) => q.eq("userId", userId).gt("archivedAt", undefined))
    .take(remaining + 1);
  if (alone.length > remaining) throw new ConvexError(overflowMessage);
  for (const post of alone) blocked.set(post._id, null);
  return blocked;
}

const overflowMessage = "Too many series memberships to safely filter these posts.";

// A shared post stays visible, but dispatch remains blocked until all of
// its series are active. A post that was archived by itself is always hidden. No reverse lookup per calendar or queue candidate.
export async function archiveVisibility(ctx: QueryCtx, userId: string, posts: Post[]) {
  const blocked = await archivedPostIds(ctx, userId, posts);
  const hidden = new Set(posts.filter((p) => blocked.has(p._id)).map((p) => p._id));
  const inSeries = () => [...hidden].some((id) => blocked.get(id));
  if (!inSeries()) return { blocked, hidden };
  const current = await ctx.db
    .query("postSeries")
    .withIndex("by_user_archive", (q) => q.eq("userId", userId).eq("archivedAt", undefined))
    .take(501);
  if (current.length > 500) throw new ConvexError(overflowMessage);
  const campaigns = new Set(current.map((s) => s.campaignId));
  for (const post of posts)
    if (post.sourceCampaignId && campaigns.has(post.sourceCampaignId) && blocked.get(post._id)) hidden.delete(post._id);
  let remaining = 5000;
  for (const series of current) {
    if (!inSeries()) break;
    const links = await ctx.db
      .query("seriesPostLinks")
      .withIndex("by_series", (q) => q.eq("seriesId", series._id))
      .take(remaining + 1);
    remaining -= links.length;
    if (remaining < 0) throw new ConvexError(overflowMessage);
    for (const link of links) if (blocked.get(link.postId)) hidden.delete(link.postId);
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
