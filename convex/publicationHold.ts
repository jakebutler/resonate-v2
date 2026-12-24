import { samePost, textPrint, type TextPrint } from "../lib/feed/alreadyPosted";
import { linkedInPayload } from "../lib/socialPayload";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { brandTarget, readPublishRoute } from "./bufferDestinations";
import { historyRows, linkedInLink } from "./linkedInHistory";
import { manualPublication, manualPublications } from "./markedByHand";
import { sha256 } from "./queueDispatch";

type Reader = QueryCtx | MutationCtx;
type Post = Doc<"v2Posts">;
/** A post that is out: found on LinkedIn, or marked by the owner before the import found it. */
export type PublishedCopy = Pick<Doc<"linkedInPosts">, "text" | "sentAt" | "url"> & {
  id: Doc<"postedAnswers">["publishedId"];
  /** The Resonate post it went out from, if there is one. */
  postId?: Id<"v2Posts">;
  impressions: number | null;
};
/** Older posts can come back on purpose. Only a recent look-alike is a likely accident. */
export const MATCH_MS = 180 * 86_400_000;
export const MATCH_ROWS = 1000;

export type PublicationHold =
  | { code: "published"; at: number; url?: string }
  | { code: "asked"; match: PublishedCopy }
  | { code: "link-again" };

export const sentText = (post: Pick<Post, "content" | "platformSettings">) =>
  linkedInPayload(post.content, post.platformSettings);
export const matchTexts = (post: Post, copy: Pick<PublishedCopy, "text">) => [sentText(post), copy.text];
/** What the owner was looking at when they answered: this post alone, or beside a published one. */
export const seenVersion = (post: Post, copy: PublishedCopy | null) =>
  sha256(JSON.stringify(copy ? matchTexts(post, copy) : [sentText(post)]));

export const importedCopy = (row: Doc<"linkedInPosts">): PublishedCopy => ({
  id: row._id, postId: row.postId, text: row.text, sentAt: row.sentAt, url: row.url,
  impressions: row.metrics?.impressions ?? null,
});
export const markedCopy = (receipt: Doc<"manualPublications">): PublishedCopy => ({
  id: receipt._id, postId: receipt.postId, text: receipt.text, sentAt: receipt.at, url: receipt.url, impressions: null,
});

/** Everything that went out recently, prepared for comparing. `rows` is what the import found. */
export async function recentCopies(
  ctx: Reader, userId: string, brandId: Post["brandId"], account: Doc<"linkedInAccounts"> | null,
) {
  const from = Date.now() - MATCH_MS;
  const [rows, receipts] = await Promise.all([
    account ? historyRows(ctx, account, from).take(MATCH_ROWS) : [],
    manualPublications(ctx, userId, brandId),
  ]);
  // Once the import has found a marked post, its imported copy is the one to compare with.
  const marked = receipts.filter((r) => !r.copyOf && !r.linkedInPostId && r.at >= from);
  const copies = [...rows.map(importedCopy), ...marked.map(markedCopy)].map((copy) => ({ copy, print: textPrint(copy.text) }));
  return { rows, copies };
}

/** A published post this one looks like, unless the owner already said it is a different one. */
export async function unansweredMatch(ctx: Reader, post: Post, recent: { copy: PublishedCopy; print: TextPrint }[]) {
  const print = textPrint(sentText(post));
  const matches = recent.filter(({ copy, print: other }) => copy.postId !== post._id && samePost(print, other));
  if (!matches.length) return null;
  const answers = await ctx.db
    .query("postedAnswers")
    .withIndex("by_post", (q) => q.eq("postId", post._id))
    .collect();
  const answered = (copy: PublishedCopy) => {
    const texts = JSON.stringify(matchTexts(post, copy));
    return answers.some((a) => a.publishedId === copy.id && JSON.stringify(a.texts) === texts);
  };
  return matches.find(({ copy }) => !answered(copy))?.copy ?? null;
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
  const manual = await manualPublication(ctx, post._id);
  if (manual) return { code: "published", at: manual.at, ...(manual.url ? { url: manual.url } : {}) };
  if (post.channelId !== "linkedin") return null;
  const { account, lapsed } = await feedAccount(ctx, post.userId, post.brandId);
  if (lapsed) return { code: "link-again" };
  const { copies } = await recentCopies(ctx, post.userId, post.brandId, account);
  const match = await unansweredMatch(ctx, post, copies);
  return match ? { code: "asked", match } : null;
}

const messages = {
  published: "This post is marked as already published on LinkedIn.",
  asked: "This looks like a post that is already on LinkedIn. Open its schedule review and say whether it is the same one.",
  "link-again": "The LinkedIn account behind this brand changed. It has to be linked again before anything can be sent.",
};
export const publicationHoldMessage = (hold: Pick<PublicationHold, "code">) => messages[hold.code];
/** Reasons that always stop a send before Buffer is asked to create anything. */
export const publicationRefusals: ReadonlySet<string> = new Set(Object.values(messages));
