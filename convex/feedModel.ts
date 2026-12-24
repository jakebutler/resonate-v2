import { localDay } from "../lib/cadence";
import { classifyPost, feedState, type FeedPlace } from "../lib/feed/classify";
import { defaultCadence, type FeedCadence, type FeedItem } from "../lib/feed/schedule";
import type { Promotion } from "../lib/feed/suggest";
import { historyLinkKeys, linkKey, plainLinks } from "../lib/linkedInLinks";
import { publicationEvidenceHold } from "../lib/articleContracts";
import { allowedTransition, dispatchClass } from "../lib/postDispatchState";
import { postSaveVersion } from "../lib/postVersion";
import { dueAt } from "../lib/schedules";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { latestPublication } from "./articleDependencies";
import { scheduleHold } from "./bufferAttempts";
import { requireBrandAccess, type BrandId } from "./campaignAccess";
import { matchMarked, resolveReceipt, type Known } from "./markedByHand";
import { loadDispatchEvidence } from "./postDispatchEvidence";
import { feedAccount, recentCopies, unansweredMatch, type PublishedCopy } from "./publicationHold";
import { sha256 } from "./queueDispatch";
import { readEntry } from "./series";
import { archiveVisibility } from "./seriesArchive";

type Reader = QueryCtx | MutationCtx;
type Post = Doc<"v2Posts">;
export type Published = Doc<"linkedInPosts">;
type SeriesPlace = { id: Id<"postSeries">; title: string; kind: "article" | "sequence"; order: number; revision: number };
/** One request can read this many posts with all their records. The newest ones come first. */
const MOST_POSTS = 300;
const MOST_SERIES = 20;

export type FeedEntry = {
  post: Post;
  evidence: Awaited<ReturnType<typeof loadDispatchEvidence>>;
  intent: Doc<"v2PublishingIntents"> | null;
  place: FeedPlace;
  articleId: Id<"v2Posts"> | null;
  series: SeriesPlace[];
  /** In more series than were read, so its place in them is not known. */
  crowded: boolean;
  /** One of its series is archived, so it gets no date and is never sent. */
  archived: boolean;
  /** An earlier send that was never settled. */
  held: boolean;
  /** The imported copy of this post, once it is out. */
  published: Published | null;
  /** What is known about it when the owner marked it as posted. */
  marked: Known | null;
  /** A published post the owner has to compare this one with. */
  question: PublishedCopy | null;
};

/**
 * An article counts as live when its page was seen with it, however long ago.
 * A merge or an old status is not enough, and neither is a later edit a reason
 * to say it is gone.
 */
async function articleLive(ctx: Reader, article: Post) {
  const evidence = (await latestPublication(ctx, article._id))?.evidence;
  return Boolean(evidence) &&
    publicationEvidenceHold(evidence, evidence!.editorialVersion, evidence!.artifactVersion, evidence!.checkedAt) === null;
}

async function seriesPlaces(ctx: Reader, post: Post) {
  const links = await ctx.db
    .query("seriesPostLinks")
    .withIndex("by_post", (q) => q.eq("postId", post._id))
    .take(MOST_SERIES + 1);
  const places: SeriesPlace[] = [];
  let articleId: Id<"v2Posts"> | null = null;
  for (const link of links.slice(0, MOST_SERIES)) {
    const [series, entry] = await Promise.all([ctx.db.get(link.seriesId), ctx.db.get(link.entryId)]);
    if (!series || !entry || series.userId !== post.userId || series.brandId !== post.brandId) continue;
    const parsed = readEntry(series, entry);
    if (parsed.kind === "malformed") continue;
    if (parsed.kind === "article") articleId ??= parsed.articlePostId;
    places.push({ id: series._id, title: series.title, kind: parsed.kind, order: entry.sequence, revision: series.revision });
  }
  return { places, articleId, crowded: links.length > MOST_SERIES };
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
export async function loadFeed(
  ctx: Reader, userId: string, brandId: BrandId, timezone?: string,
  /** Read this post too, however old it is. */
  also?: Id<"v2Posts"> | null,
) {
  const now = Date.now();
  const membership = await requireBrandAccess(ctx, userId, brandId);
  const [{ account, lapsed, foreign, route, destination }, saved, all] = await Promise.all([
    feedAccount(ctx, userId, brandId),
    readCadence(ctx, userId, brandId),
    ctx.db.query("v2Posts").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
  ]);
  const sendable = route.kind === "brand-route" && route.routable && !foreign;
  const cadence: FeedCadence = saved?.cadence ?? {
    ...defaultCadence, perWeek: sendable ? defaultCadence.perWeek : 0, timezone: timezone ?? "UTC",
  };
  const mine = all.filter((post) => post.brandId === brandId);
  const articles = new Map(mine.filter((post) => post.channelId === "corvo-blog").map((post) => [post._id, post]));
  const live = new Set<string>();
  const articleByLink = new Map<string, Id<"v2Posts">>();
  for (const article of articles.values()) {
    if (await articleLive(ctx, article)) live.add(article._id);
    const key = linkKey(article.blogArtifact?.canonicalUrl);
    if (key) articleByLink.set(key, article._id);
  }
  const articleFor = (keys: (string | null)[]) =>
    keys.map((key) => (key ? articleByLink.get(key) : undefined)).find((id) => id !== undefined) ?? null;

  const { rows: recent, receipts, copies, complete: compared } = await recentCopies(ctx, userId, brandId, account);
  const { known, claimed } = await matchMarked(ctx, receipts, recent, account);
  const joined = new Map(recent.flatMap((row) => (row.postId ? [[row.postId, row] as const] : [])));
  const archive = await archiveVisibility(ctx, userId, mine);
  const linkedIn = mine.filter((post) => post.channelId === "linkedin").sort((a, b) => b._creationTime - a._creationTime);
  const complete = linkedIn.length <= MOST_POSTS && compared;
  const entries = await Promise.all(
    linkedIn.filter((post, index) => index < MOST_POSTS || post._id === also).map(async (post): Promise<FeedEntry> => {
      const [evidence, { places, articleId, crowded }] = await Promise.all([
        loadDispatchEvidence(ctx, post), seriesPlaces(ctx, post),
      ]);
      const dispatch = dispatchClass(evidence);
      const receipt = evidence.manualReceipt;
      const marked = receipt && (known.get(receipt._id) ?? (await resolveReceipt(ctx, receipt, account)));
      const published = marked?.row ?? joined.get(post._id) ?? null;
      const intent = evidence.latestIntent;
      const provider = evidence.providerStates.find((state) => !state.simulated && state.status !== "not-submitted") ?? null;
      const open = ["unsent", "failed", "simulated", "reserved", "withdrawn"].includes(dispatch);
      const archived = archive.blocked.has(post._id);
      const question = open && !archived && post.content.trim() ? await unansweredMatch(ctx, post, copies) : null;
      const attempts = evidence.attempts.filter((attempt) => attempt.providerId === "buffer").reverse();
      const held = scheduleHold(evidence.providerStates[0] ?? null, { rows: attempts, overflow: attempts.length > 100 }) !== null;
      const running = attempts.filter((attempt) => attempt.status === "pending").map((attempt) => attempt.createdAt);
      return {
        post, evidence, intent, published, marked, question, series: places, crowded, archived, held,
        articleId: post.companionLink?.articlePostId ?? articleId ??
          articleFor(plainLinks(`${post.content}\n${post.linkedinFirstComment ?? ""}`).map((url) => linkKey(url))) ??
          articleFor(historyLinkKeys(joined.get(post._id) ?? { text: "", links: [] })),
        place: classifyPost({
          now,
          // A repeat of a post that is listed anyway has nothing left to do.
          hidden: ["pending", "rejected"].includes(post.variantReviewStatus ?? "") || intent?.placement === "unplaced" ||
            archive.hidden.has(post._id) || Boolean(marked?.repeat),
          approved: post.approvalState === "approved",
          postStatus: post.status,
          dispatch,
          provider,
          dueAt: dueAt(post),
          publishedAt: marked?.at ?? (dispatch === "sent" ? (published?.sentAt ?? null) : null),
          asked: question !== null,
          held,
          sendingSince: running.length ? Math.max(...running) : null,
        }),
      };
    }),
  );
  // Posts that went out from Resonate, or were marked here, are already in the list above.
  const history = recent.filter((row) => !claimed.has(row._id) && (!row.postId || !entries.some((e) => e.post._id === row.postId)));
  return {
    now, membership, account, lapsed, destination,
    identity: route.kind === "brand-route" ? (route.destinationIdentity ?? null) : null, sendable, cadence,
    cadenceSaved: saved !== null, articles, live, articleFor, entries, history, recent, complete,
  };
}
export type Feed = Awaited<ReturnType<typeof loadFeed>>;

/** Why a post cannot get another date here, or null. The page, its suggestions and the change itself all ask this. */
export function moveHold({ place, intent, evidence, question, held, crowded, archived }: FeedEntry): string | null {
  if (archived) return "This post belongs to an archived series. Restore the series first.";
  if (place.status === "hidden" || !intent) return "This post cannot get a date here.";
  if (held || !allowedTransition("change-date", evidence).allowed) return "This post was already sent, or is being sent.";
  if (question) return "First say whether this post repeats another one.";
  if (crowded) return "This post is part of too many series to move it here. Change its date in the editor.";
  return null;
}

/**
 * Everything a proposed date was based on: the saved post, its calendar entry,
 * its places in a series, its article and the account.
 */
export const moveVersion = (feed: Feed, { post, intent, series, articleId }: FeedEntry) =>
  sha256(JSON.stringify([
    postSaveVersion({ post, intent }), intent?._id, articleId, feed.account?._id,
    series.map(({ id, order, revision }) => [id, order, revision]),
  ]));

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

/**
 * Days that already have a post. Imported posts all count, also those that the
 * lists show as one with a marked post: that pairing can be a guess.
 */
export const takenDays = (feed: Feed, skip: ReadonlySet<string> = new Set()) =>
  new Set([
    ...feedItems(feed, skip).flatMap(({ at, state }) => (state === "past" ? [] : [feedDay(feed, at)])),
    ...feed.recent.map((row) => feedDay(feed, row.sentAt)),
  ]);

/**
 * Every time an article was promoted here, or is about to be. Missed and
 * undated posts never were. Every imported post counts, as for the days.
 */
export function promotions(feed: Feed, skip: ReadonlySet<string> = new Set()): Promotion[] {
  return [
    ...feed.entries.flatMap(({ post, place, articleId }) =>
      articleId && place.at !== null && !skip.has(post._id) &&
      ["live", "in-buffer", "sending", "not-confirmed", "needs-check"].includes(place.status)
        ? [{ articleId: articleId as string, at: place.at }] : []),
    ...feed.recent.flatMap((row) => {
      const articleId = feed.articleFor(historyLinkKeys(row));
      return articleId ? [{ articleId: articleId as string, at: row.sentAt }] : [];
    }),
  ];
}

export const feedDay = (feed: Feed, at: number) => localDay(at, feed.cadence.timezone);
