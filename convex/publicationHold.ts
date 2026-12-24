import { samePost, textPrint, type TextPrint } from "../lib/feed/alreadyPosted";
import { historyLinkKeys } from "../lib/linkedInLinks";
import { dueAt } from "../lib/schedules";
import { linkedInPayload } from "../lib/socialPayload";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { brandTarget, readPublishRoute } from "./bufferDestinations";
import { historyRows, linkedInLink } from "./linkedInHistory";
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
type Comparable = { print: TextPrint; postId?: Id<"v2Posts">; read: (ctx: Reader) => Promise<PublishedCopy | null>; imported: boolean };

/** Older posts can come back on purpose. Only a recent look-alike is a likely accident. */
export const MATCH_MS = 180 * 86_400_000;
/** More than this in half a year cannot be compared in one request, so nothing is sent then. */
const MATCH_ROWS = 1000;

export type PublicationHold =
  | { code: "published"; at: number; url?: string }
  | { code: "asked"; match: PublishedCopy }
  | { code: "link-again" }
  | { code: "too-many" };

export const sentText = (post: Pick<Post, "content" | "platformSettings">) =>
  linkedInPayload(post.content, post.platformSettings);
export const matchTexts = (post: Post, copy: Pick<PublishedCopy, "text">) => [sentText(post), copy.text];
/** What the owner was looking at when they answered: this post alone, or beside a published one. */
export const seenVersion = (post: Post, copy: PublishedCopy | null) =>
  sha256(JSON.stringify(copy ? matchTexts(post, copy) : [sentText(post)]));

export const importedCopy = (row: Doc<"linkedInPosts">): PublishedCopy => ({
  id: row._id, postId: row.postId, text: row.text, sentAt: row.sentAt, coming: false, url: row.url,
  impressions: row.metrics?.impressions ?? null,
});
export async function markedCopy(ctx: Reader, receipt: Receipt): Promise<PublishedCopy> {
  const { at, url, row } = await resolveReceipt(ctx, receipt);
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
  if (attempt.status === "success" && state && ["cancelled", "removed", "failed"].includes(state.status)) return null;
  return {
    id: attempt._id, postId: attempt.postId, text: attempt.submissionSnapshot.content,
    sentAt: moment(state?.publishedAt) ?? moment(state?.dueAt) ?? dueAt(attempt.submissionSnapshot) ?? attempt.createdAt,
    coming: state?.status !== "published", url: state?.publishedUrl, impressions: null,
  };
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
    ctx.db.query("manualPublications")
      .withIndex("by_user_brand_and_time", (q) => q.eq("userId", userId).eq("brandId", brandId).gte("at", from))
      .order("desc").take(MATCH_ROWS + 1),
    ctx.db.query("v2PublishAttempts")
      .withIndex("by_user_and_time", (q) => q.eq("userId", userId).gte("createdAt", from))
      .order("desc").take(MATCH_ROWS + 1),
  ]);
  const newest = new Map<string, Attempt>();
  for (const attempt of attempts)
    if (attempt.submissionSnapshot.brandId === brandId && maybeSent(attempt) && !newest.has(attempt.postId))
      newest.set(attempt.postId, attempt);
  const copies: Comparable[] = [
    ...[...newest.values()].map((attempt) => ({
      print: textPrint(attempt.submissionSnapshot.content), postId: attempt.postId, imported: false,
      read: (ctx: Reader) => sentCopy(ctx, attempt),
    })),
    ...receipts.map((receipt) => ({
      print: textPrint(receipt.text), postId: receipt.postId, imported: false, read: (ctx: Reader) => markedCopy(ctx, receipt),
    })),
    ...rows.map((row) => ({
      print: textPrint(row.text, historyLinkKeys(row)), postId: row.postId, imported: true, read: async () => importedCopy(row),
    })),
  ];
  return { rows, receipts, copies, complete: [rows, receipts, attempts].every((list) => list.length <= MATCH_ROWS) };
}

/** A post this one looks like, unless the owner already said it is a different one. */
export async function unansweredMatch(ctx: Reader, post: Post, copies: Comparable[]) {
  const print = textPrint(sentText(post));
  const matches = copies.filter((copy) => copy.postId !== post._id && samePost(print, copy.print));
  if (!matches.length) return null;
  const answers = await ctx.db
    .query("postedAnswers")
    .withIndex("by_post", (q) => q.eq("postId", post._id))
    .collect();
  const answered = new Set<string>();
  for (const { postId, imported, read } of matches) {
    // Buffer's own record of the same post was answered already.
    if (imported && postId && answered.has(postId)) continue;
    const copy = await read(ctx);
    if (!copy) continue;
    const texts = JSON.stringify(matchTexts(post, copy));
    if (!answers.some((a) => a.publishedId === copy.id && JSON.stringify(a.texts) === texts)) return copy;
    if (postId && ctx.db.normalizeId("v2PublishAttempts", copy.id)) answered.add(postId);
  }
  return null;
}

/**
 * Where a brand's posts go, and the linked account they are compared with.
 * Comparing with one account while sending to another would prove nothing, so
 * a link that no longer matches counts as lapsed.
 */
export async function feedAccount(ctx: Reader, userId: string, brandId: Post["brandId"]) {
  const [{ route, row }, link] = await Promise.all([
    readPublishRoute(ctx, brandTarget(userId, brandId)), linkedInLink(ctx, userId, brandId),
  ]);
  const { destination } = row ?? {};
  const same = !destination || !link.account ||
    (destination.channelId === link.account.channelId && destination.organizationId === link.account.organizationId);
  return { route, destination, account: same ? link.account : null, lapsed: link.lapsed || !same };
}

/**
 * Is this post already out, or might it be? Every path that can send asks
 * this, right up to the last check before the request.
 */
export async function publicationHold(ctx: Reader, post: Post): Promise<PublicationHold | null> {
  const receipt = await manualPublication(ctx, post._id);
  if (receipt) return { code: "published", at: receipt.at, ...(receipt.url ? { url: receipt.url } : {}) };
  if (post.channelId !== "linkedin") return null;
  const { account, lapsed } = await feedAccount(ctx, post.userId, post.brandId);
  if (lapsed) return { code: "link-again" };
  const { copies, complete } = await recentCopies(ctx, post.userId, post.brandId, account);
  if (!complete) return { code: "too-many" };
  const match = await unansweredMatch(ctx, post, copies);
  return match ? { code: "asked", match } : null;
}

const messages = {
  published: "This post is marked as already published on LinkedIn.",
  asked: "This looks like a post that is already out or on its way. Open its schedule review and say whether it is the same one.",
  "too-many": "There are too many recent posts on this account to check this one for repeats, so it cannot be sent.",
  "link-again": "The LinkedIn account behind this brand changed. It has to be linked again before anything can be sent.",
};
export const publicationHoldMessage = (hold: Pick<PublicationHold, "code">) => messages[hold.code];
/** Reasons that always stop a send before Buffer is asked to create anything. */
export const publicationRefusals: ReadonlySet<string> = new Set(Object.values(messages));
