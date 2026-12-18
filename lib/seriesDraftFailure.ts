import { type Infer, v } from "convex/values";

// The only diagnostic data allowed across the action/mutation boundary.
export const draftFailureCategory = v.union(
  v.literal("auth"), v.literal("rate-limit"), v.literal("http-rejected"),
  v.literal("service-error"), v.literal("transport"), v.literal("refusal"),
  v.literal("truncated"), v.literal("invalid-json"), v.literal("citation"),
  v.literal("validation"), v.literal("internal"),
);

export type DraftFailureCategory = Infer<typeof draftFailureCategory>;

export class SeriesDraftFailure extends Error {
  constructor(readonly category: DraftFailureCategory) {
    super(category);
  }
}
