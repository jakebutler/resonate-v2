import type { BrandId } from "../domain";

/** Whose articles an account can post about. The personal profile has none of its own, and promotes the company's. */
export const articleBrands = (brandId: BrandId): BrandId[] => (brandId === "personal" ? ["personal", "corvo"] : [brandId]);

/** The same person's other account about the same articles. Many people read both. */
export const otherAccounts: Partial<Record<BrandId, { brandId: BrandId; name: string }>> = {
  personal: { brandId: "corvo", name: "the Corvo Labs page" },
  corvo: { brandId: "personal", name: "your own profile" },
};

/**
 * On a personal profile only the articles the owner marked are suggested, and
 * only posts about an article count for the rhythm: the rest is their own.
 */
export const marksArticles = (brandId: BrandId) => brandId === "personal";
