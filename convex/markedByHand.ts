import { probablePairs, textPrint, TYPED_DAY_MS } from "../lib/feed/alreadyPosted";
import { sameLinkedInPost } from "../lib/linkedInLinks";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { linkedInLink } from "./linkedInLink";
import { sha256 } from "./queueDispatch";

type Reader = QueryCtx | MutationCtx;
export type Receipt = Doc<"manualPublications">;
type Row = Doc<"linkedInPosts">;
type Account = Doc<"linkedInAccounts"> | null;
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
 * What was imported is only read through a link that still holds.
 */
export async function resolveReceipt(ctx: Reader, receipt: Receipt, account: Account): Promise<Known> {
  const { publishedId } = receipt;
  const own = { at: receipt.at, url: receipt.url, row: null, repeat: false };
  if (!publishedId) return own;
  const marked = ctx.db.normalizeId("manualPublications", publishedId);
  const other = marked && (await ctx.db.get(marked));
  if (other) return { ...(await resolveReceipt(ctx, other, account)), repeat: true };
  // Of several posts marked as the same one, the first stands for it.
  const first = await ctx.db.query("manualPublications").withIndex("by_published", (q) => q.eq("publishedId", publishedId)).first();
  const standsAlone = async (postId: Id<"v2Posts"> | undefined) =>
    first?._id === receipt._id && (!postId || postId === receipt.postId || !(await ctx.db.get(postId)));
  const sentId = ctx.db.normalizeId("v2PublishAttempts", publishedId);
  if (sentId) return { ...own, repeat: !(await standsAlone((await ctx.db.get(sentId))?.postId)) };
  const rowId = ctx.db.normalizeId("linkedInPosts", publishedId);
  const row = rowId && (await ctx.db.get(rowId));
  const repeat = !(await standsAlone(row?.postId));
  return row && account && row.userId === account.userId && row.organizationId === account.organizationId && row.channelId === account.channelId
    ? { at: row.sentAt, url: row.url ?? receipt.url, row, repeat } : { ...own, repeat };
}

/** The publication itself, so that a record in between can be taken back later. */
export async function publicationOf(ctx: Reader, id: NonNullable<Receipt["publishedId"]>): Promise<typeof id> {
  const marked = ctx.db.normalizeId("manualPublications", id);
  const next = marked && (await ctx.db.get(marked))?.publishedId;
  return next && (await ctx.db.get(next as Id<"manualPublications">)) ? publicationOf(ctx, next) : id;
}

/**
 * The same for several at once, beside what was imported. A record that was
 * never tied to an imported post is paired by its words, so a list does not
 * show one publication twice. That is a guess: it is never stored, and nothing
 * that decides about sending reads it. `claimed` are the imported posts that a
 * marked one already stands for.
 */
export async function matchMarked(ctx: Reader, receipts: readonly Receipt[], rows: readonly Row[], account: Account) {
  const known = new Map<Id<"manualPublications">, Known>();
  for (const receipt of receipts) known.set(receipt._id, await resolveReceipt(ctx, receipt, account));
  const claimed = new Set([...known.values()].flatMap(({ row }) => (row ? [row._id] : [])));
  const loose = receipts.filter(({ _id }) => !known.get(_id)!.row && !known.get(_id)!.repeat);
  const apart = new Set<string>();
  for (const { _id, postId } of loose)
    for (const { publishedId } of await ctx.db.query("postedAnswers").withIndex("by_post", (q) => q.eq("postId", postId)).collect())
      apart.add(`${_id} ${publishedId}`);
  const pairs = loose.length ? probablePairs(
    loose.map(({ _id, text, at, url }) => ({ id: _id as string, print: textPrint(text), at, url })),
    rows.filter((row) => !row.postId && !claimed.has(row._id))
      .map((row) => ({ id: row._id as string, print: textPrint(row.text, row.links), at: row.sentAt, url: row.url, row })),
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
  if (!receipt) return { postedAt: null, postedCopy: false };
  const link = await linkedInLink(ctx, post.userId, post.brandId).catch(() => null);
  const known = await resolveReceipt(ctx, receipt, link?.account ?? null);
  return { postedAt: known.at, postedCopy: known.repeat };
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
    // Posts marked as the same one point at the publication too, not at this record, which can be taken back.
    for (const same of await ctx.db.query("manualPublications").withIndex("by_published", (q) => q.eq("publishedId", receipt._id)).collect())
      await ctx.db.patch(same._id, { publishedId: found[0]._id });
  }
}
