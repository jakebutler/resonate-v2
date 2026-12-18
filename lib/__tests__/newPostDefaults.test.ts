import { expect, it } from "vitest";
import { pickNewPostBrand } from "../newPostDefaults";

it.each([
  [["corvo"], "personal", ["personal", "corvo"], "corvo"],
  [["corvo"], "personal", ["personal"], "personal"],
  [["personal", "corvo"], "corvo", ["personal", "corvo"], "corvo"],
  [[], null, ["freshproof", "corvo"], "corvo"],
  [[], "lower-db", ["freshproof", "personal"], "personal"],
  [["corvo"], "corvo", [], null],
] as const)("selects from %j with latest %j and edit access to %j", (selectedBrandIds, lastCreatedBrandId, editableBrandIds, expected) => {
  expect(pickNewPostBrand({ selectedBrandIds, lastCreatedBrandId, editableBrandIds })).toBe(expected);
});
