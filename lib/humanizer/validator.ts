import { v } from "convex/values";

const summary = v.object({
  bySeverity: v.object({ block: v.number(), revise: v.number(), note: v.number() }),
  byFamily: v.record(v.string(), v.number()),
  score: v.number(),
});

export const humanizerValidator = v.object({
  rulesVersion: v.string(), applied: v.boolean(), rejectedReason: v.optional(v.string()),
  before: summary, after: summary,
  changes: v.array(v.object({ ruleId: v.string(), before: v.string(), after: v.string() })),
});
