import { localDay } from "../lib/cadence";
import { classifyPost, feedState, type FeedPlace } from "../lib/feed/classify";
import { defaultCadence, type FeedCadence, type FeedItem } from "../lib/feed/schedule";
import type { Promotion } from "../lib/feed/suggest";
import { linkKey, plainLinks } from "../lib/linkedInLinks";
import { dispatchClass } from "../lib/postDispatchState";
import { scheduleToUtcIso } from "../lib/schedules";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { brandTarget, readPublishRoute } from "./bufferDestinations";
import { requireBrandAccess, type BrandId } from "./campaignAccess";
import { historyLinkKeys, linkedInAccountFor } from "./linkedInHistory";
import { loadDispatchEvidence } from "./postDispatchEvidence";
import { recentPrints, unansweredMatch } from "./publicationHold";
import { readEntry } from "./series";

type Reader = QueryCtx | MutationCtx;
type Post = Doc<"v2Posts">;
export type Published = Doc<"linkedInPosts">;
type SeriesPlace = { id: Id<"postSeries">; title: string; kind: "article" | "sequence"; order: number };

export type FeedEntry = {
  post: Post;
  evidence: Awaited<ReturnType<typeof loadDispatchEvidence>>;
  intent: Doc<"v2PublishingIntents"> | null;
  place: FeedPlace;
  articleId: Id<"v2Posts"> | null;
  series: SeriesPlace[];
  /** The imported copy of this post, once it is out. */
  published: Published | null;
  /** A published post the owner has to compare this one with. */
  question: Published | null;
};

export function dueAt(post: Pick<Post, "scheduledDate" | "scheduledTime" | "timezone">) {
  if (!post.scheduledDate || !post.scheduledTime) return null;
  try {
    return Date.parse(scheduleToUtcIso({
      scheduledDate: post.scheduledDate, scheduledTime: post.scheduledTime, timezone: post.timezone,
    }));
  } catch {
    return null;
  }
}

export const articleLive = (article: Post) => article.status === "published" || article.blogPrStatus === "merged";

async function seriesPlaces(ctx: Reader, post: Post) {
  const links = await ctx.db.query("seriesPostLinks").withIndex("by_post", (q) => q.eq("postId", post._id)).take(20);
  const places: SeriesPlace[] = [];
  let articleId: Id<"v2Posts"> | null = null;
  for (const link of links) {
    const [series, entry] = await Promise.all([ctx.db.get(link.seriesId), ctx.db.get(link.entryId)]);
    if (!series || !entry || series.userId !== post.userId || series.brandId !== post.brandId) continue;
    const parsed = readEntry(series, entry);
    if (parsed.kind === "malformed") continue;
    if (parsed.kind === "article") articleId ??= parsed.articlePostId;
    places.push({ id: series._id, title: series.title, kind: parsed.kind, order: entry.sequence });
  }
  return { places, articleId };
}

export async function readCadence(ctx: Reader, userId: string, brandId: BrandId) {
  return ctx.db
    .query("feedCadences")
    .withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId))
    .first();
}

/**
 * Everything one LinkedIn account has out, planned or waiting. The page and
 * every change to dates read this same picture, so they cannot disagree.
 */
export async function loadFeed(ctx: Reader, userId: string, brandId: BrandId, timezone?: string) {
  const now = Date.now();
  const membership = await requireBrandAccess(ctx, userId, brandId);
  const [account, saved, { route }, all] = await Promise.all([
    linkedInAccountFor(ctx, userId, brandId),
    readCadence(ctx, userId, brandId),
    readPublishRoute(ctx, brandTarget(userId, brandId)),
    ctx.db.query("v2Posts").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
  ]);
  const sendable = route.kind === "brand-route" && route.routable;
  const cadence: FeedCadence = saved?.cadence ?? {
    ...defaultCadence, perWeek: sendable ? defaultCadence.perWeek : 0, timezone: timezone ?? "UTC",
  };
  const mine = all.filter((post) => post.brandId === brandId);
  const articles = new Map(mine.filter((post) => post.channelId === "corvo-blog").map((post) => [post._id, post]));
  const articleByLink = new Map<string, Id<"v2Posts">>();
  for (const article of articles.values()) {
    const key = linkKey(article.blogArtifact?.canonicalUrl);
    if (key) articleByLink.set(key, article._id);
  }
  const articleFor = (keys: (string | null)[]) =>
    keys.map((key) => (key ? articleByLink.get(key) : undefined)).find((id) => id !== undefined) ?? null;

  const recent = account ? await recentPrints(ctx, account) : [];
  const joined = new Map(recent.flatMap(({ row }) => (row.postId ? [[row.postId, row] as const] : [])));
  const entries = await Promise.all(
    mine.filter((post) => post.channelId === "linkedin").map(async (post): Promise<FeedEntry> => {
      const [evidence, { places, articleId }] = await Promise.all([
        loadDispatchEvidence(ctx, post), seriesPlaces(ctx, post),
      ]);
      const dispatch = dispatchClass(evidence);
      const published = joined.get(post._id) ?? null;
      const intent = evidence.latestIntent;
      const provider = evidence.providerStates.find((state) => !state.simulated && state.status !== "not-submitted") ?? null;
      const open = ["unsent", "failed", "simulated", "reserved", "withdrawn"].includes(dispatch);
      const question = open && post.content.trim() ? await unansweredMatch(ctx, post, recent) : null;
      return {
        post, evidence, intent, published, question, series: places,
        articleId: post.companionLink?.articlePostId ?? articleId ??
          articleFor(plainLinks(`${post.content}\n${post.linkedinFirstComment ?? ""}`).map((url) => linkKey(url))),
        place: classifyPost({
          now,
          hidden: ["pending", "rejected"].includes(post.variantReviewStatus ?? "") || intent?.placement === "unplaced",
          approved: post.approvalState === "approved",
          postStatus: post.status,
          dispatch,
          provider,
          dueAt: dueAt(post),
          publishedAt: evidence.manualReceipt?.at ?? (dispatch === "sent" ? (published?.sentAt ?? null) : null),
          asked: question !== null,
        }),
      };
    }),
  );
  // Joined posts are already in the list above.
  const history = recent.map(({ row }) => row).filter((row) => !row.postId || !entries.some((e) => e.post._id === row.postId));
  return {
    now, membership, account, sendable, cadence, cadenceSaved: saved !== null, articles, articleFor, entries, history,
  };
}
export type Feed = Awaited<ReturnType<typeof loadFeed>>;

/** What holds a day, as marks on the calendar. */
export function feedItems(feed: Feed, skip: ReadonlySet<string> = new Set()): FeedItem[] {
  return [
    ...feed.entries.flatMap(({ post, place }) => {
      const state = skip.has(post._id) ? null : feedState(place);
      return state ? [{ id: post._id as string, at: place.at!, state }] : [];
    }),
    ...feed.history.map((row) => ({ id: row._id as string, at: row.sentAt, state: "covered" as const })),
  ];
}

/** Every time an article was promoted here, or is about to be. Missed and undated posts never were. */
export function promotions(feed: Feed, skip: ReadonlySet<string> = new Set()): Promotion[] {
  return [
    ...feed.entries.flatMap(({ post, place, articleId }) =>
      articleId && place.at !== null && !skip.has(post._id) &&
      ["live", "in-buffer", "not-confirmed", "needs-check"].includes(place.status)
        ? [{ articleId: articleId as string, at: place.at }] : []),
    ...feed.history.flatMap((row) => {
      const articleId = feed.articleFor(historyLinkKeys(row));
      return articleId ? [{ articleId: articleId as string, at: row.sentAt }] : [];
    }),
  ];
}

export const feedDay = (feed: Feed, at: number) => localDay(at, feed.cadence.timezone);
