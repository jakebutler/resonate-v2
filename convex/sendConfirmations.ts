import { ConvexError, v } from "convex/values";
import { destinationIdentity } from "../lib/bufferContracts";
import { allowedTransition } from "../lib/postDispatchState";
import { dueAt } from "../lib/schedules";
import { internal } from "./_generated/api";
import { mutation } from "./_generated/server";
import { accountReview, readPublishRoute, saveAccountReview } from "./bufferDestinations";
import { bufferAccess } from "./bufferSubmissionChecks";
import { audit, requireUserId } from "./campaignAccess";
import { confirmationFor, confirmedVersion, waitProblem } from "./confirmationModel";
import { linkedInAccountFor } from "./linkedInLink";
import { loadDispatchEvidence } from "./postDispatchEvidence";
import { applyEditorialApproval, assertPostPublishable } from "./publishing";
import { changedReviewFields, reviewAgainWords } from "./publishReview";
import { readPublishReadiness } from "./publishReadiness";

const answer = v.object({
  outcome: v.union(v.literal("waiting"), v.literal("stale-review"), v.literal("refused")),
  sentence: v.string(),
  changed: v.optional(v.array(v.string())),
});

/**
 * The owner read exactly this and wants it sent, though Buffer is full. It is
 * approved now, for the account on the screen. Resonate sends it once there is
 * a place, and only while nothing about it has changed.
 */
export const confirm = mutation({
  args: { postId: v.id("v2Posts"), reviewed: v.string() },
  returns: answer,
  handler: async (ctx, { postId, reviewed }) => {
    const refused = (sentence: string) => ({ outcome: "refused" as const, sentence });
    const userId = await requireUserId(ctx);
    const ready = await readPublishReadiness(ctx, postId, false, userId);
    const post = (await ctx.db.get(postId))!;
    // A place that came free in the meantime is no reason to ask again.
    if (!ready.reviewed) return refused("Check the blockers and review this post again.");
    const old = await confirmationFor(ctx, postId);
    // Nor is a newer count of the queue. Only what the owner read has to be the same, and read after they last took it back.
    const changed = changedReviewFields(reviewed, ready.reviewed).filter((field) => field !== "evidence" || old?.takenBackAt !== undefined);
    if (changed.length) return { outcome: "stale-review" as const, changed, sentence: reviewAgainWords(changed) };
    const problem = await waitProblem(ctx, userId, post);
    if (problem) return refused(problem);
    try {
      await assertPostPublishable(ctx, post);
    } catch (error) {
      if (error instanceof ConvexError) return refused("Check the post text before scheduling.");
      throw error;
    }
    const { row } = await readPublishRoute(ctx, post);
    await applyEditorialApproval(ctx, userId, post, "approved");
    await saveAccountReview(ctx, post, accountReview(post, destinationIdentity(row!.destination!), userId));

    const now = Date.now();
    // Last, so that it includes what was just approved.
    const version = await confirmedVersion(ctx, (await ctx.db.get(postId))!);
    const next = { userId, brandId: post.brandId, postId, ...version, dueAt: dueAt(post)!, confirmedAt: now, updatedAt: now };
    if (old) await ctx.db.replace(old._id, next);
    else await ctx.db.insert("sendConfirmations", next);
    await audit(ctx, {
      userId, brandId: post.brandId, postId, action: "send.confirmed",
      summary: "Confirmed this post. It is sent as soon as Buffer has a place for it.",
    });
    const account = await linkedInAccountFor(ctx, userId, post.brandId);
    await ctx.scheduler.runAfter(0, internal.topUpRun.run, { accountId: account!._id });
    return { outcome: "waiting" as const, sentence: "Confirmed. Resonate sends it to Buffer as soon as a place is free." };
  },
});

/** Until Buffer has it, the owner can change their mind. The approval of the text stays. */
export const takeBack = mutation({
  args: { postId: v.id("v2Posts") },
  returns: v.object({ sentence: v.string(), sending: v.optional(v.literal(true)) }),
  handler: async (ctx, { postId }) => {
    const userId = await requireUserId(ctx);
    const { post } = await bufferAccess(ctx, userId, postId);
    const row = post && (await confirmationFor(ctx, postId));
    if (!row || row.takenBackAt !== undefined) return { sentence: "This post was not confirmed." };
    const now = Date.now();
    // It can also be on its way because the owner sent it from another tab. Nothing here stops that.
    const sending = !allowedTransition("change-date", await loadDispatchEvidence(ctx, post)).allowed;
    // Also while it is being sent. The last check before Buffer gets it can still stop it.
    await ctx.db.patch(row._id, { takenBackAt: now, held: undefined, updatedAt: now });
    await audit(ctx, { userId, brandId: post.brandId, postId, action: "send.taken_back", summary: "Took the confirmation back before the post was in Buffer." });
    return sending ? { sentence: "Resonate was already sending this post. Check what came of it.", sending: true as const }
      : { sentence: "Taken back. It will not go out until you confirm it again." };
  },
});
