import { blogEditorialFingerprint } from "../lib/blogContract";
import { articleArtifactVersion, canonicalJson } from "../lib/articleContracts";
import { LEAST_LEAD_MS } from "../lib/feed/classify";
import { dueAt } from "../lib/schedules";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { topUpsOn } from "./bufferLiveChecks";
import { readPublishRoute } from "./bufferDestinations";
import { latestIntent } from "./intentPlacement";
import { linkedInLink } from "./linkedInLink";
import type { BrandId } from "./campaignAccess";
import { buildReviewed, changedReviewFields, lastingParts, reviewInputs, type ReviewField } from "./publishReview";
import { sha256 } from "./queueDispatch";
import { queueCapacity } from "./queuePlanning";

type Reader = QueryCtx | MutationCtx;
type Post = Doc<"v2Posts">;
export type Confirmation = Doc<"sendConfirmations">;

/** Far more than Buffer holds together with what waits for it. */
export const MOST_OPEN = 100;

/** What a confirmation is worth now. Only `waiting` lets a post go out. */
export type ConfirmationState =
  | { code: "waiting" | "too-late" | "taken-back" | "used" }
  | { code: "changed"; what: ReviewField[] };

export function confirmationState(
  row: Pick<Confirmation, "post" | "parts" | "dueAt" | "attemptId" | "takenBackAt">,
  current: { post: string; parts: string },
  now: number,
): ConfirmationState {
  if (row.takenBackAt !== undefined) return { code: "taken-back" };
  if (row.attemptId !== undefined) return { code: "used" };
  const what = changedReviewFields(row.parts, current.parts);
  if (what.length || row.post !== current.post) return { code: "changed", what: what.length ? what : ["post"] };
  return { code: row.dueAt - now <= LEAST_LEAD_MS ? "too-late" : "waiting" };
}

/** Every series the post is in, by link or through the campaign it came from. */
async function seriesOf(ctx: Reader, post: Post) {
  const links = await ctx.db.query("seriesPostLinks").withIndex("by_post", (q) => q.eq("postId", post._id)).collect();
  const [linked, campaign] = await Promise.all([
    Promise.all(links.map(({ seriesId }) => ctx.db.get(seriesId))),
    post.sourceCampaignId
      ? ctx.db.query("postSeries").withIndex("by_user_campaign_archive", (q) => q.eq("userId", post.userId).eq("campaignId", post.sourceCampaignId)).collect()
      : [],
  ]);
  const found = new Map([...linked, ...campaign].flatMap((series) => (series ? [[series._id as string, series.revision]] : [])));
  return [...found].sort(([a], [b]) => (a < b ? -1 : 1));
}

/**
 * Everything that is confirmed. `post` covers the whole saved post, its
 * publishing record, its article and its series, so that also a change that is
 * undone again ends the confirmation: each one leaves a later date behind. Left
 * out is only what sending writes itself. `parts` says what changed, and holds
 * the images and the account, which are not in the post.
 */
export async function confirmedVersion(ctx: Reader, post: Post, inputs?: Parameters<typeof buildReviewed>[2]) {
  const [intent, article, series, reviewed] = await Promise.all([
    latestIntent(ctx, post._id), post.companionLink ? ctx.db.get(post.companionLink.articlePostId as Id<"v2Posts">) : null,
    seriesOf(ctx, post), buildReviewed(ctx, post, inputs),
  ]);
  const saved = { ...post, bufferAssetBindings: undefined };
  const record = intent && { ...intent, activeBufferClaimKey: undefined, updatedAt: undefined };
  return {
    post: await sha256(canonicalJson([
      saved, record,
      article && [article._id, blogEditorialFingerprint(article), articleArtifactVersion(article.blogArtifact), article.updatedAt], series,
    ])),
    parts: lastingParts(reviewed),
  };
}

export const confirmationFor = (ctx: Reader, postId: Id<"v2Posts">): Promise<Confirmation | null> =>
  ctx.db.query("sendConfirmations").withIndex("by_post", (q) => q.eq("postId", postId)).unique();

/** Whether the owner confirmed it after the last try to send it, and that led to no other try. */
export async function confirmedSince(ctx: Reader, post: Post, attempts: readonly Pick<Doc<"v2PublishAttempts">, "createdAt">[]) {
  const row = await confirmationFor(ctx, post._id);
  return row !== null && row.takenBackAt === undefined && attempts.every(({ createdAt }) => createdAt < row.confirmedAt);
}

/** True while this person is linked to exactly the account the post would go to, and may send to it. */
async function linkedForSending(ctx: Reader, userId: string, post: Post) {
  const [{ route, row, foreign }, { account }] = await Promise.all([readPublishRoute(ctx, post), linkedInLink(ctx, userId, post.brandId)]);
  const destination = row?.destination;
  return route.kind === "brand-route" && !foreign && account !== null && destination !== undefined &&
    destination.channelId === account.channelId && destination.organizationId === account.organizationId;
}

const OFF = "Resonate does not send by itself at the moment.";
const PAUSED = "Your own limit for this account is 0, so nothing goes to Buffer.";
/** Why this post cannot wait in line for a free place, or null. Everything else about it was checked before. */
export async function waitProblem(ctx: Reader, userId: string, post: Post): Promise<string | null> {
  if (!topUpsOn()) return OFF;
  if (["pending", "rejected"].includes(post.variantReviewStatus ?? "")) return "Choose this version of the post first.";
  if ((dueAt(post) ?? 0) - Date.now() <= LEAST_LEAD_MS) return "Its time is too close to wait for a free place.";
  if (!(await linkedForSending(ctx, userId, post))) return "This LinkedIn account is not linked to you, so nothing can wait in line for it.";
  const reservations = await ctx.db.query("queueReservations").withIndex("by_post_and_identity", (q) => q.eq("postId", post._id)).collect();
  return reservations.some(({ status }) => status === "reserved") ? "This post already holds a place in the queue." : null;
}

const over: Record<ConfirmationState["code"], string | null> = {
  waiting: null,
  changed: "The post changed after you confirmed it. Review it again.",
  "too-late": "Its time was too close to send it safely.",
  "taken-back": "You took this confirmation back.",
  used: "This confirmation was already used.",
};

/** Whether a confirmation still counts, whatever else stops the post at this moment. */
export type Standing = {
  stands: boolean;
  /** What ended it, or why the post does not go out by itself for now. */
  sentence?: string;
  /** What was confirmed, while it stands: it can be another day than a screen that was left open remembers. */
  given?: { accountLabel: string; date: string; time: string; timezone: string };
  /** It ended because the post was handed on. What came of that is told with the attempt. */
  used?: boolean;
};
export async function standingOf(ctx: Reader, row: Confirmation, post: Post, inputs?: Awaited<ReturnType<typeof reviewInputs>>): Promise<Standing> {
  const state = confirmationState(row, await confirmedVersion(ctx, post, inputs), Date.now());
  if (state.code === "used") return { stands: false, used: true };
  const ended = over[state.code];
  if (ended) return { stands: false, sentence: ended };
  const sentence = (await waitProblem(ctx, row.userId, post)) ?? (inputs?.capacity?.constraint?.channelLimit === 0 ? PAUSED : row.held?.sentence);
  const { displayName } = inputs?.row?.destination ?? {};
  return {
    stands: true, ...(sentence ? { sentence } : {}),
    // A post that changed since then does not get this far.
    ...(displayName ? { given: { accountLabel: displayName, date: post.scheduledDate!, time: post.scheduledTime!, timezone: post.timezone } } : {}),
  };
}

/** What the page tells about a post that was confirmed and is not sent yet. */
export type OpenConfirmation = {
  row: Confirmation;
  /** Set when it still stands, but the post cannot go out as things are. */
  hold: { check: string; sentence: string } | null;
  /** What ended it. Null while it stands. */
  changed: ReviewField[] | null;
};
/** Reads what is confirmed for one account, and then says for each post what that is worth now. */
export async function openConfirmations(ctx: Reader, userId: string, brandId: BrandId) {
  const rows = (await ctx.db.query("sendConfirmations").withIndex("by_account_and_time", (q) =>
    q.eq("userId", userId).eq("brandId", brandId).gt("dueAt", Date.now())).take(MOST_OPEN))
    .filter((row) => row.attemptId === undefined && row.takenBackAt === undefined);
  const capacity = rows.length ? await queueCapacity(ctx, { userId, brandId, channelId: "linkedin", accountId: null }) : undefined;
  return async (post: Post): Promise<OpenConfirmation | null> => {
    const row = rows.find(({ postId }) => postId === post._id);
    if (!row) return null;
    const state = confirmationState(row, await confirmedVersion(ctx, post, await reviewInputs(ctx, post, capacity)), Date.now());
    if (state.code === "changed") return { row, hold: null, changed: state.what };
    const sentence = topUpsOn() ? over[state.code] ?? (capacity?.constraint?.channelLimit === 0 ? PAUSED : null) : OFF;
    return { row, changed: null, hold: sentence ? { check: state.code, sentence } : row.held ?? null };
  };
}

/**
 * Why a confirmation does not let this post go out now, or null. The step that
 * takes the place asks this in its own transaction. The last check before
 * Buffer creates the post asks again, with the attempt that used it up: that
 * attempt is then the only thing that may have changed.
 */
export async function confirmationHold(ctx: Reader, row: Confirmation | null, post: Post, userId: string, sending?: Id<"v2PublishAttempts">) {
  if (!row || row.postId !== post._id || row.userId !== userId || row.attemptId !== sending) return over.used;
  const { post: version, parts } = await confirmedVersion(ctx, post);
  const state = sending
    ? confirmationState({ ...row, attemptId: undefined, parts: lastingParts(row.parts, "attempt") }, { post: version, parts: lastingParts(parts, "attempt") }, Date.now())
    : confirmationState(row, { post: version, parts }, Date.now());
  return over[state.code] ?? (await waitProblem(ctx, userId, post));
}
