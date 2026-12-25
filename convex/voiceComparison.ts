import { v } from "convex/values";
import { campaignDraftingCredential } from "../lib/campaignDrafting";
import { callSeriesGateway, inputBudget } from "../lib/seriesDrafting";
import { draftFailureCategory, SeriesDraftFailure } from "../lib/seriesDraftFailure";
import { comparisonBody, LEAST_POSTS, quoted, readSuggestions, samplePosts, withSuggestions } from "../lib/voiceComparison";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { hasGrant } from "./accessGrants";
import { requireBrandAccess, requireUserId } from "./campaignAccess";
import { historyRows } from "./linkedInHistory";
import { linkedInAccountFor } from "./linkedInLink";
import { sentText } from "./publicationHold";
import { sha256 } from "./queueDispatch";
import { LONGEST_VOICE, writeRevision } from "./voice";
import { assertFree, failureWords, modelOf, oneCall, overLimit, recentRuns, refusalWords, refuse, spending } from "./writingRuns";

type Reader = QueryCtx | MutationCtx;
type Run = Doc<"voiceComparisons">;

/** The voice and the posts together are about twice as long as an article. */
const CALLS = 2;
const LEASE_MS = 2 * 60_000;
const HISTORY_ROWS = 200;
const COSTS = "A comparison costs up to";
const interrupted = "The comparison was interrupted. Nothing was changed. Try again.";
const changed = "This voice changed in the meantime, so these suggestions do not fit it any more. Compare again.";

/**
 * The voice, for somebody who may change it and whose posts these are. Asked
 * for every step: a permission or a link can be gone by the next one.
 */
async function open(ctx: Reader, userId: string, profileId: Id<"voiceProfiles">) {
  const profile = await ctx.db.get(profileId);
  if (!profile) throw refuse("This voice is not there any more.");
  await requireBrandAccess(ctx, userId, profile.brandId);
  if (!(await hasGrant(ctx, userId, "voice:edit", profile.brandId))) throw refuse("Changing this voice needs the workspace owner’s permission.");
  const account = await linkedInAccountFor(ctx, userId, profile.brandId);
  if (!account) throw refuse("No LinkedIn account is linked to you for this brand, so there are no posts to compare with.");
  return { profile, account };
}
type Open = Awaited<ReturnType<typeof open>>;

/** What was written for this account without Resonate, as far as that can be told. */
async function sampleOf(ctx: Reader, userId: string, { account }: Pick<Open, "account">) {
  const { brandId } = account;
  const [rows, posts, receipts] = await Promise.all([
    historyRows(ctx, account).take(HISTORY_ROWS),
    ctx.db.query("v2Posts").withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId)).collect(),
    ctx.db.query("manualPublications").withIndex("by_user_brand_and_time", (q) => q.eq("userId", userId).eq("brandId", brandId)).collect(),
  ]);
  const known = new Set(receipts.map(({ publishedId }) => publishedId));
  return samplePosts(rows.filter(({ _id, postId }) => !postId && !known.has(_id)), [
    ...posts.filter(({ channelId }) => channelId === "linkedin").map(sentText), ...receipts.map(({ text }) => text),
  ]);
}
const service = () => {
  const credential = campaignDraftingCredential(process.env);
  if (!credential) throw refuse("Comparing is not set up yet.");
  return credential;
};
function enough(sample: readonly unknown[]) {
  if (sample.length < LEAST_POSTS)
    throw refuse(`There are too few posts to compare with: ${sample.length} of at least ${LEAST_POSTS}. Posts that came from Resonate and very short ones do not count.`);
}

const runsOf = (ctx: Reader, userId: string, { _id, version }: Doc<"voiceProfiles">) =>
  ctx.db.query("voiceComparisons").withIndex("by_user_and_profile", (q) => q.eq("userId", userId).eq("profileId", _id)).order("desc")
    .filter((q) => q.and(q.eq(q.field("version"), version), q.neq(q.field("closed"), true))).take(20);

const sampleKey = (sample: readonly Pick<Doc<"linkedInPosts">, "_id" | "text">[]) => sha256(JSON.stringify(sample.map(({ _id, text }) => [_id, text])));

/**
 * The suggestions whose posts are there, on this account, and still say what is
 * quoted. The others have nothing to stand on any more, so they are only counted.
 */
async function shownOf(ctx: Reader, account: Doc<"linkedInAccounts">, run: Run) {
  const posts = new Map<string, Doc<"linkedInPosts">>();
  for (const id of run.posts) {
    const post = await ctx.db.get(id);
    if (post?.userId === run.userId && post.channelId === account.channelId && post.organizationId === account.organizationId) posts.set(id, post);
  }
  const all = run.suggestions ?? [];
  const suggestions = all.map(({ quotes, ...one }) => ({
    ...one, quotes: quotes.flatMap(({ postId, text }) => {
      const post = posts.get(postId);
      return post && quoted(text, post.text) !== null ? [{ text, sentAt: post.sentAt, url: post.url ?? null }] : [];
    }),
  })).filter(({ quotes }) => quotes.length > 1);
  const times = [...posts.values()].map(({ sentAt }) => sentAt);
  return {
    runId: run._id, version: run.version, comparedAt: run.startedAt, posts: run.posts.length,
    /** When the first and the last of these posts went out. */
    from: times.length ? Math.min(...times) : null, to: times.length ? Math.max(...times) : null,
    suggestions, outdated: all.length - suggestions.length,
  };
}

/** Everything the Voice page shows about comparing this voice. */
export const state = query({
  /** Time alone ends a comparison that broke off. Another key reads it again. */
  args: { profileId: v.id("voiceProfiles"), refreshKey: v.optional(v.number()) },
  handler: async (ctx, { profileId }) => {
    const userId = await requireUserId(ctx);
    const none = { posts: 0, since: null, cost: null, latest: null, result: null };
    let opened: Open;
    try {
      opened = await open(ctx, userId, profileId);
    } catch (error) {
      return { refusal: refusalWords(error), ...none };
    }
    const [sample, runs, recent] = await Promise.all([
      sampleOf(ctx, userId, opened), runsOf(ctx, userId, opened.profile), recentRuns(ctx, userId),
    ]);
    const cost = spending(recent, CALLS);
    let refusal: string | null = null;
    try {
      service();
      enough(sample);
      refusal = overLimit(cost, COSTS);
    } catch (error) {
      refusal = refusalWords(error);
    }
    const [newest] = runs, ready = runs.find(({ status }) => status === "ready");
    return {
      refusal, posts: sample.length, since: sample.at(-1)?.sentAt ?? null, cost,
      /** The last try, unless it brought the result below. */
      latest: !newest || newest === ready ? null
        : newest.status === "running" && newest.leaseUntil > Date.now() ? { state: "comparing" as const }
          : { state: "failed" as const, runId: newest._id, problem: newest.problem ?? interrupted },
      result: ready ? await shownOf(ctx, opened.account, ready) : null,
    };
  },
});

const requestArgs = {
  profileId: v.id("voiceProfiles"),
  version: v.number(),
  /** One click, for good. Asking again with it is never paid for twice. */
  requestId: v.string(),
};
const refusedValidator = v.object({ refused: v.string() });

export const claim = internalMutation({
  args: requestArgs,
  /** Null when the answer is there already. */
  returns: v.union(v.null(), v.object({ runId: v.id("voiceComparisons"), body: v.string() })),
  handler: async (ctx, { profileId, version, requestId }) => {
    const userId = await requireUserId(ctx);
    const now = Date.now();
    const same = await ctx.db.query("voiceComparisons").withIndex("by_user_and_request", (q) => q.eq("userId", userId).eq("requestId", requestId)).first();
    if (same?.status === "ready") return null;
    if (same?.status === "running" && same.leaseUntil > now) throw refuse("This comparison is still running.", { running: true });
    if (same) throw refuse(same.problem ?? interrupted);
    const opened = await open(ctx, userId, profileId);
    const { profile } = opened;
    if (profile.version !== version) throw refuse("This voice was changed somewhere else. Reload to see the latest version.");
    const sample = await sampleOf(ctx, userId, opened);
    enough(sample);
    const key = await sampleKey(sample);
    // The same question again, also from another tab. The answer to it is still open.
    if ((await runsOf(ctx, userId, profile)).some((run) => run.status === "ready" && run.sample === key)) return null;
    const runs = await recentRuns(ctx, userId);
    assertFree(runs);
    const over = overLimit(spending(runs, CALLS), COSTS);
    if (over) throw refuse(over);
    const body = comparisonBody({ ...modelOf(service()), voice: profile.markdown, posts: sample });
    if (inputBudget([{ body }]).tooLarge) throw refuse("This voice is too long to compare.");
    const runId = await ctx.db.insert("voiceComparisons", {
      userId, brandId: profile.brandId, profileId, version, requestId, posts: sample.map(({ _id }) => _id), sample: key, status: "running", startedAt: now, leaseUntil: now + LEASE_MS, spentCents: CALLS * oneCall(),
    });
    return { runId, body };
  },
});

/** A refusal is kept with the run. Throwing it would take back what was written about the run. */
async function end(ctx: MutationCtx, run: Run, problem: string) {
  await ctx.db.patch(run._id, { status: "failed", problem });
  return { refused: problem };
}
async function running(ctx: MutationCtx, runId: Id<"voiceComparisons">) {
  const run = await ctx.db.get(runId);
  if (!run || run.userId !== (await requireUserId(ctx)) || run.status !== "running") throw refuse(run?.problem ?? interrupted);
  return run;
}

export const store = internalMutation({
  args: { runId: v.id("voiceComparisons"), value: v.any() },
  returns: v.union(refusedValidator, v.null()),
  handler: async (ctx, { runId, value }) => {
    const run = await running(ctx, runId);
    if (run.leaseUntil <= Date.now()) return end(ctx, run, interrupted);
    let opened: Open;
    try {
      opened = await open(ctx, run.userId, run.profileId);
    } catch (error) {
      return end(ctx, run, refusalWords(error));
    }
    const { profile } = opened;
    if (profile.version !== run.version) return end(ctx, run, changed);
    const posts = (await Promise.all(run.posts.map((id) => ctx.db.get(id)))).flatMap((post) => post ?? []);
    if ((await sampleKey(posts)) !== run.sample) return end(ctx, run, "One of the posts changed in the meantime, so the answer does not fit it any more. Compare again.");
    const suggestions = readSuggestions(value, profile.markdown, posts);
    if (!suggestions) return end(ctx, run, "What came back did not hold up against the voice and the posts. Nothing was changed. Try again.");
    for (const other of await runsOf(ctx, run.userId, profile)) if (other._id !== runId) await ctx.db.patch(other._id, { closed: true });
    await ctx.db.patch(runId, {
      status: "ready", suggestions: suggestions.map(({ quotes, ...one }) => ({ ...one, quotes: quotes.map(({ post, text }) => ({ postId: run.posts[post - 1], text })) })),
    });
    return null;
  },
});

export const fail = internalMutation({
  args: { runId: v.id("voiceComparisons"), category: draftFailureCategory },
  returns: refusedValidator,
  handler: async (ctx, { runId, category }) =>
    end(ctx, await running(ctx, runId), failureWords(category, "The writing service would not compare these. Nothing was changed.",
      "The comparison did not work. Nothing was changed. Try again.")),
});

/** Asks once. What comes back only suggests, and the voice stays as it is. */
export const compare = action({
  args: requestArgs,
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const claimed: { runId: Id<"voiceComparisons">; body: string } | null = await ctx.runMutation(internal.voiceComparison.claim, args);
    if (!claimed) return null;
    const { runId, body } = claimed;
    let result: { refused: string } | null;
    try {
      result = await ctx.runMutation(internal.voiceComparison.store, { runId, value: await callSeriesGateway({ body, offered: [], numbered: false }, "drafts") });
    } catch (error) {
      result = await ctx.runMutation(internal.voiceComparison.fail, { runId, category: error instanceof SeriesDraftFailure ? error.category : "internal" });
    }
    if (result) throw refuse(result.refused);
    return null;
  },
});

/** The words come from the stored result, never from the page. */
export const save = mutation({
  args: { runId: v.id("voiceComparisons"), ids: v.array(v.string()) },
  returns: v.object({ version: v.number() }),
  handler: async (ctx, { runId, ids }) => {
    const userId = await requireUserId(ctx);
    const run = await ctx.db.get(runId);
    if (!run || run.userId !== userId || run.status !== "ready") throw refuse("These suggestions are not there any more. Compare again.");
    const { profile, account } = await open(ctx, userId, run.profileId);
    if (run.closed || profile.version !== run.version) throw refuse(changed);
    if (!ids.length) throw refuse("Choose at least one of the suggestions.");
    const chosen = (await shownOf(ctx, account, run)).suggestions.filter(({ id }) => ids.includes(id));
    if (chosen.length !== new Set(ids).size) throw refuse("A post that was quoted has changed since then. Look at what is left, or compare again.");
    const markdown = withSuggestions(profile.markdown, chosen);
    if (markdown === null) throw refuse(changed);
    if (markdown.length > LONGEST_VOICE)
      throw refuse(`With these, the voice would be longer than ${LONGEST_VOICE.toLocaleString("en-US")} characters. Choose fewer, or shorten the voice first.`);
    // The rest was suggested for a text that is not there any more, and the new version leaves it behind.
    return { version: await writeRevision(ctx, profile, { name: profile.name, markdown }, userId) };
  },
});

/** The owner wants none of these, or has read why it did not work. */
export const close = mutation({
  args: { runId: v.id("voiceComparisons") },
  returns: v.null(),
  handler: async (ctx, { runId }) => {
    const run = await ctx.db.get(runId);
    if (run?.userId === (await requireUserId(ctx)) && !(run.status === "running" && run.leaseUntil > Date.now())) await ctx.db.patch(runId, { closed: true });
    return null;
  },
});
