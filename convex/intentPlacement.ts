import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

export const UNPLACED_MESSAGE =
  "This part is not on the calendar yet. Add the series to the calendar first.";

// Use the same record for the editor, calendar, membership and dispatch.
export function latestIntent(ctx: Pick<QueryCtx, "db">, postId: Id<"v2Posts">) {
  return ctx.db
    .query("v2PublishingIntents")
    .withIndex("by_post_and_updated_at", q => q.eq("postId", postId))
    .order("desc")
    .first();
}

export function refuseUnplaced(intent: Doc<"v2PublishingIntents"> | null) {
  if (intent?.placement === "unplaced") throw new Error(UNPLACED_MESSAGE);
}
