import { samePost, textPrint } from "../lib/feed/alreadyPosted";
import { sameLinkedInPost } from "../lib/linkedInLinks";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { BrandId } from "./campaignAccess";
import { sha256 } from "./queueDispatch";

type Reader = QueryCtx | MutationCtx;
type Receipt = Doc<"manualPublications">;
/** The newest marked posts of one brand that are still compared with drafts and imports. */
const RECEIPTS = 200;
/** How far the day the owner typed can be from the real one. */
const TYPED_DAY_MS = 7 * 86_400_000;

export function manualPublication(ctx: Reader, postId: Id<"v2Posts">) {
  return ctx.db.query("manualPublications").withIndex("by_post", (q) => q.eq("postId", postId)).first();
}
export function manualPublications(ctx: Reader, userId: string, brandId: BrandId) {
  return ctx.db
    .query("manualPublications")
    .withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId))
    .order("desc")
    .take(RECEIPTS);
}
/** Which record an "undo" was clicked for. A corrected one is another record. */
export const receiptVersion = (receipt: Receipt) =>
  sha256(JSON.stringify([receipt._id, receipt.at, receipt.url, receipt.linkedInPostId]));

/** For lists of posts: when a post went out by hand, and whether another post already stands for it. */
export async function postedByHand(ctx: Reader, post: Doc<"v2Posts">) {
  const receipt = post.channelId === "linkedin" && post.status === "published" ? await manualPublication(ctx, post._id) : null;
  return { postedAt: receipt?.at ?? null, postedCopy: Boolean(receipt?.copyOf) };
}

async function join(ctx: MutationCtx, receipt: Receipt, row: Doc<"linkedInPosts">) {
  const guess = receipt.linkedInPostId ? await ctx.db.get(receipt.linkedInPostId) : null;
  if (guess?.postId === receipt.postId) await ctx.db.patch(guess._id, { postId: undefined });
  await ctx.db.patch(row._id, { postId: receipt.postId });
  // From now on the imported record says when and where it went out.
  await ctx.db.patch(receipt._id, { linkedInPostId: row._id, at: row.sentAt, url: row.url ?? receipt.url });
  // Drafts the owner told apart from this post stay told apart.
  const answers = await ctx.db.query("postedAnswers").withIndex("by_published", (q) => q.eq("publishedId", receipt._id)).collect();
  for (const { userId, postId, texts } of answers)
    await ctx.db.insert("postedAnswers", { userId, postId, publishedId: row._id, texts: [texts[0], row.text] });
}

/**
 * Finds the imported post for everything the owner marked before the import
 * had seen it. An address the owner typed decides alone, even over an earlier
 * guess. Without one, the words have to match close to that day, and only when
 * no other pair is possible. A pair the owner told apart is never joined.
 */
export async function joinMarked(
  ctx: MutationCtx, account: Doc<"linkedInAccounts">, rows: Doc<"linkedInPosts">[], complete: boolean,
) {
  const receipts = (await manualPublications(ctx, account.userId, account.brandId)).filter((r) => !r.copyOf);
  const taken = new Set<string>();
  for (const receipt of receipts) {
    if (!receipt.typedUrl) continue;
    const found = rows.filter((row) => sameLinkedInPost(row.url, receipt.typedUrl));
    if (found.length !== 1 || (found[0].postId && found[0].postId !== receipt.postId) || taken.has(found[0]._id)) continue;
    taken.add(found[0]._id).add(receipt._id);
    if (receipt.linkedInPostId !== found[0]._id) await join(ctx, receipt, found[0]);
  }
  // A later page of a half-finished import could hold a better match.
  if (!complete) return;
  const free = rows.filter((row) => !row.postId && !taken.has(row._id)).map((row) => ({ row, print: textPrint(row.text) }));
  const pairs: { receipt: Receipt; row: Doc<"linkedInPosts"> }[] = [];
  for (const receipt of receipts) {
    if (receipt.linkedInPostId || taken.has(receipt._id)) continue;
    const print = textPrint(receipt.text);
    const near = free.filter((other) =>
      Math.abs(receipt.at - other.row.sentAt) < TYPED_DAY_MS &&
      sameLinkedInPost(other.row.url, receipt.typedUrl) !== false && samePost(print, other.print));
    if (!near.length) continue;
    const answers = await ctx.db.query("postedAnswers").withIndex("by_post", (q) => q.eq("postId", receipt.postId)).collect();
    for (const { row } of near)
      if (!answers.some((answer) => answer.publishedId === row._id)) pairs.push({ receipt, row });
  }
  const only = (match: (pair: (typeof pairs)[number]) => boolean) => pairs.filter(match).length === 1;
  for (const { receipt, row } of pairs)
    if (only((pair) => pair.receipt === receipt) && only((pair) => pair.row === row)) await join(ctx, receipt, row);
}
