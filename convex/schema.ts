import { feedAlertTables } from "./feedAlertTables";
import { feedTables } from "./feedTables";
import { linkedInHistoryTables } from "./linkedInHistoryTables";
import { humanizerValidator } from "../lib/humanizer/validator";
import { bufferReceiptValidator, dispatchProofValidator, reviewedOutcomeValidator } from "./reviewedDispatch";
import {companionLinkValidator,publicationEvidenceValidator} from "./articleValidators";
import {queueObservationValidator} from "./queueValidators";
import { snapshotMedia, destinationValidator, deliveryStatusValidator } from "./bufferValidators";
import { blogArtifactValidator, preparedHeroValidator } from "./blogValidators";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { visualWorkflowTables } from "./visualWorkflowTables";
import { visualProfileTables } from "./visualProfileTables";
import { visualFigureTables } from "./visualFigureTables";
import { visualStorageTables } from "./visualStorageTables";
import { visualTextTables } from "./visualTextTables";
import { cadenceValidator } from "./cadenceValidator";
import { aeoTables } from "./aeoTables";
import { draftFailureCategory } from "../lib/seriesDraftFailure";

const seriesKind = v.optional(v.union(v.literal("article"), v.literal("sequence")));
const v2BrandId = v.union(
  v.literal("personal"),
  v.literal("corvo"),
  v.literal("lower-db"),
  v.literal("freshproof")
);

const v2ChannelId = v.union(
  v.literal("linkedin"),
  v.literal("linkedin-article"),
  v.literal("x"),
  v.literal("youtube"),
  v.literal("instagram"),
  v.literal("tiktok"),
  v.literal("reddit"),
  v.literal("corvo-blog")
);

const v2ProviderId = v.union(
  v.literal("mock"),
  v.literal("buffer"),
  v.literal("zernio"),
  v.literal("github-pr"),
  v.literal("postiz-oauth"),
  v.literal("firecrawl")
);

const v2ApprovalState = v.union(
  v.literal("unapproved"),
  v.literal("approved"),
  v.literal("changes-requested")
);

const v2PostStatus = v.union(
  v.literal("draft"),
  v.literal("approved"),
  v.literal("scheduled"),
  v.literal("submitted"),
  v.literal("queued"), v.literal("publishing"), v.literal("cancel-requested"), v.literal("cancelled"), v.literal("removed"), v.literal("provider-draft"),
  v.literal("published"),
  v.literal("needs-review"),
  v.literal("failed"),
  v.literal("unavailable"),
  v.literal("pr-created")
);

const v2ProviderStateStatus = deliveryStatusValidator;

const v2AttemptStatus = v.union(
  v.literal("pending"),
  v.literal("success"),
  v.literal("retryable-failure"),
  v.literal("permanent-failure"),
  v.literal("ambiguous"),
  v.literal("unavailable")
);

const v2ResearchDepth = v.union(
  v.literal("light"),
  v.literal("standard"),
  v.literal("rigorous")
);

const v2ResearchRiskLevel = v.union(
  v.literal("low"),
  v.literal("medium"),
  v.literal("high")
);

const v2SourceReviewStatus = v.union(
  v.literal("unvetted"),
  v.literal("accepted"),
  v.literal("rejected"),
  v.literal("flagged")
);

const v2ClaimReviewStatus = v.union(
  v.literal("unreviewed"),
  v.literal("accepted"),
  v.literal("needs-revision"),
  v.literal("unsupported"),
  v.literal("too-risky"),
  v.literal("out-of-scope")
);

const v2ClaimMapStatus = v.union(
  v.literal("building"),
  v.literal("review-ready"),
  v.literal("reviewed")
);

const v2LinkedInPlatformSettings = v.object({
  cta: v.optional(v.string()),
  hashtags: v.optional(v.array(v.string())),
  linkPreview: v.optional(v.boolean()),
});

const v2RedditPlatformSettings = v.object({
  subreddit: v.optional(v.string()),
  flair: v.optional(v.string()),
  nsfw: v.optional(v.boolean()),
  spoiler: v.optional(v.boolean()),
  sensitivity: v.optional(v.string()),
});

const v2CorvoBlogPlatformSettings = v.object({
  canonicalUrl: v.optional(v.string()),
  ogImage: v.optional(v.string()),
  statusFlag: v.optional(v.string()),
  categoryOverride: v.optional(v.string()),
});

const v2PlatformSettings = v.union(
  v2LinkedInPlatformSettings,
  v2RedditPlatformSettings,
  v2CorvoBlogPlatformSettings
);

const corpusOrigin = v.union(
  v.literal("github-issue"),
  v.literal("upload"),
  v.literal("cli"),
  v.literal("paste")
);

const corpusDocumentKind = v.union(
  v.literal("md"),
  v.literal("txt"),
  v.literal("json"),
  v.literal("csv"),
  v.literal("pdf")
);

const excerptSensitivity = v.union(
  v.literal("unreviewed"),
  v.literal("internal-only"),
  v.literal("public-safe")
);

const excerptReviewState = v.union(
  v.literal("accepted"),
  v.literal("flagged"),
  v.literal("excluded")
);

const campaignPreset = v.union(
  v.literal("seed"),
  v.literal("standard"),
  v.literal("deep"),
  v.literal("sequence")
);

const slotRole = v.union(
  v.literal("pillar"),
  v.literal("hook"),
  v.literal("satellite"),
  v.literal("cta"),
  v.literal("recap"),
  v.literal("part")
);

const slotMediaType = v.union(
  v.literal("post"),
  v.literal("article"),
  v.literal("essay"),
  v.literal("script")
);

const ideaFlavor = v.union(
  v.literal("opinion"),
  v.literal("insight"),
  v.literal("thought")
);

export default defineSchema({
  voiceProfiles: defineTable({
    brandId: v2BrandId,
    name: v.string(),
    version: v.number(),
    markdown: v.string(),
    chosen: v.boolean(),
    startingKey: v.optional(v.string()),
    savedAt: v.number(),
    savedBy: v.string(),
    versions: v.array(v.object({
      version: v.number(),
      name: v.string(),
      markdown: v.string(),
      savedAt: v.number(),
      savedBy: v.string(),
    })),
  })
    .index("by_brand", ["brandId"])
    .index("by_brand_chosen", ["brandId", "chosen"])
    .index("by_brand_name", ["brandId", "name"])
    .index("by_brand_starting_key", ["brandId", "startingKey"]),

  ...visualWorkflowTables,
  ...visualProfileTables,
  ...visualFigureTables,
  ...visualStorageTables,
  ...visualTextTables,
  ...aeoTables,
  ...linkedInHistoryTables,
  ...feedTables,
  ...feedAlertTables,
  articlePublications:defineTable({userId:v.string(),postId:v.id("v2Posts"),key:v.string(),evidence:publicationEvidenceValidator}).index("by_post_and_time",["postId","evidence.checkedAt"]).index("by_post_and_key",["postId","key"]),
  preparedImportPackages:defineTable({userId:v.string(),brandId:v2BrandId,packageKey:v.string(),title:v.string(),seriesId:v.optional(v.id("postSeries")),reviewBytes:v.optional(v.number()),createdAt:v.number()}).index("by_user_and_key",["userId","packageKey"]),
  preparedImportReviews:defineTable({userId:v.string(),brandId:v2BrandId,packageId:v.id("preparedImportPackages"),packageKey:v.string(),entryKey:v.string(),sourceHash:v.string(),items:v.any(),hero:v.any(),heroSourceHash:v.string(),attachedHeroStorageId:v.optional(v.id("_storage")),actions:v.array(v.string()),reason:v.optional(v.string()),checkedAt:v.number()}).index("by_user_entry_hash",["userId","packageKey","entryKey","sourceHash"]).index("by_user_package",["userId","packageKey"]),
  preparedImportAssets:defineTable({userId:v.string(),sourceHash:v.string(),preparedHash:v.string(),status:v.union(v.literal("pending"),v.literal("ready")),sourceStorageId:v.optional(v.id("_storage")),storageId:v.optional(v.id("_storage")),createdAt:v.number()}).index("by_user_source",["userId","sourceHash","preparedHash"]),
  preparedImportReceipts:defineTable({userId:v.string(),packageId:v.id("preparedImportPackages"),entryKey:v.string(),sourceHash:v.string(),seriesId:v.id("postSeries"),entryId:v.id("seriesEntries"),postIds:v.array(v.id("v2Posts")),assetId:v.optional(v.id("preparedImportAssets")),createdAt:v.number()}).index("by_package_and_entry",["packageId","entryKey"]),
  queueReleaseReviews:defineTable({userId:v.string(),brandId:v2BrandId,seriesId:v.optional(v.id("postSeries")),seriesRevision:v.optional(v.number()),postIds:v.array(v.id("v2Posts")),snapshotId:v.optional(v.id("queueObservations")),reservations:v.any(),createdAt:v.number(),status:v.union(v.literal("reviewed"),v.literal("running"),v.literal("stopped"),v.literal("complete")),runId:v.optional(v.string()),claimedUntil:v.optional(v.number()),authorizedAt:v.optional(v.number()),actor:v.optional(v.string()),reason:v.optional(v.string())}).index("by_user_and_brand",["userId","brandId"]),
  queueReleaseRows:defineTable({reviewId:v.id("queueReleaseReviews"),postId:v.id("v2Posts"),retry:v.optional(v.boolean()),reviewVersion:v.string(),payloadHash:v.string(),snapshot:v.any(),deliveryStatus:v.optional(v2ProviderStateStatus),status:v.union(v.literal("ready"),v.literal("executing"),v.literal("queued"),v.literal("held"),v.literal("failed"),v.literal("needs-review")),reason:v.optional(v.string()),attemptId:v.optional(v.id("v2PublishAttempts")),providerPostId:v.optional(v.string()),updatedAt:v.number()}).index("by_review",["reviewId"]),
  queuePlans: defineTable({userId:v.string(),brandId:v2BrandId,seriesId:v.optional(v.id("postSeries")),checkedAt:v.number(),snapshotId:v.optional(v.id("queueObservations")),capacity:v.any(),rows:v.array(v.object({postId:v.id("v2Posts"),dueAt:v.union(v.string(),v.null()),hold:v.union(v.string(),v.null()),eligible:v.boolean()}))}).index("by_user_and_brand",["userId","brandId"]),
  queueObservations:defineTable({userId:v.string(),brandId:v2BrandId,observation:queueObservationValidator,identity:v.string(),checkedAt:v.number()}).index("by_user_and_brand",["userId","brandId"]).index("by_identity_and_time",["identity","checkedAt"]),
  queueConstraints:defineTable({userId:v.string(),brandId:v2BrandId,identity:v.string(),channelId:v.string(),organizationId:v.string(),channelLimit:v.number(),organizationLimit:v.optional(v.number()),dailyLimit:v.optional(v.number()),evidence:v.string(),actor:v.string(),checkedAt:v.number(),revision:v.number()}).index("by_user_and_identity",["userId","identity"]),
  queueReservations:defineTable({userId:v.string(),brandId:v2BrandId,seriesId:v.id("postSeries"),postId:v.id("v2Posts"),identity:v.string(),channelId:v.string(),organizationId:v.string(),status:v.union(v.literal("reserved"),v.literal("consumed"),v.literal("released")),providerPostId:v.optional(v.string()),actor:v.string(),updatedAt:v.number()}).index("by_identity",["identity"]).index("by_organization",["organizationId"]).index("by_org_and_status",["organizationId","status"]).index("by_post_and_identity",["postId","identity"]),
  queueDispatchGuards:defineTable({identity:v.string(),revision:v.number()}).index("by_identity",["identity"]),
  queueDispatchClaims:defineTable({userId:v.string(),postId:v.id("v2Posts"),intentId:v.id("v2PublishingIntents"),attemptId:v.id("v2PublishAttempts"),identity:v.string(),channelId:v.string(),organizationId:v.string(),destination:v.optional(destinationValidator),reviewVersion:v.optional(v.string()),snapshotId:v.optional(v.id("queueObservations")),reviewRowId:v.optional(v.id("queueReleaseRows")),dueAt:v.optional(v.string()),status:v.union(v.literal("active"),v.literal("uncertain"),v.literal("confirmed"),v.literal("released")),providerPostId:v.optional(v.string()),updatedAt:v.number()}).index("by_identity",["identity"]).index("by_organization",["organizationId"]).index("by_org_and_status",["organizationId","status"]).index("by_attempt",["attemptId"]).index("by_post",["postId"]),
  bufferDestinations:defineTable({userId:v.string(),brandId:v2BrandId,destination:v.optional(destinationValidator),refreshId:v.optional(v.string()),error:v.optional(v.string()),updatedAt:v.number()}).index("by_user_and_brand",["userId","brandId"]),
  bufferPollControl:defineTable({key:v.string(),backoffUntil:v.optional(v.number()),claimedUntil:v.optional(v.number()),claimToken:v.optional(v.string()),monthly:v.optional(v.object({remaining:v.number(),resetsAt:v.number()}))}).index("by_key",["key"]),
  seriesReviewSelections:defineTable({userId:v.string(),seriesId:v.id("postSeries"),postIds:v.array(v.id("v2Posts")),revision:v.number(),updatedAt:v.number()}).index("by_user_and_series",["userId","seriesId"]),
  seriesReviewPackets:defineTable({userId:v.string(),seriesId:v.id("postSeries"),selectionId:v.id("seriesReviewSelections"),selectionRevision:v.number(),seriesRevision:v.number(),status:v.union(v.literal("reviewed"),v.literal("approved")),createdAt:v.number(),approvedAt:v.optional(v.number()),actor:v.optional(v.string())}).index("by_user_and_series",["userId","seriesId"]),
  seriesReviewRows:defineTable({packetId:v.id("seriesReviewPackets"),postId:v.id("v2Posts"),editorialVersion:v.string(),reviewVersion:v.string(),articleSignature:v.optional(v.string()),visualSignature:v.optional(v.string()),snapshot:v.any(),approvedAt:v.optional(v.number()),actor:v.optional(v.string())}).index("by_packet",["packetId"]),
  postSeries: defineTable({archivedAt:v.optional(v.number()),cadence:v.optional(cadenceValidator),setupStep:v.optional(v.union(v.literal("basics"),v.literal("sources"),v.literal("outline"),v.literal("drafts"),v.literal("schedule"),v.literal("done"))),campaignId:v.optional(v.id("campaigns")),kind:seriesKind,userId:v.string(),brandId:v2BrandId,title:v.string(),revision:v.number(),createdAt:v.number(),updatedAt:v.number()}).index("by_user",["userId"]).index("by_user_and_brand",["userId","brandId"]).index("by_user_brand_and_change",["userId","brandId","updatedAt"]).index("by_user_archive",["userId","archivedAt"]).index("by_user_campaign_archive",["userId","campaignId","archivedAt"]),
  seriesEntries: defineTable({kind:seriesKind,partId:v.optional(v.string()),seriesId:v.id("postSeries"),key:v.string(),sequence:v.number(),articlePostId:v.optional(v.id("v2Posts")),companionPostIds:v.array(v.id("v2Posts"))}).index("by_series_and_sequence",["seriesId","sequence"]).index("by_series_and_key",["seriesId","key"]),
  seriesPostLinks: defineTable({seriesId:v.id("postSeries"),entryId:v.id("seriesEntries"),postId:v.id("v2Posts")}).index("by_series",["seriesId"]).index("by_series_and_post",["seriesId","postId"]).index("by_post",["postId"]),
  v2Brands: defineTable({
    brandId: v2BrandId,
    name: v.string(),
    description: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_brand_id", ["brandId"]),

  v2BrandMemberships: defineTable({
    userId: v.string(),
    brandId: v2BrandId,
    role: v.union(v.literal("owner"), v.literal("editor"), v.literal("viewer")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_brand", ["userId", "brandId"]),

  v2Channels: defineTable({
    brandId: v2BrandId,
    channelId: v2ChannelId,
    platformId: v2ChannelId,
    label: v.string(),
    providerId: v.optional(v2ProviderId),
    routable: v.boolean(),
    socialAccountLabel: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_brand", ["brandId"])
    .index("by_brand_and_channel", ["brandId", "channelId"])
    .index("by_provider", ["providerId"]),

  postMedia: defineTable({
    userId: v.string(), brandId: v2BrandId, postId: v.id("v2Posts"), order: v.number(),
    kind: v.literal("image"), storageId: v.id("_storage"), sha256: v.string(), bytes: v.number(),
    contentType: v.string(), fileName: v.string(), width: v.number(), height: v.number(),
    altText: v.optional(v.string()), altTextSource: v.optional(v.union(v.literal("author"),v.literal("draft"))),
    decorative: v.boolean(), bufferAssetId: v.optional(v.string()), bufferUploadedAt: v.optional(v.number()),
    createdAt: v.number(), updatedAt: v.number(),
  }).index("by_post", ["postId"]).index("by_storageId", ["storageId"]).index("by_user", ["userId"]),
  v2Posts: defineTable({
    mediaVersion: v.optional(v.string()),
    bufferAssetBindings: v.optional(v.array(v.string())),
    editedAt: v.optional(v.number()),
    userId: v.string(),
    brandId: v2BrandId,
    channelId: v2ChannelId,
    platformId: v2ChannelId,
    title: v.string(),
    content: v.string(),
    linkedinFirstComment: v.optional(v.string()),
    companionLink:v.optional(companionLinkValidator),
    /** Written to promote an article once more. It keeps 60 days to every other post about it. */
    repeatsArticle:v.optional(v.boolean()),
    /** The owner said it goes together with what their other account posts about its article. */
    goesWith:v.optional(v.array(v.union(v.id("v2Posts"),v.id("linkedInPosts")))),
    destinationReview:v.optional(v.object({identity:v.string(),fingerprint:v.string(),schedule:v.string(),checkedAt:v.number(),actor:v.string()})),
    status: v2PostStatus,
    approvalState: v2ApprovalState,
    scheduledDate: v.optional(v.string()),
    scheduledTime: v.optional(v.string()),
    timezone: v.string(),
    sourceIdeaId: v.optional(v.string()),
    sourceResearchBriefId: v.optional(v.string()),
    prUrl: v.optional(v.string()),
    branchName: v.optional(v.string()),
    blogExcerpt: v.optional(v.string()),
    blogAuthor: v.optional(v.string()),
    blogCategory: v.optional(v.string()),
    blogTags: v.optional(v.array(v.string())),
    blogSlug: v.optional(v.string()),
    blogPublicationIntent: v.optional(v.union(v.literal("draft"), v.literal("published"))),
    coverImageAlt: v.optional(v.string()),
    preparedHero: v.optional(preparedHeroValidator),
    heroImageUrl: v.optional(v.string()),
    heroImageStorageId: v.optional(v.id("_storage")),
    blogArtifact: v.optional(blogArtifactValidator),
    blogSyncPending: v.optional(v.string()),
    blogExportClaimKey: v.optional(v.string()),
    blogPrNumber: v.optional(v.number()),
    blogPrStatus: v.optional(
      v.union(
        v.literal("open"),
        v.literal("merged"),
        v.literal("closed"),
        v.literal("draft")
      )
    ),
    blogPrUpdatedAt: v.optional(v.number()),
    variantReviewStatus: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("accepted"),
        v.literal("rejected")
      )
    ),
    sourceCampaignId: v.optional(v.id("campaigns")),
    sourceSlotId: v.optional(v.id("campaignSlots")),
    sourceExcerptIds: v.optional(v.array(v.string())),
    humanizer: v.optional(humanizerValidator),
    contentFingerprint: v.string(),
    approvedMediaVersion: v.optional(v.string()),
    /** When an approval was last taken back. A review from before that sends nothing. */
    approvalWithdrawnAt: v.optional(v.number()),
    platformSettings: v.optional(v2PlatformSettings),
    /** When the owner put this one post away. It is hidden and never sent until it is restored. */
    archivedAt: v.optional(v.number()),
    /** Where the post was when this date of it passed. If it was in the archive, coming back does not make it news. */
    missed: v.optional(v.object({ at: v.number(), inArchive: v.boolean() })),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_archived", ["userId", "archivedAt"])
    .index("by_brand", ["brandId"])
    .index("by_user_and_heroImageStorageId", ["userId", "heroImageStorageId"])
    .index("by_brand_and_status", ["brandId", "status"])
    .index("by_brand_and_blogSlug", ["brandId", "blogSlug"])
    .index("by_channel", ["channelId"])
    .index("by_scheduled_date", ["scheduledDate"])
    .index("by_user_and_scheduled_date", ["userId", "scheduledDate"])
    .index("by_user_and_brand", ["userId", "brandId"])
    .index("by_user_channel_and_change", ["userId", "brandId", "channelId", "updatedAt"])
    .index("by_user_and_campaign", ["userId", "sourceCampaignId"])
    .index("by_user_and_status", ["userId", "status"]),

  v2PublishingIntents: defineTable({
    placement: v.optional(v.literal("unplaced")),
    postId: v.id("v2Posts"),
    userId: v.string(),
    brandId: v2BrandId,
    channelId: v2ChannelId,
    platformId: v2ChannelId,
    scheduledDate: v.optional(v.string()),
    scheduledTime: v.optional(v.string()),
    timezone: v.string(),
    approvalState: v2ApprovalState,
    sourceIdeaId: v.optional(v.string()),
    sourceResearchBriefId: v.optional(v.string()),
    contentFingerprint: v.string(),
    approvedMediaVersion: v.optional(v.string()),
    /** In-flight Buffer submit claim; patched on the intent doc so concurrent claims serialize. */
    activeBufferClaimKey: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_post", ["postId"])
    .index("by_post_and_approval_state", ["postId", "approvalState"])
    .index("by_post_and_updated_at", ["postId", "updatedAt"])
    .index("by_user", ["userId"])
    .index("by_brand", ["brandId"])
    .index("by_schedule", ["scheduledDate"]),

  v2ProviderStates: defineTable({
    postId: v.id("v2Posts"),
    intentId: v.id("v2PublishingIntents"),
    providerId: v.optional(v2ProviderId),
    status: v2ProviderStateStatus,
    providerPostId: v.optional(v.string()),
    prUrl: v.optional(v.string()),
    lastAttemptId: v.optional(v.id("v2PublishAttempts")),
    lastResponseSummary: v.optional(v.string()),
    lastCheckedAt:v.optional(v.number()), providerUpdatedAt:v.optional(v.number()),
    dueAt:v.optional(v.string()), publishedAt:v.optional(v.string()), publishedUrl:v.optional(v.string()),
    /** When Buffer was asked to delete it, for as long as it is not known whether it did. */
    cancelRequestedAt: v.optional(v.number()),
    destination:v.optional(destinationValidator), lastReceipt:v.optional(v.any()), lastReadError:v.optional(v.string()),
    simulated: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_post", ["postId"])
    .index("by_intent", ["intentId"])
    .index("by_status", ["status"]).index("by_status_and_last_checked",["status","lastCheckedAt"])
    .index("by_provider_status_and_last_checked",["providerId","status","lastCheckedAt"])
    .index("by_provider_post",["providerId","providerPostId"]),

  v2PublishAttempts: defineTable({
    reviewed: v.optional(v.string()),
    claimBinding: v.optional(v.string()),
    stopGuidance: v.optional(v.string()),
    manualCheck: v.optional(v.object({userId:v.string(),checkedAt:v.number()})),
    outcome: v.optional(reviewedOutcomeValidator),
    dispatchProof: v.optional(dispatchProofValidator),
    bufferReceipt: v.optional(bufferReceiptValidator),
    postId: v.id("v2Posts"),
    intentId: v.id("v2PublishingIntents"),
    userId: v.string(),
    providerId: v2ProviderId,
    status: v2AttemptStatus,
    idempotencyKey: v.string(),
    providerPostId:v.optional(v.string()), observedDeliveryStatus:v.optional(v2ProviderStateStatus),
    retryCount: v.number(),
    submissionSnapshot: v.object({
      media: v.optional(snapshotMedia),
      postId: v.string(),
      brandId: v2BrandId,
      channelId: v2ChannelId,
      title: v.string(),
      content: v.string(),
      firstComment: v.optional(v.string()),
      scheduledDate: v.optional(v.string()),
      scheduledTime: v.optional(v.string()),
      timezone: v.string(),
    }),
    sanitizedResponse: v.any(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_post", ["postId"])
    .index("by_intent", ["intentId"])
    .index("by_idempotency_key", ["idempotencyKey"]).index("by_provider_and_status",["providerId","status"])
    .index("by_owner_and_time",["userId","providerId","submissionSnapshot.brandId","createdAt"])
    .index("by_owner_and_delivery",["userId","providerId","submissionSnapshot.brandId","observedDeliveryStatus","createdAt"]),

  v2AuditEvents: defineTable({
    userId: v.string(),
    brandId: v2BrandId,
    postId: v.optional(v.id("v2Posts")),
    intentId: v.optional(v.id("v2PublishingIntents")),
    action: v.string(),
    summary: v.string(),
    metadata: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_post", ["postId"])
    .index("by_brand", ["brandId"])
    .index("by_user", ["userId"]),

  v2ResearchBriefs: defineTable({
    userId: v.string(),
    brandId: v2BrandId,
    topic: v.string(),
    audience: v.string(),
    thesis: v.string(),
    depth: v2ResearchDepth,
    riskLevel: v2ResearchRiskLevel,
    targetOutputs: v.array(v.string()),
    status: v.union(
      v.literal("drafting"),
      v.literal("source-discovery"),
      v.literal("source-review"),
      v.literal("outline-ready")
    ),
    provider: v.string(),
    warning: v.optional(v.string()),
    localBriefId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_brand", ["brandId"])
    .index("by_status", ["status"]),

  v2ResearchSources: defineTable({
    researchBriefId: v.id("v2ResearchBriefs"),
    userId: v.string(),
    brandId: v2BrandId,
    sourceId: v.string(),
    title: v.string(),
    url: v.string(),
    domain: v.optional(v.string()),
    evidenceLabel: v.string(),
    relevanceScore: v.optional(v.number()),
    publishedYear: v.optional(v.number()),
    useCase: v.optional(v.string()),
    addedBy: v.optional(v.string()),
    status: v2SourceReviewStatus,
    reviewerNotes: v.optional(v.string()),
    raw: v.any(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_brief", ["researchBriefId"])
    .index("by_brief_and_source", ["researchBriefId", "sourceId"])
    .index("by_user", ["userId"])
    .index("by_status", ["status"]),

  v2ClaimMaps: defineTable({
    userId: v.string(),
    brandId: v2BrandId,
    researchBriefId: v.optional(v.id("v2ResearchBriefs")),
    localClaimMapId: v.optional(v.string()),
    topic: v.string(),
    thesis: v.string(),
    status: v2ClaimMapStatus,
    provider: v.string(),
    warning: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_brand", ["brandId"])
    .index("by_research_brief", ["researchBriefId"]),

  v2Claims: defineTable({
    claimMapId: v.id("v2ClaimMaps"),
    userId: v.string(),
    brandId: v2BrandId,
    claimId: v.string(),
    text: v.string(),
    sourceIds: v.array(v.string()),
    evidenceLabel: v.string(),
    confidence: v.string(),
    caveats: v.optional(v.string()),
    reviewerNotes: v.optional(v.string()),
    status: v2ClaimReviewStatus,
    raw: v.any(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_claim_map", ["claimMapId"])
    .index("by_claim_map_and_claim", ["claimMapId", "claimId"])
    .index("by_user", ["userId"])
    .index("by_status", ["status"]),

  v2EditorialOutlines: defineTable({
    userId: v.string(),
    brandId: v2BrandId,
    claimMapId: v.optional(v.id("v2ClaimMaps")),
    localOutlineId: v.optional(v.string()),
    localClaimMapId: v.optional(v.string()),
    thesis: v.string(),
    sections: v.array(
      v.object({
        heading: v.string(),
        notes: v.string(),
        claimIds: v.array(v.string()),
        evidenceLabels: v.array(v.string()),
      })
    ),
    takeawayTable: v.array(
      v.object({
        finding: v.string(),
        evidenceLabel: v.string(),
        source: v.string(),
      })
    ),
    citationPlan: v.string(),
    status: v.union(
      v.literal("draft"),
      v.literal("approved"),
      v.literal("generating-draft")
    ),
    provider: v.string(),
    warning: v.optional(v.string()),
    raw: v.any(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_brand", ["brandId"])
    .index("by_claim_map", ["claimMapId"]),

  v2LongFormDrafts: defineTable({
    userId: v.string(),
    brandId: v2BrandId,
    outlineId: v.optional(v.id("v2EditorialOutlines")),
    localOutlineId: v.optional(v.string()),
    claimMapId: v.optional(v.id("v2ClaimMaps")),
    localClaimMapId: v.optional(v.string()),
    markdown: v.string(),
    provider: v.string(),
    warning: v.optional(v.string()),
    acceptedClaimIds: v.array(v.string()),
    raw: v.any(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_brand", ["brandId"])
    .index("by_outline", ["outlineId"])
    .index("by_claim_map", ["claimMapId"]),

  capturedIdeas: defineTable({
    userId: v.string(),
    brandId: v.optional(v2BrandId),
    status: v.union(
      v.literal("inbox"),
      v.literal("reviewing"),
      v.literal("ready"),
      v.literal("used"),
      v.literal("archived")
    ),
    tags: v.array(v.string()),
    sourceUrl: v.optional(v.string()),
    normalizedSourceUrl: v.optional(v.string()),
    sourceTitle: v.optional(v.string()),
    sourceDomain: v.optional(v.string()),
    latestEntryPreview: v.string(),
    lastCapturedAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
    archivedAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_status", ["userId", "status"])
    .index("by_user_and_source", ["userId", "normalizedSourceUrl"]),

  capturedIdeaEntries: defineTable({
    ideaId: v.id("capturedIdeas"),
    userId: v.string(),
    content: v.string(),
    captureChannel: v.union(
      v.literal("web"),
      v.literal("extension"),
      v.literal("ios_share")
    ),
    createdAt: v.number(),
  })
    .index("by_idea", ["ideaId"])
    .index("by_user", ["userId"]),

  capturedIdeaPostLinks: defineTable({
    ideaId: v.id("capturedIdeas"),
    postId: v.id("posts"),
    userId: v.string(),
    createdAt: v.number(),
  })
    .index("by_idea", ["ideaId"])
    .index("by_post", ["postId"])
    .index("by_user", ["userId"]),

  v2MigrationRecords: defineTable({
    userId: v.string(),
    legacyTable: v.string(),
    legacyId: v.string(),
    targetTable: v.string(),
    targetId: v.string(),
    createdAt: v.number(),
  })
    .index("by_legacy", ["legacyTable", "legacyId"])
    .index("by_user", ["userId"]),

  capturedIdeaV2PostLinks: defineTable({
    ideaId: v.id("capturedIdeas"),
    postId: v.id("v2Posts"),
    userId: v.string(),
    brandId: v2BrandId,
    channelId: v2ChannelId,
    createdAt: v.number(),
  })
    .index("by_idea", ["ideaId"])
    .index("by_post", ["postId"])
    .index("by_user", ["userId"])
    .index("by_brand", ["brandId"]),

  posts: defineTable({
    type: v.union(v.literal("blog"), v.literal("linkedin")),
    title: v.optional(v.string()),
    content: v.string(),
    status: v.union(
      v.literal("draft"),
      v.literal("scheduled"),
      v.literal("published")
    ),
    scheduledDate: v.optional(v.string()),
    scheduledTime: v.optional(v.string()),
    fileIds: v.optional(v.array(v.id("_storage"))),
    linkedBlogPostId: v.optional(v.id("posts")),
    externalUrl: v.optional(v.string()),
    isRepost: v.optional(v.boolean()),
    githubPrUrl: v.optional(v.string()),
    publishedAt: v.optional(v.number()),
    // Full-screen editor fields (all optional for backward compatibility)
    heroImageId: v.optional(v.id("_storage")),
    tags: v.optional(v.array(v.string())),
    seoDescription: v.optional(v.string()),
    subtitle: v.optional(v.string()),
    excerpt: v.optional(v.string()),
    author: v.optional(v.string()),
    category: v.optional(v.string()),
    featured: v.optional(v.boolean()),
    coverImageAlt: v.optional(v.string()),
    userId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_type", ["type"])
    .index("by_status", ["status"])
    .index("by_scheduled_date", ["scheduledDate"])
    .index("by_external_url", ["externalUrl"]),

  settings: defineTable({
    blogEnabled: v.boolean(),
    blogFrequency: v.string(),
    linkedinEnabled: v.boolean(),
    linkedinFrequency: v.string(),
  }),

  ideas: defineTable({
    userId: v.string(),
    title: v.optional(v.string()),
    text: v.string(),
    status: v.union(
      v.literal("backlog"),
      v.literal("idea"),
      v.literal("research"),
      v.literal("archived")
    ),
    flavor: v.optional(ideaFlavor),
    excerptCitations: v.optional(v.array(v.string())),
    campaignHints: v.optional(
      v.array(
        v.object({
          campaignId: v.id("campaigns"),
          campaignTitle: v.string(),
        })
      )
    ),
    researchObjective: v.optional(v.string()),
    researchNotes: v.optional(v.string()),
    researchModes: v.optional(
      v.array(
        v.union(
          v.literal("current-news"),
          v.literal("trends"),
          v.literal("literature-review"),
          v.literal("academic"),
          v.literal("competitive"),
          v.literal("visual")
        )
      )
    ),
    researchSources: v.optional(
      v.array(
        v.union(
          v.literal("blogs"),
          v.literal("news"),
          v.literal("x"),
          v.literal("arxiv"),
          v.literal("academic-publications"),
          v.literal("reddit"),
          v.literal("dribbble")
        )
      )
    ),
    researchStatus: v.optional(
      v.union(v.literal("idle"), v.literal("queued"), v.literal("completed"))
    ),
    references: v.optional(
      v.array(
        v.object({
          url: v.string(),
          title: v.optional(v.string()),
          kind: v.optional(v.string()),
          addedBy: v.union(
            v.literal("user"),
            v.literal("extractor"),
            v.literal("agent")
          ),
        })
      )
    ),
    lastResearchRunAt: v.optional(v.number()),
    lastGateStage: v.optional(v.string()),
    lastGateReady: v.optional(v.boolean()),
    lastGateSummary: v.optional(v.string()),
    lastGateIssues: v.optional(v.array(v.string())),
    lastGateCheckedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_updated_at", ["updatedAt"])
    .index("by_user_id", ["userId"])
    .index("by_user_id_and_status", ["userId", "status"])
    .index("by_user_id_and_updated_at", ["userId", "updatedAt"]),

  workflowDrafts: defineTable({
    userId: v.string(),
    ideaId: v.id("ideas"),
    postId: v.id("posts"),
    type: v.union(v.literal("blog"), v.literal("linkedin")),
    stage: v.union(
      v.literal("outline"),
      v.literal("copyedit"),
      v.literal("seo"),
      v.literal("final"),
      v.literal("published")
    ),
    title: v.optional(v.string()),
    stageNotes: v.optional(v.string()),
    lastAgentStage: v.optional(v.string()),
    lastAgentSummary: v.optional(v.string()),
    lastAgentRunAt: v.optional(v.number()),
    lastGateStage: v.optional(v.string()),
    lastGateReady: v.optional(v.boolean()),
    lastGateSummary: v.optional(v.string()),
    lastGateIssues: v.optional(v.array(v.string())),
    lastGateCheckedAt: v.optional(v.number()),
    publishedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_stage", ["stage"])
    .index("by_idea_id", ["ideaId"])
    .index("by_post_id", ["postId"])
    .index("by_user_id", ["userId"])
    .index("by_user_id_and_stage", ["userId", "stage"])
    .index("by_user_id_and_idea_id", ["userId", "ideaId"])
    .index("by_user_id_and_post_id", ["userId", "postId"]),

  corpora: defineTable({
    brandId: v2BrandId,
    origin: corpusOrigin,
    sourceRepo: v.optional(v.string()),
    sourceIssueNumber: v.optional(v.number()),
    importedBy: v.optional(v.string()),
    version: v.number(),
    status: v.union(v.literal("active")),
    createdAt: v.number(),
  })
    .index("by_brand", ["brandId"])
    .index("by_brand_and_version", ["brandId", "version"]),

  corpusDocuments: defineTable({
    corpusId: v.id("corpora"),
    name: v.string(),
    kind: corpusDocumentKind,
    meta: v.optional(v.any()),
  }).index("by_corpus", ["corpusId"]),

  corpusExcerpts: defineTable({
    corpusId: v.id("corpora"),
    documentId: v.id("corpusDocuments"),
    seq: v.number(),
    text: v.string(),
    provenance: v.string(),
    sensitivity: excerptSensitivity,
    labels: v.optional(v.array(v.string())),
    reviewState: excerptReviewState,
    exclusion: v.optional(v.literal("local-path")),
  })
    .index("by_corpus", ["corpusId"])
    .index("by_corpus_and_document", ["corpusId", "documentId"])
    .index("by_corpus_and_seq", ["corpusId", "seq"]),

  campaigns: defineTable({
    userId: v.string(),
    brandId: v2BrandId,
    title: v.string(),
    status: v.union(v.literal("active"), v.literal("completed")),
    corpusIds: v.array(v.id("corpora")),
    // Campaign → series bridge (C2): the reviewable series the campaign's
    // materialized posts join at materialization.
    seriesId: v.optional(v.id("postSeries")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_brand", ["brandId"])
    .index("by_user", ["userId"])
    .index("by_series", ["seriesId"]),

  campaignBriefs: defineTable({
    campaignId: v.id("campaigns"),
    goal: v.optional(v.string()),
    audience: v.optional(v.string()),
    window: v.optional(v.string()),
    cta: v.optional(v.string()),
    metric: v.optional(v.string()),
    constraints: v.optional(v.array(v.string())),
  }).index("by_campaign", ["campaignId"]),

  campaignIdeas: defineTable({
    campaignId: v.id("campaigns"),
    ideaId: v.id("ideas"),
    state: v.union(
      v.literal("suggested"),
      v.literal("member"),
      v.literal("rejected")
    ),
    addedAt: v.number(),
  })
    .index("by_campaign", ["campaignId"])
    .index("by_idea", ["ideaId"])
    .index("by_campaign_and_idea", ["campaignId", "ideaId"]),

  campaignShapes: defineTable({
    campaignId: v.id("campaigns"),
    preset: campaignPreset,
    revision: v.optional(v.number()),
    status: v.union(v.literal("proposed"), v.literal("accepted")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_campaign", ["campaignId"])
    .index("by_campaign_and_status", ["campaignId", "status"]),

  campaignSlots: defineTable({
    shapeId: v.id("campaignShapes"),
    seq: v.number(),
    channel: v2ChannelId,
    mediaType: slotMediaType,
    role: slotRole,
    partId: v.optional(v.string()),
    excerptCitations: v.optional(v.array(v.string())),
    title: v.optional(v.string()),
    angle: v.optional(v.string()),
    ideaId: v.optional(v.id("ideas")),
  })
    .index("by_shape", ["shapeId"])
    .index("by_shape_and_seq", ["shapeId", "seq"]),

  // Read-only first lines while a single authorized run is active. Never published.
  seriesDraftPreviews: defineTable({
    runId: v.id("seriesDraftRuns"),
    lines: v.array(v.string()),
    statuses: v.optional(v.array(v.string())),
  }).index("by_run", ["runId"]),

  seriesDraftRuns: defineTable({
    campaignId: v.id("campaigns"),
    userId: v.string(),
    kind: v.union(v.literal("outline"), v.literal("drafts")),
    status: v.union(v.literal("running"), v.literal("stored"), v.literal("discarded"), v.literal("failed")),
    snapshot: v.string(),
    voiceProfileId: v.id("voiceProfiles"),
    voiceVersion: v.number(),
    estimateCents: v.number(),
    spentCents: v.number(),
    callsMade: v.number(),
    partsStarted: v.optional(v.number()),
    lastRevisionPart: v.optional(v.number()),
    revisionBytes: v.optional(v.number()),
    failedPart: v.optional(v.number()),
    failureCategory: v.optional(draftFailureCategory),
    claimedAt: v.number(),
    leaseUntil: v.number(),
    finishedAt: v.optional(v.number()),
    reason: v.optional(v.string()),
  }).index("by_campaign", ["campaignId"]),

  materializations: defineTable({
    campaignId: v.id("campaigns"),
    shapeId: v.id("campaignShapes"),
    mode: v.union(v.literal("mock"), v.literal("live")),
    mockAcknowledged: v.optional(v.boolean()),
    createdAt: v.number(),
  })
    .index("by_campaign", ["campaignId"])
    .index("by_shape", ["shapeId"]),

  cohesionRuns: defineTable({
    materializationId: v.id("materializations"),
    checks: v.array(
      v.object({
        id: v.string(),
        label: v.string(),
        passed: v.boolean(),
        blocking: v.boolean(),
        failedPostIds: v.optional(v.array(v.string())),
      })
    ),
    autoFixLog: v.array(
      v.object({
        checkId: v.string(),
        note: v.string(),
        fixedAt: v.number(),
      })
    ),
    passed: v.boolean(),
    draftSetFingerprint: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_materialization", ["materializationId"]),

  mockAcknowledgments: defineTable({
    token: v.string(),
    userId: v.string(),
    campaignId: v.id("campaigns"),
    expiresAt: v.number(),
    createdAt: v.number(),
    consumedAt: v.optional(v.number()),
  }).index("by_token", ["token"]),
});
