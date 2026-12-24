import { probablePairs, textPrint, TYPED_DAY_MS } from "../lib/feed/alreadyPosted";
import { historyLinkKeys, sameLinkedInPost } from "../lib/linkedInLinks";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { sha256 } from "./queueDispatch";

type Reader = QueryCtx | MutationCtx;
export type Receipt = Doc<"manualPublications">;
type Row = Doc<"linkedInPosts">;
/** When and where it went out, the imported post it is, and whether another Resonate post stands for it. */
export type Known = { at: number; url?: string; row: Row | null; repeat: boolean };
export const MATCH_DAYS_MS = TYPED_DAY_MS;

export function manualPublication(ctx: Reader, postId: Id<"v2Posts">) {
  return ctx.db.query("manualPublications").withIndex("by_post", (q) => q.eq("postId", postId)).first();
}
/** Which record was on the screen. A corrected one is another record. */
export const receiptVersion = (receipt: Receipt) =>
  sha256(JSON.stringify([receipt._id, receipt.at, receipt.url, receipt.publishedId]));

/**
 * When and where a marked post went out, as far as is known now. It is a
 * repeat while another Resonate post stands for the same publication. Worked
 * out on every read, so taking one record back never touches another.
 */
export async function resolveReceipt(ctx: Reader, receipt: Receipt): Promise<Known> {
  const own = { at: receipt.at, url: receipt.url, row: null, repeat: false };
  if (!receipt.publishedId) return own;
  const marked = ctx.db.normalizeId("manualPublications", receipt.publishedId);
  if (marked) {
    const other = await ctx.db.get(marked);
    return other ? { ...(await resolveReceipt(ctx, other)), repeat: true } : own;
  }
  const sentId = ctx.db.normalizeId("v2PublishAttempts", receipt.publishedId);
  if (sentId) {
    const attempt = await ctx.db.get(sentId);
    return { ...own, repeat: Boolean(attempt && (await ctx.db.get(attempt.postId))) };
  }
  const rowId = ctx.db.normalizeId("linkedInPosts", receipt.publishedId);
  const row = rowId && (await ctx.db.get(rowId));
  if (!row) return own;
  const first = await ctx.db.query("manualPublications").withIndex("by_published", (q) => q.eq("publishedId", rowId)).first();
  const sent = row.postId !== undefined && row.postId !== receipt.postId && (await ctx.db.get(row.postId)) !== null;
  return { at: row.sentAt, url: row.url ?? receipt.url, row, repeat: sent || first?._id !== receipt._id };
}

/**
 * The same for several at once, beside what was imported. A record that was
 * never tied to an imported post is paired by its words, so a list does not
 * show one publication twice. That is a guess: it is never stored, and nothing
 * that decides about sending reads it. `claimed` are the imported posts that a
 * marked one already stands for.
 */
export async function matchMarked(ctx: Reader, receipts: readonly Receipt[], rows: readonly Row[]) {
  const known = new Map<Id<"manualPublications">, Known>();
  for (const receipt of receipts) known.set(receipt._id, await resolveReceipt(ctx, receipt));
  const claimed = new Set([...known.values()].flatMap(({ row }) => (row ? [row._id] : [])));
  const loose = receipts.filter(({ _id }) => !known.get(_id)!.row && !known.get(_id)!.repeat);
  const apart = new Set<string>();
  for (const { _id, postId } of loose)
    for (const { publishedId } of await ctx.db.query("postedAnswers").withIndex("by_post", (q) => q.eq("postId", postId)).collect())
      apart.add(`${_id} ${publishedId}`);
  const pairs = loose.length ? probablePairs(
    loose.map(({ _id, text, at, url }) => ({ id: _id as string, print: textPrint(text), at, url })),
    rows.filter((row) => !row.postId && !claimed.has(row._id))
      .map((row) => ({ id: row._id as string, print: textPrint(row.text, historyLinkKeys(row)), at: row.sentAt, url: row.url, row })),
    (receiptId, rowId) => apart.has(`${receiptId} ${rowId}`),
  ) : null;
  for (const { _id } of loose) {
    const row = pairs?.get(_id)?.row;
    if (!row) continue;
    const { url, ...rest } = known.get(_id)!;
    known.set(_id, { ...rest, row, url: url ?? row.url });
    claimed.add(row._id);
  }
  return { known, claimed };
}

/** For lists of posts: when a post went out by hand, and whether another post already stands for it. */
export async function postedByHand(ctx: Reader, post: Doc<"v2Posts">) {
  const receipt = post.channelId === "linkedin" && post.status === "published" ? await manualPublication(ctx, post._id) : null;
  const known = receipt && (await resolveReceipt(ctx, receipt));
  return { postedAt: known?.at ?? null, postedCopy: known?.repeat ?? false };
}

/**
 * The owner can type an address before the import has seen that post. Once it
 * has, the two are the same post for certain. Similar words are never enough.
 */
export async function linkAddresses(
  ctx: MutationCtx, account: Doc<"linkedInAccounts">, readRows: () => Promise<Row[]>,
) {
  const waiting = (await ctx.db
    .query("manualPublications")
    .withIndex("by_user_brand_and_published", (q) =>
      q.eq("userId", account.userId).eq("brandId", account.brandId).eq("publishedId", undefined))
    .collect()).filter((receipt) => receipt.url);
  if (!waiting.length) return;
  const rows = await readRows();
  for (const receipt of waiting) {
    const found = rows.filter((row) => sameLinkedInPost(row.url, receipt.url));
    if (found.length !== 1) continue;
    const answers = await ctx.db.query("postedAnswers").withIndex("by_post", (q) => q.eq("postId", receipt.postId)).collect();
    if (answers.some((answer) => answer.publishedId === found[0]._id)) continue;
    await ctx.db.patch(receipt._id, { publishedId: found[0]._id, at: found[0].sentAt });
  }
}
