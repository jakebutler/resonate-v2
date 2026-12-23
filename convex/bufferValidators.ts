import {v} from "convex/values";
export const capabilityValidator=v.object({value:v.union(v.literal("supported"),v.literal("unsupported"),v.literal("unknown")),source:v.union(v.literal("provider-observation"),v.literal("operator-confirmed"),v.literal("unknown")),checkedAt:v.number(),evidence:v.string()});
export const destinationValidator=v.object({channelId:v.string(),organizationId:v.string(),displayName:v.string(),handle:v.string(),accountType:v.string(),profileUrl:v.optional(v.string()),disconnected:v.boolean(),locked:v.boolean(),queuePaused:v.boolean(),flagsVerified:v.boolean(),checkedAt:v.number(),firstComment:capabilityValidator});
export const deliveryStatusValidator=v.union(v.literal("not-submitted"),v.literal("submitted"),v.literal("queued"),v.literal("publishing"),v.literal("published"),v.literal("cancel-requested"),v.literal("cancelled"),v.literal("removed"),v.literal("provider-draft"),v.literal("needs-review"),v.literal("failed"),v.literal("unavailable"),v.literal("cancel-intent-recorded"));

export const snapshotMedia = v.array(v.object({
  id:v.id("postMedia"), storageId:v.id("_storage"), order:v.number(), sha256:v.string(),
  altText:v.optional(v.string()), decorative:v.boolean(), bufferAssetId:v.string(), bufferUploadedAt:v.number(),
}));
