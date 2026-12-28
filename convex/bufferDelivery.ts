import { matchesMedia, mediaRows, saveAssets } from "./bufferMedia";
import { snapshotMedia } from "./bufferValidators";
import { earlierSend } from "./bufferAttempts";
import { latestIntent } from "./intentPlacement";
import { bufferAccess } from "./bufferSubmissionChecks";
import { matchesReviewedClaim } from "./reviewedDispatch";
import { reviewedDeliveryStatus, type BufferReceipt } from "../lib/bufferReceipt";
import {reconcileAllocation} from "./queueDispatch";
import { linkedInPayload } from "../lib/socialPayload";
import {v} from "convex/values";
import {internalMutation,internalQuery,type MutationCtx,type QueryCtx,query} from "./_generated/server";
import type {Doc,Id} from "./_generated/dataModel";
import {audit,requireBrandAccess,requireUserId} from "./campaignAccess";
import {ACTIVE_BUFFER_STATES,askTurn,mayApplyDelivery} from "../lib/bufferContracts";
import {sanitizeProviderResponse} from "../lib/sanitize";
import {dueAt} from "../lib/schedules";
export async function applyRefresh(ctx:MutationCtx,args:{poll?:boolean;bufferReceipt?:BufferReceipt;providerStateId:Id<"v2ProviderStates">;postId:Id<"v2Posts">;providerStateStatus:Doc<"v2ProviderStates">["status"];providerPostId?:string;reason?:string;sanitizedResponse?:unknown;checkedAt?:number;expectedAttemptId?:Id<"v2PublishAttempts">;ok?:boolean}){
 const state=await ctx.db.get(args.providerStateId);const post=await ctx.db.get(args.postId);const checkedAt=args.checkedAt??Date.now();
 if(!state||!post||state.postId!==post._id||state.simulated===true||state.providerId!=="buffer"||args.expectedAttemptId&&args.expectedAttemptId!==state.lastAttemptId||args.providerPostId&&args.providerPostId!==state.providerPostId||(state.lastCheckedAt??0)>checkedAt)return {updated:false};
 // One that was taken back before the time of that was written down: its day starts with this look.
 const looked={lastCheckedAt:checkedAt,...(state.status==="cancel-requested"&&state.cancelRequestedAt===undefined?{cancelRequestedAt:checkedAt}:{})};
 const receipt=sanitizeProviderResponse((args.sanitizedResponse??{}) as Record<string,unknown>);const updated=typeof receipt.providerUpdatedAt==="string"?Date.parse(receipt.providerUpdatedAt):undefined;
 const attempt=state.lastAttemptId?await ctx.db.get(state.lastAttemptId):null;
 if (attempt?.reviewed) {
   const access = await bufferAccess(ctx,post.userId,post._id);
   const {claim,recovery} = await earlierSend(ctx,post._id,await latestIntent(ctx,post._id));
   if(access.reason || !claim || recovery?.attemptId!==attempt._id ||
      !["refresh","inspect"].includes(recovery.nextAction)) {
     // Only the background poll should advance rotation after a denied read.
     if (args.poll) await ctx.db.patch(state._id, {...looked, lastReadError: "Access or send history could not be verified. The receipt was retained."});
     return {updated:false};
   }
   const actual = reviewedDeliveryStatus(args.bufferReceipt?.status);
   if (!args.ok || claim.postId !== state.postId || claim.intentId !== state.intentId ||
       attempt.providerPostId !== state.providerPostId ||
       !matchesReviewedClaim(claim, args.bufferReceipt, state.providerPostId) ||
       actual === "needs-review") {
     args.ok = false;
   } else {
     args.providerStateStatus = actual;
   }
 }
 if(args.ok===false){await ctx.db.patch(state._id,{...looked,lastReadError:"Provider status could not be verified; delivery receipt retained.",updatedAt:Date.now()});await audit(ctx,{userId:post.userId,brandId:post.brandId,postId:post._id,action:"provider.status_read_failed",summary:"Provider lookup failed; no terminal delivery state inferred.",metadata:{receipt,checkedAt}});return {updated:false};}
 // An answer that is older than what is saved, or goes back on it, is no answer: it is asked again soon.
 if(updated&&state.providerUpdatedAt&&updated<state.providerUpdatedAt || !mayApplyDelivery(state.status,args.providerStateStatus)){await ctx.db.patch(state._id,{...looked,lastReadError:"Buffer answered with something older than what is saved; delivery receipt retained."});return {updated:false};}
 const publishedUrl=typeof receipt.publishedUrl==="string"&&/^https:\/\/(www\.)?linkedin\.com\//.test(receipt.publishedUrl)?receipt.publishedUrl:undefined;
 await ctx.db.patch(state._id,{status:args.providerStateStatus,lastCheckedAt:checkedAt,cancelRequestedAt:undefined,providerUpdatedAt:updated&&Number.isFinite(updated)?updated:state.providerUpdatedAt,dueAt:typeof receipt.dueAt==="string"?receipt.dueAt:state.dueAt,publishedAt:typeof receipt.publishedAt==="string"?receipt.publishedAt:state.publishedAt,publishedUrl:publishedUrl??state.publishedUrl,lastReceipt:receipt,lastReadError:undefined,lastResponseSummary:args.reason??`Verified Buffer ${args.providerStateStatus}`,updatedAt:Date.now()});
 const snapshot = attempt?.submissionSnapshot;
 const currentVersionMatches = matchesMedia(post, await mediaRows(ctx, post), snapshot?.media) &&
   (!snapshot || (snapshot.title === post.title &&
     snapshot.content === linkedInPayload(post.content, post.platformSettings) &&
     (snapshot.firstComment ?? "") === (post.linkedinFirstComment?.trim() ?? "")));
 if(attempt?.reviewed && args.bufferReceipt) {
   const draft = args.providerStateStatus==="provider-draft";
   const failed = args.providerStateStatus==="failed";
   const published = args.providerStateStatus==="published";
   await reconcileAllocation(ctx,attempt._id,draft?"uncertain":failed||published?"released":"confirmed",state.providerPostId);
   await ctx.db.patch(attempt._id,{
     status:failed?"permanent-failure":"success",
     outcome:failed?"unknown":draft?"held-as-draft":"scheduled",
     observedDeliveryStatus:args.providerStateStatus, bufferReceipt:args.bufferReceipt, updatedAt:Date.now(),
   });
   const intent=await ctx.db.get(attempt.intentId);
   if(intent?.activeBufferClaimKey===attempt.idempotencyKey)
     await ctx.db.patch(intent._id,{activeBufferClaimKey:undefined});
 } else if(attempt && ["queued","publishing","published","cancelled","removed","failed"].includes(args.providerStateStatus)){
  const terminal=["published","cancelled","removed","failed"].includes(args.providerStateStatus);
  const claim=await reconcileAllocation(ctx,attempt._id,terminal?"released":"confirmed",state.providerPostId);
  if(["pending","ambiguous"].includes(attempt.status)){await ctx.db.patch(attempt._id,{status:args.providerStateStatus==="failed"?"permanent-failure":"success",providerPostId:state.providerPostId,observedDeliveryStatus:args.providerStateStatus,updatedAt:Date.now()});const intent=await ctx.db.get(attempt.intentId);if(intent?.activeBufferClaimKey===attempt.idempotencyKey)await ctx.db.patch(intent._id,{activeBufferClaimKey:undefined});}
  if(claim?.reviewRowId){
   const row=await ctx.db.get(claim.reviewRowId);
   const retainHold=!currentVersionMatches || row?.status==="needs-review";
   await ctx.db.patch(claim.reviewRowId,{status:retainHold?"needs-review":["queued","publishing","published"].includes(args.providerStateStatus)?"queued":"held",providerPostId:state.providerPostId,deliveryStatus:args.providerStateStatus,reason:retainHold?row?.reason??"Saved editorial version differs from the accepted receipt; review required.":terminal?`Verified ${args.providerStateStatus}; no replay of this accepted post.`:undefined,updatedAt:Date.now()});
  }
 }

 const status=!currentVersionMatches?"needs-review":args.providerStateStatus==="not-submitted"?post.status:args.providerStateStatus==="cancel-intent-recorded"?"needs-review":args.providerStateStatus;
 // Hearing the same again is no change of the post.
 if(status!==post.status)await ctx.db.patch(post._id,{status,updatedAt:Date.now()});
 await audit(ctx,{userId:post.userId,brandId:post.brandId,postId:post._id,action:"provider.status_refresh",summary:`Verified Buffer ${args.providerStateStatus}; editorial approval retained.`,metadata:{receipt,checkedAt,attemptId:state.lastAttemptId}});return {updated:true};
}
export const oldestActive=internalQuery({args:{limit:v.number()},returns:v.any(),handler:async(ctx,args)=>{
 const limit=Math.min(50,Math.max(1,args.limit));const now=Date.now();const turns={first:[] as Doc<"v2ProviderStates">[],later:[] as Doc<"v2ProviderStates">[]};
 for(const status of ACTIVE_BUFFER_STATES){
  const page=await ctx.db.query("v2ProviderStates").withIndex("by_provider_status_and_last_checked",q=>q.eq("providerId","buffer").eq("status",status)).filter(q=>q.and(
   q.neq(q.field("simulated"),true),q.neq(q.field("providerPostId"),undefined),q.neq(q.field("providerPostId"),""),
   // The lexical interval [mock-, mock.) contains every mock- prefixed ID.
   q.or(q.lt(q.field("providerPostId"),"mock-"),q.gte(q.field("providerPostId"),"mock.")),
  )).take(200);
  for(const state of page){
   // The row is as old as the draft. Only the attempt knows when it was sent.
   const attempt=state.lastAttemptId?await ctx.db.get(state.lastAttemptId):null;
   const turn=askTurn(state,attempt&&{at:attempt.createdAt,dueAt:dueAt(attempt.submissionSnapshot)},now);
   if(turn)turns[turn].push(state);
  }
 }
 // One that is due does not wait behind the daily looks.
 const oldest=(a:Doc<"v2ProviderStates">,b:Doc<"v2ProviderStates">)=>(a.lastCheckedAt??0)-(b.lastCheckedAt??0)||a._creationTime-b._creationTime;
 return [...turns.first.sort(oldest),...turns.later.sort(oldest)].slice(0,limit);
}});
export function readBufferControl(ctx: QueryCtx) {
  return ctx.db.query("bufferPollControl").withIndex("by_key", q => q.eq("key", "buffer")).first();
}
export const control=internalQuery({args:{},returns:v.any(),handler:readBufferControl});
/** Take the one Buffer reading lock. Only the holder of the same token can release it. */
export async function claimPollLock(ctx: MutationCtx, token?: string) {
  const row = await readBufferControl(ctx);
  const now = Date.now();
  if ((row?.backoffUntil ?? 0) > now || (row?.claimedUntil ?? 0) > now) return false;
  const claim = { claimedUntil: now + 600_000, claimToken: token };
  if (row) await ctx.db.patch(row._id, claim);
  else await ctx.db.insert("bufferPollControl", { key: "buffer", ...claim });
  return true;
}
// ponytail: `token` is optional only for checks that were already running when
// this was deployed. Make it required in the next cleanup.
export const claimPoll = internalMutation({
  args: { token: v.optional(v.string()) },
  returns: v.boolean(),
  handler: (ctx, { token }) => claimPollLock(ctx, token),
});
export const finishPoll = internalMutation({
  args: {
    token: v.optional(v.string()),
    backoffUntil: v.optional(v.number()),
    requests: v.optional(v.number()),
    monthly: v.optional(v.object({ remaining: v.number(), resetsAt: v.number() })),
  },
  returns: v.null(),
  handler: async (ctx, { token, backoffUntil, requests, monthly }) => {
    const row = await readBufferControl(ctx);
    if (!row) return null;
    const holder = row.claimToken === token;
    const known = row.monthly && { ...row.monthly, remaining: Math.max(0, row.monthly.remaining - (requests ?? 0)) };
    // A late finish still reports the wait and the count, but it must not
    // release a lock that someone else has taken since. Until its window ends,
    // the remembered number only goes down: an old report never raises it.
    const counting = known && monthly && known.resetsAt > Date.now();
    await ctx.db.patch(row._id, {
      ...(holder ? { claimedUntil: undefined, claimToken: undefined } : {}),
      backoffUntil: Math.max(row.backoffUntil ?? 0, backoffUntil ?? 0),
      monthly: counting ? { ...known, remaining: Math.min(known.remaining, monthly.remaining) } : (monthly ?? known),
    });
    return null;
  },
});
export const refreshContext=internalQuery({
 args:{postId:v.id("v2Posts"),userId:v.string(),attemptId:v.optional(v.id("v2PublishAttempts"))},
 returns:v.any(),handler:async(ctx,args)=>{
   const post=await ctx.db.get(args.postId);
   if(!post||post.userId!==args.userId)throw new Error("Post not found");
   const access=await requireBrandAccess(ctx,args.userId,post.brandId);
   const state=await ctx.db.query("v2ProviderStates").withIndex("by_post",q=>q.eq("postId",post._id)).order("desc").first();
   if(!state||state.providerId!=="buffer"||state.simulated===true||!state.providerPostId||state.providerPostId.startsWith("mock-"))
     throw new Error("No live Buffer receipt to refresh");
   const attempt=state.lastAttemptId && await ctx.db.get(state.lastAttemptId);
   if(args.attemptId || attempt?.reviewed){
     const {recovery}=await earlierSend(ctx,post._id,await latestIntent(ctx,post._id));
     if(access.role==="viewer" || !recovery || recovery.attemptId!==state.lastAttemptId ||
        args.attemptId && args.attemptId!==recovery.attemptId || !["refresh","inspect"].includes(recovery.nextAction))
       throw new Error("The send changed or cannot be checked. Check the post again.");
   }
   return state;
 },
});
export const history=query({args:{postId:v.id("v2Posts")},returns:v.any(),handler:async(ctx,args)=>{
 const userId=await requireUserId(ctx);const post=await ctx.db.get(args.postId);if(!post||post.userId!==userId)throw new Error("Post not found");await requireBrandAccess(ctx,userId,post.brandId);const state=await ctx.db.query("v2ProviderStates").withIndex("by_post",q=>q.eq("postId",post._id)).order("desc").first();const attempt=state?.lastAttemptId?await ctx.db.get(state.lastAttemptId):null;return {state,attempt:attempt?.postId===post._id?attempt:null,receipts:await ctx.db.query("v2AuditEvents").withIndex("by_post",q=>q.eq("postId",post._id)).order("desc").take(50)};
}});
export const reconcileLegacyCancellation=internalMutation({args:{providerStateId:v.id("v2ProviderStates")},returns:v.boolean(),handler:async(ctx,args)=>{
 const state=await ctx.db.get(args.providerStateId);if(!state||state.status!=="cancel-intent-recorded"||state.providerId!=="buffer"||state.simulated===true)return false;const post=await ctx.db.get(state.postId);if(!post)return false;
 const events=await ctx.db.query("v2AuditEvents").withIndex("by_post",q=>q.eq("postId",post._id)).order("desc").take(50);
 const proof=events.find(e=>["provider.buffer_cancel","provider.buffer_unpublish"].includes(e.action)&&e.metadata?.providerPostId===state.providerPostId&&e.metadata?.sanitizedResponse?.providerId==="buffer");const next=proof?(proof.action==="provider.buffer_unpublish"?"removed":"cancelled"):"needs-review";
 await ctx.db.patch(state._id,{status:next,lastCheckedAt:Date.now(),lastResponseSummary:proof?"Confirmed from the recorded Buffer deletion receipt.":"Legacy cancel intent lacks a definitive matching deletion receipt; review required."});await ctx.db.patch(post._id,{status:next});
 if(proof && state.lastAttemptId){const attempt=await ctx.db.get(state.lastAttemptId);if(attempt?.postId===post._id){const claim=await reconcileAllocation(ctx,attempt._id,"released",state.providerPostId);if(claim?.reviewRowId)await ctx.db.patch(claim.reviewRowId,{status:"held",providerPostId:state.providerPostId,deliveryStatus:next,reason:`Verified ${next}; no replay of this accepted post.`,updatedAt:Date.now()});}}
 await audit(ctx,{userId:post.userId,brandId:post.brandId,postId:post._id,action:"provider.legacy_cancel_reconciled",summary:proof?"Reconciled recorded deletion proof; no provider write.":"No deletion proof; cancellation remains unverified.",metadata:{evidenceEventId:proof?._id}});return Boolean(proof);
}});
/** Keep finished uploads when a confirmation stops before its claim, so the next try does not start over. */
export const saveUploads = internalMutation({
  args: { postId: v.id("v2Posts"), userId: v.string(), organizationId: v.string(), media: snapshotMedia },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { post, reason } = await bufferAccess(ctx, args.userId, args.postId);
    if (post && !reason) await saveAssets(ctx, post, args.media, args.organizationId, true);
    return null;
  },
});
export const recordBackoff=internalMutation({args:{backoffUntil:v.number()},returns:v.null(),handler:async(ctx,args)=>{const row=await ctx.db.query("bufferPollControl").withIndex("by_key",q=>q.eq("key","buffer")).first();if(row)await ctx.db.patch(row._id,{backoffUntil:Math.max(row.backoffUntil??0,args.backoffUntil)});else await ctx.db.insert("bufferPollControl",{key:"buffer",backoffUntil:args.backoffUntil});return null;}});
