import { samePost, textPrint, type TextPrint } from "../lib/feed/alreadyPosted";
import { dueAt } from "../lib/schedules";
import { linkedInPayload } from "../lib/socialPayload";
import { ACTIVE_BUFFER_STATES } from "../lib/bufferContracts";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { brandTarget, readPublishRoute } from "./bufferDestinations";
import { historyRows } from "./linkedInHistory";
import { linkedInLink } from "./linkedInLink";
import { manualPublication, resolveReceipt, type Receipt } from "./markedByHand";
import { sha256 } from "./queueDispatch";
import { provenStop } from "./sendRecovery";

type Reader = QueryCtx | MutationCtx;
type Post = Doc<"v2Posts">;
type Attempt = Doc<"v2PublishAttempts">;
/** A post that is out, or that Buffer was asked to send. */
export type PublishedCopy = {
  id: Doc<"postedAnswers">["publishedId"];
  /** The Resonate post it went out from, if there is one. */
  postId?: Id<"v2Posts">;
  text: string;
  sentAt: number;
  /** Buffer has it, but it is not known to be out. */
  coming: boolean;
  url?: string;
  impressions: number | null;
};
type Comparable = { print: TextPrint; postId?: Id<"v2Posts">; read: (ctx: Reader) => Promise<PublishedCopy | null>; };

/** Older posts can come back on purpose. Only a recent look-alike is a likely accident. */
export const MATCH_MS = 180 * 86_400_000;
/** More than this in half a year cannot be compared in one request, so nothing is sent then. */
const MATCH_ROWS = 1000;
const TYPED_MS = 365 * 86_400_000;

export type PublicationHold =
  | { code: "published"; at: number; url?: string }
  | { code: "asked"; match: PublishedCopy }
  | { code: "link-again" }
  | { code: "other-account" }
  | { code: "too-many" };

export const sentText = (post: Pick<Post, "content" | "platformSettings">) =>
  linkedInPayload(post.content, post.platformSettings);
export const matchTexts = (post: Post, copy: Pick<PublishedCopy, "text">) => [sentText(post), copy.text];
/** What the owner was looking at when they answered: this post alone, or beside a published one. */
export const seenVersion = (post: Post, copy: PublishedCopy | null) =>
  sha256(JSON.stringify([post._id, ...(copy ? [copy.id, ...matchTexts(post, copy)] : [sentText(post)])]));

export const importedCopy = (row: Doc<"linkedInPosts">): PublishedCopy => ({
  id: row._id, postId: row.postId, text: row.text, sentAt: row.sentAt, coming: false, url: row.url,
  impressions: row.metrics?.impressions ?? null,
});
export async function markedCopy(ctx: Reader, receipt: Receipt, account: Doc<"linkedInAccounts"> | null): Promise<PublishedCopy> {
  const { at, url, row } = await resolveReceipt(ctx, receipt, account);
  return {
    id: receipt._id, postId: receipt.postId, text: receipt.text, sentAt: at, coming: false, url,
    impressions: row?.metrics?.impressions ?? null,
  };
}
const moment = (value: string | undefined) => (value && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null);
/** Buffer took it, or might have: only proof that it did not counts as a stop. */
const maybeSent = (attempt: Attempt) =>
  attempt.providerId === "buffer" &&
  (["pending", "success", "ambiguous"].includes(attempt.status) || Boolean(attempt.providerPostId) ||
    Boolean(attempt.reviewed && !provenStop(attempt)));
/** What Buffer was asked to send, unless Buffer said it will not go out. */
export async function sentCopy(ctx: Reader, attempt: Attempt): Promise<PublishedCopy | null> {
  if (!maybeSent(attempt)) return null;
  const states = await ctx.db.query("v2ProviderStates").withIndex("by_post", (q) => q.eq("postId", attempt.postId)).order("desc").take(20);
  const state = states.find((row) => !row.simulated && (row.lastAttemptId === attempt._id ||
    (attempt.providerPostId !== undefined && row.providerPostId === attempt.providerPostId)));
  if (state && ["cancelled", "removed", "failed"].includes(state.status) &&
      (attempt.status === "success" || (state.providerPostId && state.providerPostId === attempt.providerPostId))) return null;
  return {
    id: attempt._id, postId: attempt.postId, text: attempt.submissionSnapshot.content,
    sentAt: moment(state?.publishedAt) ?? moment(state?.dueAt) ?? dueAt(attempt.submissionSnapshot) ?? attempt.createdAt,
    coming: state?.status !== "published", url: state?.publishedUrl, impressions: null,
  };
}

/**
 * Sends made longer ago that can still go out, or went out since. Found by
 * their delivery state, because a post can wait in Buffer for a long time.
 */
async function olderSends(ctx: Reader, userId: string, from: number, known: ReadonlySet<string>) {
  const states = (status: Doc<"v2ProviderStates">["status"], since = 0) => ctx.db.query("v2ProviderStates")
    .withIndex("by_provider_status_and_last_checked", (q) => {
      const rows = q.eq("providerId", "buffer").eq("status", status);
      return since ? rows.gte("lastCheckedAt", since) : rows;
    }).take(MATCH_ROWS + 1);
  const unsettled = (status: Attempt["status"]) => ctx.db.query("v2PublishAttempts")
    .withIndex("by_provider_and_status", (q) => q.eq("providerId", "buffer").eq("status", status)).take(MATCH_ROWS + 1);
  const lists: { postId: Id<"v2Posts"> }[][] = await Promise.all([
    ...ACTIVE_BUFFER_STATES.map((status) => states(status)), states("published", from), unsettled("pending"), unsettled("ambiguous"),
  ]);
  const found = [];
  for (const postId of new Set(lists.flat().map((row) => row.postId))) {
    if (known.has(postId)) continue;
    // One at a time: an attempt can be large, and the newest one is nearly always it.
    for await (const attempt of ctx.db.query("v2PublishAttempts").withIndex("by_post", (q) => q.eq("postId", postId)).order("desc")) {
      if (attempt.userId === userId && !maybeSent(attempt)) continue;
      if (attempt.userId === userId) found.push(attempt);
      break;
    }
  }
  return { found, complete: lists.every((list) => list.length <= MATCH_ROWS) };
}

/**
 * Every recent text that is out or on its way: sent by Resonate, marked by the
 * owner and found on LinkedIn. All of them count, even when two are the same
 * post, because each can be the only one with the right words.
 */
export async function recentCopies(
  ctx: Reader, userId: string, brandId: Post["brandId"], account: Doc<"linkedInAccounts"> | null,
) {
  const from = Date.now() - MATCH_MS;
  const [rows, receipts, attempts] = await Promise.all([
    account ? historyRows(ctx, account, from).take(MATCH_ROWS + 1) : [],
    // The day the owner typed can be wrong. What is known now decides whether it is recent.
    ctx.db.query("manualPublications")
      .withIndex("by_user_brand_and_time", (q) => q.eq("userId", userId).eq("brandId", brandId).gte("at", from - TYPED_MS))
      .order("desc").take(MATCH_ROWS + 1),
    ctx.db.query("v2PublishAttempts")
      .withIndex("by_user_and_time", (q) => q.eq("userId", userId).gte("createdAt", from))
      .order("desc").take(MATCH_ROWS + 1),
  ]);
  const newest = new Map<string, Attempt>();
  for (const attempt of attempts) if (maybeSent(attempt) && !newest.has(attempt.postId)) newest.set(attempt.postId, attempt);
  const older = await olderSends(ctx, userId, from, new Set(newest.keys()));
  const sent = [...newest.values(), ...older.found].filter((attempt) => attempt.submissionSnapshot.brandId === brandId);
  const recent = (copy: PublishedCopy | null) => (copy && (copy.coming || copy.sentAt >= from) ? copy : null);
  const copies: Comparable[] = [
    ...sent.map((attempt) => ({
      print: textPrint(attempt.submissionSnapshot.content), postId: attempt.postId,
      read: async (ctx: Reader) => recent(await sentCopy(ctx, attempt)),
    })),
    ...receipts.map((receipt) => ({
      print: textPrint(receipt.text), postId: receipt.postId, read: async (ctx: Reader) => recent(await markedCopy(ctx, receipt, account)),
    })),
    ...rows.map((row) => ({ print: textPrint(row.text, row.links), postId: row.postId, read: async () => importedCopy(row) })),
  ];
  return {
    rows, receipts, copies, complete: older.complete && [rows, receipts, attempts].every((list) => list.length <= MATCH_ROWS),
  };
}

/** A post this one looks like, unless the owner already said that exactly these two are different. */
export async function unansweredMatch(ctx: Reader, post: Post, copies: Comparable[]) {
  const print = textPrint(sentText(post));
  const matches = copies.filter((copy) => copy.postId !== post._id && samePost(print, copy.print));
  if (!matches.length) return null;
  const answers = await ctx.db
    .query("postedAnswers")
    .withIndex("by_post", (q) => q.eq("postId", post._id))
    .collect();
  for (const { read } of matches) {
    const copy = await read(ctx);
    if (!copy) continue;
    const texts = JSON.stringify(matchTexts(post, copy));
    if (!answers.some((a) => a.publishedId === copy.id && JSON.stringify(a.texts) === texts)) return copy;
  }
  return null;
}

/**
 * Where a brand's posts go, and the linked account they are compared with.
 * Comparing with one account while sending to another would prove nothing, so
 * a link that no longer matches counts as lapsed. An account that is linked
 * for someone else is `foreign`: nothing may be sent to it from here, and what
 * it published is not theirs to see.
 */
export async function feedAccount(ctx: Reader, userId: string, brandId: Post["brandId"]) {
  const [{ route, row }, link] = await Promise.all([
    readPublishRoute(ctx, brandTarget(userId, brandId)), linkedInLink(ctx, userId, brandId),
  ]);
  const { destination } = row ?? {};
  const same = !destination || !link.account ||
    (destination.channelId === link.account.channelId && destination.organizationId === link.account.organizationId);
  const owner = destination && await ctx.db.query("linkedInAccounts").withIndex("by_channel", (q) =>
    q.eq("organizationId", destination.organizationId).eq("channelId", destination.channelId)).first();
  return {
    route, destination, account: same ? link.account : null, lapsed: link.lapsed || !same,
    foreign: Boolean(owner && (owner.userId !== userId || owner.brandId !== brandId)),
  };
}

/** What a draft of this brand is compared with. Read once when several posts are checked in one request. */
export async function loadComparison(ctx: Reader, userId: string, brandId: Post["brandId"]) {
  const { account, lapsed, foreign } = await feedAccount(ctx, userId, brandId);
  return { lapsed, foreign, ...(await recentCopies(ctx, userId, brandId, account)) };
}
export type Comparison = Awaited<ReturnType<typeof loadComparison>>;

/**
 * Is this post already out, or might it be? Every path that can send asks
 * this, right up to the last check before the request.
 */
export async function publicationHold(ctx: Reader, post: Post, shared?: Comparison): Promise<PublicationHold | null> {
  const receipt = await manualPublication(ctx, post._id);
  if (receipt) return { code: "published", at: receipt.at, ...(receipt.url ? { url: receipt.url } : {}) };
  if (post.channelId !== "linkedin") return null;
  const { lapsed, foreign, copies, complete } = shared ?? (await loadComparison(ctx, post.userId, post.brandId));
  if (foreign) return { code: "other-account" };
  if (lapsed) return { code: "link-again" };
  if (!complete) return { code: "too-many" };
  const match = await unansweredMatch(ctx, post, copies);
  return match ? { code: "asked", match } : null;
}

const messages = {
  published: "This post is marked as already published on LinkedIn.",
  asked: "This looks like a post that is already out or on its way. Open its schedule review and say whether it is the same one.",
  "too-many": "There are too many recent posts on this account to check this one for repeats, so it cannot be sent.",
  "other-account": "This LinkedIn account belongs to another workspace, so nothing can be sent to it from here.",
  "link-again": "The LinkedIn account behind this brand changed. It has to be linked again before anything can be sent.",
};
export const publicationHoldMessage = (hold: Pick<PublicationHold, "code">) => messages[hold.code];
/** Reasons that always stop a send before Buffer is asked to create anything. */
export const publicationRefusals: ReadonlySet<string> = new Set(Object.values(messages));
