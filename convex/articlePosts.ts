import { ConvexError, v } from "convex/values";
import { campaignDraftingCredential } from "../lib/campaignDrafting";
import { otherAccounts } from "../lib/feed/accounts";
import { articleSections, plainText, topicWords, usedShares } from "../lib/feed/angles";
import {
  checkNewPost, likeness, newPostBody, NOTE_LENGTH, PERSON_WORDS, problemWords, withArticleLink, wordsOff, type Start,
} from "../lib/feed/newPost";
import { nearElsewhere, restHold } from "../lib/feed/suggest";
import { reviewRevision } from "../lib/humanizer/guard";
import { detect } from "../lib/humanizer/patterns";
import { revisionBody } from "../lib/humanizer/revision";
import { historyLinkKeys } from "../lib/linkedInLinks";
import { dayAt, dueAt } from "../lib/schedules";
import { callSeriesGateway, inputBudget } from "../lib/seriesDrafting";
import { draftFailureCategory, SeriesDraftFailure } from "../lib/seriesDraftFailure";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { hasGrant } from "./accessGrants";
import { audit, brandIdValidator, isMember, requireUserId, type BrandId } from "./campaignAccess";
import { feedDay, feedItems, loadFeed, promotions, promotionsElsewhere, wasSent, type Feed, type FeedEntry } from "./feedModel";
import { startValidator } from "./feedTables";
import { createCanonicalPost } from "./publishing";
import { sha256 } from "./queueDispatch";
import { voiceForBrand } from "./voice";
import { assertFree, failureWords, modelOf, oneCall, overLimit, recentRuns, refusalWords, refuse, spending } from "./writingRuns";

type Reader = QueryCtx | MutationCtx;
type Post = Doc<"v2Posts">;
type Run = Doc<"articlePostRuns">;
const DAY = 86_400_000;
/** How long the page keeps telling what became of an order. */
const TOLD_FOR = 7 * DAY;
/** Two calls of at most a minute each, and some room. */
const LEASE_MS = 3 * 60_000;
/** A post is written. Then it is written again when it cannot be used, or edited when it can be better. */
const CALLS = 2;
/** Above this share, a part of an article was already told in a post. */
const TOLD = 0.15;
/** Below this, two articles only share their trade. Measured on real ones. */
const ALIKE = 0.2;
const MOST_IDEAS = 50;
/** An idea can hold a whole pasted page. */
const IDEA_LENGTH = 20_000;

const COSTS = "A draft costs up to";
const clip = (text: string, length: number) => {
  const plain = text.replace(/\s+/g, " ").trim();
  return plain.length <= length ? plain : `${plain.slice(0, length).replace(/\s+\S*$/, "")}…`;
};

/** It never went out, and never will. */
const putAway = ({ post, real: { status }, archived }: FeedEntry) =>
  !wasSent(status) && (Boolean(archived) || post.variantReviewStatus === "rejected" || status === "cancelled");
/** What readers see of it. An import can come without its words. */
const shownAs = ({ published }: FeedEntry) => (published?.text.trim() ? published : null);
/**
 * Every post about this article, the newest first. Drafts count too: they would
 * say the same twice. Of a post that is out, only what LinkedIn shows counts,
 * because it is often changed on the way. One that was put away says nothing.
 */
function postsAbout(feed: Feed, articleId: Id<"v2Posts">) {
  const about = feed.entries.filter(({ articles }) => articles.includes(articleId));
  const out = new Set([...feed.out.filter((row) => feed.articlesFor(historyLinkKeys(row)).includes(articleId)), ...about.flatMap((entry) => shownAs(entry) ?? [])]);
  return [
    ...about.filter((entry) => !shownAs(entry) && !putAway(entry))
      .map(({ post, place }) => ({ text: post.content, at: place.at ?? post.createdAt })),
    ...[...out].map((row) => ({ text: row.text, at: row.sentAt })),
  ].sort((a, b) => b.at - a.at).map(({ text }) => text);
}
const wentLive = (article: Post) => dueAt(article) ?? dayAt(article) ?? article.createdAt;

/** Newer articles about much the same thing. */
function newerArticles(feed: Feed, article: Post) {
  const live = [...feed.articles.values()].filter(({ _id }) => feed.live.has(_id));
  const words = new Map(live.map((other) => [other._id, topicWords(`${other.title}\n${plainText(other.content)}`)]));
  const alike = likeness([...words.values()]);
  return live
    .filter((other) => other._id !== article._id && wentLive(other) > wentLive(article))
    .map((other) => ({ other, score: alike(words.get(article._id)!, words.get(other._id)!) }))
    .filter(({ score }) => score >= ALIKE)
    .sort((a, b) => b.score - a.score).slice(0, 2).map(({ other }) => other);
}
/** All that was written down, in order. When it is too much, the oldest goes: a later note often corrects it. */
async function ideaText(ctx: Reader, idea: Doc<"capturedIdeas">) {
  const newest = await ctx.db.query("capturedIdeaEntries").withIndex("by_idea", (q) => q.eq("ideaId", idea._id)).order("desc").take(50);
  const read: string[] = [];
  let room = IDEA_LENGTH;
  for (const text of newest.map(({ content }) => content.trim()).filter(Boolean)) {
    if (room <= 0) break;
    read.unshift(text.slice(0, room));
    room -= text.length;
  }
  return read.join("\n\n");
}
const usable = (idea: Doc<"capturedIdeas">, userId: string, brandId: BrandId) =>
  idea.userId === userId && (idea.brandId === undefined || idea.brandId === brandId) && ["inbox", "reviewing", "ready"].includes(idea.status);

/** The article, when a post about it can be written here. */
function openArticle(feed: Feed, articleId: Id<"v2Posts">) {
  if (feed.membership.role === "viewer") throw refuse("Writing a post needs an editor.");
  if (!feed.complete) throw refuse("There are more posts than can be checked at once, so it is not known when an article was last promoted. Write this post in the editor.");
  const article = feed.articles.get(articleId);
  const url = article?.blogArtifact?.canonicalUrl;
  if (!article || !url || !feed.live.has(articleId)) throw refuse("This article is not confirmed as live, so no post can send people to it.");
  return { article, url };
}

/** What has to be there before anything is paid for. */
async function writer(ctx: Reader, userId: string, brandId: BrandId) {
  const voice = await voiceForBrand(ctx, brandId);
  if (voice.state !== "chosen") throw refuse("This account has no voice yet. Choose one on the Voice page first.");
  // Anyone can join a brand. Its private voice text goes to a paid service only for whoever may change it.
  if (!(await hasGrant(ctx, userId, "voice:edit", brandId))) throw refuse("Writing with this account’s voice needs the workspace owner’s permission.");
  const service = campaignDraftingCredential(process.env);
  if (!service) throw refuse("Writing drafts is not set up yet.");
  return { voice, service };
}

/** One of the choices on the screen, with its text as it is now. */
async function startOf(ctx: Reader, feed: Feed, article: Post, start: Run["start"]): Promise<Start> {
  const gone = refuse("What this post should start from has changed. Choose again.");
  if (start.kind === "section") {
    const section = articleSections(article.content).find(({ key }) => key === start.key);
    if (!section) throw gone;
    return { kind: "section", title: section.heading, text: section.text };
  }
  if (start.kind === "article") {
    const other = feed.articles.get(start.articleId);
    if (!other || !feed.live.has(other._id) || wentLive(other) <= wentLive(article)) throw gone;
    return { kind: "article", title: other.title, text: plainText(other.content) };
  }
  const idea = await ctx.db.get(start.ideaId);
  const text = idea && usable(idea, feed.userId, feed.brandId) ? await ideaText(ctx, idea) : "";
  if (!text) throw gone;
  return { kind: "idea", title: idea!.sourceTitle ?? "", text };
}

/** Why this article gets no post on that day, or when exactly it would go out, and which of the posts it goes with are near then. */
async function placeOn(
  ctx: Reader, feed: Feed, { articleId, goesWith = [] }: Pick<Run, "articleId" | "goesWith">, day: string,
): Promise<{ at: number; goesWith: string[] } | { problem: string }> {
  const at = dueAt({ scheduledDate: day, scheduledTime: feed.cadence.time, timezone: feed.cadence.timezone });
  if (at === null || at <= feed.now) return { problem: "This day has passed. Choose another one." };
  const post = { kind: "promote" as const, articleIds: [articleId] };
  if (feedItems(feed).some((item) => item.state !== "past" && feedDay(feed, item.at) === feedDay(feed, at)))
    return { problem: "Another post already goes out on that day." };
  if (restHold(post, at, promotions(feed)) !== null)
    return { problem: "Another post about this article is less than 60 days from that day." };
  const there = await promotionsElsewhere(ctx, feed);
  if (!there.complete)
    return { problem: `There are more posts on ${otherAccounts[feed.brandId]!.name} than can be checked at once, so one of them may be too close to that day. Write this post without a day.` };
  const near = nearElsewhere(post, at, there.list).map(({ ids = [] }) => ids);
  // The owner only spoke about the posts that were on the screen.
  if (near.some((ids) => !ids.some((id) => goesWith.includes(id))))
    return { problem: `There is a post about this article on ${otherAccounts[feed.brandId]!.name} less than two weeks from that day. Choose another day, or say that they belong together.` };
  return { at, goesWith: near.flat() };
}

/** Everything the writing panel offers for one article. */
export const options = query({
  args: { brandId: brandIdValidator, articleId: v.id("v2Posts"), timezone: v.optional(v.string()) },
  handler: async (ctx, { brandId, articleId, timezone }) => {
    const userId = await requireUserId(ctx);
    const feed = await loadFeed(ctx, userId, brandId, timezone, { about: [articleId] });
    let article: Post;
    try {
      ({ article } = openArticle(feed, articleId));
    } catch (error) {
      return { refusal: refusalWords(error), sections: [], newer: [], ideas: [], cost: null };
    }
    const cost = spending(await recentRuns(ctx, userId), CALLS);
    const refusal = await writer(ctx, userId, brandId).then(() => overLimit(cost, COSTS), refusalWords);
    const sections = articleSections(article.content);
    const told = usedShares(sections, postsAbout(feed, articleId));
    const ideas = (await ctx.db.query("capturedIdeas").withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").take(200))
      .filter((idea) => usable(idea, userId, brandId)).slice(0, MOST_IDEAS);
    return {
      refusal,
      /** What no post told yet comes first. */
      sections: sections.map(({ key, heading, text }, index) => ({ key, heading, excerpt: clip(text, 160), told: told[index] >= TOLD }))
        .sort((a, b) => Number(a.told) - Number(b.told)),
      newer: newerArticles(feed, article).map(({ _id, title }) => ({ id: _id, title })),
      ideas: ideas.map((idea) => ({ id: idea._id, title: clip(idea.sourceTitle || idea.latestEntryPreview, 90) })).filter(({ title }) => title),
      cost,
    };
  },
});

/** Who writes, and how. */
const wayOf = ({ voice, service }: Awaited<ReturnType<typeof writer>>, brandId: BrandId) => ({
  voice: voice.markdown, brandId, ...modelOf(service),
});
type Request = Pick<Run, "brandId" | "articleId" | "start" | "note"> & { timezone?: string };
/** All of it is read again for every step, so nothing is saved that was written from something else. */
async function material(ctx: Reader, userId: string, { brandId, articleId, start, note, timezone }: Request) {
  const feed = await loadFeed(ctx, userId, brandId, timezone);
  const { article, url } = openArticle(feed, articleId);
  const { voice, service } = await writer(ctx, userId, brandId);
  const from = {
    article: { title: article.title, text: plainText(article.content) }, start: await startOf(ctx, feed, article, start), note,
    earlier: postsAbout(feed, articleId),
  };
  const snapshot = await sha256(JSON.stringify([url, from.article, from.start, note, voice.profileId, voice.version]));
  return { feed, url, voice, service, from, snapshot };
}

const requestArgs = {
  brandId: brandIdValidator, articleId: v.id("v2Posts"), start: startValidator, note: v.string(),
  /** Without one, the draft waits for a day. */
  day: v.optional(v.string()),
  /** The posts about the same article on the owner's other account that it goes together with. */
  goesWith: v.optional(v.array(v.string())),
  timezone: v.optional(v.string()),
  /** One click, for good. Asking again with it gives the same result and is never paid for twice. */
  requestId: v.string(),
};
const written = v.object({ postId: v.id("v2Posts"), dated: v.boolean() });
const refusedValidator = v.object({ refused: v.string() });
const interrupted = "Writing was interrupted. Nothing was saved. Try again.";

/** Everything that has to be right before a draft is paid for. */
async function prepared(ctx: MutationCtx, userId: string, args: Request & Pick<Run, "day" | "goesWith">, runs: Awaited<ReturnType<typeof recentRuns>>) {
  assertFree(runs);
  const { feed, voice, service, from, snapshot } = await material(ctx, userId, args);
  const place = args.day === undefined ? null : await placeOn(ctx, feed, args, args.day);
  if (place && "problem" in place) throw refuse(place.problem);
  const over = overLimit(spending(runs, CALLS), COSTS);
  if (over) throw refuse(over);
  const body = newPostBody({ ...from, ...wayOf({ voice, service }, args.brandId) });
  if (inputBudget([{ body }]).tooLarge) throw refuse("This article and your note are too long to write from.");
  return { body, snapshot, goesWith: place?.goesWith };
}

export const claim = internalMutation({
  args: requestArgs,
  returns: v.union(written, refusedValidator, v.object({ runId: v.id("articlePostRuns"), body: v.string() })),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const now = Date.now();
    const same = await ctx.db.query("articlePostRuns").withIndex("by_user_and_request", (q) => q.eq("userId", userId).eq("requestId", args.requestId)).first();
    if (same?.postId) return { postId: same.postId, dated: same.dated ?? false };
    if (same?.status === "running" && same.leaseUntil > now) throw refuse("This draft is still being written. Try again in a minute.", { running: true });
    if (same) throw refuse(same.problem ?? interrupted);
    const note = args.note.trim();
    // The form does not take a longer one, so there is nothing to keep.
    if (note.length > NOTE_LENGTH) throw refuse(`Keep your note under ${NOTE_LENGTH.toLocaleString("en-US")} characters.`);
    const { brandId, articleId, start, day, timezone, requestId } = args;
    const order = (goesWith?: string[]) => ({
      userId, brandId, articleId, start, note, requestId, startedAt: now,
      // A day that does not exist is refused, and no form could show it again.
      ...(day === undefined || dayAt({ scheduledDate: day, timezone: "UTC" }) === null ? {} : { day }), ...(goesWith?.length ? { goesWith } : {}), ...(timezone === undefined ? {} : { timezone }),
    });
    const runs = await recentRuns(ctx, userId);
    let ready;
    try {
      ready = await prepared(ctx, userId, { ...args, note }, runs);
    } catch (error) {
      const refused = refusalWords(error);
      // Kept like one that failed later: the page can be loaded again before anyone read why, and the note was typed by hand.
      await ctx.db.insert("articlePostRuns", { ...order(args.goesWith), snapshot: "", status: "failed", problem: refused, leaseUntil: now, spentCents: 0, calls: 0 });
      return { refused };
    }
    for (const run of runs.drafts) if (run.status === "running") await ctx.db.patch(run._id, { status: "failed", problem: interrupted });
    const runId = await ctx.db.insert("articlePostRuns", {
      ...order(ready.goesWith), snapshot: ready.snapshot, status: "running", leaseUntil: now + LEASE_MS, spentCents: oneCall(), calls: 1,
    });
    return { runId, body: ready.body };
  },
});

/** The run, while it is this person's and still on time. Its material has to be what it was. */
async function current(ctx: MutationCtx, runId: Id<"articlePostRuns">) {
  const userId = await requireUserId(ctx);
  const run = await ctx.db.get(runId);
  if (!run || run.userId !== userId || run.status !== "running") throw refuse(run?.problem ?? interrupted);
  if (run.leaseUntil <= Date.now()) return { run, refused: interrupted };
  try {
    const now = await material(ctx, userId, run);
    return now.snapshot === run.snapshot ? { run, ...now } : { run, refused: "What this was written from changed in the meantime, so the draft was not saved. Try again." };
  } catch (error) {
    if (!(error instanceof ConvexError)) throw error;
    return { run, refused: (error.data as { message: string }).message };
  }
}
/** A refusal is kept with the run. Throwing it here would take back what was written about the run. */
async function end(ctx: MutationCtx, run: Run, problem: string) {
  await ctx.db.patch(run._id, { status: "failed", problem });
  return { refused: problem };
}

/** Looks at what came back, and says what the second call is for: another try, an edit, or nothing. */
export const check = internalMutation({
  /** kept: an earlier draft that was only too short or too long. */
  args: { runId: v.id("articlePostRuns"), value: v.any(), kept: v.optional(v.string()) },
  returns: v.union(refusedValidator, v.object({ again: v.string(), kept: v.optional(v.string()) }), v.object({ content: v.string(), edit: v.union(v.string(), v.null()) })),
  handler: async (ctx, { runId, value, kept }) => {
    const now = await current(ctx, runId);
    if (now.refused !== undefined) return end(ctx, now.run, now.refused);
    const { run, from, voice, service } = now;
    const checked = checkNewPost(value, { ...from, brandId: run.brandId });
    const last = run.calls >= CALLS;
    if (!checked.ok && last) return kept ? { content: kept, edit: null } : end(ctx, run, `${problemWords(checked)} Nothing was saved. Try again.`);
    // It is paid for, so after the last try a wrong length or word does not throw it away. The page points it out.
    if (checked.ok && last) return { content: checked.content, edit: null };
    // A few words more or less are quickly changed by hand. The second call does more good as an edit then.
    const words = checked.ok && run.brandId === "personal" ? wordsOff(checked.content, 0.1) : null;
    const problem = !checked.ok ? problemWords(checked) : words === null ? null : `The draft has ${words} words. It has to have ${PERSON_WORDS.join(" to ")}.`;
    const findings = checked.ok ? detect(checked.content, { brand: run.brandId }).filter(({ severity }) => severity !== "note") : [];
    if (checked.ok && !problem && !findings.length) return { content: checked.content, edit: null };
    await ctx.db.patch(runId, { spentCents: run.spentCents + oneCall(), calls: run.calls + 1 });
    if (checked.ok && !problem) return { content: checked.content, edit: revisionBody(service.model, voice.markdown, checked.content, findings) };
    return { again: newPostBody({ ...from, ...wayOf(now, run.brandId), again: { value, problem: problem! } }), ...(checked.ok ? { kept: checked.content } : {}) };
  },
});

const firstLine = (text: string) => clip(text.trim().split("\n")[0], 90);
export const store = internalMutation({
  args: { runId: v.id("articlePostRuns"), content: v.string(), edited: v.optional(v.any()) },
  returns: v.union(refusedValidator, written),
  handler: async (ctx, { runId, content, edited }) => {
    const now = await current(ctx, runId);
    if (now.refused !== undefined) return end(ctx, now.run, now.refused);
    const { run, feed, url, from } = now;
    const { userId, brandId, articleId, start } = run;
    const { content: revised, humanizer } = reviewRevision({ content, citations: [] }, edited, brandId, []);
    // An edit that breaks a rule is dropped. The draft before it was already good.
    const checks = [revised, content].map((text) => checkNewPost({ content: text }, { ...from, brandId }));
    const checked = checks.find((one) => one.ok);
    if (!checked?.ok) return end(ctx, run, "The draft could not be used. Nothing was saved. Try again.");
    // It is paid for, so a day that was taken meanwhile does not throw it away.
    const dated = run.day !== undefined && "at" in (await placeOn(ctx, feed, run, run.day));
    const { postId } = await createCanonicalPost(ctx, userId, {
      brandId, channelId: "linkedin", title: firstLine(checked.content), content: withArticleLink(checked.content, url), timezone: feed.cadence.timezone,
      ...(dated ? { scheduledDate: run.day, scheduledTime: feed.cadence.time } : {}),
      ...(start.kind === "idea" ? { sourceIdeaId: String(start.ideaId) } : {}),
    });
    await ctx.db.patch(postId, {
      companionLink: { articlePostId: articleId, placement: "body", canonicalUrl: url, resolvedPlacement: "body" },
      repeatsArticle: true,
      ...(run.goesWith ? { goesWith: run.goesWith as Post["goesWith"] } : {}),
      ...(checked === checks[0] ? { humanizer } : {}),
    });
    if (start.kind === "idea") {
      await ctx.db.insert("capturedIdeaV2PostLinks", { ideaId: start.ideaId, postId, userId, brandId, channelId: "linkedin", createdAt: feed.now });
      await ctx.db.patch(start.ideaId, { brandId, status: "used", updatedAt: feed.now });
    }
    await ctx.db.patch(runId, { status: "stored", postId, dated });
    await audit(ctx, { userId, brandId, postId, action: "feed.post_written", summary: "Wrote a draft about a live article.", metadata: { articleId, runId } });
    return { postId, dated };
  },
});

type Outcome = { state: "writing" } | { state: "failed"; problem: string } | { state: "written"; postId: Id<"v2Posts">; dated: boolean };
/**
 * The drafts this person ordered, and what came of each, until it was dealt with.
 * An answer can get lost and a page can be loaded again, and the note was typed by hand.
 */
export const orders = query({
  /** Time alone ends one that broke off. Another key reads it again. */
  args: { refreshKey: v.optional(v.number()) },
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const now = Date.now();
    const runs = await ctx.db.query("articlePostRuns").withIndex("by_user_and_start", (q) => q.eq("userId", userId).gte("startedAt", now - TOLD_FOR))
      .order("desc").filter((q) => q.neq(q.field("closed"), true)).take(50);
    return Promise.all(runs.map(async (run) => {
      const { brandId, articleId, start, note, day, goesWith, timezone, requestId } = run;
      const outcome: Outcome = run.postId ? { state: "written", postId: run.postId, dated: run.dated ?? false }
        : run.status === "running" && run.leaseUntil > now ? { state: "writing" } : { state: "failed", problem: run.problem ?? interrupted };
      const article = await ctx.db.get(articleId);
      // A refused order can name any post. Only their own one is named to them.
      const title = article?.userId === userId && (await isMember(ctx, userId, article.brandId)) ? article.title : "an article";
      return { args: { brandId, articleId, start, note, day, goesWith, timezone, requestId }, title, ...outcome };
    }));
  },
});

/** The owner has read the draft, or lets go of one that failed. */
export const close = mutation({
  args: { requestId: v.string() },
  returns: v.null(),
  handler: async (ctx, { requestId }) => {
    const userId = await requireUserId(ctx);
    const run = await ctx.db.query("articlePostRuns").withIndex("by_user_and_request", (q) => q.eq("userId", userId).eq("requestId", requestId)).first();
    if (run) await ctx.db.patch(run._id, { closed: true });
    return null;
  },
});

export const fail = internalMutation({
  args: { runId: v.id("articlePostRuns"), category: draftFailureCategory },
  returns: refusedValidator,
  handler: async (ctx, { runId, category }) => {
    const userId = await requireUserId(ctx);
    const run = await ctx.db.get(runId);
    if (!run || run.userId !== userId || run.status !== "running") return { refused: run?.problem ?? interrupted };
    return end(ctx, run, failureWords(category, "The writing service would not write this. Nothing was saved. Start from something else.",
      "The draft could not be written. Nothing was saved. Try again."));
  },
});

/** Writes one draft about a live article. It is not approved, so it cannot go out before the owner confirms it. */
export const write = action({
  args: requestArgs,
  returns: written,
  handler: async (ctx, args): Promise<{ postId: Id<"v2Posts">; dated: boolean }> => {
    const claimed: { postId: Id<"v2Posts">; dated: boolean } | { refused: string } | { runId: Id<"articlePostRuns">; body: string } =
      await ctx.runMutation(internal.articlePosts.claim, args);
    if ("refused" in claimed) throw refuse(claimed.refused);
    if ("postId" in claimed) return claimed;
    const { runId, body } = claimed;
    const ask = (body: string, kind: "drafts" | "revision") => callSeriesGateway({ body, offered: [], numbered: false }, kind);
    let result: { postId: Id<"v2Posts">; dated: boolean } | { refused: string };
    try {
      const look = async (body: string, kept?: string): Promise<{ refused: string } | { again: string; kept?: string } | { content: string; edit: string | null }> =>
        // With a draft in hand, a call that fails is like one that brought nothing.
        ctx.runMutation(internal.articlePosts.check, { runId, kept, value: await ask(body, "drafts").catch((error) => { if (kept) return null; throw error; }) });
      let checked = await look(body);
      // The run counts its calls, so this ends.
      while ("again" in checked) checked = await look(checked.again, checked.kept);
      result = "refused" in checked ? checked : await ctx.runMutation(internal.articlePosts.store, {
        runId, content: checked.content,
        // The edit only polishes a good draft. Without it, that draft is saved.
        edited: checked.edit === null ? undefined : await ask(checked.edit, "revision").catch(() => null),
      });
    } catch (error) {
      result = await ctx.runMutation(internal.articlePosts.fail, { runId, category: error instanceof SeriesDraftFailure ? error.category : "internal" });
    }
    if ("refused" in result) throw refuse(result.refused);
    return result;
  },
});
