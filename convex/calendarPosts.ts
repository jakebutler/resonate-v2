import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { latestIntent } from "./intentPlacement";
import { archiveVisibility } from "./seriesArchive";

/** A variant that nobody chose is not on the calendar. */
export const isCalendarPost = (post: Doc<"v2Posts">) =>
  post.variantReviewStatus !== "pending" && post.variantReviewStatus !== "rejected";

/** Which of these posts the calendar shows as their own entry. */
export async function shownOnCalendar(ctx: QueryCtx, userId: string, ids: Iterable<Id<"v2Posts">>) {
  const found = (await Promise.all([...new Set(ids)].map((id) => ctx.db.get(id)))).flatMap((post) =>
    post?.userId === userId && isCalendarPost(post) ? [post] : []);
  if (!found.length) return new Set<Id<"v2Posts">>();
  const { hidden, blocked } = await archiveVisibility(ctx, userId, found);
  const shown = await Promise.all(found.map(async ({ _id }) =>
    !hidden.has(_id) && (blocked.has(_id) || (await latestIntent(ctx, _id))?.placement !== "unplaced") ? [_id] : []));
  return new Set(shown.flat());
}
