import { ConvexError, v } from "convex/values";
import { safeLinkedInUrl } from "../lib/bufferContracts";
import { feedAnswer } from "../lib/feed/answer";
import { cadenceProblem, feedWeeks, MOST_DATES } from "../lib/feed/schedule";
import { orderCandidates, restHold, suggestForDays, type Candidate } from "../lib/feed/suggest";
import { linkKey } from "../lib/linkedInLinks";
import { allowedTransition } from "../lib/postDispatchState";
import { currentChannelLimit } from "../lib/queueCapacity";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { providerScheduleHold } from "./bufferAttempts";
import { brandTarget } from "./bufferDestinations";
import { audit, brandIdValidator, requireBrandAccess, requireUserId } from "./campaignAccess";
import {
  dueAt, feedDay, feedItems, loadFeed, moveHold, moveVersion, promotions, readCadence,
  type Feed, type FeedEntry, type Published,
} from "./feedModel";
import { feedCadenceValidator } from "./feedTables";
import { historyLinkKeys, linkedInAccountFor } from "./linkedInHistory";
import { getOwnedPost } from "./ownedPost";
import { loadDispatchEvidence } from "./postDispatchEvidence";
import { manualPublication, matchTexts, seenVersion, sentText } from "./publicationHold";
import { writeSchedule } from "./publishing";
import { queueCapacity } from "./queuePlanning";

const refuse = (message: string, postId?: Id<"v2Posts">) =>
  new ConvexError({ code: "FEED_REFUSED", message, ...(postId ? { postId } : {}) });

const clip = (text: string, length: number) => {
  const plain = text.replace(/\s+/g, " ").trim();
  return plain.length <= length ? plain : `${plain.slice(0, length).replace(/\s+\S*$/, "")}…`;
};
const firstLine = (text: string) => clip(text.trim().split("\n")[0] || "LinkedIn post", 90);

function articleView(feed: Feed, articleId: Id<"v2Posts"> | null) {
  const article = articleId ? feed.articles.get(articleId) : undefined;
  return article ? { id: article._id, title: article.title, live: feed.live.has(article._id) } : null;
}

function postRow(feed: Feed, entry: FeedEntry) {
  const { post, place, published, question, evidence } = entry;
  return {
    kind: "post" as const,
    id: post._id as string,
    title: post.title.trim() || firstLine(post.content),
    excerpt: clip(post.content, 200),
    status: place.status,
    need: place.need,
    at: place.at,
    approved: post.approvalState === "approved",
    article: articleView(feed, entry.articleId),
    series: entry.series,
    url: evidence.manualReceipt?.url ?? published?.url ?? null,
    impressions: published?.metrics?.impressions ?? null,
    question: question?._id ?? null,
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
    article: articleView(feed, feed.articleFor(historyLinkKeys(row))),
    url: row.url ?? null,
    impressions: row.metrics?.impressions ?? null,
  };
}

/**
 * Existing posts that could fill an open day. A part of a sequence is listed
 * but never suggested: its place in the series was planned on purpose.
 */
function candidatesFor(feed: Feed) {
  const list = feed.entries.flatMap((entry) => {
    const { post, place, articleId, series } = entry;
    if (!post.content.trim() || moveHold(entry)) return [];
    if (place.status !== "missed" && place.status !== "draft") return [];
    const hold =
      articleId && !feed.live.has(articleId) ? "article" as const
        : series.some((s) => s.kind === "sequence") ? "sequence" as const : null;
    const candidate: Candidate = {
      id: post._id,
      kind: place.status === "missed" ? "missed" : "undated",
      articleId,
      approved: post.approvalState === "approved",
      at: place.at ?? post.createdAt,
    };
    return [{ candidate, hold }];
  });
  const before = promotions(feed);
  const holds = new Map(list.map(({ candidate, hold }) => [candidate.id, hold]));
  return {
    before,
    ordered: orderCandidates(list.map(({ candidate }) => candidate), before, feed.now)
      .map((candidate) => ({ ...candidate, hold: holds.get(candidate.id) ?? null })),
  };
}

/** One account's feed: what is out, what is coming, what is stuck and what could fill the open days. */
export const overview = query({
  args: {
    brandId: brandIdValidator,
    weeks: v.optional(v.number()),
    /** Used until a posting rhythm is saved. */
    timezone: v.optional(v.string()),
    /** Changes when time alone makes the last answer old. */
    refreshKey: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const feed = await loadFeed(ctx, userId, args.brandId, args.timezone);
    // Three whole weeks always contain the next fourteen days.
    const weeks = feedWeeks({
      cadence: feed.cadence, now: feed.now, items: feedItems(feed),
      weeks: Math.min(9, Math.max(3, Math.floor(args.weeks ?? 3))),
    });
    const posts = await Promise.all(feed.entries
      .filter(({ place }) => place.status !== "hidden" && place.status !== "cancelled")
      .map(async (entry) => ({ ...postRow(feed, entry), version: await moveVersion(feed, entry) })));
    const items = [...posts, ...feed.history.map((row) => historyRow(feed, row))]
      .sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
    const { ordered, before } = candidatesFor(feed);
    const suggestions = suggestForDays({
      openAt: weeks.flatMap((week) => week.days.flatMap((day) => (day.at === null ? [] : [day.at]))).slice(0, MOST_DATES),
      candidates: ordered.filter((c) => !c.hold && (c.approved || c.kind === "missed")),
      promotions: before,
      now: feed.now,
    });
    const capacity = feed.sendable ? await queueCapacity(ctx, brandTarget(userId, args.brandId)) : null;
    return {
      now: feed.now,
      accountName: feed.destination?.displayName ?? feed.account?.channelName ?? null,
      linked: feed.account !== null,
      /** The link was made with an earlier membership. Nothing is sent until it is made again. */
      linkAgain: feed.lapsed,
      /** False when this account has more posts than one page can check. */
      complete: feed.complete,
      sendable: feed.sendable,
      canEdit: feed.membership.role !== "viewer",
      cadence: { ...feed.cadence, saved: feed.cadenceSaved },
      answer: feedAnswer({ now: feed.now, items, weeks }),
      weeks,
      items,
      candidates: ordered,
      suggestions,
      buffer: capacity && {
        identity: feed.identity,
        used: capacity.snapshot ? capacity.projection.channelUsed + capacity.projection.channelClaims : null,
        limit: currentChannelLimit(capacity.constraint) ?? null,
        checkedAt: capacity.snapshot?.checkedAt ?? null,
        certain: !capacity.projection.unknown,
      },
    };
  },
});

/** Everything about one post, for the side panel. Works for Resonate posts and imported ones. */
export const detail = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const userId = await requireUserId(ctx);
    const postId = ctx.db.normalizeId("v2Posts", id);
    const historyId = ctx.db.normalizeId("linkedInPosts", id);
    const stored = postId ? await ctx.db.get(postId) : historyId ? await ctx.db.get(historyId) : null;
    if (!stored || stored.userId !== userId) return null;
    const feed = await loadFeed(ctx, userId, stored.brandId);
    const entry = feed.entries.find(({ post }) => post._id === postId);
    const published = feed.history.find((row) => row._id === historyId) ?? null;
    if (!entry && !published) return null;
    const row = entry ? postRow(feed, entry) : historyRow(feed, published!);
    const question = entry?.question ?? null;
    const article = row.article ? feed.articles.get(row.article.id) : undefined;
    const others = article
      ? [
          ...feed.entries
            .filter((e) => e.articleId === article._id && !["hidden", "cancelled"].includes(e.place.status))
            .map((e) => postRow(feed, e)),
          ...feed.history.filter((r) => feed.articleFor(historyLinkKeys(r)) === article._id).map((r) => historyRow(feed, r)),
        ]
          .filter((other) => other.id !== id)
          .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
          .map(({ id, kind, title, status, at, url }) => ({ id, kind, title, status, at, url }))
      : [];
    return {
      ...row,
      question: question && {
        id: question._id, text: question.text, at: question.sentAt, url: question.url ?? null,
        impressions: question.metrics?.impressions ?? null, seen: await seenVersion(entry!.post, question),
      },
      /** Sent back with an answer, so it only counts for the text that was shown. */
      seen: entry ? await seenVersion(entry.post, null) : null,
      version: entry ? await moveVersion(feed, entry) : null,
      timezone: feed.cadence.timezone,
      canEdit: feed.membership.role !== "viewer",
      text: entry ? sentText(entry.post) : published!.text,
      firstComment: entry?.post.linkedinFirstComment?.trim() || null,
      markedByHand: Boolean(entry?.evidence.manualReceipt),
      articleUrl: article?.blogArtifact?.canonicalUrl ?? null,
      others,
    };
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
    if (!feed.complete) throw refuse("This account has more posts than can be checked at once. Change dates in the editor.");
    const moving = new Set<string>(moves.map((move) => move.postId));
    if (!moves.length || moves.length > MOST_DATES || moving.size !== moves.length)
      throw refuse(`Choose 1 to ${MOST_DATES} different posts.`);

    const planned = [];
    for (const { postId, expectedVersion, scheduledDate, scheduledTime } of moves) {
      const entry = feed.entries.find(({ post }) => post._id === postId);
      if (!entry?.intent) throw refuse("This post cannot get a date here.", postId);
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
    const rested = promotions(feed, moving);
    for (const row of planned) {
      const { post, articleId, series } = row.entry;
      const day = feedDay(feed, row.at);
      if (taken.has(day)) throw refuse("Another post already goes out on that day.", post._id);
      taken.add(day);
      const article = articleId ? feed.articles.get(articleId) : undefined;
      if (article && !feed.live.has(article._id)) {
        // A date that has passed without the page going live is no promise either.
        const goesLive = dueAt(article);
        if (goesLive === null || goesLive <= feed.now || goesLive > row.at)
          throw refuse("Its article will not be live by then.", post._id);
      }
      const near = [
        ...rested,
        ...planned.flatMap((other) =>
          other !== row && other.entry.articleId ? [{ articleId: other.entry.articleId as string, at: other.at }] : []),
      ];
      if (restHold({ kind: "missed", articleId }, row.at, near) !== null)
        throw refuse("Another post promotes the same article within two weeks of that day.", post._id);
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

/** An imported post on the same account as this Resonate post. */
async function accountRow(ctx: QueryCtx, post: Doc<"v2Posts">, id: Id<"linkedInPosts">) {
  const account = await linkedInAccountFor(ctx, post.userId, post.brandId);
  const row = await ctx.db.get(id);
  if (!account || !row || row.userId !== post.userId ||
      row.organizationId !== account.organizationId || row.channelId !== account.channelId)
    throw refuse("That LinkedIn post is not on this account.", post._id);
  return row;
}

async function sameAddress(ctx: QueryCtx, post: Doc<"v2Posts">, url: string) {
  const account = await linkedInAccountFor(ctx, post.userId, post.brandId);
  if (!account) return null;
  const key = linkKey(url);
  const rows = await ctx.db
    .query("linkedInPosts")
    .withIndex("by_account_and_sent", (q) =>
      q.eq("userId", account.userId).eq("organizationId", account.organizationId).eq("channelId", account.channelId))
    .order("desc")
    .take(500);
  return rows.find((row) => linkKey(row.url) === key) ?? null;
}

/** The answer was given for this text. Editing the draft, or a newer import, asks again. */
async function assertSeen(post: Doc<"v2Posts">, row: Published | null, seen: string) {
  if (seen !== (await seenVersion(post, row)))
    throw refuse("The text changed since you opened this. Look at it again.", post._id);
}

/** "I posted this myself." From now on Resonate never sends it. */
export const markPosted = mutation({
  args: {
    postId: v.id("v2Posts"),
    seen: v.string(),
    /** The imported post it turned out to be, or when and where it went out. */
    linkedInPostId: v.optional(v.id("linkedInPosts")),
    at: v.optional(v.number()),
    url: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx: MutationCtx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    if (post.channelId !== "linkedin") throw refuse("Only LinkedIn posts can be marked as posted.", post._id);
    if (await manualPublication(ctx, post._id)) return null;
    const url = args.url?.trim() ? safeLinkedInUrl(args.url.trim()) : undefined;
    if (args.url?.trim() && !url) throw refuse("Paste the address of the post on LinkedIn.", post._id);
    // The same rule as a new date: a post that is out, or may still go out, keeps its own record.
    const evidence = await loadDispatchEvidence(ctx, post);
    if (!allowedTransition("change-date", evidence).allowed || (await providerScheduleHold(ctx, post._id)))
      throw refuse("Buffer has a record of sending this post. Check that first.", post._id);
    const chosen = args.linkedInPostId ? await accountRow(ctx, post, args.linkedInPostId) : null;
    await assertSeen(post, chosen, args.seen);
    const row = chosen ?? (url ? await sameAddress(ctx, post, url) : null);
    if (row?.postId && row.postId !== post._id && (await ctx.db.get(row.postId)))
      throw refuse("That LinkedIn post already belongs to another post in Resonate.", post._id);
    const at = row?.sentAt ?? args.at;
    if (at === undefined || !Number.isFinite(at) || at > Date.now() + 5 * 60_000 || at < Date.UTC(2010, 0, 1))
      throw refuse("Choose the day it went out.", post._id);
    const now = Date.now();
    const joins = row && row.postId !== post._id;
    await ctx.db.insert("manualPublications", {
      userId, postId: post._id, at, url: row?.url ?? url, previousStatus: post.status,
      ...(joins ? { linkedInPostId: row._id } : {}),
    });
    if (joins) await ctx.db.patch(row._id, { postId: post._id });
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

/** Undo "I posted this myself". */
export const undoPosted = mutation({
  args: { postId: v.id("v2Posts") },
  returns: v.null(),
  handler: async (ctx, { postId }) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, postId, true);
    const manual = await manualPublication(ctx, postId);
    if (!manual) return null;
    const row = manual.linkedInPostId ? await ctx.db.get(manual.linkedInPostId) : null;
    if (row?.postId === postId) {
      await accountRow(ctx, post, row._id);
      await ctx.db.patch(row._id, { postId: undefined });
    }
    await ctx.db.delete(manual._id);
    // Only take back what marking changed. A record that arrived meanwhile stays.
    const before = manual.previousStatus as Doc<"v2Posts">["status"];
    const evidence = await loadDispatchEvidence(ctx, { ...post, status: before });
    if (post.status === "published" && allowedTransition("change-date", evidence).allowed)
      await ctx.db.patch(postId, { status: before, updatedAt: Date.now() });
    await audit(ctx, {
      userId, brandId: post.brandId, postId, action: "feed.unmarked_posted",
      summary: "No longer marked as published by hand.",
    });
    return null;
  },
});

/** "These are two different posts." Remembered until either text changes. */
export const keepSeparate = mutation({
  args: { postId: v.id("v2Posts"), linkedInPostId: v.id("linkedInPosts"), seen: v.string() },
  returns: v.null(),
  handler: async (ctx, { postId, linkedInPostId, seen }) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, postId, true);
    const row = await accountRow(ctx, post, linkedInPostId);
    await assertSeen(post, row, seen);
    const old = (await ctx.db.query("postedAnswers").withIndex("by_post", (q) => q.eq("postId", postId)).collect())
      .find((answer) => answer.linkedInPostId === linkedInPostId);
    const texts = matchTexts(post, row);
    if (old) await ctx.db.patch(old._id, { texts });
    else await ctx.db.insert("postedAnswers", { userId, postId, linkedInPostId, texts });
    return null;
  },
});
