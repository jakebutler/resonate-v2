import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireBrandAccess, type BrandId } from "./campaignAccess";

type Reader = QueryCtx | MutationCtx;

/**
 * True while the person still holds the membership the account was linked with.
 * Anyone can join a brand again, so a new membership needs a new link.
 */
export async function stillLinked(ctx: Reader, account: Doc<"linkedInAccounts">, edit = false) {
  const access = await requireBrandAccess(ctx, account.userId, account.brandId).catch(() => null);
  return access?._id === account.membershipId && !(edit && access.role === "viewer");
}

/**
 * The one real account this person is linked to for a brand. Membership alone
 * never links. A link made with an earlier membership has lapsed: that is not
 * the same as never having linked one, so sending has to stop for it.
 */
export async function linkedInLink(ctx: Reader, userId: string, brandId: BrandId) {
  await requireBrandAccess(ctx, userId, brandId);
  const rows = await ctx.db
    .query("linkedInAccounts")
    .withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId))
    .take(2);
  if (rows.length > 1) throw new Error("More than one LinkedIn account is linked to this brand.");
  if (!rows[0]) return { account: null, lapsed: false };
  return (await stillLinked(ctx, rows[0])) ? { account: rows[0], lapsed: false } : { account: null, lapsed: true };
}
export const linkedInAccountFor = async (ctx: Reader, userId: string, brandId: BrandId) =>
  (await linkedInLink(ctx, userId, brandId)).account;

export const OTHER_ACCOUNT = "This LinkedIn account belongs to another workspace, so nothing can be sent to it from here.";
/**
 * True when this account is linked for someone else, or for another brand.
 * Nothing may be sent to it from here, and what it holds is not theirs to see.
 */
export async function linkedElsewhere(
  ctx: Reader, userId: string, brandId: BrandId, account: { organizationId: string; channelId: string } | undefined,
) {
  const owner = account && (await ctx.db.query("linkedInAccounts").withIndex("by_channel", (q) =>
    q.eq("organizationId", account.organizationId).eq("channelId", account.channelId)).first());
  return Boolean(owner && (owner.userId !== userId || owner.brandId !== brandId));
}
