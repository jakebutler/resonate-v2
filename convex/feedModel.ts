import { localDay } from "../lib/cadence";
import { articleBrands, marksArticles, otherAccounts } from "../lib/feed/accounts";
import { classifyPost, feedState, hasPassed, type FeedFacts, type FeedPlace } from "../lib/feed/classify";
import { defaultCadence, type FeedCadence, type FeedItem } from "../lib/feed/schedule";
import { ORIGINAL_REST_DAYS, restHold, type Promotion } from "../lib/feed/suggest";
import { closeWords, keepWords } from "../lib/feed/words";
import { historyLinkKeys, linkKey, plainLinks } from "../lib/linkedInLinks";
import { publicationEvidenceHold } from "../lib/articleContracts";
import { allowedTransition, dispatchClass } from "../lib/postDispatchState";
import { postSaveVersion } from "../lib/postVersion";
import { dayAt, dueAt } from "../lib/schedules";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { latestPublication } from "./articleDependencies";
import { scheduleHold } from "./bufferAttempts";
import { isMember, requireBrandAccess, type BrandId } from "./campaignAccess";
import { confirmedSince, openConfirmations, type OpenConfirmation } from "./confirmationModel";
import { historyRows } from "./linkedInHistory";
import { matchMarked, resolveReceipt, type Known } from "./markedByHand";
import { loadDispatchEvidence } from "./postDispatchEvidence";
import { feedAccount, MATCH_MS, recentCopies, unansweredMatch, type PublishedCopy } from "./publicationHold";
import { sha256 } from "./queueDispatch";
import { readEntry } from "./series";
import { archiveVisibility, ARCHIVED_MESSAGE, ARCHIVED_POST_MESSAGE, blockedMessage } from "./seriesArchive";

type Reader = QueryCtx | MutationCtx;
type Post = Doc<"v2Posts">;
export type Published = Doc<"linkedInPosts">;
type SeriesPlace = { id: Id<"postSeries">; title: string; kind: "article" | "sequence"; order: number; revision: number };
/** One request can read this many posts with all their records. */
const MOST_POSTS = 300;
/** And this many of the owner's other account beside them. */
const MOST_NEAR = 100;
/** What needs a look first: a post that went wrong, then the ones that are out nearest to now, however long ago they were written. */
function distance(post: Post, now: number) {
  if (post.status === "failed" || post.status === "needs-review") return 0;
  const at = ["published", "cancelled", "removed"].includes(post.status) ? null : dueAt(post) ?? dayAt(post);
  return at === null ? Number.MAX_VALUE : Math.abs(at - now);
}
const MOST_SERIES = 20;
const OLDER_ROWS = 1000;
/** How often to post until the owner saves a rhythm. The page asks for one on every other account. */
const FIRST_RHYTHM: Partial<Record<BrandId, Pick<FeedCadence, "perWeek" | "weekdays">>> = {
  corvo: defaultCadence, personal: { perWeek: 1, weekdays: [3, 4] },
};
/** Tuesdays are taken on the personal profile, by posts that have nothing to do with an article. */
const AVOID: Partial<Record<BrandId, number[]>> = { personal: [2] };

export type FeedEntry = {
  post: Post;
  evidence: Awaited<ReturnType<typeof loadDispatchEvidence>>;
  intent: Doc<"v2PublishingIntents"> | null;
  place: FeedPlace;
  /** The same, also when the list hides it. */
  real: FeedPlace;
  /** Every article it belongs to or links to, the one it was written for first. */
  articles: Id<"v2Posts">[];
  series: SeriesPlace[];
  /** In more series than were read, so its place in them is not known. */
  crowded: boolean;
  /** Why it gets no date and is never sent, when it is archived by itself or with a series. */
  archived: string | null;
  /** An earlier send that was never settled. */
  held: boolean;
  /** The imported copy of this post, once it is out. */
  published: Published | null;
  /** What is known about it when the owner marked it as posted. */
  marked: Known | null;
  /** A published post the owner has to compare this one with. */
  question: PublishedCopy | null;
  /** The owner confirmed it, and it was not sent since. */
  confirmation: OpenConfirmation | null;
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

/** Every article an account can post about, which of them are live, and how to know one by its address. */
async function readArticles(ctx: Reader, userId: string, brandId: BrandId) {
  const brands = articleBrands(brandId);
  const member = await Promise.all(brands.map((id) => isMember(ctx, userId, id)));
  const rows = (await Promise.all(brands.filter((_, index) => member[index]).map((id) => ctx.db.query("v2Posts")
    .withIndex("by_user_channel_and_change", (q) => q.eq("userId", userId).eq("brandId", id).eq("channelId", "corvo-blog")).collect()))).flat();
  const articles = new Map(rows.map((post) => [post._id, post]));
  const live = new Set<string>();
  const articleByLink = new Map<string, Id<"v2Posts">>();
  for (const article of articles.values()) {
    if (await articleLive(ctx, article)) live.add(article._id);
    const key = linkKey(article.blogArtifact?.canonicalUrl);
    if (key) articleByLink.set(key, article._id);
  }
  const articlesFor = (keys: (string | null)[]) => [...new Set(keys.flatMap((key) => (key && articleByLink.get(key)) || []))];
  return { articles, live, articlesFor };
}
type Library = Awaited<ReturnType<typeof readArticles>>;

async function seriesPlaces(ctx: Reader, post: Post) {
  const links = await ctx.db
    .query("seriesPostLinks")
    .withIndex("by_post", (q) => q.eq("postId", post._id))
    .take(MOST_SERIES + 1);
  const places: SeriesPlace[] = [];
  const articles: Id<"v2Posts">[] = [];
  for (const link of links.slice(0, MOST_SERIES)) {
    const [series, entry] = await Promise.all([ctx.db.get(link.seriesId), ctx.db.get(link.entryId)]);
    if (!series || !entry || series.userId !== post.userId || series.brandId !== post.brandId) continue;
    const parsed = readEntry(series, entry);
    if (parsed.kind === "malformed") continue;
    if (parsed.kind === "article") articles.push(parsed.articlePostId);
    places.push({ id: series._id, title: series.title, kind: parsed.kind, order: entry.sequence, revision: series.revision });
  }
  return { places, articles, crowded: links.length > MOST_SERIES };
}

/** The addresses in what a post says. */
const linksIn = (post: Post) => plainLinks(`${post.content}\n${post.linkedinFirstComment ?? ""}`).map((url) => linkKey(url));

/** Which posts can have to do with these articles, from what is known before their own records are read. */
async function mayBeAbout(
  ctx: Reader, articleIds: readonly Id<"v2Posts">[], articlesFor: Library["articlesFor"], shown: readonly { postId?: Id<"v2Posts">; row: Published | null | undefined }[],
) {
  const wanted = new Set(articleIds);
  const named = (articles: readonly Id<"v2Posts">[]) => articles.some((id) => wanted.has(id));
  // An article is linked to its places in a series, and those list the posts that go with it.
  const places = await Promise.all(articleIds.map(async (articleId) => {
    const links = await ctx.db.query("seriesPostLinks").withIndex("by_post", (q) => q.eq("postId", articleId)).take(100);
    return Promise.all(links.map(({ entryId }) => ctx.db.get(entryId)));
  }));
  const ids = new Set<string | undefined>([
    ...places.flat().flatMap((place) => place?.companionPostIds ?? []),
    ...shown.flatMap(({ postId, row }) => (row && named(articlesFor(historyLinkKeys(row))) ? [postId] : [])),
  ]);
  return (post: Post) => ids.has(post._id) || named([...(post.companionLink ? [post.companionLink.articlePostId] : []), ...articlesFor(linksIn(post))]);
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
  { also, since, library, about }: {
    /** Read this post too, however old it is. */
    also?: Id<"v2Posts"> | null;
    /** Only what is out or planned from this moment on. */
    since?: number;
    /** The articles, when they were read already. */
    library?: Library;
    /** List only the posts about these articles. That is far less to read, but it says nothing about what else goes out. */
    about?: readonly Id<"v2Posts">[];
  } = {},
) {
  const now = Date.now();
  const membership = await requireBrandAccess(ctx, userId, brandId);
  const [{ articles, live, articlesFor }, { account, lapsed, foreign, route, destination }, saved, all] = await Promise.all([
    library ?? readArticles(ctx, userId, brandId),
    feedAccount(ctx, userId, brandId),
    readCadence(ctx, userId, brandId),
    ctx.db.query("v2Posts").withIndex("by_user_channel_and_change", (q) => q.eq("userId", userId).eq("brandId", brandId).eq("channelId", "linkedin")).collect(),
  ]);
  const sendable = route.kind === "brand-route" && route.routable && !foreign;
  // The personal profile is posted to by hand, so there it is enough that the account is known.
  const ready = marksArticles(brandId) ? account !== null : sendable;
  const cadence: FeedCadence = {
    ...(saved?.cadence ?? { ...defaultCadence, ...((ready && FIRST_RHYTHM[brandId]) || { perWeek: 0 }), timezone: timezone ?? "UTC" }),
    ...(AVOID[brandId] ? { avoid: AVOID[brandId] } : {}),
  };

  const { rows: recent, receipts, copies, complete: compared } = await recentCopies(ctx, userId, brandId, account);
  const known = await matchMarked(ctx, receipts, recent, account, cadence.timezone);
  // What an article was promoted with counts for as long as it is kept, not only while it could be a repeat.
  const older = account && since === undefined ? await historyRows(ctx, account, 0, now - MATCH_MS).take(OLDER_ROWS + 1) : [];
  const out = [...recent, ...older.slice(0, OLDER_ROWS)];
  // The newest one, should a post have gone out twice.
  const joined = new Map([...out].reverse().flatMap((row) => (row.postId ? [[row.postId, row] as const] : [])));
  const [archive, confirmationOf] = await Promise.all([archiveVisibility(ctx, userId, all), openConfirmations(ctx, userId, brandId)]);
  const planned = (post: Post) => dueAt(post) ?? dayAt(post) ?? 0;
  // One that Buffer sent late, or that was posted by hand, can have an old date or none.
  const lately = new Set<string>();
  if (since !== undefined) {
    const old = new Set(all.filter((post) => planned(post) < since).map(({ _id }) => _id));
    await Promise.all(copies.map(async ({ postId, read }) => {
      if (postId && old.has(postId) && ((await read(ctx))?.sentAt ?? 0) >= since) lately.add(postId);
    }));
  }
  const from = (post: Post) => (lately.has(post._id) ? now : planned(post));
  // What the owner put away takes no room here. Only its own panel still reads it.
  const linkedIn = all.filter((post) => (post.archivedAt === undefined || post._id === also) && (since === undefined || from(post) >= since))
    .sort((a, b) => (since !== undefined ? Math.abs(from(a) - now) - Math.abs(from(b) - now) : distance(a, now) - distance(b, now)) || b._creationTime - a._creationTime);
  const most = since === undefined ? MOST_POSTS : MOST_NEAR;
  const complete = linkedIn.length <= most && compared;
  const wanted = about && await mayBeAbout(ctx, about, articlesFor, [
    ...out.map((row) => ({ postId: row.postId, row })), ...receipts.map(({ _id, postId }) => ({ postId, row: known.get(_id)?.row })),
  ]);
  const entries = await Promise.all(
    linkedIn.filter((post, index) => (index < most && (!wanted || wanted(post))) || post._id === also).map(async (post): Promise<FeedEntry> => {
      const [evidence, { places, articles: planned, crowded }] = await Promise.all([
        loadDispatchEvidence(ctx, post), seriesPlaces(ctx, post),
      ]);
      const dispatch = dispatchClass(evidence);
      const receipt = evidence.manualReceipt;
      const marked = receipt && (known.get(receipt._id) ?? (await resolveReceipt(ctx, receipt, account)));
      const published = marked?.row ?? joined.get(post._id) ?? null;
      const intent = evidence.latestIntent;
      const provider = evidence.providerStates.find((state) => !state.simulated && state.status !== "not-submitted") ?? null;
      const open = ["unsent", "failed", "simulated", "reserved", "withdrawn"].includes(dispatch);
      const archived = blockedMessage(archive.blocked, [post._id]);
      const question = open && !archived && post.content.trim() ? await unansweredMatch(ctx, post, copies) : null;
      const attempts = evidence.attempts.filter((attempt) => attempt.providerId === "buffer").reverse();
      const held = scheduleHold(evidence.providerStates[0] ?? null, { rows: attempts, overflow: attempts.length > 100 }) !== null;
      const found = open && !archived ? await confirmationOf(post) : null;
      // An answer on the page counts at once, also when the next look at the waiting posts is an hour away.
      const confirmation = found?.hold?.check === "already-published" && !question ? { ...found, hold: null } : found;
      const due = dueAt(post);
      const missed = dispatch === "failed" && due !== null && due <= now && (await confirmedSince(ctx, post, attempts));
      const running = attempts.filter((attempt) => attempt.status === "pending").map((attempt) => attempt.createdAt);
      const facts: FeedFacts = {
        now,
        // A repeat of a post that is listed anyway has nothing left to do.
        hidden: Boolean(marked?.repeat) || archive.hidden.has(post._id) ||
          (!marked && (["pending", "rejected"].includes(post.variantReviewStatus ?? "") || intent?.placement === "unplaced")),
        approved: post.approvalState === "approved",
        postStatus: post.status,
        dispatch,
        provider,
        dueAt: due,
        dayAt: dayAt(post),
        // An imported post is joined by Buffer's own id, so it proves this one is out.
        publishedAt: marked?.at ?? published?.sentAt ?? null,
        asked: question !== null,
        held,
        sendingSince: running.length ? Math.max(...running) : null,
        confirmed: missed ? "missed" : !confirmation || confirmation.changed ? null : confirmation.hold ? "stuck" : "waiting",
      };
      return {
        post, evidence, intent, published, marked, question, confirmation, series: places, crowded, archived, held,
        articles: [...new Set([
          ...(post.companionLink ? [post.companionLink.articlePostId] : []), ...planned,
          ...articlesFor(linksIn(post)),
          // What is on LinkedIn can say more than the draft, also when the owner posted it by hand.
          ...articlesFor(historyLinkKeys(published ?? { text: "", links: [] })),
        ])],
        place: classifyPost(facts), real: classifyPost({ ...facts, hidden: false }),
      };
    }),
  );
  // Posts that the list above already shows. One that is hidden there still went out, so it stays in the history.
  const listed = new Set(entries.flatMap(({ place, published }) => (place.status === "live" && published ? [published._id] : [])));
  const history = recent.filter((row) => !listed.has(row._id));
  return {
    now, userId, brandId, membership, account, lapsed, destination,
    identity: route.kind === "brand-route" ? (route.destinationIdentity ?? null) : null, sendable, cadence,
    cadenceSaved: saved !== null, articles, live, articlesFor, entries, history, out, complete,
    /**
     * Set when LinkedIn has older posts than the ones that were read. These go
     * back far longer than an article rests, so no day depends on the others.
     */
    outSince: older.length > OLDER_ROWS ? out.at(-1)!.sentAt : null,
    /** Put away one by one, the last one first. */
    archived: all.filter((post) => post.archivedAt !== undefined).sort((a, b) => b.archivedAt! - a.archivedAt!),
  };
}
export type Feed = Awaited<ReturnType<typeof loadFeed>>;

/** On a page with single posts, it has to be clear that a series is meant. */
export const archivedWords = (hold: string) =>
  hold === ARCHIVED_MESSAGE ? "This post belongs to an archived series. Restore the series first." : ARCHIVED_POST_MESSAGE;
/** Why the date of a post cannot be another one, or null. */
export function dateHold({ place, intent, evidence, held, archived }: FeedEntry): string | null {
  if (archived) return archivedWords(archived);
  if (place.status === "hidden" || !intent) return "This post cannot get a date here.";
  return held || !allowedTransition("change-date", evidence).allowed ? "This post was already sent, or is being sent." : null;
}
/** Why a post cannot get another date here, or null. The page, its suggestions and the change itself all ask this. */
export function moveHold(entry: FeedEntry): string | null {
  const hold = dateHold(entry);
  if (hold) return hold;
  if (entry.question) return "First say whether this post repeats another one.";
  if (entry.crowded) return "This post is part of too many series to move it here. Change its date in the editor.";
  return null;
}

/**
 * Everything a proposed date was based on: the saved post, its calendar entry,
 * its places in a series, its articles and the account it would go to.
 */
export const moveVersion = (feed: Feed, { post, intent, series, articles }: FeedEntry) =>
  sha256(JSON.stringify([
    postSaveVersion({ post, intent }), intent?._id, articles, feed.account?._id, feed.identity,
    series.map(({ id, order, revision }) => [id, order, revision]),
  ]));

/** What holds a day, as marks on the calendar. */
export function feedItems(feed: Feed, skip: ReadonlySet<string> = new Set()): FeedItem[] {
  const aside = (articles: readonly unknown[]) => (marksArticles(feed.brandId) && !articles.length ? { aside: true } : {});
  return [
    ...feed.entries.flatMap(({ post, place, articles }) => {
      const state = skip.has(post._id) ? null : feedState(place);
      return state ? [{ id: post._id as string, at: place.at!, state, ...aside(articles) }] : [];
    }),
    ...feed.history.map((row) => ({ id: row._id as string, at: row.sentAt, state: "covered" as const, ...aside(feed.articlesFor(historyLinkKeys(row))) })),
  ];
}

/** It is out, on its way, or may be. */
export const wasSent = (status: FeedPlace["status"]) => ["live", "in-buffer", "sending", "needs-check"].includes(status);

/**
 * Every time an article was promoted here, or is about to be. Missed and
 * undated posts never were. A refused one keeps its date until it passes,
 * because it can be sent again. Every imported post counts, also one that the list
 * shows as the same as a marked post: only its own text may name the article.
 * One that was sent and never seen may be out, so it counts, but not as known.
 */
export function promotions(feed: Feed, skip: ReadonlySet<string> = new Set()): Promotion[] {
  return [
    ...feed.entries.flatMap(({ post, published, place, real: { at, status }, articles }) =>
      at !== null && !skip.has(post._id) && (wasSent(status) ||
        // What the list hides gets no date any more, but it can be out all the same.
        (place.status !== "hidden" && (status === "not-confirmed" || status === "confirmed" || (status === "failed" && at > feed.now))))
        ? articles.map((articleId) => ({ articleId, at, repeat: post.repeatsArticle, ids: [post._id, ...(published ? [published._id] : [])], goesWith: post.goesWith, unsure: at <= feed.now && status !== "live" })) : []),
    ...feed.out.flatMap((row) => {
      const articles = feed.articlesFor(historyLinkKeys(row));
      const posts = articles.length ? feed.entries.flatMap(({ post, published }) => (published?._id === row._id ? [post] : [])) : [];
      return articles.map((articleId) => ({
        articleId, at: row.sentAt, ids: [row._id, ...posts.map(({ _id }) => _id)], goesWith: posts.flatMap(({ goesWith }) => goesWith ?? []),
      }));
    }),
  ];
}

/**
 * The same, for this person's other account that posts about the same articles.
 * Only what is near enough to keep a coming day free is read. Without all of
 * that, nobody can say that a day is free.
 */
export async function promotionsElsewhere(ctx: Reader, feed: Feed, about?: readonly Id<"v2Posts">[]): Promise<{ list: Promotion[]; complete: boolean }> {
  const other = otherAccounts[feed.brandId]?.brandId;
  if (!other || !(await isMember(ctx, feed.userId, other))) return { list: [], complete: true };
  const since = feed.now - (ORIGINAL_REST_DAYS + 1) * 86_400_000;
  const there = await loadFeed(ctx, feed.userId, other, feed.cadence.timezone, { since, library: feed, about });
  return { complete: there.complete, list: promotions(there).map(({ articleId, at, ids, goesWith }) => ({ articleId, at, ids, goesWith, elsewhere: true })) };
}

/**
 * What to say when a post would go out too close to another one about the same
 * article, or null. Its own account comes first, because there the rest is
 * longer and the owner decided nothing about the two.
 */
export function tooClose(feed: Feed, { post, articles }: Pick<FeedEntry, "post" | "articles">, at: number, near: readonly Promotion[]) {
  const own = { id: post._id, kind: "missed" as const, articleIds: articles, repeat: post.repeatsArticle, goesWith: post.goesWith };
  const [other] = near.filter((promotion) => restHold(own, at, [promotion]) !== null)
    .sort((a, b) => Number(a.elsewhere ?? false) - Number(b.elsewhere ?? false) || Math.abs(a.at - at) - Math.abs(b.at - at));
  if (!other) return null;
  const weeks = restHold({ ...own, repeat: false }, at, [{ ...other, repeat: false }]) !== null;
  return { at: other.at, within: weeks ? "two weeks" : "60 days", ...(other.elsewhere ? { account: otherAccounts[feed.brandId]!.name } : {}) };
}

/**
 * The same, for a day that the owner chose by hand. They may have a reason, so
 * it is only said and never refused. A post without an article has no such day.
 */
export async function remarkOnDate(ctx: Reader, userId: string, post: Post, { at, noTime }: Pick<FeedPlace, "noTime"> & { at: number }, timezone: string, links = linksIn(post)) {
  if (post.channelId !== "linkedin" || hasPassed(at, Date.now(), noTime)) return null;
  const library = await readArticles(ctx, userId, post.brandId);
  const { articles: planned } = await seriesPlaces(ctx, post);
  const articles = [...new Set([...(post.companionLink ? [post.companionLink.articlePostId] : []), ...planned, ...library.articlesFor(links)])];
  if (!articles.length) return null;
  const feed = await loadFeed(ctx, userId, post.brandId, timezone, { library, about: articles, also: post._id });
  // As in the panel: a post that is out can have no other date, and would be compared with itself.
  const entry = feed.entries.find((entry) => entry.post._id === post._id);
  if (!entry || dateHold(entry)) return null;
  const close = tooClose(feed, { post, articles }, at, await promotionsNear(ctx, feed, post, articles));
  return close && `${closeWords(close, feed.cadence.timezone)} ${keepWords}`;
}
/** Every other post about its articles, on both accounts. One that it may repeat is left out until the owner answers: that may be this post. */
export async function promotionsNear(ctx: Reader, feed: Feed, { _id: postId }: Post, articles: readonly Id<"v2Posts">[]) {
  const question = feed.entries.find(({ post }) => post._id === postId)?.question;
  const alike = new Set<string | undefined>(question ? [question.id, question.postId] : []);
  return [...promotions(feed, new Set([postId])), ...(await promotionsElsewhere(ctx, feed, articles)).list]
    .filter(({ ids }) => !ids?.some((id) => alike.has(id)));
}

export const feedDay = (feed: Feed, at: number) => localDay(at, feed.cadence.timezone);
