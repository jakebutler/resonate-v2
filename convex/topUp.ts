import { v } from "convex/values";
import { localDay } from "../lib/cadence";
import { samePost, textPrint } from "../lib/feed/alreadyPosted";
import { likelyFree, type QueueObservation } from "../lib/queueCapacity";
import { dueAt } from "../lib/schedules";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { brandTarget, readPublishRoute } from "./bufferDestinations";
import { topUpsOn } from "./bufferLiveChecks";
import { brandIdValidator } from "./campaignAccess";
import { confirmationState, confirmedVersion, MOST_OPEN, waitProblem, type Confirmation } from "./confirmationModel";
import { stillLinked } from "./linkedInLink";
import { loadComparison, sentText } from "./publicationHold";
import { readPublishReadiness } from "./publishReadiness";
import { reviewInputs } from "./publishReview";
import { queueCapacity } from "./queuePlanning";

type Reader = QueryCtx | MutationCtx;
type Post = Doc<"v2Posts">;
type Held = { check: string; sentence: string };

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Buffer is asked again after this long, also when nothing points to a free place. */
export const LOOK_AGAIN_MS = 23 * HOUR_MS;
/** How long to leave Buffer alone after a run that could send nothing. */
export const PAUSE_MS = 6 * HOUR_MS;
/** A count of the queue is good for five minutes. Nothing is begun after this time, so that no send fails on it. */
const COUNT_MS = 3 * 60_000;

/** Problems of the account, not of a post. They stop everything, and no post is blamed for them. */
const ACCOUNT_CHECKS: ReadonlySet<string> = new Set([
  "live-switches", "credentials", "access", "route", "account", "plan-limit", "service-wait",
]);
/** Only Buffer can say that these are over. Until it is asked again they stay. */
const FROM_BUFFER: ReadonlySet<string> = new Set(["same-day", "in-buffer", "capacity", "image"]);

/**
 * What waits in Buffer on this account, as it reads there now. `ours` came from
 * Resonate. One that was not changed in Buffer is compared with the other posts
 * already, with what the owner said about it, so that is not done again here.
 * Another link or hashtag is a change too: two posts can differ in nothing else.
 */
async function queuedNow(ctx: Reader, row: QueueObservation["providerPosts"][number]) {
  const state = await ctx.db.query("v2ProviderStates").withIndex("by_provider_post", (q) =>
    q.eq("providerId", "buffer").eq("providerPostId", row.id)).first();
  const attempt = state?.lastAttemptId ? await ctx.db.get(state.lastAttemptId) : null;
  const squeezed = (text?: string) => text?.replace(/\s+/g, " ").trim();
  return {
    dueAt: row.dueAt, ours: state !== null, print: row.text === undefined ? null : textPrint(row.text),
    compared: attempt !== null && squeezed(row.text) === squeezed(attempt.submissionSnapshot.content),
  };
}

/** Everything that is the same for all posts of one account. Read once, because the comparison is large. */
async function accountNow(ctx: Reader, account: Doc<"linkedInAccounts">) {
  const { userId, brandId } = account;
  const [capacity, comparison, counts, rows, { row: destination }] = await Promise.all([
    queueCapacity(ctx, brandTarget(userId, brandId)),
    loadComparison(ctx, userId, brandId),
    ctx.db.query("queueObservations").withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId)).order("desc").take(10),
    ctx.db.query("sendConfirmations").withIndex("by_account_and_time", (q) =>
      q.eq("userId", userId).eq("brandId", brandId).gt("dueAt", Date.now())).take(MOST_OPEN),
    readPublishRoute(ctx, brandTarget(userId, brandId)),
  ]);
  const count = counts.find(({ identity, observation }) => observation.complete && identity === capacity.snapshot?.identity)?.observation;
  const queued = await Promise.all((count?.providerPosts ?? [])
    .filter(({ channelId }) => channelId === account.channelId).map((row) => queuedNow(ctx, row)));
  return {
    capacity, comparison, count, queued, destination,
    open: rows.filter((row) => row.attemptId === undefined && row.takenBackAt === undefined),
    usable: !comparison.foreign && !comparison.lapsed && comparison.complete,
  };
}
type AccountNow = Awaited<ReturnType<typeof accountNow>>;

/** What was scheduled or changed in Buffer by hand is compared like a post that is out. The owner may have replaced this one. */
function inBuffer(post: Post, { count, queued }: AccountNow, before: Held | null): Held | null {
  const still = (check: string) => (before?.check === check ? before : null);
  if (!count) return still("same-day") ?? still("in-buffer");
  const day = localDay(dueAt(post)!, post.timezone);
  if (queued.some((row) => !row.ours && row.dueAt && localDay(Date.parse(row.dueAt), post.timezone) === day))
    return { check: "same-day", sentence: "Buffer already has another post for that day, which did not come from Resonate." };
  // A count that somebody asked for on the page does not say what the posts are about.
  if (queued.some(({ print }) => !print)) return still("in-buffer");
  const print = textPrint(sentText(post));
  const twin = queued.find((row) => !row.compared && samePost(print, row.print!));
  return twin ? { check: "in-buffer", sentence: `Buffer already has a post that looks like this one, which ${twin.ours ? "was changed there" : "did not come from Resonate"}.` } : null;
}

type Judgement =
  | { code: "over" | "stop" }
  | { code: "held"; held: Held }
  | { code: "article"; articleId: Id<"v2Posts"> }
  | { code: "ready"; reviewed?: string };

/**
 * Whether this post can go now. `asked` is true in a run that has just asked
 * Buffer about the account and its places. Before that, only what the database
 * knows can hold a post, and a post that passes may still fail afterwards.
 */
async function judge(
  ctx: Reader, row: Confirmation, now: AccountNow, refreshed: readonly Id<"v2Posts">[], asked: boolean,
): Promise<Judgement> {
  const post = await ctx.db.get(row.postId);
  if (!post) return { code: "over" };
  const version = await confirmedVersion(ctx, post, await reviewInputs(ctx, post, now.capacity));
  if (confirmationState(row, version, Date.now()).code !== "waiting") return { code: "over" };
  const before = row.held && FROM_BUFFER.has(row.held.check) && Date.now() - row.held.at < LOOK_AGAIN_MS ? row.held : null;
  if (before && (before.check === "image" || (!asked && before.check === "capacity"))) return { code: "held", held: before };

  const { checks, reviewed } = await readPublishReadiness(ctx, post._id, false, row.userId, now.comparison);
  const open = checks.filter(({ id, result }) => result !== "pass" && (asked || (id !== "account" && id !== "capacity")));
  if (open.some(({ id }) => ACCOUNT_CHECKS.has(id))) return { code: "stop" };
  const problem = open.find(({ id }) => id !== "article" && id !== "capacity");
  if (problem) return { code: "held", held: {
    check: problem.id, sentence: problem.result === "confirmed-by-review" ? "It has to be confirmed again." : problem.sentence,
  } };
  const waiting = await waitProblem(ctx, row.userId, post);
  if (waiting) return { code: "held", held: { check: "waiting", sentence: waiting } };
  const due = dueAt(post)!;
  if (now.comparison.rows.some(({ postId, sentAt }) =>
    !postId && Math.abs(sentAt - due) < 2 * DAY_MS && localDay(sentAt, post.timezone) === localDay(due, post.timezone)))
    return { code: "held", held: { check: "posted-that-day", sentence: "Something else was already posted on LinkedIn that day." } };
  const other = inBuffer(post, now, before);
  if (other) return { code: "held", held: other };

  const article = open.find(({ id }) => id === "article");
  if (article) {
    const articleId = post.companionLink?.articlePostId as Id<"v2Posts"> | undefined;
    return articleId && !refreshed.includes(articleId)
      ? { code: "article", articleId } : { code: "held", held: { check: article.id, sentence: article.sentence } };
  }
  const capacity = open.find(({ id }) => id === "capacity");
  // The daily ceiling is about this post's day. Everything else about places is the same for the next one.
  if (capacity) return capacity.fix?.kind === "field"
    ? { code: "held", held: { check: capacity.id, sentence: capacity.sentence } } : { code: "stop" };
  return { code: "ready", reviewed };
}

/**
 * Whether a look at the database can end this hold. What Buffer said holds
 * until Buffer says something else, and an article until it was checked again.
 */
const settled = ({ count, queued }: AccountNow, held: Held, articleKnown: boolean) =>
  held.check === "article" ? articleKnown
    : held.check === "same-day" ? count !== undefined
      : held.check === "in-buffer" ? count !== undefined && queued.every(({ print }) => print)
        : !FROM_BUFFER.has(held.check);

/** Keeps why a post is held. `updatedAt` only moves when the owner should see something else. */
async function note(ctx: MutationCtx, row: Confirmation, held: Held | null, again = false) {
  const same = row.held?.check === held?.check && row.held?.sentence === held?.sentence;
  if (same && !(again && held)) return;
  const at = Date.now();
  await ctx.db.patch(row._id, {
    held: held ? { check: held.check, sentence: held.sentence, at } : undefined, ...(same ? {} : { updatedAt: at }),
  });
}

/** The linked accounts that have something waiting. None while automatic sending is off. */
export const accounts = internalQuery({
  args: { accountId: v.optional(v.id("linkedInAccounts")) },
  returns: v.array(v.object({ accountId: v.id("linkedInAccounts"), userId: v.string(), brandId: brandIdValidator })),
  handler: async (ctx, { accountId }) => {
    if (!topUpsOn()) return [];
    const one = accountId && (await ctx.db.get(accountId));
    const rows = accountId ? (one ? [one] : []) : await ctx.db.query("linkedInAccounts").take(100);
    const found = [];
    for (const { _id, userId, brandId, ...row } of rows) {
      const waiting = ctx.db.query("sendConfirmations").withIndex("by_account_and_time", (q) =>
        q.eq("userId", userId).eq("brandId", brandId).gt("dueAt", Date.now()));
      for await (const { attemptId, takenBackAt } of waiting) {
        if (attemptId !== undefined || takenBackAt !== undefined) continue;
        if (await stillLinked(ctx, { _id, userId, brandId, ...row }, true)) found.push({ accountId: _id, userId, brandId });
        break;
      }
    }
    return found;
  },
});

const step = { accountId: v.id("linkedInAccounts"), refreshed: v.array(v.id("v2Posts")) };

/**
 * Looks at every waiting post without asking Buffer, and says whether asking is
 * worth it. An article that has to be checked first comes back in `articles`.
 */
export const look = internalMutation({
  args: step,
  returns: v.object({ ask: v.boolean(), articles: v.array(v.id("v2Posts")) }),
  handler: async (ctx, { accountId, refreshed }) => {
    const nothing = { ask: false, articles: [] };
    const account = await ctx.db.get(accountId);
    if (!topUpsOn() || !account || !(await stillLinked(ctx, account, true))) return nothing;
    const read = await accountNow(ctx, account);
    if (!read.usable) return nothing;
    const at = Date.now();
    const old = !read.count || at - read.count.checkedAt >= LOOK_AGAIN_MS;
    const now = old ? { ...read, count: undefined, queued: [] } : read;
    const { constraint, projection, claims } = read.capacity;
    const places = old ? Infinity : likelyFree(read.count!, constraint?.channelLimit, projection, claims, at);
    const failed = account.topUpFailedAt;
    const paused = failed !== undefined && at - failed < PAUSE_MS && !(
      read.open.some(({ confirmedAt }) => confirmedAt > failed) || (read.destination?.updatedAt ?? 0) > failed ||
      (constraint?.checkedAt ?? 0) > failed);

    const articles = new Set<Id<"v2Posts">>();
    let ready = 0;
    for (const row of read.open) {
      const judged = await judge(ctx, row, now, refreshed, false);
      if (judged.code === "stop") return nothing;
      if (judged.code === "over") continue;
      if (judged.code === "held") {
        await note(ctx, row, judged.held);
        continue;
      }
      if (row.held && settled(now, row.held, judged.code === "ready")) await note(ctx, row, null);
      if (judged.code === "article" && ready < places) articles.add(judged.articleId);
      ready++;
    }
    const worth = !paused && places > 0;
    return { ask: worth && ready > 0, articles: worth ? [...articles] : [] };
  },
});

/** The next post to send, judged with what Buffer and LinkedIn have just said. */
export const next = internalMutation({
  args: { ...step, done: v.array(v.id("sendConfirmations")) },
  returns: v.union(
    v.object({ step: v.literal("stop") }),
    v.object({ step: v.literal("article"), articleId: v.id("v2Posts") }),
    v.object({
      step: v.literal("send"), confirmationId: v.id("sendConfirmations"), postId: v.id("v2Posts"), reviewed: v.string(),
    }),
  ),
  handler: async (ctx, { accountId, refreshed, done }) => {
    const stop = { step: "stop" as const };
    const account = await ctx.db.get(accountId);
    if (!topUpsOn() || !account || !(await stillLinked(ctx, account, true))) return stop;
    const now = await accountNow(ctx, account);
    const { snapshot, projection } = now.capacity;
    if (!now.usable || !snapshot?.observation.complete || !(projection.availableForBacklog! > 0) ||
        Date.now() - snapshot.checkedAt > COUNT_MS || now.queued.some(({ print }) => !print)) return stop;
    // What is out has to be read after what waits. A post that went out in between would be in neither.
    const { startedAt = 0, completeAt = 0, problem } = account;
    if (startedAt < snapshot.checkedAt || completeAt < startedAt || problem) return stop;
    for (const row of now.open) {
      if (done.includes(row._id)) continue;
      const judged = await judge(ctx, row, now, refreshed, true);
      if (judged.code === "stop") return stop;
      if (judged.code === "article") return { step: "article" as const, articleId: judged.articleId };
      if (judged.code === "over") continue;
      if (judged.code === "ready" && judged.reviewed) {
        await note(ctx, row, null);
        return { step: "send" as const, confirmationId: row._id, postId: row.postId, reviewed: judged.reviewed };
      }
      // An image that was refused is not looked at here, so its time stays as it was.
      if (judged.code === "held") await note(ctx, row, judged.held, judged.held.check !== "image");
    }
    return stop;
  },
});

/** Buffer refused an image before anything was sent. The next try is a day later, unless the post is confirmed again. */
export const holdImage = internalMutation({
  args: { confirmationId: v.id("sendConfirmations"), sentence: v.string() },
  returns: v.null(),
  handler: async (ctx, { confirmationId, sentence }) => {
    const row = await ctx.db.get(confirmationId);
    if (row && row.attemptId === undefined && row.takenBackAt === undefined) await note(ctx, row, { check: "image", sentence }, true);
    return null;
  },
});

/** Remembers a run that asked Buffer for nothing, or forgets it once something was sent. */
export const noteRun = internalMutation({
  args: { accountId: v.id("linkedInAccounts"), sent: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { accountId, sent }) => {
    if (await ctx.db.get(accountId)) await ctx.db.patch(accountId, { topUpFailedAt: sent ? undefined : Date.now() });
    return null;
  },
});
