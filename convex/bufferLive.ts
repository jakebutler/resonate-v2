"use node";

import { ARCHIVED_MESSAGE, ARCHIVED_POST_MESSAGE, isArchiveMessage } from "./seriesArchive";
import { uploadBufferMedia } from "../lib/bufferMediaUpload";
import { mediaChanged, mediaRefusals } from "./bufferMedia";
import { publicationRefusals } from "./publicationHold";
import { stopGuidance } from "../lib/publishRecovery";
import type { ReviewedOutcome } from "../lib/bufferReceipt";
import type {Id} from "./_generated/dataModel";
import { v } from "convex/values";
import { type BufferDestination, type BufferRequestBudget, BufferRequestBudgetError, pollResult } from "../lib/bufferContracts";
import { brandIdValidator } from "./campaignAccess";
import type { QueueObservation } from "../lib/queueCapacity";
import {readBufferQueue} from "../lib/readBufferQueue";
import { destinationHold, destinationIdentity } from "../lib/bufferContracts";
import { routeRefusal } from "../lib/publishRoute";
import type { BrandId } from "../lib/domain";
import { resolveBufferLinkedInChannelId } from "../lib/providerAdapters";
import { api, internal } from "./_generated/api";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import {
  bufferProviderAdapter,
  type ProviderResult,
} from "../lib/providerAdapters";
import { requireUserId as requireActionUserId } from "./campaignAccess";

import { bufferAdapterContext } from "./bufferContext";
import { bufferLiveChecks, bufferLiveRefusal, bufferWaitUntil, topUpsOn } from "./bufferLiveChecks";

function isBufferLiveGateOn() {
  return bufferLiveChecks().live;
}

function providerFailureFromError(_error: unknown): ProviderResult {
  if (_error instanceof BufferRequestBudgetError) return {ok:false,status:"retryable-failure",providerStateStatus:"needs-review",reason:"Provider request budget reached before dispatch; refresh and review again.",sanitizedResponse:{providerId:"buffer",phase:"preflight",dispatched:false}};
  return {ok:false,status:"ambiguous",providerStateStatus:"needs-review",reason:"Provider call did not return a definitive receipt; reconcile before retrying.",sanitizedResponse:{providerId:"buffer",outcome:"uncertain"}};
}

type ConfirmationOutcome = ReviewedOutcome | "refused" | "stale-review";
type SubmitResult = {
  outcome?: ConfirmationOutcome;
  safeReason?: string;
  changed?: string[];
  /** Nothing was sent yet, only its images were. */
  uploaded?: true;
  submitted: boolean;
  liveGateOff: boolean;
  reason?: string;
  attemptId?: string;
  providerPostId?: string;
  deliveryStatus?: ProviderResult["providerStateStatus"];
};
export async function executeBufferSubmit(
  ctx: ActionCtx,
  args: {
    postId: Id<"v2Posts">;
    reviewed?: string;
    retry?: boolean;
    reviewRowId?: Id<"queueReleaseRows">;
    runId?: string;
    /** Set when Resonate sends by itself what the owner confirmed earlier. */
    confirmationId?: Id<"sendConfirmations">;
    /** Asked once the images are there. Without a yes, nothing is claimed. */
    beforeClaim?: () => Promise<boolean>;
  },
  userId: string,
  budget: BufferRequestBudget = { remaining: 20 },
): Promise<SubmitResult> {
  const reason = bufferLiveRefusal();
  const waiting = !reason && bufferWaitUntil(await ctx.runQuery(internal.bufferDelivery.control, {}));
  if ((reason || waiting) && args.confirmationId) return { submitted: false, liveGateOff: Boolean(reason), outcome: "refused" };
  if (reason || waiting) {
    // Even when the live gate prevents a claim, explain why this post cannot
    // be sent. The claim itself checks membership atomically when enabled.
    const post = await ctx.runQuery(api.publishing.getPostById, { postId: args.postId });
    return {
      submitted: false,
      liveGateOff: Boolean(reason),
      reason: post?.archivedAt !== undefined ? ARCHIVED_POST_MESSAGE : post?.archivedSeriesId ? ARCHIVED_MESSAGE :
        reason ?? "Buffer API backoff is active; wait and prepare a fresh review.",
    };
  }
  let uploads;
  if (args.reviewed !== undefined && !args.retry && !args.reviewRowId && !args.runId) {
    const plan = await ctx.runQuery(internal.publishReadiness.reviewedUploads, {
      postId: args.postId, userId, reviewed: args.reviewed,
    });
    if (plan) {
      const result = await uploadBufferMedia(plan, process.env.BUFFER_API_KEY!.trim(), budget);
      uploads = { organizationId: plan.organizationId, media: result.media };
      if (result.reason) {
        await ctx.runMutation(internal.bufferDelivery.saveUploads, { postId: args.postId, userId, ...uploads });
        if (budget.backoffUntil)
          await ctx.runMutation(internal.bufferDelivery.recordBackoff, { backoffUntil: budget.backoffUntil });
        return { submitted: false, liveGateOff: false, outcome: "refused", safeReason: result.reason };
      }
      // That can take minutes. What the owner confirmed ahead only goes on what is known about Buffer right now.
      if (args.confirmationId && plan.files.some(({ cached }) => !cached)) {
        await ctx.runMutation(internal.bufferDelivery.saveUploads, { postId: args.postId, userId, ...uploads });
        return { submitted: false, liveGateOff: false, outcome: "refused", uploaded: true };
      }
    }
  }
  if (args.beforeClaim && !(await args.beforeClaim())) {
    if (uploads) await ctx.runMutation(internal.bufferDelivery.saveUploads, { postId: args.postId, userId, ...uploads });
    return { submitted: false, liveGateOff: false, outcome: "refused" };
  }
  const claimed = await ctx.runMutation(
    internal.publishing.claimBufferSubmission,
    {
      postId: args.postId,
      userId,
      reviewed: args.reviewed,
      confirmationId: args.confirmationId,
      uploads,
      retry: args.retry,
      reviewRowId: args.reviewRowId,
      runId: args.runId,
    },
  );

  if (!claimed.eligible) {
    if (uploads)
      await ctx.runMutation(internal.bufferDelivery.saveUploads, { postId: args.postId, userId, ...uploads });
    if (args.reviewed === undefined && "brandId" in claimed && claimed.brandId) {
      await ctx.runMutation(internal.publishing.auditBufferSkip, {
        postId: args.postId,
        userId,
        brandId: claimed.brandId,
        intentId: "intentId" in claimed ? claimed.intentId : undefined,
        reason: claimed.reason,
      });
    }
    return {
      submitted: false,
      liveGateOff: false,
      reason: claimed.reason,
      ...(args.reviewed !== undefined ? {
        outcome: "outcome" in claimed ? claimed.outcome : "refused" as const,
        changed: "changed" in claimed ? claimed.changed : undefined,
        safeReason: mediaRefusals.has(claimed.reason) ? claimed.reason : undefined,
      } : {}),
    };
  }

  let result: ProviderResult;
  try {
    result = await bufferProviderAdapter.submit(claimed.submission, {
      route: claimed.route,
      reviewed: args.reviewed !== undefined,
      ...bufferAdapterContext(budget),
      beforeCreate: () =>
        ctx.runMutation(internal.publishing.revalidateBufferClaim, {
          attemptId: claimed.attemptId,
          userId,
          channelName: claimed.route.channelName,
        }),
    });
  } catch (error) {
    result = providerFailureFromError(error);
  }
  // Nothing was created, and the owner can answer. An older send without a
  // review keeps no proof of that, so record that it can be tried again.
  if (args.reviewed === undefined && result.sanitizedResponse?.phase === "preflight" &&
      publicationRefusals.has(result.reason ?? ""))
    result = { ...result, status: "retryable-failure", providerStateStatus: "failed" };

  if (result.providerPostId?.startsWith("mock-"))
    result = {
      ...result,
      ok: false,
      status: "ambiguous",
      providerStateStatus: "needs-review",
      reason:
        "Provider identifier is simulated; no real queued delivery is verified.",
    };
  let recorded;
  try {
    if (budget.backoffUntil)
      await ctx.runMutation(internal.bufferDelivery.recordBackoff, {
        backoffUntil: budget.backoffUntil,
      });
    recorded = await ctx.runMutation(
      internal.publishing.recordBufferSubmitResult,
      {
        postId: args.postId,
        userId,
        intentId: claimed.intentId,
        brandId: claimed.brandId,
        attemptId: claimed.attemptId,
        idempotencyKey: claimed.idempotencyKey,
        retryCount: claimed.retryCount,
        submissionSnapshot: {
          postId: claimed.submission.postId,
          brandId: claimed.submission.brandId,
          channelId: claimed.submission.channelId,
          title: claimed.submission.title,
          content: claimed.submission.content,
          firstComment: claimed.submission.firstComment,
          media: claimed.submission.media,
          scheduledDate: claimed.submission.scheduledDate,
          scheduledTime: claimed.submission.scheduledTime,
          timezone: claimed.submission.timezone,
        },
        bufferReceipt: result.bufferReceipt,
        dispatchProof: result.dispatchProof,
        ok: result.ok,
        status: result.status,
        providerStateStatus: result.providerStateStatus,
        providerPostId: result.providerPostId,
        reason: result.reason,
        sanitizedResponse: result.sanitizedResponse,
      },
    );
  } catch {
    try {
      await ctx.runMutation(internal.publishing.markDispatchUncertain, {
        attemptId: claimed.attemptId,
        userId,
        providerPostId: result.providerPostId,
        receipt: result.sanitizedResponse,
        bufferReceipt: result.bufferReceipt,
      });
    } catch {
      /* The initial pending claim remains durable; never replay the create. */
    }
    return {
      submitted: false,
      liveGateOff: false,
      attemptId: claimed.attemptId,
      providerPostId: result.providerPostId,
      reason:
        "Receipt persistence is uncertain; reconcile the retained attempt before retrying.",
    };
  }

  return {
    ...(args.reviewed !== undefined ? {outcome:recorded.outcome ?? "unknown"} : {}),
    submitted: recorded.submitted,
    liveGateOff: false,
    attemptId: recorded.attemptId,
    providerPostId: result.providerPostId,
    deliveryStatus: result.providerStateStatus,
    ...(args.reviewed && result.dispatchProof === "preflight" && result.reason === mediaChanged ? { safeReason: mediaChanged } : {}),
    reason: recorded.submitted
      ? undefined
      : recorded.stale
        ? "Approval or content changed while Buffer submission was in flight."
        : result.reason,
  };
}

type Confirmation = {
  outcome: ConfirmationOutcome;
  sentence: string;
  changed?: string[];
  attemptId?: string;
  providerPostId?: string;
};

const sentences: Record<ConfirmationOutcome, string> = {
  "stale-review": "The post changed. Review it again.",
  refused: "Check the blockers and review this post again.",
  "cancelled-before-send": "The checks stopped this post before sending. Review it again.",
  rejected: "Buffer rejected the post. Check the account and review it again.",
  "held-as-draft": "Buffer holds this as a draft. It is not scheduled.",
  unknown: "We could not confirm this went out. Check the account before trying again.",
  scheduled: "Buffer confirmed this post for the account and time you reviewed.",
};

export const confirmAndSchedule = action({
  args: { postId: v.id("v2Posts"), reviewed: v.string() },
  handler: async (ctx, args): Promise<Confirmation> => {
    const result = await executeBufferSubmit(ctx, args, await requireActionUserId(ctx));
    const outcome = result.outcome ?? (result.attemptId ? "unknown" : "refused");
    return {
      outcome,
      sentence: result.safeReason ?? (isArchiveMessage(result.reason) ? result.reason : outcome === "cancelled-before-send" || outcome === "rejected"
        ? stopGuidance(result.reason)
        : outcome === "stale-review" && result.reason ? result.reason : sentences[outcome]),
      changed: result.changed,
      attemptId: result.attemptId,
      providerPostId: result.providerPostId,
    };
  },
});

/**
 * The way to send from before a post was reviewed as a whole. It only asks for
 * a review of the account, so nobody can call it from outside. No screen does.
 */
export const submit = internalAction({
  args: { postId: v.id("v2Posts"), retry: v.optional(v.boolean()) },
  returns: v.object({
    submitted: v.boolean(),
    liveGateOff: v.boolean(),
    reason: v.optional(v.string()),
    attemptId: v.optional(v.string()),
    providerPostId: v.optional(v.string()),
    deliveryStatus: v.optional(v.string()),
  }),
  handler: async (ctx, args): Promise<SubmitResult> =>
    executeBufferSubmit(ctx, args, await requireActionUserId(ctx)),
});

export const cancelOrUnpublish = action({
  args: {
    postId: v.id("v2Posts"),
    intentType: v.union(v.literal("cancel"), v.literal("unpublish")),
  },
  handler: async (ctx, args): Promise<{
    recorded: boolean;
    liveGateOff: boolean;
    ok?: boolean;
    reason?: string;
  }> => {
    const userId = await requireActionUserId(ctx);

    if (!isBufferLiveGateOn()) {
      return {
        recorded: false,
        liveGateOff: true,
        reason: "Buffer live submission requires BUFFER_LIVE_SUBMISSION=approved.",
      };
    }

    const prepared = await ctx.runQuery(internal.publishing.getBufferCancelContext, {
      postId: args.postId,
      userId,
    });

    if (!prepared.eligible) {
      return {
        recorded: false,
        liveGateOff: false,
        reason: prepared.reason,
      };
    }

    let result: ProviderResult;
    try {
      result = await bufferProviderAdapter.recordCancelOrUnpublishIntent(
        {
          postId: String(args.postId),
          brandId: prepared.brandId,
          channelId: prepared.channelId,
          title: prepared.title,
          content: prepared.content,
          scheduledDate: prepared.scheduledDate,
          scheduledTime: prepared.scheduledTime,
          timezone: prepared.timezone,
          idempotencyKey: `${prepared.intentId}:buffer:${args.intentType}`,
          providerPostId: prepared.providerPostId,
        },
        args.intentType,
        bufferAdapterContext()
      );
    } catch (error) {
      result = providerFailureFromError(error);
    }

    const receipt=await ctx.runMutation(internal.publishing.recordBufferCancelResult, {
      postId: args.postId,
      userId,
      intentId: prepared.intentId,
      brandId: prepared.brandId,
      intentType: args.intentType,
      ok: result.ok,
      providerStateStatus: result.providerStateStatus,
      providerPostId: result.providerPostId ?? prepared.providerPostId,
      reason: result.reason,
      sanitizedResponse: result.sanitizedResponse,
    });

    return {
      recorded: true,
      ok: receipt.ok,
      liveGateOff: false,
      reason: result.ok ? undefined : result.reason,
    };
  },
});

/** Existing hourly cron target: oldest checked first; request budget and persisted backoff. */
export const refreshSubmittedStatuses = internalAction({
  args:{},returns:v.object({refreshed:v.number()}),handler:async(ctx):Promise<{refreshed:number}>=>{
    const token=crypto.randomUUID();if(!isBufferLiveGateOn()||!await ctx.runMutation(internal.bufferDelivery.claimPoll,{token}))return {refreshed:0};
    const budget:BufferRequestBudget={remaining:Math.min(20,Math.max(1,Number(process.env.BUFFER_POLL_REQUEST_BUDGET)||6))};const context=bufferAdapterContext(budget);let refreshed=0;
    try {
      const states=await ctx.runQuery(internal.bufferDelivery.oldestActive,{limit:Math.min(50,budget.remaining)});
      for(const state of states){if(budget.remaining<=0||(budget.backoffUntil??0)>Date.now())break;
        if(state.status==="cancel-intent-recorded"){await ctx.runMutation(internal.bufferDelivery.reconcileLegacyCancellation,{providerStateId:state._id});continue;}
        const checkedAt=Date.now();let result:ProviderResult;
        try{result=await bufferProviderAdapter.refreshStatus(state.providerPostId!,context);}catch(error){if(error instanceof BufferRequestBudgetError)break;result=providerFailureFromError(error);}
        const applied = await ctx.runMutation(internal.publishing.recordBufferStatusRefresh,{poll:true,bufferReceipt:result.bufferReceipt,providerStateId:state._id,postId:state.postId,providerStateStatus:result.providerStateStatus,providerPostId:state.providerPostId,expectedAttemptId:state.lastAttemptId,checkedAt,ok:result.ok,sanitizedResponse:result.sanitizedResponse});if(applied.updated)refreshed++;
      }
    }finally{
      await ctx.runMutation(internal.bufferDelivery.finishPoll,pollResult(token,budget));
      // A post that went out may have left a place.
      if(topUpsOn())await ctx.scheduler.runAfter(0,internal.topUpRun.run,{});
    }
    return {refreshed};
  },
});
export const refreshStatus = action({args:{postId:v.id("v2Posts"),attemptId:v.optional(v.id("v2PublishAttempts"))},returns:v.any(),handler:async(ctx,args):Promise<{updated:boolean;reason?:string}>=>{
  const userId=await requireActionUserId(ctx);const state: import("./_generated/dataModel").Doc<"v2ProviderStates"> = await ctx.runQuery(internal.bufferDelivery.refreshContext,{...args,userId});
  if(!isBufferLiveGateOn())return {updated:false,reason:"Live provider gate is off."};
  const token=crypto.randomUUID();if(!await ctx.runMutation(internal.bufferDelivery.claimPoll,{token}))return {updated:false,reason:"Provider check is already running or rate limited; wait before checking again."};
  const budget:BufferRequestBudget={remaining:1};try{
    if(state.status==="cancel-intent-recorded")return {updated:await ctx.runMutation(internal.bufferDelivery.reconcileLegacyCancellation,{providerStateId:state._id})};
    const checkedAt=Date.now();let result:ProviderResult;try{result=await bufferProviderAdapter.refreshStatus(state.providerPostId!,bufferAdapterContext(budget));}catch(error){result=providerFailureFromError(error);}
    return await ctx.runMutation(internal.publishing.recordBufferStatusRefresh,{bufferReceipt:result.bufferReceipt,providerStateId:state._id,postId:state.postId,providerStateStatus:result.providerStateStatus,providerPostId:state.providerPostId,expectedAttemptId:state.lastAttemptId,checkedAt,ok:result.ok,sanitizedResponse:result.sanitizedResponse});
  }finally{await ctx.runMutation(internal.bufferDelivery.finishPoll,pollResult(token,budget));}
}});
type RefreshTarget = { brandId: BrandId } | { postId: Id<"v2Posts"> };
type DestinationResult = { verified: boolean; reason?: string };
type CapacityResult = {
  complete: boolean; reason?: string;
  /** For a run that goes on with what was counted. */
  counted?: { destination: BufferDestination; queue: QueueObservation["providerPosts"] };
};

export async function refreshDestinationFor(
  ctx: ActionCtx, target: RefreshTarget, userId: string, budget: BufferRequestBudget = { remaining: 22 },
): Promise<DestinationResult> {
  const { route } = await ctx.runQuery(internal.bufferDestinations.authorized, { ...target, userId });
  if (route.kind !== "brand-route") return { verified: false, reason: routeRefusal(route) };
  if (bufferWaitUntil(await ctx.runQuery(internal.bufferDelivery.control, {})))
    return { verified: false, reason: "Buffer asked us to wait before checking again." };
  const args = { ...target, brandId: route.brandId, userId, refreshId: crypto.randomUUID() };
  await ctx.runMutation(internal.bufferDestinations.record, { ...args, starting: true });
  const context = bufferAdapterContext(budget);
  const failure = "The LinkedIn account could not be verified. Check the connection.";
  try {
    if (!context.liveProviderValidationApproved || !context.env.BUFFER_API_KEY?.trim()) {
      await ctx.runMutation(internal.bufferDestinations.record, { ...args, error: failure });
      return { verified: false, reason: failure };
    }
    const result = await resolveBufferLinkedInChannelId(route, context);
    const recorded = await ctx.runMutation(internal.bufferDestinations.record, {
      ...args, ...(result.ok ? { destination: result.destination } : { error: failure }),
    });
    if (!recorded || !result.ok) return { verified: false, reason: failure };
    const reason = destinationHold(result.destination, false);
    return reason ? { verified: false, reason } : { verified: true };
  } catch {
    await ctx.runMutation(internal.bufferDestinations.record, { ...args, error: failure });
    return { verified: false, reason: failure };
  } finally {
    if (context.requestBudget?.backoffUntil)
      await ctx.runMutation(internal.bufferDelivery.recordBackoff, { backoffUntil: context.requestBudget.backoffUntil });
  }
}

/** Read-only capacity observation. The same provider budget/backoff applies. */
export async function refreshCapacityFor(
  ctx: ActionCtx, target: RefreshTarget, userId: string, budget: BufferRequestBudget = { remaining: 22 },
  /** For a run that has just checked the account, and goes on with what was counted. */
  topUp = false,
): Promise<CapacityResult> {
  const { route, row } = await ctx.runQuery(internal.bufferDestinations.authorized, { ...target, userId });
  if (route.kind !== "brand-route") return { complete: false, reason: routeRefusal(route) };
  if (row?.error || !row?.destination || !route.destinationIdentity || destinationHold(row.destination, false))
    return { complete: false, reason: "Check the LinkedIn account before checking capacity." };
  if (bufferWaitUntil(await ctx.runQuery(internal.bufferDelivery.control, {})))
    return { complete: false, reason: "Buffer asked us to wait before checking again." };
  const context = bufferAdapterContext(budget);
  const args = { ...target, brandId: route.brandId, userId, refreshId: row.refreshId };
  const failure = "Capacity could not be verified. Check again.";
  const pending = {
    identity: route.destinationIdentity, channelId: row.destination.channelId,
    organizationId: row.destination.organizationId, checkedAt: Date.now(),
    complete: false, providerPosts: [], error: failure,
  };
  try {
    // Invalidate any still-fresh pass before discovery, even if the action
    // is interrupted and no failure handler ever runs.
    const pendingId = await ctx.runMutation(internal.queuePlanning.record, { ...args, observation: pending });
    if (!context.liveProviderValidationApproved || !context.env.BUFFER_API_KEY?.trim())
      return { complete: false, reason: failure };
    if (!topUp) {
      const resolved = await resolveBufferLinkedInChannelId(route, context);
      if (!resolved.ok || !resolved.destination.organizationId) return { complete: false, reason: failure };
      if (destinationIdentity(resolved.destination) !== route.destinationIdentity) {
        await ctx.runMutation(internal.queuePlanning.record, {
          ...args, pendingId, observation: pending, identityMismatch: true,
        });
        return { complete: false, reason: "The LinkedIn account changed. Check the account again." };
      }
      const hold = destinationHold(resolved.destination, false);
      if (hold) {
        await ctx.runMutation(internal.queuePlanning.record, {
          ...args, pendingId, observation: pending, blockedAccount: resolved.destination,
        });
        return { complete: false, reason: hold };
      }
    }
    const observation = await readBufferQueue(row.destination, context);
    if (!observation.complete) return { complete: false, reason: failure };
    if (observation.organizationLimit === undefined) {
      await ctx.runMutation(internal.queuePlanning.record, {
        ...args, pendingId, observation: { ...observation, complete: false, error: "missing-organization-limit" },
      });
      return { complete: false, reason: "Buffer did not report the organisation’s queue limit." };
    }
    await ctx.runMutation(internal.queuePlanning.record, { ...args, pendingId, observation });
    return { complete: true, ...(topUp && { counted: { destination: row.destination, queue: observation.providerPosts } }) };
  } catch {
    return { complete: false, reason: failure };
  } finally {
    if (context.requestBudget?.backoffUntil)
      await ctx.runMutation(internal.bufferDelivery.recordBackoff, { backoffUntil: context.requestBudget.backoffUntil });
  }
}

export const refreshDestination = action({
  args: { brandId: brandIdValidator }, handler: async (ctx, args) => refreshDestinationFor(ctx, args, await requireActionUserId(ctx)),
});
export const refreshPostDestination = action({
  args: { postId: v.id("v2Posts") }, handler: async (ctx, args) => refreshDestinationFor(ctx, args, await requireActionUserId(ctx)),
});
export const refreshCapacity = action({
  args: { brandId: brandIdValidator }, handler: async (ctx, args) => refreshCapacityFor(ctx, args, await requireActionUserId(ctx)),
});
export const refreshPostCapacity = action({
  args: { postId: v.id("v2Posts") }, handler: async (ctx, args) => refreshCapacityFor(ctx, args, await requireActionUserId(ctx)),
});

/**
 * The same for a batch: it does not see that a confirmation was taken back.
 * Nobody can call it from outside, and no screen does.
 */
export const queueSelected = internalAction({
  args: { reviewId: v.id("queueReleaseReviews") },
  returns: v.any(),
  handler: async (
    ctx,
    args,
  ): Promise<{ started: boolean; reason?: string }> => {
    const userId = await requireActionUserId(ctx);
    if (
      !isBufferLiveGateOn() ||
      !bufferLiveChecks().validation ||
      !process.env.BUFFER_API_KEY?.trim()
    )
      return {
        started: false,
        reason:
          "Live Buffer submission, provider validation approval and configured server credential are required.",
      };
    const runId = crypto.randomUUID();
    const begin = await ctx.runMutation(internal.queueRelease.begin, {
      ...args,
      userId,
      runId,
    });
    if (!begin.execute) return { started: false, reason: begin.reason };
    const packet = await ctx.runQuery(internal.queueRelease.read, {
      ...args,
      userId,
    });
    const budget: BufferRequestBudget = {
      remaining: Math.min(
        30,
        ...(packet.observation?.observation.apiWindows ?? [])
          .filter((w: { resetsAt: number }) => w.resetsAt > Date.now())
          .map((w: { remaining: number }) => w.remaining),
      ),
    };
    let reason: string | undefined;
    try {
      for (const rowId of begin.rowIds ?? []) {
        const row = packet.rows.find(
          (r: { _id: Id<"queueReleaseRows"> }) => r._id === rowId,
        );
        if (!row) continue;
        if (budget.remaining < 3 || (budget.backoffUntil ?? 0) > Date.now()) {
          reason =
            "Provider request budget or backoff reached; refresh and review remaining posts.";
          await ctx.runMutation(internal.queueRelease.hold, {
            rowId,
            userId,
            reason,
          });
          break;
        }
        const result = await executeBufferSubmit(
          ctx,
          { postId: row.postId, reviewRowId: row._id, runId, retry: row.retry },
          userId,
          budget,
        );
        if (
          !result.submitted ||
          !["queued", "publishing", "published"].includes(
            result.deliveryStatus ?? "",
          )
        ) {
          reason =
            result.reason ??
            "Submission held; inspect its receipt and review remaining posts.";
          await ctx.runMutation(internal.queueRelease.hold, {
            rowId,
            userId,
            reason,
          });
          break;
        }
      }
    } catch {
      reason =
        "Execution interrupted; inspect retained attempts and receipts before reviewing remaining posts.";
    } finally {
      if (budget.backoffUntil)
        await ctx.runMutation(internal.bufferDelivery.recordBackoff, {
          backoffUntil: budget.backoffUntil,
        });
      await ctx.runMutation(internal.queueRelease.finish, {
        ...args,
        userId,
        runId,
        reason,
      });
    }
    return { started: true, reason };
  },
});
