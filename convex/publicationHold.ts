import { samePost, textPrint, type TextPrint } from "../lib/feed/alreadyPosted";
import { linkedInPayload } from "../lib/socialPayload";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { brandTarget, readPublishRoute } from "./bufferDestinations";
import { historyRows, linkedInLink } from "./linkedInHistory";
import { sha256 } from "./queueDispatch";

type Reader = QueryCtx | MutationCtx;
type Post = Doc<"v2Posts">;
type Published = Doc<"linkedInPosts">;
/** Older posts can come back on purpose. Only a recent look-alike is a likely accident. */
export const MATCH_MS = 180 * 86_400_000;
export const MATCH_ROWS = 1000;

export type PublicationHold =
  | { code: "published"; at: number; url?: string }
  | { code: "asked"; match: Published }
  | { code: "link-again" };

export const sentText = (post: Pick<Post, "content" | "platformSettings">) =>
  linkedInPayload(post.content, post.platformSettings);
export const matchTexts = (post: Post, row: Published) => [sentText(post), row.text];
/** What the owner was looking at when they answered: this post alone, or beside a published one. */
export const seenVersion = (post: Post, row: Published | null) =>
  sha256(JSON.stringify(row ? matchTexts(post, row) : [sentText(post)]));

export function manualPublication(ctx: Reader, postId: Id<"v2Posts">) {
  return ctx.db.query("manualPublications").withIndex("by_post", (q) => q.eq("postId", postId)).first();
}

/** Recent posts on this account, prepared for comparing. */
export async function recentPrints(ctx: Reader, account: Doc<"linkedInAccounts">) {
  const rows = await historyRows(ctx, account, Date.now() - MATCH_MS).take(MATCH_ROWS);
  return rows.map((row) => ({ row, print: textPrint(row.text) }));
}

/** A published post this one looks like, unless the owner already said it is a different one. */
export async function unansweredMatch(ctx: Reader, post: Post, recent: { row: Published; print: TextPrint }[]) {
  const print = textPrint(sentText(post));
  const matches = recent.filter(({ row, print: other }) => row.postId !== post._id && samePost(print, other));
  if (!matches.length) return null;
  const answers = await ctx.db
    .query("postedAnswers")
    .withIndex("by_post", (q) => q.eq("postId", post._id))
    .collect();
  const answered = (row: Published) => {
    const texts = JSON.stringify(matchTexts(post, row));
    return answers.some((a) => a.linkedInPostId === row._id && JSON.stringify(a.texts) === texts);
  };
  return matches.find(({ row }) => !answered(row))?.row ?? null;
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
  if (!account) return null;
  const match = await unansweredMatch(ctx, post, await recentPrints(ctx, account));
  return match ? { code: "asked", match } : null;
}

const messages = {
  published: "This post is marked as already published on LinkedIn.",
  asked: "This looks like a post that is already on LinkedIn. Open its schedule review and say whether it is the same one.",
  "link-again": "The LinkedIn account behind this brand changed. It has to be linked again before anything can be sent.",
};
export const publicationHoldMessage = (hold: PublicationHold) => messages[hold.code];
/** Reasons that always stop a send before Buffer is asked to create anything. */
export const publicationRefusals: ReadonlySet<string> = new Set(Object.values(messages));
