import { ConvexError, v } from "convex/values";
import { safeLinkedInUrl } from "../lib/bufferContracts";
import { articleBrands, marksArticles } from "../lib/feed/accounts";
import { feedAnswer } from "../lib/feed/answer";
import { hasPassed } from "../lib/feed/classify";
import { cadenceProblem, feedWeeks, MOST_DATES } from "../lib/feed/schedule";
import { nearElsewhere, orderCandidates, restHold, suggestForDays, type Candidate, type Promotion } from "../lib/feed/suggest";
import { historyLinkKeys, linkKey, sameLinkedInPost } from "../lib/linkedInLinks";
import { allowedTransition } from "../lib/postDispatchState";
import { effectiveLimit } from "../lib/queueCapacity";
import { closeWords } from "../lib/feed/words";
import { dayAt, dueAt } from "../lib/schedules";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { providerScheduleHold } from "./bufferAttempts";
import { brandTarget } from "./bufferDestinations";
import { inspectMedia, mediaRows } from "./bufferMedia";
import { topUpsOn } from "./bufferLiveChecks";
import { audit, brandIdValidator, requireBrandAccess, requireUserId } from "./campaignAccess";
import {
  archivedWords, dateHold, feedDay, feedItems, loadFeed, moveHold, moveVersion, promotions, promotionsElsewhere, promotionsNear, readCadence, remarkOnDate, tooClose,
  type Feed, type FeedEntry, type Published,
} from "./feedModel";
import { feedCadenceValidator, publishedIdValidator } from "./feedTables";
import { linkedInAccountFor } from "./linkedInLink";
import { getOwnedPost } from "./ownedPost";
import { archiveProblem } from "./postArchive";
import { archiveHold, ARCHIVED_POST_MESSAGE } from "./seriesArchive";
import { loadDispatchEvidence } from "./postDispatchEvidence";
import { manualPublication, receiptVersion } from "./markedByHand";
import {
  importedCopy, markedCopy, matchTexts, recentCopies, seenVersion, sentCopy, sentText, type PublishedCopy,
} from "./publicationHold";
import { writeSchedule } from "./publishing";
import { queueCapacity } from "./queuePlanning";

const refuse = (message: string, postId?: Id<"v2Posts">) =>
  new ConvexError({ code: "FEED_REFUSED", message, ...(postId ? { postId } : {}) });

const clip = (text: string, length: number) => {
  const plain = text.replace(/\s+/g, " ").trim();
  return plain.length <= length ? plain : `${plain.slice(0, length).replace(/\s+\S*$/, "")}…`;
};
const firstLine = (text: string) => clip(text.trim().split("\n")[0] || "LinkedIn post", 90);

/** Drafts for an article are numbered in their title. That says nothing to a reader. */
const titleOf = (post: Doc<"v2Posts">) => post.title.trim().replace(/\s+[—–-]\s+LinkedIn(\s+\d+)?$/, "") || firstLine(post.content);

function articleView(feed: Feed, [articleId]: readonly Id<"v2Posts">[]) {
  const article = articleId ? feed.articles.get(articleId) : undefined;
  return article ? { id: article._id, title: article.title, live: feed.live.has(article._id) } : null;
}

function postRow(feed: Feed, entry: FeedEntry) {
  const { post, place, published, question, marked } = entry;
  return {
    kind: "post" as const,
    id: post._id as string,
    title: titleOf(post),
    excerpt: clip(post.content, 200),
    status: place.status,
    need: place.need,
    at: place.at,
    approved: post.approvalState === "approved",
    article: articleView(feed, entry.articles),
    series: entry.series,
    url: marked?.url ?? published?.url ?? null,
    impressions: published?.metrics?.impressions ?? null,
    /** It has a day but no time, so `at` only says which day. */
    noTime: place.noTime ?? false,
    question: question?.id ?? null,
    /** Why a confirmed post cannot go out as it is. */
    hold: place.status === "confirmed" ? entry.confirmation?.hold?.sentence ?? null : null,
    /** Nothing can solve that any more, but another date. */
    tooLate: place.status === "confirmed" && entry.confirmation?.hold?.check === "too-late",
    /** What changed after it was confirmed, so that it has to be confirmed again. */
    changed: place.status === "confirmed" ? null : entry.confirmation?.changed as string[] | undefined ?? null,
    canMove: feed.membership.role !== "viewer" && moveHold(entry) === null,
  };
}
function historyRow(feed: Feed, row: Published) {
  return {
    kind: "linkedin" as const,
    id: row._id as string,
    title: firstLine(row.text),
    excerpt: clip(row.text, 200),
    status: "live" as const,
    need: null,
    at: row.sentAt,
    article: articleView(feed, feed.articlesFor(historyLinkKeys(row))),
    url: row.url ?? null,
    impressions: row.metrics?.impressions ?? null,
  };
}

/**
 * Existing posts that could fill an open day. A part of a sequence is listed
 * but never suggested: its place in the series was planned on purpose.
 */
function candidatesFor(feed: Feed, before: readonly Promotion[]) {
  const list = feed.entries.flatMap((entry) => {
    const { post, place, articles, series } = entry;
    if (!post.content.trim() || moveHold(entry)) return [];
    if (place.status !== "missed" && place.status !== "draft") return [];
    const hold =
      articles.some((id) => !feed.live.has(id)) ? "article" as const
        : series.some((s) => s.kind === "sequence") ? "sequence" as const : null;
    const candidate: Candidate = {
      id: post._id,
      kind: place.status === "missed" ? "missed" : "undated",
      articleIds: articles,
      approved: post.approvalState === "approved",
      at: place.at ?? post.createdAt,
      ...(post.repeatsArticle ? { repeat: true } : {}),
      ...(post.goesWith ? { goesWith: post.goesWith } : {}),
    };
    return [{ candidate, hold }];
  });
  const holds = new Map(list.map(({ candidate, hold }) => [candidate.id, hold]));
  return orderCandidates(list.map(({ candidate }) => candidate), before, feed.now)
    .map((candidate) => ({ ...candidate, hold: holds.get(candidate.id) ?? null }));
}

const wentLive = (article: Doc<"v2Posts">) => dueAt(article) ?? dayAt(article) ?? article.createdAt;
/** The live articles an owner chooses from, the newest first, and which ones they marked. Null where every article counts. */
async function marksOf(ctx: QueryCtx, feed: Feed) {
  if (!marksArticles(feed.brandId)) return null;
  const marks = await ctx.db.query("articleMarks").withIndex("by_user_and_brand", (q) => q.eq("userId", feed.userId).eq("brandId", feed.brandId)).collect();
  const marked = new Set(marks.map(({ articleId }) => articleId));
  return [...feed.articles.values()].filter(({ _id }) => feed.live.has(_id)).sort((a, b) => wentLive(b) - wentLive(a))
    .map(({ _id, title }) => ({ id: _id, title, marked: marked.has(_id) }));
}

/** Live articles that a new post could be written about, and the open days on which that is not too soon. */
function articlesToWriteAbout(
  feed: Feed, openAt: readonly number[], waiting: readonly Candidate[], before: readonly Promotion[], wanted: ReadonlySet<string>,
) {
  if (feed.membership.role === "viewer") return [];
  return [...feed.articles.values()].filter(({ _id }) => feed.live.has(_id) && wanted.has(_id)).map((article) => {
    const known = before.filter(({ articleId, unsure, elsewhere }) => articleId === article._id && !unsure && !elsewhere).map(({ at }) => at);
    const candidate: Candidate = { id: article._id, kind: "promote", articleIds: [article._id], approved: true, at: wentLive(article) };
    const fits = (near: readonly Promotion[]) => openAt.filter((at) => restHold(candidate, at, near) === null);
    const days = fits(before);
    return {
      candidate, id: article._id, title: article.title,
      /** The last time it is known to have been promoted, or will be. */
      lastAt: known.length ? Math.max(...known) : null,
      /** When it has no known post: the day from which that is known, if older posts were not read. */
      outSince: known.length ? null : feed.outSince,
      /** Posts about it that have no day yet. Using those costs nothing. */
      waiting: waiting.filter(({ articleIds }) => articleIds.includes(article._id)).length,
      days,
      /** Days that only fit when the post goes together with these on the owner's other account. */
      together: fits(before.filter(({ elsewhere }) => !elsewhere)).filter((at) => !days.includes(at))
        .map((at) => ({ at, posts: nearElsewhere(candidate, at, before).map((post) => ({ id: post.ids![0], at: post.at })) })),
    };
  });
}

/** One account's feed: what is out, what is coming, what is stuck and what could fill the open days. */
export async function overviewOf(ctx: QueryCtx | MutationCtx, feed: Feed, wanted = 3) {
  // Three whole weeks always contain the next fourteen days.
  const weeks = feedWeeks({
    cadence: feed.cadence, now: feed.now, items: feedItems(feed),
    weeks: Math.min(9, Math.max(3, Math.floor(wanted))),
  });
  const posts = await Promise.all(feed.entries
    .filter(({ place }) => place.status !== "hidden" && place.status !== "cancelled")
    .map(async (entry) => ({ ...postRow(feed, entry), version: await moveVersion(feed, entry) })));
  const items = [...posts, ...feed.history.map((row) => historyRow(feed, row))]
    .sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
  const there = await promotionsElsewhere(ctx, feed);
  const complete = feed.complete && there.complete;
  const before = [...promotions(feed), ...there.list];
  const ordered = candidatesFor(feed, before);
  const marks = await marksOf(ctx, feed);
  const promoted = new Set<string>(marks ? marks.flatMap(({ id, marked }) => (marked ? [id] : [])) : feed.live);
  const openAt = weeks.flatMap((week) => week.days.flatMap((day) => (day.at === null ? [] : [day.at]))).slice(0, MOST_DATES);
  // Something that is not in this picture may have gone out last week.
  const articles = complete ? articlesToWriteAbout(feed, openAt, ordered, before, promoted) : [];
  // A post that exists is always used first. An article only gets a new one when none is left.
  const all = !complete ? [] : suggestForDays({
    openAt,
    candidates: [
      // Where the rhythm is about the marked articles, nothing else takes one of its days.
      ...ordered.filter((c) => !c.hold && (c.approved || c.kind === "missed") && (!marks || c.articleIds.some((id) => promoted.has(id)))),
      ...orderCandidates(articles.filter(({ waiting }) => !waiting).map(({ candidate }) => candidate), before, feed.now),
    ],
    promotions: before,
    now: feed.now,
  });
  const suggestions = all.filter(({ kind }) => kind !== "promote");
  const capacity = feed.sendable ? await queueCapacity(ctx, brandTarget(feed.userId, feed.brandId)) : null;
  return {
    now: feed.now,
    accountName: feed.destination?.displayName ?? feed.account?.channelName ?? null,
    linked: feed.account !== null,
    /** The link was made with an earlier membership. Nothing is sent until it is made again. */
    linkAgain: feed.lapsed,
    /** False when there are more posts than one page can check, here or on the owner's other account. */
    complete,
    sendable: feed.sendable,
    canEdit: feed.membership.role !== "viewer",
    cadence: { ...feed.cadence, saved: feed.cadenceSaved },
    answer: feedAnswer({ now: feed.now, items, weeks, sendable: feed.sendable }),
    weeks,
    items,
    /** Nothing here is counted or sent. */
    archived: feed.archived.map((post) => ({ id: post._id as string, title: titleOf(post) })),
    candidates: ordered,
    suggestions,
    /** Open days that no waiting post fits, and an article to write about. */
    writing: all.filter(({ kind }) => kind === "promote"),
    articles: articles.map(({ id, title, lastAt, outSince, waiting, days, together }) => ({ id, title, lastAt, outSince, waiting, days, together })),
    marks: feed.membership.role === "viewer" ? null : marks,
    buffer: capacity && {
      identity: feed.identity,
      // A check that stopped halfway leaves an empty count behind. That is not zero.
      used: capacity.snapshot?.observation.complete ? capacity.projection.channelUsed + capacity.projection.channelClaims : null,
      // As last seen. A count that is too old to send by still says how many Buffer allows.
      limit: effectiveLimit(capacity.snapshot?.observation.organizationLimit, capacity.constraint?.channelLimit) ?? capacity.constraint?.channelLimit ?? null,
      /** Where the limit comes from: what Buffer allows, and the most the owner wants. */
      allowed: capacity.snapshot?.observation.organizationLimit ?? null,
      ownLimit: capacity.constraint?.channelLimit ?? null,
      checkedAt: capacity.snapshot?.checkedAt ?? null,
      certain: !capacity.projection.unknown,
      /** What is confirmed goes there by itself once there is a place. */
      topUps: topUpsOn(),
    },
  };
}

export const overview = query({
  args: {
    brandId: brandIdValidator,
    weeks: v.optional(v.number()),
    /** Used until a posting rhythm is saved. */
    timezone: v.optional(v.string()),
    /** Changes when time alone makes the last answer old. */
    refreshKey: v.optional(v.number()),
  },
  handler: async (ctx, { brandId, weeks, timezone }) =>
    overviewOf(ctx, await loadFeed(ctx, await requireUserId(ctx), brandId, timezone), weeks),
});

/**
 * What goes out with a post. Whoever may read the post also learns how many
 * images it has. The images themselves are for its editors, here as in the editor.
 */
async function imagesOf(ctx: QueryCtx, post: Doc<"v2Posts">, canEdit: boolean) {
  const rows = await mediaRows(ctx, post);
  if (!canEdit) return { count: rows.length, problem: null, list: null };
  const { reason } = await inspectMedia(ctx, post, rows);
  return {
    count: rows.length,
    /** Why it cannot be sent with these images. */
    problem: reason ?? null,
    list: await Promise.all(rows.map(async ({ _id, storageId, fileName, altText, decorative, width, height }) => ({
      id: _id, fileName, altText: altText?.trim() || null, decorative, width, height, url: await ctx.storage.getUrl(storageId),
    }))),
  };
}

/** Everything about one post, for the side panel. Works for Resonate posts and imported ones. */
export const detail = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const userId = await requireUserId(ctx);
    const postId = ctx.db.normalizeId("v2Posts", id);
    const historyId = ctx.db.normalizeId("linkedInPosts", id);
    const stored = postId ? await ctx.db.get(postId) : historyId ? await ctx.db.get(historyId) : null;
    if (!stored || stored.userId !== userId) return null;
    const feed = await loadFeed(ctx, userId, stored.brandId, undefined, { also: postId });
    const entry = feed.entries.find(({ post }) => post._id === postId);
    const published = feed.history.find((row) => row._id === historyId) ?? null;
    if (!entry && !published) return null;
    const row = entry ? postRow(feed, entry) : historyRow(feed, published!);
    const question = entry?.question ?? null;
    const canEdit = feed.membership.role !== "viewer";
    // Only a date that is still ahead, and can still be another one, is worth a remark. The post it may repeat is left out: that may be this one.
    const close = entry?.articles.length && entry.place.at !== null && !hasPassed(entry.place.at, feed.now, entry.place.noTime) && canEdit && dateHold(entry) === null
      ? tooClose(feed, entry, entry.place.at, (await promotionsNear(ctx, feed, entry.post, entry.articles)).filter(({ ids }) => !question || !ids?.includes(question.id))) : null;
    const article = row.article ? feed.articles.get(row.article.id) : undefined;
    const others = article
      ? [
          ...feed.entries
            .filter((e) => e.articles.includes(article._id) && !["hidden", "cancelled"].includes(e.place.status))
            .map((e) => postRow(feed, e)),
          ...feed.history.filter((r) => feed.articlesFor(historyLinkKeys(r)).includes(article._id)).map((r) => historyRow(feed, r)),
        ]
          .filter((other) => other.id !== id)
          .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
          .map(({ id, kind, title, status, at, url }) => ({ id, kind, title, status, at, url }))
      : [];
    return {
      ...row,
      question: question && {
        id: question.id, text: question.text, at: question.sentAt, url: question.url ?? null,
        impressions: question.impressions, coming: question.coming, seen: await seenVersion(entry!.post, question),
        /** Another post in Resonate that it went out from. */
        from: feed.entries.flatMap(({ post }) => (post._id === question.postId ? [titleOf(post)] : []))[0] ?? null,
      },
      /** Sent back with an answer, so it only counts for the text that was shown. */
      seen: entry ? await seenVersion(entry.post, null) : null,
      version: entry ? await moveVersion(feed, entry) : null,
      timezone: feed.cadence.timezone,
      canEdit,
      /** Another post about the same article is close to its date. The page says it, because it knows the time zone. */
      tooClose: close,
      /** Null for what was found on LinkedIn: nobody here knows its images. */
      images: entry ? await imagesOf(ctx, entry.post, canEdit) : null,
      /** Set when this one post was put away. */
      archivedAt: entry?.post.archivedAt ?? null,
      canArchive: entry !== undefined && canEdit && !entry.archived && (await archiveProblem(ctx, entry.post, entry.evidence)) === null,
      text: entry ? sentText(entry.post) : published!.text,
      /** Resonate wrote it. The owner may have changed it since. */
      written: entry?.post.repeatsArticle ?? false,
      firstComment: entry?.post.linkedinFirstComment?.trim() || null,
      /** Set when the owner marked it as posted. Sent back to undo exactly that record. */
      receipt: entry?.evidence.manualReceipt ? await receiptVersion(entry.evidence.manualReceipt) : null,
      articleUrl: article?.blogArtifact?.canonicalUrl ?? null,
      others,
    };
  },
});

/** What to know about a day that is being chosen in the editor. Null when there is nothing to say. */
export const dateRemark = query({
  args: {
    postId: v.id("v2Posts"), scheduledDate: v.string(), scheduledTime: v.optional(v.string()), timezone: v.string(),
    /** The addresses in the text as it is in the editor, which may not be saved yet. */
    links: v.optional(v.array(v.string())),
  },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { postId, links, ...schedule }) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, postId);
    const due = dueAt(schedule);
    const at = due ?? dayAt(schedule);
    return at === null ? null : remarkOnDate(ctx, userId, post, { at, ...(due === null ? { noTime: true } : {}) }, schedule.timezone, links?.map((link) => linkKey(link)));
  },
});

export const saveCadence = mutation({
  args: { brandId: brandIdValidator, cadence: feedCadenceValidator },
  returns: v.null(),
  handler: async (ctx, { brandId, cadence }) => {
    const userId = await requireUserId(ctx);
    if ((await requireBrandAccess(ctx, userId, brandId)).role === "viewer")
      throw refuse("Changing the posting rhythm needs an editor.");
    const problem = cadenceProblem(cadence);
    if (problem) throw refuse(problem);
    const old = await readCadence(ctx, userId, brandId);
    const value = { cadence: { ...cadence, weekdays: [...cadence.weekdays].sort() }, updatedAt: Date.now() };
    if (old) await ctx.db.patch(old._id, value);
    else await ctx.db.insert("feedCadences", { userId, brandId, ...value });
    await audit(ctx, {
      userId, brandId, action: "feed.cadence_saved", summary: "Changed how often this account should post.",
    });
    return null;
  },
});

/** "This one is good enough for my own profile", or not any more. */
export const markArticle = mutation({
  args: { brandId: brandIdValidator, articleId: v.id("v2Posts"), marked: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { brandId, articleId, marked }) => {
    const userId = await requireUserId(ctx);
    if ((await requireBrandAccess(ctx, userId, brandId)).role === "viewer") throw refuse("Marking articles needs an editor.");
    const old = await ctx.db.query("articleMarks")
      .withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId).eq("articleId", articleId)).first();
    if (!marked && old) await ctx.db.delete(old._id);
    if (!marked || old) return null;
    const article = await ctx.db.get(articleId);
    if (!marksArticles(brandId) || article?.userId !== userId || article.channelId !== "corvo-blog" || !articleBrands(brandId).includes(article.brandId))
      throw refuse("This article cannot be marked for this account.");
    await requireBrandAccess(ctx, userId, article.brandId);
    await ctx.db.insert("articleMarks", { userId, brandId, articleId });
    return null;
  },
});

/**
 * Give several posts a date at once. Every row is checked, then the calendar
 * as it would be afterwards, before anything is written. One problem saves nothing.
 */
export const acceptDates = mutation({
  args: {
    brandId: brandIdValidator,
    timezone: v.string(),
    moves: v.array(v.object({
      postId: v.id("v2Posts"),
      expectedVersion: v.string(),
      scheduledDate: v.string(),
      scheduledTime: v.string(),
    })),
  },
  returns: v.object({ moved: v.number() }),
  handler: async (ctx, { brandId, timezone, moves }) => {
    const userId = await requireUserId(ctx);
    const feed = await loadFeed(ctx, userId, brandId, timezone);
    if (feed.membership.role === "viewer") throw refuse("Changing dates needs an editor.");
    const there = await promotionsElsewhere(ctx, feed);
    if (!feed.complete || !there.complete) throw refuse("There are more posts than can be checked at once. Change dates in the editor.");
    const moving = new Set<string>(moves.map((move) => move.postId));
    if (!moves.length || moves.length > MOST_DATES || moving.size !== moves.length)
      throw refuse(`Choose 1 to ${MOST_DATES} different posts.`);

    const planned = [];
    for (const { postId, expectedVersion, scheduledDate, scheduledTime } of moves) {
      const entry = feed.entries.find(({ post }) => post._id === postId);
      if (!entry?.intent) throw refuse(feed.archived.some(({ _id }) => _id === postId) ? ARCHIVED_POST_MESSAGE : "This post cannot get a date here.", postId);
      const hold = moveHold(entry);
      if (hold) throw refuse(hold, postId);
      if (expectedVersion !== (await moveVersion(feed, entry)))
        throw refuse("This post changed since the dates were proposed. Look at it again.", postId);
      const at = dueAt({ scheduledDate, scheduledTime, timezone });
      if (at === null) throw refuse("Choose a valid date and time.", postId);
      if (at <= feed.now) throw refuse("Choose a time in the future.", postId);
      planned.push({ entry, intent: entry.intent, at, schedule: { scheduledDate, scheduledTime, timezone } });
    }

    const taken = new Set(feedItems(feed, moving).filter((i) => i.state !== "past").map((i) => feedDay(feed, i.at)));
    const rested = [...promotions(feed, moving), ...there.list];
    for (const row of planned) {
      const { post, articles, series } = row.entry;
      const day = feedDay(feed, row.at);
      if (taken.has(day)) throw refuse("Another post already goes out on that day.", post._id);
      taken.add(day);
      for (const article of articles.flatMap((id) => (feed.live.has(id) ? [] : feed.articles.get(id) ?? []))) {
        // A date that has passed without the page going live is no promise either.
        const goesLive = dueAt(article);
        if (goesLive === null || goesLive <= feed.now || goesLive > row.at)
          throw refuse("Its article will not be live by then.", post._id);
      }
      const near: Promotion[] = [
        ...rested,
        ...planned.flatMap((other) =>
          other === row ? [] : other.entry.articles.map((articleId) => ({ articleId, at: other.at }))),
      ];
      const close = tooClose(feed, row.entry, row.at, near);
      const words = close && closeWords(close, feed.cadence.timezone);
      if (words) throw refuse(close.account ? `${words} If the two belong together, set this date in the editor.` : words, post._id);
      for (const own of series.filter((s) => s.kind === "sequence"))
        for (const other of feed.entries) {
          const place = other.series.find((s) => s.id === own.id);
          const at = planned.find((p) => p.entry === other)?.at ??
            (["hidden", "cancelled", "missed"].includes(other.place.status) ? null : other.place.at);
          if (place && at !== null && other !== row.entry && (place.order < own.order ? at >= row.at : at <= row.at))
            throw refuse("That day puts this part of the series out of order.", post._id);
        }
    }
    for (const { entry, intent, schedule } of planned) await writeSchedule(ctx, entry.post, intent, schedule);
    return { moved: planned.length };
  },
});

/** A post this person may answer about, with a sentence the page can show when it is archived. */
async function answerable(ctx: QueryCtx, userId: string, postId: Id<"v2Posts">) {
  const post = await getOwnedPost(ctx, userId, postId, "editor-read");
  const hold = await archiveHold(ctx, post);
  if (hold) throw refuse(archivedWords(hold), postId);
  return post;
}

/** The published post an answer is about, if it is this person's, on this account and still what it was. */
async function publishedCopy(ctx: QueryCtx, post: Doc<"v2Posts">, id: PublishedCopy["id"]) {
  const mine = (row: { userId: string; brandId: string } | null) => row?.userId === post.userId && row.brandId === post.brandId;
  const receiptId = ctx.db.normalizeId("manualPublications", id);
  if (receiptId) {
    const receipt = await ctx.db.get(receiptId);
    if (!receipt || !mine(receipt)) throw refuse("That post is no longer marked as published.", post._id);
    return markedCopy(ctx, receipt, await linkedInAccountFor(ctx, post.userId, post.brandId));
  }
  const attemptId = ctx.db.normalizeId("v2PublishAttempts", id);
  if (attemptId) {
    const attempt = await ctx.db.get(attemptId);
    const copy = attempt && mine({ userId: attempt.userId, brandId: attempt.submissionSnapshot.brandId }) ? await sentCopy(ctx, attempt) : null;
    if (!copy) throw refuse("That post is no longer going out.", post._id);
    return copy;
  }
  const account = await linkedInAccountFor(ctx, post.userId, post.brandId);
  const row = await ctx.db.get(id as Id<"linkedInPosts">);
  if (!account || !row || row.userId !== post.userId ||
      row.organizationId !== account.organizationId || row.channelId !== account.channelId)
    throw refuse("That LinkedIn post is not on this account.", post._id);
  return importedCopy(row);
}

/**
 * What is already known to be at this address. An older post is found by the
 * next import instead.
 */
async function atAddress(ctx: QueryCtx, post: Doc<"v2Posts">, url: string) {
  const { copies } = await recentCopies(ctx, post.userId, post.brandId, await linkedInAccountFor(ctx, post.userId, post.brandId));
  for (const { read } of copies) {
    const copy = await read(ctx);
    if (copy && sameLinkedInPost(copy.url, url)) return copy;
  }
  return null;
}

async function saidDifferent(ctx: QueryCtx, post: Doc<"v2Posts">, copy: PublishedCopy) {
  const answers = await ctx.db.query("postedAnswers").withIndex("by_post", (q) => q.eq("postId", post._id)).collect();
  return answers.some((answer) => answer.publishedId === copy.id && JSON.stringify(answer.texts) === JSON.stringify(matchTexts(post, copy)));
}

/** The answer was given for this text. Editing the draft, or a newer import, asks again. */
async function assertSeen(post: Doc<"v2Posts">, copy: PublishedCopy | null, seen: string) {
  if (seen !== (await seenVersion(post, copy)))
    throw refuse("The text changed since you opened this. Look at it again.", post._id);
}

/** "I posted this myself." From now on Resonate never sends it. */
export const markPosted = mutation({
  args: {
    postId: v.id("v2Posts"),
    seen: v.string(),
    /** The published post it turned out to be, or when and where it went out. */
    publishedId: v.optional(publishedIdValidator),
    at: v.optional(v.number()),
    url: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx: MutationCtx, args) => {
    const userId = await requireUserId(ctx);
    const post = await answerable(ctx, userId, args.postId);
    if (post.channelId !== "linkedin") throw refuse("Only LinkedIn posts can be marked as posted.", post._id);
    if (await manualPublication(ctx, post._id)) return null;
    const url = args.url?.trim() ? safeLinkedInUrl(args.url.trim()) : undefined;
    if (args.url?.trim() && !url) throw refuse("Paste the address of the post on LinkedIn.", post._id);
    // The same rule as a new date: a post that is out, or may still go out, keeps its own record.
    const evidence = await loadDispatchEvidence(ctx, post);
    if (!allowedTransition("change-date", evidence).allowed || (await providerScheduleHold(ctx, post._id)))
      throw refuse("Buffer has a record of sending this post. Check that first.", post._id);
    const chosen = args.publishedId ? await publishedCopy(ctx, post, args.publishedId) : null;
    await assertSeen(post, chosen, args.seen);
    if (chosen?.coming) throw refuse("That post has not gone out yet.", post._id);
    const copy = chosen ?? (url ? await atAddress(ctx, post, url) : null);
    // Two drafts can both be the post that went out, but only the owner can say so. An address alone does not.
    if (!chosen && copy?.postId && copy.postId !== post._id && (await ctx.db.get(copy.postId)))
      throw refuse("That LinkedIn post already belongs to another post in Resonate.", post._id);
    if (!chosen && copy && (await saidDifferent(ctx, post, copy)))
      throw refuse("You said that LinkedIn post is a different one. Check the address.", post._id);
    const at = copy?.sentAt ?? args.at;
    if (at === undefined || !Number.isFinite(at) || at > Date.now() + 5 * 60_000 || at < Date.UTC(2010, 0, 1))
      throw refuse("Choose the day it went out.", post._id);
    const now = Date.now();
    await ctx.db.insert("manualPublications", {
      userId, brandId: post.brandId, postId: post._id, text: sentText(post), at, url: copy?.url ?? url,
      publishedId: copy?.id, previousStatus: post.status,
    });
    // Nothing will be sent for this post, so it must not keep a place in Buffer.
    for (const slot of evidence.reservations)
      if (slot.status === "reserved") await ctx.db.patch(slot._id, { status: "released", actor: userId, updatedAt: now });
    await ctx.db.patch(post._id, { status: "published", updatedAt: now });
    await audit(ctx, {
      userId, brandId: post.brandId, postId: post._id, action: "feed.marked_posted",
      summary: "Marked as published on LinkedIn by hand.",
    });
    return null;
  },
});

/** Undo "I posted this myself", for the record that was on the screen. No other post changes its state. */
export const undoPosted = mutation({
  args: { postId: v.id("v2Posts"), receipt: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await answerable(ctx, userId, args.postId);
    const receipt = await manualPublication(ctx, post._id);
    if (!receipt) return null;
    if (args.receipt !== (await receiptVersion(receipt)))
      throw refuse("This record changed since you opened it. Look at it again.", post._id);
    // Posts marked as the same one point at this record. The first of them takes its place. It has
    // the same address, so an import can still find the publication.
    const [heir, ...others] = await ctx.db.query("manualPublications").withIndex("by_published", (q) => q.eq("publishedId", receipt._id)).collect();
    if (heir) await ctx.db.patch(heir._id, { publishedId: receipt.publishedId });
    for (const other of others) await ctx.db.patch(other._id, { publishedId: receipt.publishedId ?? heir._id });
    await ctx.db.delete(receipt._id);
    // Only take back what marking changed. A record that arrived meanwhile stays.
    const before = receipt.previousStatus as Doc<"v2Posts">["status"];
    const evidence = await loadDispatchEvidence(ctx, { ...post, status: before });
    if (post.status === "published" && allowedTransition("change-date", evidence).allowed)
      await ctx.db.patch(post._id, { status: before, updatedAt: Date.now() });
    await audit(ctx, {
      userId, brandId: post.brandId, postId: post._id, action: "feed.unmarked_posted",
      summary: "No longer marked as published by hand.",
    });
    return null;
  },
});

/** "These are two different posts." Remembered until either text changes. */
export const keepSeparate = mutation({
  args: { postId: v.id("v2Posts"), publishedId: publishedIdValidator, seen: v.string() },
  returns: v.null(),
  handler: async (ctx, { postId, publishedId, seen }) => {
    const userId = await requireUserId(ctx);
    const post = await answerable(ctx, userId, postId);
    const copy = await publishedCopy(ctx, post, publishedId);
    await assertSeen(post, copy, seen);
    const old = (await ctx.db.query("postedAnswers").withIndex("by_post", (q) => q.eq("postId", postId)).collect())
      .find((answer) => answer.publishedId === publishedId);
    const texts = matchTexts(post, copy);
    if (old) await ctx.db.patch(old._id, { texts });
    else await ctx.db.insert("postedAnswers", { userId, postId, publishedId, texts });
    return null;
  },
});
