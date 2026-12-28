import { linkedElsewhere, OTHER_ACCOUNT } from "./linkedInLink";
import { requireActivePost } from "./seriesArchive";
import { accountReviewCurrent } from "./bufferSubmissionChecks";
import { approvalCleared, assertPostTransition } from "./postSave";
import { socialReleaseVersion, postScheduleVersion } from "../lib/socialPayload";
import {v} from "convex/values";
import {query,mutation,internalQuery,internalMutation,type QueryCtx,type MutationCtx} from "./_generated/server";
import {audit,brandIdValidator,requireBrandAccess,requireUserId} from "./campaignAccess";
import {destinationValidator,capabilityValidator} from "./bufferValidators";
import {destinationHold,destinationIdentity} from "../lib/bufferContracts";
import type {Doc, Id} from "./_generated/dataModel";
import {fingerprintPostContent} from "../lib/domain";
import { resolvePublishRoute, routeRefusal, type RoutePost } from "../lib/publishRoute";
export const releaseVersion=socialReleaseVersion;
export const scheduleVersion=postScheduleVersion;
type Reader = QueryCtx | MutationCtx;
type Target = RoutePost & { userId: string };
type BrandId = Target["brandId"];

export function brandTarget(userId: string, brandId: BrandId): Target {
  return { userId, brandId, channelId: "linkedin", accountId: null };
}

export function serverRoute(post: RoutePost) {
  return resolvePublishRoute(post, { mapping: process.env.BUFFER_LINKEDIN_CHANNELS });
}

export async function channelRoutable(ctx: Reader, post: RoutePost) {
  const channel = await ctx.db.query("v2Channels")
    .withIndex("by_brand_and_channel", q => q.eq("brandId", post.brandId).eq("channelId", post.channelId))
    .first();
  return Boolean(channel?.routable);
}

async function brandEvidence(ctx: Reader, post: Target) {
  const [row, routable] = await Promise.all([
    ctx.db.query("bufferDestinations")
      .withIndex("by_user_and_brand", q => q.eq("userId", post.userId).eq("brandId", post.brandId))
      .first(),
    channelRoutable(ctx, post),
  ]);
  // Someone else's account is as good as no account: no screen may show it, and nothing can be planned for it.
  const foreign = await linkedElsewhere(ctx, post.userId, post.brandId, row?.destination);
  return { row: row && foreign ? { ...row, destination: undefined, error: OTHER_ACCOUNT } : row, routable, foreign };
}

// Only brand routes share evidence. Resolve each post first, including account
// assignment, before consulting a calendar query's request-local cache.
export async function readPublishRoute(
  ctx: Reader,
  post: Target,
  cache?: Map<string, ReturnType<typeof brandEvidence>>,
) {
  const route = serverRoute(post);
  if (route.kind !== "brand-route") return { route, row: null, foreign: false };
  const key = JSON.stringify([post.userId, post.brandId]);
  const pending = cache?.get(key) ?? brandEvidence(ctx, post);
  cache?.set(key, pending);
  const { row, routable, foreign } = await pending;
  return {
    route: resolvePublishRoute(post, {
      mapping: process.env.BUFFER_LINKEDIN_CHANNELS, destination: row?.destination, routable,
    }),
    row,
    foreign,
  };
}

export function destinationSubmissionHold(post: Doc<"v2Posts">, row: Doc<"bufferDestinations"> | null) {
  if (row?.error) return "Destination refresh failed; refresh Connections before dispatch.";
  const d = row?.destination;
  const hold = destinationHold(d, Boolean(post.linkedinFirstComment?.trim()));
  if (hold) return hold;
  if (!accountReviewCurrent(post, d!))
    return "Review the current destination, final payload and schedule before queueing.";
  return null;
}

export async function refreshContext(
  ctx: Reader,
  { userId, brandId, postId }: { userId: string; brandId?: BrandId; postId?: Id<"v2Posts"> },
) {
  if (postId !== undefined) {
    const post = await ctx.db.get(postId);
    if (!post || post.userId !== userId || (brandId !== undefined && brandId !== post.brandId))
      throw new Error("Post not found");
    await requireBrandAccess(ctx, userId, post.brandId);
    return readPublishRoute(ctx, post);
  }
  if (!brandId) throw new Error("Brand required");
  await requireBrandAccess(ctx, userId, brandId);
  return readPublishRoute(ctx, brandTarget(userId, brandId));
}

const postId = v.optional(v.id("v2Posts"));
export const get = query({
  args: { brandId: brandIdValidator, postId },
  handler: async (ctx, args) => (await refreshContext(ctx, { ...args, userId: await requireUserId(ctx) })).row,
});
export const authorized = internalQuery({
  args: { brandId: v.optional(brandIdValidator), postId, userId: v.string() },
  handler: (ctx, args) => refreshContext(ctx, args),
});
export const record = internalMutation({
  args: {
    brandId: brandIdValidator, postId, userId: v.string(),
    destination: v.optional(destinationValidator), error: v.optional(v.string()),
    refreshId: v.optional(v.string()), starting: v.optional(v.boolean()),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const { route, row: old } = await refreshContext(ctx, args);
    if (route.kind !== "brand-route") throw new Error(routeRefusal(route));
    // Keep the old account facts for display, but block sends before the
    // first request. Only the newest lookup can remove that block.
    if (!args.starting && args.refreshId && old?.refreshId !== args.refreshId) return false;
    let destination = args.destination;
    if (destination && old?.destination && destinationIdentity(destination) === destinationIdentity(old.destination) &&
        (destination.firstComment.value === "unknown" || old.destination.firstComment.checkedAt > destination.firstComment.checkedAt)) {
      destination = { ...destination, firstComment: old.destination.firstComment };
    }
    const patch = {
      ...(destination ? { destination } : {}),
      error: args.starting ? "The LinkedIn account check has not finished." : args.error,
      refreshId: args.refreshId,
      updatedAt: Date.now(),
    };
    if (old) await ctx.db.patch(old._id, patch);
    else await ctx.db.insert("bufferDestinations", { userId: args.userId, brandId: args.brandId, ...patch });
    return true;
  },
});
export const confirmFirstComment=mutation({args:{brandId:brandIdValidator,postId,channelId:v.string(),value:capabilityValidator.fields.value,evidence:v.string()},returns:v.null(),handler:async(ctx,args)=>{
 const userId=await requireUserId(ctx);const access=await requireBrandAccess(ctx,userId,args.brandId);const {route,row}=await refreshContext(ctx,{...args,userId});
 if(route.kind!=="brand-route")throw new Error(routeRefusal(route));
 if(access.role==="viewer"||!row?.destination||row.destination.channelId!==args.channelId||!args.evidence.trim()||args.evidence.length>500)throw new Error("Confirm the displayed account and provide plan evidence.");
 const capability={value:args.value,source:"operator-confirmed" as const,checkedAt:Date.now(),evidence:args.evidence.trim()};await ctx.db.patch(row._id,{destination:{...row.destination,firstComment:capability},updatedAt:Date.now()});await audit(ctx,{userId,brandId:args.brandId,action:"buffer.capability_confirmed",summary:"Operator confirmed first-comment entitlement for the displayed channel.",metadata:{channelId:args.channelId,capability}});return null;
}});
export function accountReview(post: Doc<"v2Posts">, identity: string, actor: string) {
  return {identity, actor, fingerprint: releaseVersion(post), schedule: scheduleVersion(post), checkedAt: Date.now()};
}

export async function saveAccountReview(
  ctx: MutationCtx, post: Doc<"v2Posts">, review: ReturnType<typeof accountReview>,
) {
  await ctx.db.patch(post._id, {destinationReview: review});
  await audit(ctx, {
    userId: review.actor, brandId: post.brandId, postId: post._id, action: "buffer.destination_review",
    summary: "Reviewed exact destination, final payload and schedule; this action sends nothing.",
    metadata: {identity: review.identity, schedule: review.schedule},
  });
}

export const pin=mutation({args:{postId:v.id("v2Posts"),expectedVersion:v.string(),identity:v.string()},returns:v.null(),handler:async(ctx,args)=>{
 const userId=await requireUserId(ctx);const post=await ctx.db.get(args.postId);if(!post||post.userId!==userId||post.channelId!=="linkedin")throw new Error("Post not found");const access=await requireBrandAccess(ctx,userId,post.brandId);if(access.role==="viewer")throw new Error("Editor access required");
 await requireActivePost(ctx,post);
 const {route,row}=await readPublishRoute(ctx,post);
 if(route.kind!=="brand-route")throw new Error(routeRefusal(route));
 if(row?.error)throw new Error("Destination refresh failed; refresh Connections.");const hold=destinationHold(row?.destination,Boolean(post.linkedinFirstComment?.trim()));if(hold)throw new Error(hold);
 if(args.expectedVersion!==releaseVersion(post)||args.identity!==destinationIdentity(row!.destination!))throw new Error("Destination or copy changed; review again.");
 await saveAccountReview(ctx, post, accountReview(post, args.identity, userId));
 return null;
}});
export const bodyLinkAlternative=mutation({args:{postId:v.id("v2Posts"),expectedVersion:v.string()},returns:v.null(),handler:async(ctx,args)=>{
 const userId=await requireUserId(ctx);const post=await ctx.db.get(args.postId);if(!post||post.userId!==userId||post.channelId!=="linkedin")throw new Error("Post not found");const access=await requireBrandAccess(ctx,userId,post.brandId);if(access.role==="viewer")throw new Error("Editor access required");
 await assertPostTransition(ctx, post);
 if(releaseVersion(post)!==args.expectedVersion||!post.linkedinFirstComment?.trim())throw new Error("Copy changed; review the alternative again.");const content=`${post.content}\n\n${post.linkedinFirstComment}`;const fingerprint=fingerprintPostContent({title:post.title,content});await ctx.db.patch(post._id,{content,linkedinFirstComment:undefined,companionLink:post.companionLink?{...post.companionLink,placement:"body",resolvedPlacement:"body"}:undefined,...approvalCleared(post,Date.now()),status:"draft",contentFingerprint:fingerprint,destinationReview:undefined,updatedAt:Date.now()});const intents=await ctx.db.query("v2PublishingIntents").withIndex("by_post_and_updated_at",q=>q.eq("postId",post._id)).order("desc").first();if(intents)await ctx.db.patch(intents._id,{approvalState:"unapproved",contentFingerprint:fingerprint,updatedAt:Date.now()});await audit(ctx,{userId,brandId:post.brandId,postId:post._id,action:"post.body_link_alternative",summary:"Explicitly moved the reviewed comment into body copy; editorial reapproval required."});return null;
}});
