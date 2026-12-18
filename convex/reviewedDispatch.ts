import { v } from "convex/values";
import { destinationIdentity } from "../lib/bufferContracts";
import { matchesBufferPost, reviewedDeliveryStatus, verifyBufferReceipt, type BufferReceipt, type DispatchProof, type ReviewedOutcome } from "../lib/bufferReceipt";
import type { Doc } from "./_generated/dataModel";

export const bufferReceiptValidator = v.object({
  id: v.optional(v.string()),
  channelId: v.optional(v.string()),
  dueAt: v.optional(v.string()),
  status: v.optional(v.string()),
});
export const dispatchProofValidator = v.union(v.literal("preflight"), v.literal("definitive-rejection"));
export const reviewedOutcomeValidator = v.union(
  v.literal("scheduled"), v.literal("held-as-draft"), v.literal("unknown"),
  v.literal("cancelled-before-send"), v.literal("rejected"),
);

type Claim = Doc<"queueDispatchClaims">;

// The channel id in the response has meaning only in the organisation
// verified before create and captured in the original dispatch allocation.
export function matchesReviewedClaim(claim: Claim | null, receipt?: BufferReceipt, id?: string) {
  return !!(claim?.destination && id &&
    claim.identity === destinationIdentity(claim.destination) &&
    claim.identity === destinationIdentity(claim) &&
    matchesBufferPost(receipt, {...claim, id}));
}

type RecordInput = {
  ok: boolean;
  status: Doc<"v2PublishAttempts">["status"];
  providerStateStatus: Doc<"v2ProviderStates">["status"];
  providerPostId?: string;
  bufferReceipt?: BufferReceipt;
  dispatchProof?: DispatchProof;
};

// Recheck the adapter result against the immutable allocation before changing
// capacity. A generic failure status is never evidence of non-dispatch.
export function reviewedResult(input: RecordInput, claim: Claim | null): RecordInput & { outcome: ReviewedOutcome } {
  const {bufferReceipt: receipt, dispatchProof, providerPostId} = input;
  if (!input.ok && input.status === "permanent-failure" && !providerPostId && !receipt && dispatchProof) {
    return {
      outcome: dispatchProof === "preflight" ? "cancelled-before-send" : "rejected",
      dispatchProof, status: "permanent-failure", providerStateStatus: "failed", ok: false,
    };
  }
  if (input.ok && input.status === "success" && !dispatchProof && claim &&
      matchesReviewedClaim(claim, receipt, providerPostId) &&
      input.providerStateStatus === reviewedDeliveryStatus(receipt?.status)) {
    const outcome = verifyBufferReceipt(receipt, {...claim, id:providerPostId});
    if (outcome !== "unknown") return { ...input, outcome };
  }
  return {
    ok:false, outcome:"unknown", status:"ambiguous", providerStateStatus:"needs-review",
    providerPostId: providerPostId || receipt?.id || undefined, bufferReceipt:receipt, dispatchProof:undefined,
  };
}
