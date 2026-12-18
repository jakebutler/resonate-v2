import { BRANDS, type BrandId } from "./domain";

export function pickNewPostBrand({
  selectedBrandIds, lastCreatedBrandId, editableBrandIds,
}: {
  selectedBrandIds: readonly BrandId[];
  lastCreatedBrandId: BrandId | null;
  editableBrandIds: readonly BrandId[];
}): BrandId | null {
  if (selectedBrandIds.length === 1 && editableBrandIds.includes(selectedBrandIds[0])) {
    return selectedBrandIds[0];
  }
  if (lastCreatedBrandId && editableBrandIds.includes(lastCreatedBrandId)) return lastCreatedBrandId;
  return BRANDS.find(brand => editableBrandIds.includes(brand.id))?.id ?? null;
}
