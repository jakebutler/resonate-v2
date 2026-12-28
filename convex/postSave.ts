import { requireActivePost } from "./seriesArchive";
import { ConvexError, v } from "convex/values";
import { allowedTransition } from "../lib/postDispatchState";
import { postSaveVersion } from "../lib/postVersion";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { loadDispatchEvidence } from "./postDispatchEvidence";

export const editorialSaveArgs = {
  expectedSaveVersion: v.string(),
  acknowledgeApprovalReset: v.optional(v.boolean()),
};
export const saveResult = v.object({
  changed: v.boolean(),
  saveVersion: v.string(),
});

export async function assertPostTransition(
  ctx: MutationCtx,
  post: Doc<"v2Posts">,
  change: "edit-text" | "change-date" | "unapprove" = "edit-text",
  syncArticleDate = false,
) {
  await requireActivePost(ctx, post);
  const evidence = await loadDispatchEvidence(ctx, post);
  const articleSync =
    syncArticleDate && change === "change-date" &&
    allowedTransition("change-article-pr-date", evidence).allowed;
  if (!articleSync) {
    const decision = allowedTransition(change, evidence);
    if (!decision.allowed) {
      throw new ConvexError({
        code: "SAVE_REFUSED_SENT",
        reason: decision.reason,
        message: post.blogExportClaimKey
          ? "Blog export is pending; reconcile it before editing this version."
          : "This post can no longer be edited.",
      });
    }
  }
  return articleSync;
}

export async function assertCurrentSave(
  ctx: MutationCtx,
  post: Doc<"v2Posts">,
  intent: Doc<"v2PublishingIntents"> | null,
  args: { expectedSaveVersion: string; acknowledgeApprovalReset?: boolean },
  change: "edit-text" | "change-date" = "edit-text",
) {
  const sync = await assertPostTransition(ctx, post, change, change === "change-date");
  if (args.expectedSaveVersion !== postSaveVersion({ post, intent }))
    throw new ConvexError({ code: "SAVE_REFUSED_STALE", message: "This post has changed. Refresh it before editing." });
  if (change === "edit-text") assertApprovalReset(post, intent, args);
  return sync;
}

export function assertApprovalReset(
  post: Doc<"v2Posts">,
  intent: Doc<"v2PublishingIntents"> | null,
  args: { acknowledgeApprovalReset?: boolean },
) {
  if (
    (post.approvalState === "approved" ||
      intent?.approvalState === "approved") &&
    !args.acknowledgeApprovalReset
  )
    throw new ConvexError({ code: "SAVE_NEEDS_ACKNOWLEDGEMENT", message: "Confirm that this edit will clear approval." });
}

/**
 * What is saved when a change ends an approval. Every review from before ends
 * with it, also the one of the account, even if the change is undone later.
 */
export const approvalCleared = (post: Pick<Doc<"v2Posts">, "approvalState">, now: number) => ({
  approvalState: "unapproved" as const,
  ...(post.approvalState === "approved" ? { approvalWithdrawnAt: now, destinationReview: undefined } : {}),
});

export function unchanged(
  post: Doc<"v2Posts">,
  intent: Doc<"v2PublishingIntents"> | null,
) {
  return { changed: false, saveVersion: postSaveVersion({ post, intent }) };
}

export async function latestSaveVersion(ctx: QueryCtx, post: Doc<"v2Posts">) {
  const intent = await ctx.db
    .query("v2PublishingIntents")
    .withIndex("by_post_and_updated_at", (q) => q.eq("postId", post._id))
    .order("desc")
    .first();
  return postSaveVersion({ post, intent });
}

export async function saved(ctx: MutationCtx, post: Doc<"v2Posts">) {
  const current = await ctx.db.get(post._id);
  if (!current) throw new Error("Post not found");
  return { changed: true, saveVersion: await latestSaveVersion(ctx, current) };
}
