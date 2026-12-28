import { archiveHold, archiveVisibility, archivedSeriesId, requireActivePost, ARCHIVED_POST_MESSAGE } from "./seriesArchive";
import { snapshotMedia } from "./bufferValidators";
import {
  cachedAsset, fresh, inspectMedia, matchesMedia, mediaChanged, mediaDigest, mediaRows,
  sameSnapshot, saveAssets, scheduleMedia, type SnapshotMedia,
} from "./bufferMedia";
import { getOwnedPost } from "./ownedPost";
import { deletePostMedia } from "./postMediaOwnership";
import { corvoWritingIssue } from "../lib/corvoWriting";
import { stopGuidance } from "../lib/publishRecovery";
import { claimBinding, originalClaim } from "./sendRecovery";
import { buildReviewed, changedReviewFields, reviewAgainWords } from "./publishReview";
import { bufferLiveRefusal, bufferWaitUntil } from "./bufferLiveChecks";
import { bufferReceiptValidator, dispatchProofValidator, reviewedOutcomeValidator, reviewedResult } from "./reviewedDispatch";
import { latestIntent, refuseUnplaced, UNPLACED_MESSAGE } from "./intentPlacement";
import { postSaveVersion } from "../lib/postVersion";
import { approvalCleared, assertCurrentSave, assertPostTransition, editorialSaveArgs, latestSaveVersion, saved, saveResult, unchanged } from "./postSave";
import { assertPublishable } from "@/lib/publishableText";
import {postScheduleVersion} from "../lib/socialPayload";
import { isProductionConvexDeployment } from "../lib/convexDeployment";
import {dispatchCapacity, releasePin, allocateDispatch, reconcileAllocation, reviewReservationsHold} from "./queueDispatch";
import { bufferAccess, bufferChannelHold, bufferSubmissionFacts, bufferTextReason, savedScheduleHold } from "./bufferSubmissionChecks";
import {activeClaimHold, earlierSend, priorBufferAttempts, providerScheduleHold} from "./bufferAttempts";
import {companionSubmissionHold,latestPublication} from "./articleDependencies";
import {consumeReservation} from "./queuePlanning";
import { linkedInPayload } from "../lib/socialPayload";
import { accountReview, saveAccountReview, channelRoutable, destinationSubmissionHold, readPublishRoute } from "./bufferDestinations";
import { applyRefresh, readBufferControl } from "./bufferDelivery";
import { destinationValidator, deliveryStatusValidator } from "./bufferValidators";
import { ownedSeries } from "./series";
import { isCalendarPost } from "./calendarPosts";
import { blogArtifactValidator, preparedHeroValidator } from "./blogValidators";
import { blogEditorialFingerprint, missingBlogEditorialFields } from "../lib/blogContract";
import { previewSeedIdeas, previewSeedPosts } from "./previewSeedData";
import { ConvexError, v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireBrandAccess, requireUserId } from "./campaignAccess";
import { routeRefusal } from "../lib/publishRoute";
import { fingerprintPostContent } from "@/lib/domain";
import {
  providerForChannel as providerForChannelOrNull,
} from "@/lib/providerAdapters";
import { providerSubmissionIneligibilityReason } from "@/lib/approvalGate";
import { sanitizeProviderResponse } from "@/lib/sanitize";
import { formatYmdFromOffset } from "@/lib/formatYmd";
import { buildPublicationVisuals, onArticleChange } from "./visualWorkflow";
import schema from "./schema";
import { publicationVisualsValidator } from "./visualWorkflowTables";
import { assertEditorialStorageAccess } from "./visualStorageAccess";
import { buildPublicationFigures, onFigureArticleChange, publicationFigureValidator } from "./visualFigures";
import { manualPublication, postedByHand } from "./markedByHand";
import { confirmationFor, confirmationHold } from "./confirmationModel";
import { publicationHold, publicationHoldMessage, type Comparison } from "./publicationHold";
import { hashVisualBytes } from "../lib/visualProfile";
import { stableInputSignature } from "../lib/visualWorkflow";
import { approvalArticleSignature, publicationMetadataSignature, resolvePublicationSchedule, publicationTransitionRequired } from "../lib/publicationReview";
import { assertCurrentLinkedEvidence } from "./visualLinkedEvidence";

type BrandId = "personal" | "corvo" | "lower-db" | "freshproof";
type ChannelId =
  | "linkedin"
  | "linkedin-article"
  | "x"
  | "youtube"
  | "instagram"
  | "tiktok"
  | "reddit"
  | "corvo-blog";

const brandIdValidator = v.union(
  v.literal("personal"),
  v.literal("corvo"),
  v.literal("lower-db"),
  v.literal("freshproof")
);

const channelIdValidator = v.union(
  v.literal("linkedin"),
  v.literal("linkedin-article"),
  v.literal("x"),
  v.literal("youtube"),
  v.literal("instagram"),
  v.literal("tiktok"),
  v.literal("reddit"),
  v.literal("corvo-blog")
);

const approvalValidator = v.union(
  v.literal("unapproved"),
  v.literal("approved"),
  v.literal("changes-requested")
);

const mockModeValidator = v.union(
  v.literal("success"),
  v.literal("retryable-failure"),
  v.literal("permanent-failure"),
  v.literal("ambiguous"),
  v.literal("published"),
  v.literal("unavailable")
);

const providerIntentValidator = v.union(
  v.literal("cancel"),
  v.literal("unpublish")
);

const githubPrRecordValidator = v.object({
  artifact: v.optional(blogArtifactValidator),
  exportClaimKey: v.optional(v.string()),
  prUrl: v.string(),
  branchName: v.string(),
  prNumber: v.optional(v.number()),
  prStatus: v.optional(
    v.union(
      v.literal("open"),
      v.literal("merged"),
      v.literal("closed"),
      v.literal("draft")
    )
  ),
  sanitizedResponse: v.any(),
});

const blogMetadataValidator = v.object({
  blogExcerpt: v.optional(v.string()),
  blogAuthor: v.optional(v.string()),
  blogCategory: v.optional(v.string()),
  blogTags: v.optional(v.array(v.string())),
  blogSlug: v.optional(v.string()),
  blogPublicationIntent: v.optional(v.union(v.literal("draft"), v.literal("published"))),
  coverImageAlt: v.optional(v.string()),
  heroImageUrl: v.optional(v.string()),
  heroImageStorageId: v.optional(v.id("_storage")),
});

const linkedInPlatformSettingsValidator = v.object({ cta: v.optional(v.string()), hashtags: v.optional(v.array(v.string())), linkPreview: v.optional(v.boolean()) });
const redditPlatformSettingsValidator = v.object({ subreddit: v.optional(v.string()), flair: v.optional(v.string()), nsfw: v.optional(v.boolean()), spoiler: v.optional(v.boolean()), sensitivity: v.optional(v.string()) });
const corvoBlogPlatformSettingsValidator = v.object({ canonicalUrl: v.optional(v.string()), ogImage: v.optional(v.string()), statusFlag: v.optional(v.string()), categoryOverride: v.optional(v.string()) });
const platformSettingsValidator = v.union(linkedInPlatformSettingsValidator, redditPlatformSettingsValidator, corvoBlogPlatformSettingsValidator);

const brandSeed = [
  {
    brandId: "personal",
    name: "Personal",
    description: "Personal publishing workspace.",
    channels: ["linkedin"],
  },
  {
    brandId: "corvo",
    name: "Corvo Labs",
    description: "AI consulting, product strategy, and applied workflow writing.",
    channels: ["linkedin", "corvo-blog", "x", "youtube"],
  },
  {
    brandId: "lower-db",
    name: "the lower dB",
    description: "GLP-1 intelligence desk and patient-facing research content.",
    channels: ["linkedin", "reddit", "instagram", "tiktok", "youtube", "x"],
  },
  {
    brandId: "freshproof",
    name: "FreshProof",
    description: "Claim validation, evidence policy, and content QA.",
    channels: ["linkedin", "reddit", "youtube", "x"],
  },
] as const;

/** Normalizes the lib routing table's null to the record shape's undefined. */
function providerForChannel(channelId: ChannelId) {
  return providerForChannelOrNull(channelId) ?? undefined;
}

function brandConfigFor(brandId: BrandId) {
  const brand = brandSeed.find((entry) => entry.brandId === brandId);
  if (!brand) throw new Error(`Unknown brand: ${brandId}`);
  return brand;
}

async function ensureBrandRecord(ctx: MutationCtx, brandId: BrandId, now: number) {
  const existingBrand = await ctx.db
    .query("v2Brands")
    .withIndex("by_brand_id", (q) => q.eq("brandId", brandId))
    .first();
  if (existingBrand) return existingBrand;

  const brand = brandConfigFor(brandId);
  const brandDocId = await ctx.db.insert("v2Brands", {
    brandId: brand.brandId,
    name: brand.name,
    description: brand.description,
    createdAt: now,
    updatedAt: now,
  });
  return (await ctx.db.get(brandDocId))!;
}

async function ensureBrandMembership(
  ctx: MutationCtx,
  userId: string,
  brandId: BrandId,
  now: number
) {
  const membership = await ctx.db
    .query("v2BrandMemberships")
    .withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId))
    .first();
  if (membership) return membership;

  await ctx.db.insert("v2BrandMemberships", {
    userId,
    brandId,
    role: "owner",
    createdAt: now,
    updatedAt: now,
  });
  return (await ctx.db
    .query("v2BrandMemberships")
    .withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId))
    .first())!;
}

async function ensureBrandChannel(
  ctx: MutationCtx,
  brandId: BrandId,
  channelId: ChannelId,
  now: number
) {
  const brand = brandConfigFor(brandId);
  if (channelId !== "linkedin-article" && !(brand.channels as readonly ChannelId[]).includes(channelId)) {
    throw new Error(`Channel ${channelId} is not enabled for ${brand.name}`);
  }

  const existingChannel = await ctx.db
    .query("v2Channels")
    .withIndex("by_brand_and_channel", (q) =>
      q.eq("brandId", brandId).eq("channelId", channelId)
    )
    .first();
  if (existingChannel) return existingChannel;

  const providerId = providerForChannel(channelId);
  const channelDocId = await ctx.db.insert("v2Channels", {
    brandId,
    channelId,
    platformId: channelId,
    label: channelId === "corvo-blog" ? "Corvo Labs Blog" : channelId === "linkedin-article" ? "LinkedIn article" : channelId,
    providerId,
    routable: providerId !== undefined,
    socialAccountLabel:
      channelId === "corvo-blog" ? "jakebutler/corvo-labs-dot-com" : brand.name,
    createdAt: now,
    updatedAt: now,
  });
  return (await ctx.db.get(channelDocId))!;
}

async function ensureWorkspaceChannel(
  ctx: MutationCtx,
  userId: string,
  brandId: BrandId,
  channelId: ChannelId
) {
  const now = Date.now();
  await ensureBrandRecord(ctx, brandId, now);
  await ensureBrandMembership(ctx, userId, brandId, now);
  const membership = await requireBrandAccess(ctx, userId, brandId);
  if (membership.role !== "owner" && membership.role !== "editor") throw new Error("Publishing requires an owner or editor");
  return await ensureBrandChannel(ctx, brandId, channelId, now);
}

function contentFingerprint(title: string, content: string, linkedinFirstComment?: string) {
  return fingerprintPostContent({ title, content, linkedinFirstComment });
}

export { latestIntent };

async function accessibleBrandIds(ctx: QueryCtx | MutationCtx, userId: string) {
  const memberships = await ctx.db
    .query("v2BrandMemberships")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  return new Set(memberships.map((membership) => membership.brandId));
}

async function audit(
  ctx: MutationCtx,
  params: {
    userId: string;
    brandId: Doc<"v2Posts">["brandId"];
    postId?: Id<"v2Posts">;
    intentId?: Id<"v2PublishingIntents">;
    action: string;
    summary: string;
    metadata?: unknown;
  }
) {
  await ctx.db.insert("v2AuditEvents", {
    ...params,
    createdAt: Date.now(),
  });
}

/** Exported for the CI verification seed (verificationSeed.ts) — same rows seedMvpWorkspace writes. */
export async function seedBrandsAndChannels(
  ctx: MutationCtx,
  userId: string,
  now: number
) {
  for (const brand of brandSeed) {
    await ensureBrandRecord(ctx, brand.brandId, now);
    await ensureBrandMembership(ctx, userId, brand.brandId, now);

    for (const channelId of brand.channels) {
      await ensureBrandChannel(ctx, brand.brandId, channelId, now);
    }
  }
}

async function previewSeedRecordExists(
  ctx: MutationCtx,
  userId: string,
  legacyId: string
) {
  const records = await ctx.db
    .query("v2MigrationRecords")
    .withIndex("by_legacy", (q) =>
      q.eq("legacyTable", "previewSeed").eq("legacyId", legacyId)
    )
    .collect();
  return records.some((record) => record.userId === userId);
}

async function recordPreviewSeed(
  ctx: MutationCtx,
  userId: string,
  legacyId: string,
  targetTable: string,
  targetId: string,
  now: number
) {
  await ctx.db.insert("v2MigrationRecords", {
    userId,
    legacyTable: "previewSeed",
    legacyId,
    targetTable,
    targetId,
    createdAt: now,
  });
}

export const seedMvpWorkspace = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const now = Date.now();
    await seedBrandsAndChannels(ctx, userId, now);
    return { seeded: true };
  },
});

export const seedPreviewWorkspace = mutation({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    if (process.env.ALLOW_PREVIEW_SEED !== "1") {
      throw new Error(
        "seedPreviewWorkspace is disabled. Set ALLOW_PREVIEW_SEED=1 on the Convex *dev* deployment only."
      );
    }
    if (isProductionConvexDeployment(process.env.CONVEX_CLOUD_URL)) {
      throw new Error(
        "seedPreviewWorkspace cannot run against the production Convex deployment."
      );
    }

    const userId = await requireUserId(ctx);
    const now = Date.now();
    const dryRun = args.dryRun ?? false;
    const summary = {
      seeded: true,
      dryRun,
      ideasCreated: 0,
      postsCreated: 0,
      skipped: 0,
    };

    if (!dryRun) {
      await seedBrandsAndChannels(ctx, userId, now);
    }

    for (const idea of previewSeedIdeas) {
      if (await previewSeedRecordExists(ctx, userId, idea.legacyId)) {
        summary.skipped += 1;
        continue;
      }
      if (dryRun) {
        summary.ideasCreated += 1;
        continue;
      }

      const trimmed = idea.content.trim();
      const latestEntryPreview =
        trimmed.length <= 140 ? trimmed : `${trimmed.slice(0, 140)}…`;
      const ideaId = await ctx.db.insert("capturedIdeas", {
        userId,
        brandId: idea.brandId,
        status: "inbox",
        tags: idea.tags,
        sourceUrl: idea.sourceUrl,
        normalizedSourceUrl: idea.sourceUrl,
        sourceDomain: idea.sourceDomain,
        latestEntryPreview,
        lastCapturedAt: now,
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("capturedIdeaEntries", {
        ideaId,
        userId,
        content: idea.content,
        captureChannel: "web",
        createdAt: now,
      });
      await recordPreviewSeed(
        ctx,
        userId,
        idea.legacyId,
        "capturedIdeas",
        String(ideaId),
        now
      );
      summary.ideasCreated += 1;
    }

    for (const post of previewSeedPosts) {
      if (await previewSeedRecordExists(ctx, userId, post.legacyId)) {
        summary.skipped += 1;
        continue;
      }
      if (dryRun) {
        summary.postsCreated += 1;
        continue;
      }

      const channel = await ensureWorkspaceChannel(
        ctx,
        userId,
        post.brandId,
        post.channelId
      );
      const scheduledDate = formatYmdFromOffset(post.dayOffset, now);
      const fingerprint = contentFingerprint(post.title, post.content);
      const postId = await ctx.db.insert("v2Posts", {
        userId,
        brandId: post.brandId,
        channelId: post.channelId,
        platformId: channel.platformId,
        title: post.title,
        content: post.content,
        status: "scheduled",
        approvalState: "unapproved",
        scheduledDate,
        scheduledTime: post.scheduledTime,
        timezone: "America/Los_Angeles",
        blogExcerpt: post.blogExcerpt,
        blogAuthor: post.blogAuthor,
        blogCategory: post.blogCategory,
        blogTags: post.blogTags,
        blogSlug: post.blogSlug,
        heroImageUrl: post.heroImageUrl,
        contentFingerprint: fingerprint,
        createdAt: now,
        updatedAt: now,
      });
      const intentId = await ctx.db.insert("v2PublishingIntents", {
        postId,
        userId,
        brandId: post.brandId,
        channelId: post.channelId,
        platformId: channel.platformId,
        scheduledDate,
        scheduledTime: post.scheduledTime,
        timezone: "America/Los_Angeles",
        approvalState: "unapproved",
        contentFingerprint: fingerprint,
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("v2ProviderStates", {
        postId,
        intentId,
        providerId: providerForChannel(post.channelId),
        status: "not-submitted",
        createdAt: now,
        updatedAt: now,
      });
      await recordPreviewSeed(
        ctx,
        userId,
        post.legacyId,
        "v2Posts",
        String(postId),
        now
      );
      summary.postsCreated += 1;
    }

    return summary;
  },
});

export const listBrands = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const memberships = await ctx.db
      .query("v2BrandMemberships")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const brands = await Promise.all(
      memberships.map((membership) =>
        ctx.db
          .query("v2Brands")
          .withIndex("by_brand_id", (q) => q.eq("brandId", membership.brandId))
          .first()
      )
    );
    return brands.filter(Boolean);
  },
});

export const listChannels = query({
  args: { brandId: brandIdValidator },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    await requireBrandAccess(ctx, userId, args.brandId);
    return await ctx.db
      .query("v2Channels")
      .withIndex("by_brand", (q) => q.eq("brandId", args.brandId))
      .collect();
  },
});

export const listPosts = query({
  args: {
    brandIds: v.optional(v.array(brandIdValidator)),
    platformIds: v.optional(v.array(channelIdValidator)),
    statuses: v.optional(
      v.array(
        v.union(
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
        )
      )
    ),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const accessibleBrands = await accessibleBrandIds(ctx, userId);
    const posts = await ctx.db
      .query("v2Posts")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const { hidden } = await archiveVisibility(ctx, userId, posts);
    const visible = posts
      .filter(post => !hidden.has(post._id))
      .filter((post) => accessibleBrands.has(post.brandId))
      .filter((post) => !args.brandIds?.length || args.brandIds.includes(post.brandId))
      .filter(
        (post) => !args.platformIds?.length || args.platformIds.includes(post.platformId)
      )
      .filter((post) => !args.statuses?.length || args.statuses.includes(post.status))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const rows = await Promise.all(visible.map(async post => {
      const intent = await latestIntent(ctx, post._id);
      if (intent?.placement === "unplaced") return null;
      return { ...post, saveVersion: postSaveVersion({ post, intent }) };
    }));
    return rows.filter(row => row !== null);
  },
});

async function calendarRow(ctx: QueryCtx, post: Doc<"v2Posts">, cache?: Parameters<typeof readPublishRoute>[2], archivedSeriesId?: Id<"postSeries"> | null) {
  const intent = await latestIntent(ctx, post._id);
  if (!archivedSeriesId && post.archivedAt === undefined && intent?.placement === "unplaced") return null;
  const providerState = intent
    ? await ctx.db
        .query("v2ProviderStates")
        .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
        .first()
    : null;
  // The full attempt rows and per-post audit trail used to ship for
  // every post on every reactive tick (an O(posts × events) N+1). The
  // list only needs a bounded count + the latest attempt; the drawer
  // loads the full trail for one post at a time via getPostAuditTrail.
  const attempts = intent
    ? await ctx.db
        .query("v2PublishAttempts")
        .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
        .take(11)
    : [];
  const { route } = await readPublishRoute(ctx, post, cache);
  return {
    ...(archivedSeriesId && { archivedSeriesId }),
    route: {
      kind: route.kind,
      ...(route.kind === "brand-route" && route.destinationIdentity
        ? { destinationIdentity: route.destinationIdentity } : {}),
    },
    post,
    intent,
    saveVersion: postSaveVersion({ post, intent }),
    providerState,
    /** When it really went out, if the owner posted it by hand. The saved date stays as it was. */
    ...(await postedByHand(ctx, post)),
    articlePublication:post.channelId==="corvo-blog"?await latestPublication(ctx,post._id):null,
    attemptCount: attempts.length,
    lastAttempt: attempts.sort((a, b) => b.createdAt - a.createdAt)[0] ?? null,
  };
}

export const getNewPostDefaults = query({
  args: {},
  handler: async ctx => {
    const userId = await requireUserId(ctx);
    const [memberships, latest] = await Promise.all([
      ctx.db.query("v2BrandMemberships").withIndex("by_user", q => q.eq("userId", userId)).collect(),
      ctx.db.query("v2Posts").withIndex("by_user", q => q.eq("userId", userId)).order("desc").first(),
    ]);
    return {
      editableBrandIds: memberships.filter(m => m.role === "owner" || m.role === "editor").map(m => m.brandId),
      lastCreatedBrandId: latest?.brandId ?? null,
    };
  },
});

export const getCalendarItem = query({
  args: { postId: v.string() },
  handler: async (ctx, { postId }) => {
    const userId = await requireUserId(ctx);
    const id = ctx.db.normalizeId("v2Posts", postId);
    if (!id) return null;
    const post = await getOwnedPost(ctx, userId, id).catch(() => null);
    if (!post) return null;
    const archived = await archivedSeriesId(ctx, post);
    if (archived) return calendarRow(ctx, post, undefined, archived);
    return isCalendarPost(post) ? calendarRow(ctx, post) : null;
  },
});

export const listCalendarItems = query({
  args: {
    seriesId: v.optional(v.id("postSeries")),
    brandIds: v.optional(v.array(brandIdValidator)),
    platformIds: v.optional(v.array(channelIdValidator)),
    statuses: v.optional(
      v.array(
        v.union(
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
        )
      )
    ),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const accessibleBrands = await accessibleBrandIds(ctx, userId);
    let seriesPostIds: Set<string> | null = null;
    if (args.seriesId) {
      if ((await ownedSeries(ctx, userId, args.seriesId)).archivedAt !== undefined) return [];
      const links = await ctx.db.query("seriesPostLinks").withIndex("by_series", q => q.eq("seriesId", args.seriesId!)).take(5001);
      if (links.length > 5000) throw new Error("Series is too large for one calendar view; use paginated series entries.");
      seriesPostIds = new Set(links.map(link => link.postId));
    }
    // Push the status filter into the index when provided: the calendar no
    // longer scans every post of every status and filters in JS.
    const posts = args.statuses?.length
      ? (
          await Promise.all(
            args.statuses.map((status) =>
              ctx.db
                .query("v2Posts")
                .withIndex("by_user_and_status", (q) =>
                  q.eq("userId", userId).eq("status", status)
                )
                .collect()
            )
          )
        ).flat()
      : await ctx.db
          .query("v2Posts")
          .withIndex("by_user", (q) => q.eq("userId", userId))
          .collect();
    const { hidden, blocked } = await archiveVisibility(ctx, userId, posts);
    const filteredPosts = posts
      .filter(post => !hidden.has(post._id))
      .filter(post => !seriesPostIds || seriesPostIds.has(post._id))
      .filter((post) => accessibleBrands.has(post.brandId))
      .filter(isCalendarPost)
      .filter((post) => !args.brandIds?.length || args.brandIds.includes(post.brandId))
      .filter(
        (post) => !args.platformIds?.length || args.platformIds.includes(post.platformId)
      );

    const cache: Parameters<typeof readPublishRoute>[2] = new Map();
    const hydrated = await Promise.all(filteredPosts.map(post => calendarRow(ctx, post, cache, blocked.get(post._id))));
    return hydrated.filter(row => row !== null).sort((a, b) => b.post.updatedAt - a.post.updatedAt);
  },
});

export const getPostAuditTrail = query({
  args: {
    postId: v.string(),
    attemptLimit: v.optional(v.number()),
    eventLimit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const normalizedId = ctx.db.normalizeId("v2Posts", args.postId);
    if (!normalizedId) return { attempts: [], auditEvents: [] };
    const post = await getOwnedPost(ctx, userId, normalizedId).catch(() => null);
    if (!post) return { attempts: [], auditEvents: [] };
    const attemptLimit = Math.min(Math.max(args.attemptLimit ?? 20, 1), 100);
    const eventLimit = Math.min(Math.max(args.eventLimit ?? 50, 1), 200);
    const intent = await latestIntent(ctx, normalizedId);
    const attempts = intent
      ? (
          await ctx.db
            .query("v2PublishAttempts")
            .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
            .collect()
        ).sort((a, b) => b.createdAt - a.createdAt)
      : [];
    const auditEvents = (
      await ctx.db
        .query("v2AuditEvents")
        .withIndex("by_post", (q) => q.eq("postId", normalizedId))
        .collect()
    ).sort((a, b) => b.createdAt - a.createdAt);
    return {
      attempts: attempts.slice(0, attemptLimit),
      auditEvents: auditEvents.slice(0, eventLimit),
    };
  },
});

export const getPostById = query({
  args: { postId: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const normalizedId = ctx.db.normalizeId("v2Posts", args.postId);
    if (!normalizedId) return null;
    const post = await getOwnedPost(ctx, userId, normalizedId).catch(() => null);
    return post && { ...post, archivedSeriesId: await archivedSeriesId(ctx, post) ?? undefined, saveVersion: await latestSaveVersion(ctx, post) };
  },
});

const exactApprovalArticle = approvalArticleSignature;
function assertVisualPrTarget(prUrl: string, prNumber?: number) {
  const url = new URL(prUrl);
  const owner = process.env.BLOG_REPO_OWNER || "jakebutler";
  const repository = process.env.BLOG_REPO_NAME || "corvo-labs-dot-com";
  const number = url.pathname.match(/\/pull\/([1-9]\d*)$/u)?.[1];
  if (url.origin !== "https://github.com" || url.username || url.password || url.search || url.hash || !number || url.pathname !== `/${owner}/${repository}/pull/${number}` || (prNumber !== undefined && Number(number) !== prNumber)) throw new Error("Recorded visual PR target is invalid");
}
async function hasVisualPublication(ctx: QueryCtx | MutationCtx, postId: Id<"v2Posts">) {
  return Boolean(await ctx.db.query("v2VisualStates").withIndex("by_post", q => q.eq("postId", postId)).first()) ||
    Boolean(await ctx.db.query("v2FigureStates").withIndex("by_post_status", q => q.eq("postId", postId).eq("status", "accepted")).first()) ||
    Boolean(await ctx.db.query("v2FigureStates").withIndex("by_post_status", q => q.eq("postId", postId).eq("status", "needs-review")).first());
}
async function assertVisualAssetSlug(ctx: QueryCtx | MutationCtx, post: Doc<"v2Posts">, proposedSlug = post.blogSlug) {
  if (!proposedSlug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(proposedSlug)) throw new Error("Choose an explicit canonical article slug before final visual approval");
  const posts = await ctx.db.query("v2Posts").withIndex("by_brand_and_blogSlug", q => q.eq("brandId", post.brandId).eq("blogSlug", proposedSlug)).take(2);
  if (posts.some(other => other._id !== post._id)) throw new Error("Visual article slug is already used by another post; choose an unused slug");
}
/** Exact article + visual snapshot signatures the composer reviewed; shared with series batch approval. */
export async function currentVisualApprovalSignature(ctx: QueryCtx | MutationCtx, post: Doc<"v2Posts">) {
  const visuals = await buildPublicationVisuals(ctx, post);
  const figures = await buildPublicationFigures(ctx, post);
  await assertCurrentLinkedEvidence(ctx, post, figures.flatMap(figure => figure.evidenceSources.map(source => source.sourceId)));
  if (figures.length && !visuals?.hero) throw new Error("Approve a prepared hero before approving informational figures");
  const hero = visuals?.hero;
  if (hero) await assertVisualAssetSlug(ctx, post);
  const proof = { metadata: publicationMetadataSignature(post), editorial: blogEditorialFingerprint(post), hero: hero ? { versionId: hero.versionId, storageId: hero.storageId, sha256: hero.sha256, metadata: hero.metadata, alt: hero.alt, approvedBy: hero.approvedBy, approvedAt: hero.approvedAt } : null,
    figures: figures.map(figure => ({ candidateId: figure.candidateId, dataSignature: figure.dataSignature, presentationSignature: figure.presentationSignature, rendererVersion: figure.rendererVersion, acceptedBy: figure.acceptedBy, acceptedAt: figure.acceptedAt, evidenceSources: figure.evidenceSources })) };
  return hashVisualBytes(new TextEncoder().encode(stableInputSignature(proof)).buffer);
}
function assertNewPublicationLifecycle(post: Doc<"v2Posts">) {
  if (publicationTransitionRequired({ ...post, blogExportClaimKey: undefined })) {
    throw new Error("This publication lifecycle requires a separate publishing transition");
  }
}
async function missingPublicationEditorialFields(ctx: QueryCtx | MutationCtx, post: Doc<"v2Posts">) {
  const visuals = await buildPublicationVisuals(ctx, post);
  if (!visuals?.hero) return missingBlogEditorialFields(post);
  // The approved visual export owns its separately reviewed hero bytes and manual alt.
  return missingBlogEditorialFields({ ...post, coverImageAlt: visuals.hero.alt }).filter(field => field !== "hero image" && field !== "reviewed prepared hero");
}
async function assertReviewedApproval(ctx: MutationCtx, post: Doc<"v2Posts">, expectedArticleSignature?: string, expectedVisualSignature?: string) {
  if (expectedArticleSignature !== undefined && expectedArticleSignature !== exactApprovalArticle(post)) throw new Error("Reviewed article changed; reload before final approval");
  if (post.channelId !== "corvo-blog") return;
  const hasVisuals = await hasVisualPublication(ctx, post._id);
  if (hasVisuals) assertNewPublicationLifecycle(post);
  const signature = await currentVisualApprovalSignature(ctx, post);
  if (hasVisuals) {
    if (!expectedArticleSignature || !expectedVisualSignature) throw new Error("Review the current article and visual snapshot before final approval");
    if (expectedVisualSignature !== signature) throw new Error("Reviewed visuals changed; reload before final approval");
  }
}

export const getApprovalReview = query({
  args: { postId: v.id("v2Posts") },
  returns: v.object({ articleSignature: v.string(), metadataSignature: v.string(), hasVisuals: v.boolean(), publicationQualified: v.boolean(), visualSignature: v.union(v.string(), v.null()), blockedReason: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    const post = await getOwnedPost(ctx, await requireUserId(ctx), args.postId);
    const articleSignature = exactApprovalArticle(post);
    const hasVisuals = await hasVisualPublication(ctx, post._id);
    const metadataSignature = publicationMetadataSignature(post);
    try { if (post.blogExportClaimKey) throw new Error("Blog export is pending; reconcile before approval."); if (hasVisuals) assertNewPublicationLifecycle(post); const visuals = await buildPublicationVisuals(ctx, post); return { articleSignature, metadataSignature, hasVisuals, publicationQualified: !hasVisuals || visuals?.hero.qualification === "live-receipt", visualSignature: await currentVisualApprovalSignature(ctx, post), blockedReason: null }; }
    catch (error) { return { articleSignature, metadataSignature, hasVisuals, publicationQualified: false, visualSignature: null, blockedReason: error instanceof Error ? error.message : "Visual review is incomplete" }; }
  },
});

/** One database snapshot binds the approved article to its current visual assets. */
export const getPostForPublication = query({
  args: { postId: v.string() }, returns: v.object({
    post: v.object({ _id: v.id("v2Posts"), _creationTime: v.number(), ...schema.tables.v2Posts.validator.fields }),
    visuals: publicationVisualsValidator,
    figures: v.array(publicationFigureValidator),
    intent: v.object({ _id: v.id("v2PublishingIntents"), _creationTime: v.number(), ...schema.tables.v2PublishingIntents.validator.fields }),
    reviewSignature: v.string(),
  }),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const postId = ctx.db.normalizeId("v2Posts", args.postId);
    if (!postId) throw new Error("Post not found");
    const post = await getOwnedPost(ctx, userId, postId, true);
    if (post.channelId !== "corvo-blog") throw new Error("Only blog posts can create publication packages");
    assertNewPublicationLifecycle(post);
    if (post.approvalState !== "approved") throw new ConvexError({ code: "BLOG_PUBLICATION_APPROVAL_REQUIRED", message: "Post is not approved for publishing" });
    const missing = await missingPublicationEditorialFields(ctx, post);
    if (missing.length) throw new ConvexError({ code: "BLOG_PUBLICATION_METADATA_REQUIRED", message: `Review blog metadata before publishing: ${missing.join(", ")}` });
    const intent = await latestIntent(ctx, post._id);
    if (!intent || intent.approvalState !== "approved" || intent.contentFingerprint !== blogEditorialFingerprint(post)) throw new Error("Publishing intent approval is stale");
    if (post.variantReviewStatus === "pending" || post.variantReviewStatus === "rejected") throw new Error("Post lifecycle does not permit a new publication");
    const visuals = await buildPublicationVisuals(ctx, post);
    const figures = await buildPublicationFigures(ctx, post);
    if (figures.length && !visuals?.hero) throw new Error("Approve a prepared hero before publishing informational figures");
    return { post, visuals, figures, intent, reviewSignature: await currentVisualApprovalSignature(ctx, post) };
  },
});

export async function createCanonicalPost(
  ctx: MutationCtx,
  userId: string,
  args: {
    brandId: Doc<"v2Posts">["brandId"];
    channelId: Doc<"v2Posts">["channelId"];
    title: string;
    content: string;
    scheduledDate?: string;
    scheduledTime?: string;
    timezone?: string;
    sourceIdeaId?: string;
    sourceResearchBriefId?: string;
  },
  // The series operation owns its single audit event and supplies no date.
  unplaced?: {
    sourceCampaignId: Id<"campaigns">;
    sourceSlotId: Id<"campaignSlots">;
    sourceExcerptIds: string[];
    humanizer?: Doc<"v2Posts">["humanizer"];
  }
) {
    if (unplaced && (args.scheduledDate !== undefined || args.scheduledTime !== undefined))
      throw new Error("A new series part cannot have a date.");
    const channel = await ensureWorkspaceChannel(
      ctx,
      userId,
      args.brandId,
      args.channelId
    );

    const now = Date.now();
    const fingerprint = contentFingerprint(args.title, args.content);
    const postId = await ctx.db.insert("v2Posts", {
      ...unplaced,
      userId,
      brandId: args.brandId,
      channelId: args.channelId,
      platformId: channel.platformId,
      title: args.title,
      content: args.content,
      ...(args.channelId === "corvo-blog" ? { blogPublicationIntent: "draft" as const } : {}),
      status: args.scheduledDate ? "scheduled" : "draft",
      approvalState: "unapproved",
      scheduledDate: args.scheduledDate,
      scheduledTime: args.scheduledTime,
      timezone: args.timezone ?? "America/Los_Angeles",
      sourceIdeaId: args.sourceIdeaId,
      sourceResearchBriefId: args.sourceResearchBriefId,
      contentFingerprint: fingerprint,
      createdAt: now,
      updatedAt: now,
    });

    const intentId = await ctx.db.insert("v2PublishingIntents", {
      ...(unplaced ? { placement: "unplaced" as const } : {}),
      postId,
      userId,
      brandId: args.brandId,
      channelId: args.channelId,
      platformId: channel.platformId,
      scheduledDate: args.scheduledDate,
      scheduledTime: args.scheduledTime,
      timezone: args.timezone ?? "America/Los_Angeles",
      approvalState: "unapproved",
      sourceIdeaId: args.sourceIdeaId,
      sourceResearchBriefId: args.sourceResearchBriefId,
      contentFingerprint: fingerprint,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("v2ProviderStates", {
      postId,
      intentId,
      providerId: providerForChannel(args.channelId),
      status: "not-submitted",
      createdAt: now,
      updatedAt: now,
    });

    if (!unplaced) await audit(ctx, {
      userId,
      brandId: args.brandId,
      postId,
      intentId,
      action: "post.create",
      summary: "Created v2 post and publishing intent.",
    });

    return { postId, intentId };
}

export const createPostWithIntent = mutation({
  args: {
    brandId: brandIdValidator,
    channelId: channelIdValidator,
    title: v.string(),
    content: v.string(),
    scheduledDate: v.optional(v.string()),
    scheduledTime: v.optional(v.string()),
    timezone: v.optional(v.string()),
    sourceIdeaId: v.optional(v.string()),
    sourceResearchBriefId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return createCanonicalPost(ctx,userId,args);
  },
});

export const deletePost = mutation({
  args: { postId: v.id("v2Posts") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    refuseUnplaced(await latestIntent(ctx, post._id));
    if (post.sourceCampaignId && post.sourceSlotId) {
      const slot = await ctx.db.get(post.sourceSlotId);
      const shape = slot && await ctx.db.get(slot.shapeId);
      if (shape?.preset === "sequence" && shape.campaignId === post.sourceCampaignId) {
        throw new Error("This series part must keep its draft, even when detached.");
      }
    }
    if (await ctx.db.query("seriesPostLinks").withIndex("by_post", q => q.eq("postId", post._id)).first()) throw new Error("Detach the post from its series before deleting it.");
    if(post.prUrl||post.blogArtifact||post.blogExportClaimKey)throw new Error("Publication receipts and pending exports must be retained; this post cannot be deleted.");
    const receipt=await ctx.db.query("v2PublishAttempts").withIndex("by_post",q=>q.eq("postId",post._id)).take(101);
    if(receipt.length>100||receipt.some(attempt=>attempt.providerId!=="mock"))throw new Error("Publication attempt history must be retained; this post cannot be deleted.");
    const liveStates=await ctx.db.query("v2ProviderStates").withIndex("by_post",q=>q.eq("postId",post._id)).take(101);
    if(liveStates.length>100||liveStates.some(state=>state.simulated!==true&&state.providerPostId&&!state.providerPostId.startsWith("mock-")))throw new Error("Provider receipts must be retained; this post cannot be deleted.");
    if (await manualPublication(ctx, post._id)) throw new Error("This post was published on LinkedIn; its record must be kept.");
    for (const answer of await ctx.db.query("postedAnswers").withIndex("by_post", q => q.eq("postId", post._id)).collect())
      await ctx.db.delete(answer._id);
    const confirmation = await confirmationFor(ctx, post._id);
    if (confirmation) await ctx.db.delete(confirmation._id);
    const intents = await ctx.db
      .query("v2PublishingIntents")
      .withIndex("by_post", (q) => q.eq("postId", args.postId))
      .collect();

    for (const intent of intents) {
      const providerStates = await ctx.db
        .query("v2ProviderStates")
        .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
        .collect();
      for (const providerState of providerStates) {
        await ctx.db.delete(providerState._id);
      }

      const attempts = await ctx.db
        .query("v2PublishAttempts")
        .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
        .collect();
      for (const attempt of attempts) {
        await ctx.db.delete(attempt._id);
      }

      await ctx.db.delete(intent._id);
    }

    const auditEvents = await ctx.db
      .query("v2AuditEvents")
      .withIndex("by_post", (q) => q.eq("postId", args.postId))
      .collect();
    for (const event of auditEvents) {
      await ctx.db.delete(event._id);
    }

    const ideaLinks = await ctx.db
      .query("capturedIdeaV2PostLinks")
      .withIndex("by_post", (q) => q.eq("postId", args.postId))
      .collect();
    for (const link of ideaLinks) {
      await ctx.db.delete(link._id);
    }

    await deletePostMedia(ctx, args.postId);
    await ctx.db.delete(args.postId);
    // The number beside Queue in the menu may have counted this post. No change is left that could tell.
    const accounts = await ctx.db.query("linkedInAccounts").withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", post.brandId)).collect();
    for (const account of accounts) {
      const look = await ctx.db.query("feedLooks").withIndex("by_account", (q) => q.eq("accountId", account._id)).unique();
      if (look) await ctx.db.patch(look._id, { changedAt: undefined });
    }

    await audit(ctx, {
      userId,
      brandId: post.brandId,
      action: "post.delete",
      summary: `Deleted draft "${post.title}".`,
      metadata: { deletedPostId: args.postId },
    });

    return { deleted: true };
  },
});

/** Validate the reviewed copy, including the actual cover text used for article export. */
export async function assertPostPublishable(ctx: MutationCtx, post: Doc<"v2Posts">) {
  const fields: Record<string, string | undefined> = {
    title: post.title,
    content: post.content,
    linkedinFirstComment: post.linkedinFirstComment,
  };
  if (post.channelId === "corvo-blog") {
    const visuals = await buildPublicationVisuals(ctx, post);
    Object.assign(fields, {
      blogExcerpt: post.blogExcerpt,
      blogAuthor: post.blogAuthor,
      blogCategory: post.blogCategory,
      blogSlug: post.blogSlug,
      coverImageAlt: visuals?.hero.alt ?? post.coverImageAlt,
      scheduledDate: post.scheduledDate,
      scheduledTime: post.scheduledTime,
      timezone: post.timezone,
    });
    post.blogTags?.forEach((tag, index) => { fields["blogTags[" + index + "]"] = tag; });
  }
  assertPublishable(fields);
  for (const [field, value] of Object.entries(fields)) {
    const issue = corvoWritingIssue(post.brandId, value);
    if (issue?.blocks) throw new ConvexError({
      code: "UNPUBLISHABLE_TEXT", message: issue.message,
      findings: [{ field, kind: "brand-language", preview: "[redacted]" }],
    });
  }
}

export async function applyEditorialApproval(ctx: MutationCtx, userId: string, post: Doc<"v2Posts">, approvalState: Doc<"v2Posts">["approvalState"], review?: { expectedArticleSignature?: string; expectedVisualSignature?: string }) {
    const role = await requireBrandAccess(ctx,userId,post.brandId);
    if(post.userId!==userId || role.role === "viewer") throw new Error("Editor access required");
    await requireActivePost(ctx, post);
    const intent = await latestIntent(ctx, post._id);
    if (approvalState === "approved") refuseUnplaced(intent);
    if (post.blogExportClaimKey) throw new Error("Blog export is pending; reconcile it before editing this version.");
    if (approvalState === "approved") {
      await assertReviewedApproval(ctx, post, review?.expectedArticleSignature, review?.expectedVisualSignature);
      await assertPostPublishable(ctx, post);
    }
    if (!intent) throw new Error("Publishing intent not found");
    if (approvalState === "approved" && post.channelId === "corvo-blog") {
      const missing = await missingPublicationEditorialFields(ctx, post);
      if (missing.length) throw new Error(`Review blog metadata before approval: ${missing.join(", ")}`);
    }
    const fingerprint = post.channelId === "corvo-blog"
      ? blogEditorialFingerprint(post) : contentFingerprint(post.title, post.content, post.linkedinFirstComment);
    const now = Date.now();
    const approvedMediaVersion = approvalState === "approved" ? post.mediaVersion : undefined;
    const nextStatus =
      ["published","queued","publishing","submitted","cancel-requested","cancelled","removed"].includes(post.status) ? post.status :
      approvalState === "approved"
        ? post.scheduledDate
          ? "scheduled"
          : "approved"
        : "draft";

    await ctx.db.patch(post._id, {
      approvalState: approvalState,
      status: nextStatus,
      contentFingerprint: fingerprint,
      approvedMediaVersion,
      // Stays when it is approved again, so that a review from before this never sends it.
      ...(approvalState === "approved" ? {} : { approvalWithdrawnAt: now, destinationReview: undefined }),
      updatedAt: now,
    });
    await ctx.db.patch(intent._id, {
      approvalState: approvalState,
      contentFingerprint: fingerprint,
      approvedMediaVersion,
      updatedAt: now,
    });
    await audit(ctx, {
      userId,
      brandId: post.brandId,
      postId: post._id,
      intentId: intent._id,
      action: "post.approval",
      summary: `Approval changed to ${approvalState}.`,
    });
}

export const setApproval = mutation({
  args: {
    postId: v.id("v2Posts"), approvalState: approvalValidator,
    expectedArticleSignature: v.optional(v.string()), expectedVisualSignature: v.optional(v.string()),
  }, returns: v.any(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId);
    // Un-approving is only safe before dispatch: reverting a queued,
    // publishing or published post would desynchronize the release records.
    if (
      args.approvalState !== "approved" &&
      ["submitted", "queued", "publishing", "published", "cancel-requested", "removed"].includes(
        post.status,
      )
    )
      throw new Error(
        "This post has entered publishing; approval can no longer be reverted here.",
      );
    if (args.approvalState !== "approved") await assertPostTransition(ctx, post, "unapprove");
    await applyEditorialApproval(ctx, userId, post, args.approvalState, args);
  }
});

/** Move a post to another date. The caller has already checked that this is allowed. */
export async function writeSchedule(
  ctx: MutationCtx,
  post: Doc<"v2Posts">,
  intent: Doc<"v2PublishingIntents">,
  { timezone, ...date }: { scheduledDate: string; scheduledTime?: string; timezone?: string },
) {
  const now = Date.now();
  await ctx.db.patch(post._id, {
    ...date,
    timezone: timezone ?? post.timezone,
    status: post.approvalState === "approved" ? "scheduled" : post.status,
    // A new choice of the owner, also when it is a date that passed before.
    missed: undefined,
    updatedAt: now,
  });
  await ctx.db.patch(intent._id, { ...date, timezone: timezone ?? intent.timezone, updatedAt: now });
  await audit(ctx, {
    userId: post.userId,
    brandId: post.brandId,
    postId: post._id,
    intentId: intent._id,
    action: "post.reschedule",
    summary: "Date-only schedule change preserved approval state.",
  });
}

export const reschedule = mutation({
  args: {
    postId: v.id("v2Posts"),
    scheduledDate: v.string(),
    expectedSaveVersion: v.string(),
    scheduledTime: v.optional(v.string()),
    timezone: v.optional(v.string()),
  },
  returns: saveResult,
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    const intent = await latestIntent(ctx, args.postId);
    refuseUnplaced(intent);
    if (!intent) throw new Error("Publishing intent not found");
    const schedule = { scheduledDate: args.scheduledDate, scheduledTime: args.scheduledTime };
    if (postScheduleVersion({ ...schedule, timezone: args.timezone ?? post.timezone }) === postScheduleVersion(post) &&
        postScheduleVersion({ ...schedule, timezone: args.timezone ?? intent.timezone }) === postScheduleVersion(intent))
      return unchanged(post, intent);
    if (post.blogExportClaimKey) throw new Error("Blog export is pending; reconcile it before editing this version.");
    if (post.channelId === "linkedin") {
      const hold = await providerScheduleHold(ctx, post._id);
      if (hold) throw new Error(`Cannot change a provider schedule: ${hold}`);
    }
    if (post.blogSyncPending) throw new Error("Article schedule sync is in progress; refresh before changing it again.");
    const syncArticle = await assertCurrentSave(ctx, post, intent, args, "change-date");
    const syncKey = JSON.stringify([args.scheduledDate, args.scheduledTime ?? null, args.timezone ?? post.timezone]);
    const timezone = args.timezone ?? post.timezone;
    await writeSchedule(ctx, post, intent, { ...schedule, timezone: args.timezone });

    if (syncArticle && post.prUrl && post.branchName) {
        await ctx.db.patch(post._id, {blogSyncPending: syncKey});
        await ctx.scheduler.runAfter(0, internal.githubPrSync.syncFrontmatterAfterReschedule, {
          syncKey,
          artifact: post.blogArtifact,
          expectedTitle: post.title,
          expectedSlug: post.blogSlug,
          postId: args.postId,
          userId,
          brandId: post.brandId,
          intentId: intent._id,
          branchName: post.branchName,
          prUrl: post.prUrl,
          scheduledDate: args.scheduledDate,
          scheduledTime: args.scheduledTime,
          timezone,
        });
    }
    return saved(ctx, post);
  },
});

export const recordGithubPrFrontmatterSynced = internalMutation({
  args: {
    syncKey: v.optional(v.string()),
    artifact: v.optional(blogArtifactValidator),
    postId: v.id("v2Posts"),
    userId: v.string(),
    brandId: brandIdValidator,
    intentId: v.id("v2PublishingIntents"),
    filePath: v.string(),
    scheduledDate: v.string(),
    scheduledTime: v.optional(v.string()),
    timezone: v.optional(v.string()),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const post = await ctx.db.get(args.postId);
    if (!args.syncKey || !post || post.blogSyncPending !== args.syncKey) return;
    await ctx.db.patch(post._id, {blogSyncPending: undefined, ...(args.artifact ? {blogArtifact: args.artifact} : {})});
    if (!post.blogArtifact && args.artifact) await audit(ctx, {userId: args.userId, brandId: args.brandId, postId: post._id, action: "blog.artifact_backfill", summary: "Bound a legacy article from one unambiguous PR diff match.", metadata: args.artifact});
    const now = Date.now();
    const providerState = await ctx.db
      .query("v2ProviderStates")
      .withIndex("by_intent", (q) => q.eq("intentId", args.intentId))
      .first();
    const summary = `GitHub PR frontmatter synced for ${args.scheduledDate}.`;

    if (providerState) {
      await ctx.db.patch(providerState._id, {
        lastResponseSummary: summary,
        updatedAt: now,
      });
    }

    await audit(ctx, {
      userId: args.userId,
      brandId: args.brandId,
      postId: args.postId,
      intentId: args.intentId,
      action: "provider.github_pr_reschedule_sync",
      summary,
      metadata: {
        filePath: args.filePath,
        scheduledDate: args.scheduledDate,
        scheduledTime: args.scheduledTime,
        timezone: args.timezone,
      },
    });
  },
});

export const markGithubPrRescheduleNeedsReview = internalMutation({
  args: {
    syncKey: v.optional(v.string()),
    artifact: v.optional(blogArtifactValidator),
    postId: v.id("v2Posts"),
    userId: v.string(),
    brandId: brandIdValidator,
    intentId: v.id("v2PublishingIntents"),
    reason: v.string(),
    prUrl: v.string(),
    branchName: v.string(),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const post = await ctx.db.get(args.postId);
    if (!args.syncKey || !post || post.blogSyncPending !== args.syncKey) return;
    await ctx.db.patch(post._id, {blogSyncPending: undefined, ...(args.artifact ? {blogArtifact: args.artifact} : {})});
    const now = Date.now();
    const summary = `Reschedule could not update GitHub PR frontmatter (${args.reason}); marked Needs Review.`;
    const providerState = await ctx.db
      .query("v2ProviderStates")
      .withIndex("by_intent", (q) => q.eq("intentId", args.intentId))
      .first();

    if (providerState) {
      await ctx.db.patch(providerState._id, {
        status: "needs-review",
        lastResponseSummary: summary,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("v2ProviderStates", {
        postId: args.postId,
        intentId: args.intentId,
        providerId: "github-pr",
        status: "needs-review",
        prUrl: args.prUrl,
        lastResponseSummary: summary,
        createdAt: now,
        updatedAt: now,
      });
    }

    await ctx.db.patch(args.postId, {
      status: "needs-review",
      updatedAt: now,
    });

    await audit(ctx, {
      userId: args.userId,
      brandId: args.brandId,
      postId: args.postId,
      intentId: args.intentId,
      action: "provider.github_pr_reschedule_needs_review",
      summary,
      metadata: {
        reason: args.reason,
        prUrl: args.prUrl,
        branchName: args.branchName,
      },
    });
  },
});

export const updateContent = mutation({
  args: {
    postId: v.id("v2Posts"),
    ...editorialSaveArgs,
    title: v.optional(v.string()),
    content: v.optional(v.string()),
    linkedinFirstComment: v.optional(v.string()),
    expectedArticleSignature: v.optional(v.string()),
  },
  returns: saveResult,
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    const intent = await latestIntent(ctx, args.postId);
    if (!intent) throw new Error("Publishing intent not found");
    const title = args.title ?? post.title;
    const content = args.content ?? post.content;
    if (args.linkedinFirstComment !== undefined && post.channelId !== "linkedin") {
      throw new Error("First comments are only available for LinkedIn posts.");
    }
    const linkedinFirstComment = args.linkedinFirstComment?.trim() ?? post.linkedinFirstComment;
    if (title === post.title && content === post.content && (linkedinFirstComment ?? "") === (post.linkedinFirstComment ?? ""))
      return unchanged(post, intent);
    await assertCurrentSave(ctx, post, intent, args);
    if (args.expectedArticleSignature !== undefined && args.expectedArticleSignature !== JSON.stringify({ title: post.title, content: post.content, linkedinFirstComment: post.linkedinFirstComment ?? "" })) {
      throw new Error("Article changed since this composer was loaded. Reload the saved article before saving.");
    }
    const now = Date.now();
    if (post.channelId === "corvo-blog") {
      await onArticleChange(ctx, post, { title, content });
      await onFigureArticleChange(ctx, post, content);
    }

    await ctx.db.patch(args.postId, {
      title,
      content,
      linkedinFirstComment,
      ...(post.sourceSlotId ? { editedAt: now } : {}),
      ...approvalCleared(post, now),
      status: "draft",
      contentFingerprint: contentFingerprint(title, content, linkedinFirstComment),
      updatedAt: now,
    });
    await ctx.db.patch(intent._id, {
      approvalState: "unapproved",
      contentFingerprint: contentFingerprint(title, content, linkedinFirstComment),
      updatedAt: now,
    });
    await audit(ctx, {
      userId,
      brandId: post.brandId,
      postId: args.postId,
      intentId: intent._id,
      action: "post.content_change",
      summary: "Content change cleared approval.",
    });
    return saved(ctx, post);
  },
});

export const updatePlatformSettings = mutation({
  args: { postId: v.id("v2Posts"), platformSettings: platformSettingsValidator, ...editorialSaveArgs },
  returns: saveResult,
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    const intent = await latestIntent(ctx, args.postId);
    if (!intent) throw new Error("Publishing intent not found");
    // Settings contain scalar values and ordered string arrays. Key order is immaterial.
    const entries = (value: object) => JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
    if (entries(args.platformSettings) === entries(post.platformSettings ?? {})) return unchanged(post, intent);
    await assertCurrentSave(ctx, post, intent, args);
    const now = Date.now();
    await ctx.db.patch(args.postId, { platformSettings: args.platformSettings, ...approvalCleared(post, now), status: "draft", updatedAt: now });
    await ctx.db.patch(intent._id, { approvalState: "unapproved", updatedAt: now });
    await audit(ctx, { userId, brandId: post.brandId, postId: args.postId, intentId: intent._id, action: "post.platform_settings_change", summary: "Platform settings change cleared approval.", metadata: { channelId: post.channelId } });
    return saved(ctx, post);
  },
});

export const submitMockProvider = mutation({
  args: {
    postId: v.id("v2Posts"),
    mode: v.optional(mockModeValidator),
    retry: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    const intent = await latestIntent(ctx, args.postId);
    refuseUnplaced(intent);
    if (!intent) throw new Error("Publishing intent not found");
    if (post.mediaVersion !== undefined || (await mediaRows(ctx, post)).length)
      return { submitted: false, reason: scheduleMedia };
    const { route } = await readPublishRoute(ctx, post);
    if (route.kind === "account" || (route.kind === "unassigned" && post.channelId === "linkedin"))
      return { submitted: false, reason: routeRefusal(route) };
    // Non-LinkedIn simulations use their own channel, never a Buffer destination.
    const routable = route.kind === "brand-route" ? route.routable : await channelRoutable(ctx, post);
    const now = Date.now();

    const ineligibleReason = providerSubmissionIneligibilityReason({
      routable,
      approvalState: post.approvalState==="approved"?intent.approvalState:post.approvalState,
      scheduledDate: intent.scheduledDate,
      contentFingerprint: intent.contentFingerprint,
      currentFingerprint: contentFingerprint(post.title, post.content, post.linkedinFirstComment),
    });

    if (ineligibleReason) {
      await audit(ctx, {
        userId,
        brandId: post.brandId,
        postId: post._id,
        intentId: intent._id,
        action: "provider.skip",
        summary: ineligibleReason,
      });
      return { submitted: false, reason: ineligibleReason };
    }

    const previousAttempts = await ctx.db
      .query("v2PublishAttempts")
      .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
      .collect();
    const latestAttempt = [...previousAttempts].sort((a, b) => b.createdAt - a.createdAt)[0];
    const baseIdempotencyKey = `${intent._id}:${intent.contentFingerprint}`;
    const existingAttempt = await ctx.db
      .query("v2PublishAttempts")
      .withIndex("by_idempotency_key", (q) => q.eq("idempotencyKey", baseIdempotencyKey))
      .first();
    if (existingAttempt) {
      const retryable =
        args.retry &&
        latestAttempt?.status === "retryable-failure";
      if (!retryable) {
        return {
          submitted: false,
          reason: args.retry
            ? "Previous attempt is not retryable."
            : "Duplicate submission prevented.",
        };
      }
    }
    if (args.retry && !existingAttempt) {
      return { submitted: false, reason: "No previous attempt exists to retry." };
    }

    const mode = args.mode ?? "success";
    const status =
      mode === "published" || mode === "success" ? "success" : mode;
    const idempotencyKey = args.retry
      ? `${baseIdempotencyKey}:retry:${previousAttempts.length}`
      : baseIdempotencyKey;
    const attemptId = await ctx.db.insert("v2PublishAttempts", {
      postId: post._id,
      intentId: intent._id,
      userId,
      providerId: "mock",
      status,
      idempotencyKey,
      retryCount: previousAttempts.length,
      submissionSnapshot: {
        postId: String(post._id),
        brandId: post.brandId,
        channelId: post.channelId,
        title: post.title,
        content: post.content,
        scheduledDate: intent.scheduledDate,
        scheduledTime: intent.scheduledTime,
        timezone: intent.timezone,
      },
      sanitizedResponse: sanitizeProviderResponse({
        mode,
        providerPostId: `mock-${post._id}`,
        accessToken: "should-not-persist",
      }),
      createdAt: now,
      updatedAt: now,
    });

    const providerStatus =
      mode === "published"
        ? "published"
        : mode === "success"
          ? "submitted"
          : mode === "ambiguous"
            ? "needs-review"
            : mode === "unavailable"
              ? "unavailable"
              : "failed";
    const postStatus =
      providerStatus === "published"
        ? "published"
        : providerStatus === "needs-review"
          ? "needs-review"
          : providerStatus === "unavailable"
            ? "unavailable"
            : providerStatus === "failed"
              ? "failed"
              : "submitted";

    const providerState = await ctx.db
      .query("v2ProviderStates")
      .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
      .first();
    if (providerState) {
      await ctx.db.patch(providerState._id, {
        providerId: "mock",
        status: providerStatus,
        simulated: true,
        providerPostId:
          providerStatus === "submitted" || providerStatus === "published"
            ? `mock-${post._id}`
            : undefined,
        lastAttemptId: attemptId,
        lastResponseSummary:
          mode === "ambiguous"
            ? "Mock provider returned an ambiguous outcome."
            : `Simulated submission result: ${mode}.`,
        updatedAt: now,
      });
    }

    await ctx.db.patch(post._id, {
      status: postStatus,
      updatedAt: now,
    });
    await audit(ctx, {
      userId,
      brandId: post.brandId,
      postId: post._id,
      intentId: intent._id,
      action: "provider.mock_submit",
      summary: `Mock provider result: ${mode}.`,
      metadata: { attemptId },
    });

    return { submitted: true, attemptId };
  },
});

export const recordProviderIntent = mutation({
  args: {
    postId: v.id("v2Posts"),
    intentType: providerIntentValidator,
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    const intent = await latestIntent(ctx, args.postId);
    refuseUnplaced(intent);
    if (!intent) throw new Error("Publishing intent not found");
    const now = Date.now();
    const summary =
      args.intentType === "unpublish"
        ? "Unpublish intent recorded for human/operator follow-up."
        : "Cancel intent recorded for human/operator follow-up.";
    const providerState = await ctx.db
      .query("v2ProviderStates")
      .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
      .first();

    if (providerState) {
      await ctx.db.patch(providerState._id, {
        status: "cancel-intent-recorded",
        lastResponseSummary: summary,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("v2ProviderStates", {
        postId: post._id,
        intentId: intent._id,
        providerId: providerForChannel(post.channelId),
        status: "cancel-intent-recorded",
        lastResponseSummary: summary,
        createdAt: now,
        updatedAt: now,
      });
    }

    await audit(ctx, {
      userId,
      brandId: post.brandId,
      postId: post._id,
      intentId: intent._id,
      action:
        args.intentType === "unpublish"
          ? "provider.unpublish_intent"
          : "provider.cancel_intent",
      summary,
    });

    return { recorded: true, intentType: args.intentType };
  },
});

const publicationScheduleValidator = v.object({ scheduledDate: v.string(), scheduledTime: v.optional(v.string()), timezone: v.string() });
async function recordGithubPrHandler(ctx: MutationCtx, args: { postId: Id<"v2Posts">; result: Infer<typeof githubPrRecordValidator>; expectedArticleSignature?: string; expectedVisualSignature?: string; expectedIntentId?: Id<"v2PublishingIntents">; expectedSchedule?: Infer<typeof publicationScheduleValidator> }, trusted = false) {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    if (post.channelId !== "corvo-blog") {
      throw new Error("GitHub PR recording is only available for Corvo Blog posts.");
    }
    if (!trusted && await hasVisualPublication(ctx, post._id)) throw new Error("Visual PR state requires server verification");
    if (!trusted && (post.approvalState !== "approved" || post.contentFingerprint !== blogEditorialFingerprint(post))) throw new Error("Publication approval must match the current prepared editorial version");
    if (trusted) {
      assertNewPublicationLifecycle(post);
      assertVisualPrTarget(args.result.prUrl, args.result.prNumber);
      await assertReviewedApproval(ctx, post, args.expectedArticleSignature, args.expectedVisualSignature);
      if (post.approvalState !== "approved" || post.variantReviewStatus === "pending" || post.variantReviewStatus === "rejected") throw new Error("Publication approval changed before PR recording");
    }
    const intent = await latestIntent(ctx, args.postId);
    if (!intent) throw new Error("Publishing intent not found");
    if (!trusted && (intent.approvalState !== "approved" || intent.contentFingerprint !== blogEditorialFingerprint(post))) throw new Error("Publication intent approval is stale");
    if (!trusted && args.result.artifact) {
      const artifact = args.result.artifact;
      if (artifact.figureAssets?.length) throw new Error("Visual PR assets require server verification");
      const suppliesHeroBinding = [artifact.heroSha256, artifact.coverImageAlt, artifact.heroSourceUrl, artifact.editorialFingerprint].some(value => value !== undefined);
      if (suppliesHeroBinding && (!post.preparedHero || post.preparedHero.sourceStorageId !== post.heroImageStorageId ||
        !/^[a-f0-9]{64}$/u.test(artifact.heroSha256 ?? "") || artifact.heroSha256 !== post.preparedHero.sha256 ||
        artifact.coverImageAlt?.trim() !== post.coverImageAlt?.trim() || artifact.heroSourceUrl !== post.heroImageUrl ||
        (artifact.editorialFingerprint !== undefined && artifact.editorialFingerprint !== blogEditorialFingerprint(post)))) {
        throw new Error("Recorded hero binding must match the current approved prepared hero");
      }
    }
    if (trusted && (intent.approvalState !== "approved" || intent.contentFingerprint !== blogEditorialFingerprint(post))) throw new Error("Publication intent changed before PR recording");
    if (trusted) {
      const expected = args.expectedSchedule;
      const current = resolvePublicationSchedule(post, intent, expected?.scheduledDate ?? "");
      if (!expected || intent._id !== args.expectedIntentId || current.scheduledDate !== expected.scheduledDate ||
        current.scheduledTime !== expected.scheduledTime || current.timezone !== expected.timezone) {
        throw new Error("Publication schedule changed before PR recording");
      }
    }

    if ((trusted && !post.blogExportClaimKey) || (post.blogExportClaimKey && post.blogExportClaimKey !== args.result.exportClaimKey)) throw new Error("Export claim mismatch");
    if (trusted && (!args.result.artifact || args.result.artifact.editorialFingerprint !== blogEditorialFingerprint(post) ||
      args.result.artifact.branchName !== args.result.branchName || args.result.artifact.prNumber !== args.result.prNumber ||
      args.result.artifact.repository !== `${process.env.BLOG_REPO_OWNER || "jakebutler"}/${process.env.BLOG_REPO_NAME || "corvo-labs-dot-com"}`)) throw new Error("Trusted publication artifact differs from the claimed editorial version");
    if (post.prUrl === args.result.prUrl) return;
    const now = Date.now();
    const sanitizedResponse = sanitizeProviderResponse(
      args.result.sanitizedResponse &&
        typeof args.result.sanitizedResponse === "object" &&
        !Array.isArray(args.result.sanitizedResponse)
        ? (args.result.sanitizedResponse as Record<string, unknown>)
        : {
            prUrl: args.result.prUrl,
            branchName: args.result.branchName,
          }
    );
    const attemptId = await ctx.db.insert("v2PublishAttempts", {
      postId: post._id,
      intentId: intent._id,
      userId,
      providerId: "github-pr",
      status: "success",
      idempotencyKey: `github-pr:${intent._id}:${args.result.branchName}`,
      retryCount: 0,
      submissionSnapshot: {
        postId: String(post._id),
        brandId: post.brandId,
        channelId: post.channelId,
        title: post.title,
        content: post.content,
        scheduledDate: trusted ? args.expectedSchedule!.scheduledDate : intent.scheduledDate,
        scheduledTime: trusted ? args.expectedSchedule!.scheduledTime : intent.scheduledTime,
        timezone: trusted ? args.expectedSchedule!.timezone : intent.timezone,
      },
      sanitizedResponse,
      createdAt: now,
      updatedAt: now,
    });

    const providerState = await ctx.db
      .query("v2ProviderStates")
      .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
      .first();
    const summary = `GitHub PR recorded for manual review: ${args.result.prUrl}`;
    if (providerState) {
      await ctx.db.patch(providerState._id, {
        providerId: "github-pr",
        status: "submitted",
        prUrl: args.result.prUrl,
        lastAttemptId: attemptId,
        lastResponseSummary: summary,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("v2ProviderStates", {
        postId: post._id,
        intentId: intent._id,
        providerId: "github-pr",
        status: "submitted",
        prUrl: args.result.prUrl,
        lastAttemptId: attemptId,
        lastResponseSummary: summary,
        createdAt: now,
        updatedAt: now,
      });
    }

    const prStatus = args.result.prStatus ?? "open";
    await ctx.db.patch(post._id, {
      blogExportClaimKey: undefined,
      status: "pr-created",
      prUrl: args.result.prUrl,
      branchName: args.result.branchName,
      blogArtifact: args.result.artifact ?? post.blogArtifact,
      blogPrNumber: args.result.prNumber,
      blogPrStatus: prStatus,
      blogPrUpdatedAt: now,
      updatedAt: now,
    });
    await audit(ctx, {
      userId,
      brandId: post.brandId,
      postId: post._id,
      intentId: intent._id,
      action: "provider.github_pr_record",
      summary,
      metadata: { attemptId, prUrl: args.result.prUrl },
    });

    return { recorded: true as const, attemptId };
}
export const recordGithubPr = mutation({
  args: { postId: v.id("v2Posts"), result: githubPrRecordValidator },
  handler: (ctx, args) => recordGithubPrHandler(ctx, args),
});
export const recordVisualPublicationPr = internalMutation({
  args: { postId: v.id("v2Posts"), result: githubPrRecordValidator, expectedArticleSignature: v.string(), expectedVisualSignature: v.string(), expectedIntentId: v.id("v2PublishingIntents"), expectedSchedule: publicationScheduleValidator },
  returns: v.object({ recorded: v.literal(true), attemptId: v.id("v2PublishAttempts") }),
  handler: async (ctx, args) => {
    const result = await recordGithubPrHandler(ctx, args, true);
    if (!result) throw new Error("Trusted publication receipt requires reconciliation");
    return result;
  },
});

export const createVariantPost = mutation({
  args: {
    ideaId: v.id("capturedIdeas"),
    brandId: brandIdValidator,
    channelId: channelIdValidator,
    title: v.string(),
    content: v.string(),
    scheduledDate: v.optional(v.string()),
    scheduledTime: v.optional(v.string()),
    timezone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const idea = await ctx.db.get(args.ideaId);
    if (!idea || idea.userId !== userId) {
      throw new Error("Idea not found");
    }

    const channel = await ensureWorkspaceChannel(
      ctx,
      userId,
      args.brandId,
      args.channelId
    );
    const now = Date.now();
    const fingerprint = contentFingerprint(args.title, args.content);
    const timezone = args.timezone ?? "America/Los_Angeles";

    const postId = await ctx.db.insert("v2Posts", {
      userId,
      brandId: args.brandId,
      channelId: args.channelId,
      platformId: channel.platformId,
      title: args.title,
      content: args.content,
      status: "draft",
      approvalState: "unapproved",
      scheduledDate: args.scheduledDate,
      scheduledTime: args.scheduledTime,
      timezone,
      sourceIdeaId: String(args.ideaId),
      variantReviewStatus: "pending",
      contentFingerprint: fingerprint,
      createdAt: now,
      updatedAt: now,
    });

    const intentId = await ctx.db.insert("v2PublishingIntents", {
      postId,
      userId,
      brandId: args.brandId,
      channelId: args.channelId,
      platformId: channel.platformId,
      scheduledDate: args.scheduledDate,
      scheduledTime: args.scheduledTime,
      timezone,
      approvalState: "unapproved",
      sourceIdeaId: String(args.ideaId),
      contentFingerprint: fingerprint,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("v2ProviderStates", {
      postId,
      intentId,
      providerId: providerForChannel(args.channelId),
      status: "not-submitted",
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("capturedIdeaV2PostLinks", {
      ideaId: args.ideaId,
      postId,
      userId,
      brandId: args.brandId,
      channelId: args.channelId,
      createdAt: now,
    });

    if (idea.status === "inbox") {
      await ctx.db.patch(args.ideaId, {
        status: "reviewing",
        updatedAt: now,
      });
    }

    await audit(ctx, {
      userId,
      brandId: args.brandId,
      postId,
      intentId,
      action: "variant.create",
      summary: `Generated ${args.channelId} variant from idea.`,
      metadata: { ideaId: String(args.ideaId) },
    });

    return { postId, intentId };
  },
});

export const acceptVariantPost = mutation({
  args: {
    postId: v.id("v2Posts"),
    scheduledDate: v.optional(v.string()),
    scheduledTime: v.optional(v.string()),
    timezone: v.optional(v.string()),
    expectedArticleSignature: v.optional(v.string()),
    expectedVisualSignature: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    if (post.variantReviewStatus !== "pending") {
      throw new Error("Only pending variants can be accepted.");
    }
    await assertPostTransition(ctx, post, "change-date");
    await assertReviewedApproval(ctx, post, args.expectedArticleSignature, args.expectedVisualSignature);
    const intent = await latestIntent(ctx, args.postId);
    refuseUnplaced(intent);
    if (!intent) throw new Error("Publishing intent not found");

    const now = Date.now();
    const scheduledDate = args.scheduledDate ?? post.scheduledDate ?? new Date().toISOString().slice(0, 10);
    const scheduledTime = args.scheduledTime ?? post.scheduledTime ?? "09:00";
    const timezone = args.timezone ?? post.timezone ?? "America/Los_Angeles";
    const nextStatus = "scheduled";

    await assertPostPublishable(ctx, { ...post, scheduledDate, scheduledTime, timezone });
    await ctx.db.patch(args.postId, {
      variantReviewStatus: "accepted",
      approvalState: "approved",
      contentFingerprint: fingerprintPostContent(post),
      approvedMediaVersion: post.mediaVersion,
      status: nextStatus,
      scheduledDate,
      scheduledTime,
      timezone,
      updatedAt: now,
    });
    await ctx.db.patch(intent._id, {
      approvalState: "approved",
      contentFingerprint: fingerprintPostContent(post),
      approvedMediaVersion: post.mediaVersion,
      scheduledDate,
      scheduledTime,
      timezone,
      updatedAt: now,
    });

    await audit(ctx, {
      userId,
      brandId: post.brandId,
      postId: args.postId,
      intentId: intent._id,
      action: "variant.accept",
      summary: "Accepted variant and scheduled on the calendar.",
    });

    return { accepted: true };
  },
});

export const rejectVariantPost = mutation({
  args: { postId: v.id("v2Posts") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    if (post.variantReviewStatus !== "pending") {
      throw new Error("Only pending variants can be rejected.");
    }
    const intent = await latestIntent(ctx, args.postId);
    refuseUnplaced(intent);
    const now = Date.now();

    await ctx.db.patch(args.postId, {
      variantReviewStatus: "rejected",
      status: "unavailable",
      updatedAt: now,
    });

    if (intent) {
      await audit(ctx, {
        userId,
        brandId: post.brandId,
        postId: args.postId,
        intentId: intent._id,
        action: "variant.reject",
        summary: "Rejected generated variant.",
      });
    }

    return { rejected: true };
  },
});

export const updateBlogMetadata = mutation({
  args: {
    postId: v.id("v2Posts"),
    metadata: blogMetadataValidator,
    ...editorialSaveArgs,
  },
  returns: saveResult,
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    if (args.metadata.heroImageStorageId && args.metadata.heroImageStorageId !== post.heroImageStorageId) await assertEditorialStorageAccess(ctx, userId, args.metadata.heroImageStorageId);
    if (post.channelId !== "corvo-blog") {
      await assertPostTransition(ctx, post);
      throw new Error("Blog metadata is only available for Corvo Blog posts.");
    }
    const intent = await latestIntent(ctx, args.postId);
    const metadata = {...args.metadata, ...(args.metadata.heroImageUrl && !args.metadata.heroImageStorageId ? {heroImageStorageId: undefined, preparedHero: undefined} : {})};
    if (args.metadata.heroImageStorageId !== undefined && args.metadata.heroImageStorageId !== post.heroImageStorageId) Object.assign(metadata, {preparedHero: undefined});
    const merged = { ...post, ...metadata };
    if (merged.blogSlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(merged.blogSlug)) throw new Error("Invalid blog slug");
    const fingerprint = blogEditorialFingerprint(merged);
    if (fingerprint === blogEditorialFingerprint(post)) return unchanged(post, intent);
    await assertCurrentSave(ctx, post, intent, args);
    if (args.metadata.blogSlug !== undefined && await hasVisualPublication(ctx, post._id)) await assertVisualAssetSlug(ctx, post, args.metadata.blogSlug);
    const now = Date.now();

    await ctx.db.patch(args.postId, {
      ...metadata,
      contentFingerprint: fingerprint,
      approvalState: "unapproved",
      status: "draft",
      updatedAt: now,
    });

    if (intent) {
      await ctx.db.patch(intent._id, {
        approvalState: "unapproved",
        contentFingerprint: fingerprint,
        updatedAt: now,
      });
    }

    await audit(ctx, {
      userId,
      brandId: post.brandId,
      postId: args.postId,
      intentId: intent?._id,
      action: "post.blog_metadata_change",
      summary: "Updated blog metadata and cleared approval for re-review.",
    });

    return saved(ctx, post);
  },
});

const visualPrStatusValidator = v.union(v.literal("open"), v.literal("merged"), v.literal("closed"), v.literal("draft"));
async function recordBlogPrStatusHandler(ctx: MutationCtx, args: { postId: Id<"v2Posts">; prStatus: Infer<typeof visualPrStatusValidator>; prNumber?: number; expectedPrUrl?: string }, trusted = false) {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    if (post.channelId !== "corvo-blog") {
      throw new Error("PR status is only available for Corvo Blog posts.");
    }
    if (!trusted && await hasVisualPublication(ctx, post._id)) throw new Error("Visual PR state requires server verification");
    if (trusted && (!post.prUrl || post.prUrl !== args.expectedPrUrl)) throw new Error("Recorded PR changed before server status recording");
    if (trusted) assertVisualPrTarget(post.prUrl!, args.prNumber);
    const now = Date.now();
    const patch: Partial<Doc<"v2Posts">> = {
      blogPrStatus: args.prStatus,
      blogPrUpdatedAt: now,
      updatedAt: now,
    };
    if (args.prNumber !== undefined) {
      patch.blogPrNumber = args.prNumber;
    }
    // Legacy display-only PR receipt. Merge cannot verify Production or availability.

    await ctx.db.patch(args.postId, patch);
    return { updated: true as const, prStatus: args.prStatus };
}
export const recordBlogPrStatus = mutation({
  args: { postId: v.id("v2Posts"), prStatus: visualPrStatusValidator, prNumber: v.optional(v.number()) },
  handler: (ctx, args) => recordBlogPrStatusHandler(ctx, args),
});
export const recordVisualPublicationPrStatus = internalMutation({
  args: { postId: v.id("v2Posts"), prStatus: visualPrStatusValidator, prNumber: v.optional(v.number()), expectedPrUrl: v.string() },
  returns: v.object({ updated: v.literal(true), prStatus: visualPrStatusValidator }),
  handler: (ctx, args) => recordBlogPrStatusHandler(ctx, args, true),
});
export const getVisualPublicationPr = query({
  args: { postId: v.string() },
  returns: v.object({ _id: v.id("v2Posts"), _creationTime: v.number(), ...schema.tables.v2Posts.validator.fields }),
  handler: async (ctx, args) => {
    const postId = ctx.db.normalizeId("v2Posts", args.postId);
    if (!postId) throw new Error("Post not found");
    const post = await getOwnedPost(ctx, await requireUserId(ctx), postId, true);
    if (post.channelId !== "corvo-blog" || !post.prUrl || !await hasVisualPublication(ctx, postId)) throw new Error("Recorded visual publication PR not found");
    assertVisualPrTarget(post.prUrl, post.blogPrNumber);
    return post;
  },
});

function isBufferLiveSubmissionEnvApproved() {
  return process.env.BUFFER_LIVE_SUBMISSION === "approved";
}

const assembleLinkedInSubmissionContent=linkedInPayload;

function isLiveBufferProviderPostId(providerPostId: string | undefined): boolean {
  if (!providerPostId?.trim()) return false;
  return !providerPostId.startsWith("mock-");
}

function mapProviderStateToPostStatus(
  providerStateStatus: Doc<"v2ProviderStates">["status"]
): Doc<"v2Posts">["status"] {
  if (["queued","publishing","cancel-requested","cancelled","removed","provider-draft"].includes(providerStateStatus)) return providerStateStatus as Doc<"v2Posts">["status"];
  if (providerStateStatus === "published") return "published";
  if (providerStateStatus === "needs-review") return "needs-review";
  if (providerStateStatus === "unavailable") return "unavailable";
  if (providerStateStatus === "failed") return "failed";
  if (providerStateStatus === "submitted") return "submitted";
  return "scheduled";
}

export const listProviderStatesByStatus = internalQuery({
  args: {
    status: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);
    const status = args.status as Doc<"v2ProviderStates">["status"];
    return await ctx.db
      .query("v2ProviderStates")
      .withIndex("by_status", (q) => q.eq("status", status))
      .take(limit);
  },
});

export const recordBufferStatusRefresh = internalMutation({
  args: {poll:v.optional(v.boolean()),bufferReceipt:v.optional(bufferReceiptValidator),providerStateId:v.id("v2ProviderStates"),postId:v.id("v2Posts"),providerStateStatus:deliveryStatusValidator,providerPostId:v.optional(v.string()),reason:v.optional(v.string()),sanitizedResponse:v.optional(v.any()),checkedAt:v.optional(v.number()),expectedAttemptId:v.optional(v.id("v2PublishAttempts")),ok:v.optional(v.boolean())},
  returns:v.any(),handler:async(ctx,args)=>applyRefresh(ctx,args),
});


export const bufferLiveSubmissionEnabled = query({
  args: {},
  handler: async (ctx) => {
    await requireUserId(ctx);
    return { enabled: isBufferLiveSubmissionEnvApproved() };
  },
});

export async function bufferSubmissionContext(
  ctx: QueryCtx | MutationCtx,
  args: { postId: Id<"v2Posts">; userId: string; retry?: boolean; comparison?: Comparison },
  sharedCapacity?: Awaited<ReturnType<typeof dispatchCapacity>>["capacity"],
  confirming = false,
  uploads?: { organizationId: string; media: SnapshotMedia },
) {
  const { post, reason } = await bufferAccess(ctx, args.userId, args.postId);
  if (!post || reason) return { eligible: false as const, reason: reason ?? "Post not found" };
  const archived = await archiveHold(ctx, post);
  if (archived) return { eligible: false as const, reason: archived };
  const published = await publicationHold(ctx, post, args.comparison);
  if (published) return { eligible: false as const, brandId: post.brandId, reason: publicationHoldMessage(published) };
  const rows = await mediaRows(ctx, post);
  const { route, row } = await readPublishRoute(ctx, post);
  if (rows.length || post.mediaVersion !== undefined || uploads) {
    if (!confirming || args.retry) return { eligible: false as const, reason: scheduleMedia };
    const { reason } = await inspectMedia(ctx, post, rows);
    if (reason || !uploads || !rows.length || uploads.organizationId !== row?.destination?.organizationId ||
        !matchesMedia(post, rows, uploads.media) ||
        uploads.media.some(item => !item.bufferAssetId || !fresh(item.bufferUploadedAt)))
      // Without uploads the review was no longer ready, for a reason the caller reports. The images did not change.
      return { eligible: false as const, reason: reason ?? (uploads ? mediaChanged : "Review the post and account again.") };
  }
  if (route.kind === "account") return { eligible: false as const, reason: routeRefusal(route) };
  const storedIntent = await latestIntent(ctx, args.postId);
  // Project both writes in memory. All ordinary eligibility checks, including
  // the duplicate key, then use the exact state approval would establish.
  const intent = confirming && storedIntent
    ? { ...storedIntent, approvalState: "approved" as const, contentFingerprint: fingerprintPostContent(post) }
    : storedIntent;
  if (intent?.placement === "unplaced")
    return { eligible: false as const, brandId: post.brandId, intentId: intent._id, reason: UNPLACED_MESSAGE };
  const channelReason = bufferChannelHold(post);
  if (channelReason) {
    return {
      eligible: false as const,
      brandId: post.brandId,
      reason: channelReason,
    };
  }
  if (route.kind === "unassigned") {
    return {
      eligible: false as const,
      brandId: post.brandId,
      reason: routeRefusal(route),
    };
  }

  if (!intent) {
    return {
      eligible: false as const,
      brandId: post.brandId,
      reason: "Publishing intent not found",
    };
  }

  const ineligibleReason = providerSubmissionIneligibilityReason(
    bufferSubmissionFacts(post, intent, route.routable),
  );

  if (ineligibleReason) {
    return {
      eligible: false as const,
      brandId: post.brandId,
      intentId: intent._id,
      reason: ineligibleReason,
    };
  }
  if (!confirming && (intent.approvedMediaVersion !== post.mediaVersion || post.approvedMediaVersion !== post.mediaVersion))
    return { eligible: false as const, reason: mediaChanged };

  const scheduleReason = savedScheduleHold(post, intent);
  if (scheduleReason)
    return {
      eligible: false as const,
      brandId: post.brandId,
      intentId: intent._id,
      reason: scheduleReason,
    };
  const articleReason = await companionSubmissionHold(ctx, post);
  if (articleReason)
    return {
      eligible: false as const,
      brandId: post.brandId,
      intentId: intent._id,
      reason: articleReason,
    };
  const review = confirming && route.destinationIdentity
    ? accountReview(post, route.destinationIdentity, args.userId) : undefined;
  const destinationReason = destinationSubmissionHold(review ? {...post, destinationReview: review} : post, row);
  if (destinationReason)
    return {
      eligible: false as const,
      brandId: post.brandId,
      intentId: intent._id,
      reason: destinationReason,
    };
  const reviewedDestination = row!.destination!;

  const earlier = await earlierSend(ctx, post._id, intent, args.retry, {reviewed:confirming});
  const priorReason = earlier.prior;
  if (priorReason)
    return {
      eligible: false as const,
      brandId: post.brandId,
      intentId: intent._id,
      reason: priorReason,
    };
  const content = assembleLinkedInSubmissionContent(post.content, post.platformSettings);
  const firstComment = post.linkedinFirstComment?.trim() || undefined;
  const language = corvoWritingIssue(post.brandId, content, firstComment);
  const textReason = bufferTextReason(content, firstComment) ?? (language?.blocks ? language.message : null);
  if (textReason)
    return {
      eligible: false as const,
      brandId: post.brandId,
      intentId: intent._id,
      reason: textReason,
    };
  const allocation = await dispatchCapacity(ctx, post, sharedCapacity);
  if (allocation.reason)
    return {
      eligible: false as const,
      brandId: post.brandId,
      intentId: intent._id,
      reason: allocation.reason,
    };
  if (earlier.duplicate)
    return {
      eligible: false as const,
      brandId: post.brandId,
      intentId: intent._id,
      reason: earlier.duplicate,
    };
  const { idempotencyKey, retryCount } = earlier;

  return {
    eligible: true as const,
    ...(review ? { review } : {}),
    route,
    brandId: post.brandId,
    intentId: intent._id,
    retryCount,
    idempotencyKey,
    submission: {
      postId: String(post._id),
      brandId: post.brandId,
      channelId: post.channelId,
      title: post.title,
      content,
      firstComment,
      scheduledDate: intent.scheduledDate,
      scheduledTime: intent.scheduledTime,
      timezone: intent.timezone,
      idempotencyKey,
      expectedDestination: reviewedDestination,
    },
  };
}
export const getBufferSubmissionContext = internalQuery({
  args: {
    postId: v.id("v2Posts"),
    userId: v.string(),
    retry: v.optional(v.boolean()),
  },
  handler: (ctx, args) => bufferSubmissionContext(ctx, args),
});

export const getBufferCancelContext = internalQuery({
  args: {
    postId: v.id("v2Posts"),
    userId: v.string(),
  },
  handler: async (ctx, args) => {
    const post = await ctx.db.get(args.postId);
    if (!post || post.userId !== args.userId) {
      return { eligible: false as const, reason: "Post not found" };
    }
    try {
      const access=await requireBrandAccess(ctx, args.userId, post.brandId);
      if(access.role==="viewer")return {eligible:false as const,reason:"Editor access required for Buffer dispatch."};
    } catch {
      return { eligible: false as const, reason: "Brand access denied" };
    }
    // Nothing of it is in Buffer any more, and another try would change its status.
    if (post.archivedAt !== undefined) return { eligible: false as const, reason: ARCHIVED_POST_MESSAGE };
    if (post.channelId !== "linkedin") {
      return {
        eligible: false as const,
        reason: "Buffer cancel is only available for LinkedIn posts.",
      };
    }

    const intent = await latestIntent(ctx, args.postId);
    if (!intent) {
      return { eligible: false as const, reason: "Publishing intent not found" };
    }

    const providerState = await ctx.db
      .query("v2ProviderStates")
      .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
      .first();

    if (
      !providerState ||
      providerState.simulated === true ||
      providerState.providerId !== "buffer" ||
      !isLiveBufferProviderPostId(providerState.providerPostId)
    ) {
      return {
        eligible: false as const,
        reason:
          "Buffer cancel requires an existing non-simulated Buffer submission with a provider post id.",
      };
    }

    if (providerState.status === "cancel-intent-recorded") {
      return {
        eligible: false as const,
        reason: "Buffer cancel was already recorded for this submission.",
      };
    }

    return {
      eligible: true as const,
      brandId: post.brandId,
      intentId: intent._id,
      providerPostId: providerState.providerPostId,
      contentFingerprint: intent.contentFingerprint,
      title: post.title,
      content: assembleLinkedInSubmissionContent(post.content, post.platformSettings),
      scheduledDate: intent.scheduledDate,
      scheduledTime: intent.scheduledTime,
      timezone: intent.timezone,
      channelId: post.channelId,
    };
  },
});

const bufferAttemptStatusValidator = v.union(
  v.literal("pending"),
  v.literal("success"),
  v.literal("retryable-failure"),
  v.literal("permanent-failure"),
  v.literal("ambiguous"),
  v.literal("unavailable")
);

const bufferProviderStateStatusValidator = deliveryStatusValidator;

export const claimBufferSubmission = internalMutation({
  args: {
    postId: v.id("v2Posts"),
    userId: v.string(),
    retry: v.optional(v.boolean()),
    reviewed: v.optional(v.string()),
    /** The owner confirmed this before there was a place. Nothing is approved here then. */
    confirmationId: v.optional(v.id("sendConfirmations")),
    uploads: v.optional(v.object({ organizationId: v.string(), media: snapshotMedia })),
    reviewRowId: v.optional(v.id("queueReleaseRows")),
    runId: v.optional(v.string()),
  },
  returns: v.union(
    v.object({
      eligible: v.literal(false),
      outcome: v.optional(v.union(v.literal("stale-review"), v.literal("refused"))),
      changed: v.optional(v.array(v.string())),
      reason: v.string(),
      brandId: v.optional(brandIdValidator),
      intentId: v.optional(v.id("v2PublishingIntents")),
    }),
    v.object({
      eligible: v.literal(true),
      brandId: brandIdValidator,
      intentId: v.id("v2PublishingIntents"),
      attemptId: v.id("v2PublishAttempts"),
      retryCount: v.number(),
      idempotencyKey: v.string(),
      contentFingerprint: v.string(),
      route: v.object({
        kind: v.literal("brand-route"),
        brandId: brandIdValidator,
        channelName: v.string(),
        routable: v.boolean(),
        destinationIdentity: v.optional(v.string()),
      }),
      submission: v.object({
        media: v.optional(snapshotMedia),
        postId: v.string(),
        brandId: brandIdValidator,
        channelId: channelIdValidator,
        title: v.string(),
        content: v.string(),
        firstComment: v.optional(v.string()),
        scheduledDate: v.optional(v.string()),
        scheduledTime: v.optional(v.string()),
        timezone: v.string(),
        idempotencyKey: v.string(),
        expectedDestination: destinationValidator,
      }),
    }),
  ),
  handler: async (ctx, args) => {
    const confirming = args.reviewed !== undefined;
    const refused = (reason: string) => ({eligible:false as const, outcome:"refused" as const, reason});
    if (args.reviewed !== undefined) {
      const {post: stored, reason: access} = await bufferAccess(ctx, args.userId, args.postId);
      if (!stored) return refused("Post not found");
      const archived = await archiveHold(ctx, stored);
      if (archived) return refused(archived);
      const changed = changedReviewFields(args.reviewed, await buildReviewed(ctx, stored));
      if (changed.length) {
        return { eligible: false as const, outcome: "stale-review" as const, changed, reason: reviewAgainWords(changed) };
      }
      if (access) return refused(access);
      if (args.retry || args.reviewRowId || args.runId) return refused("Review this post on its own.");
      const gate = bufferLiveRefusal();
      if (gate) return refused(gate);
      if (bufferWaitUntil(await readBufferControl(ctx))) return refused("Buffer asked us to wait.");
      if (args.confirmationId) {
        const hold = await confirmationHold(ctx, await ctx.db.get(args.confirmationId), stored, args.userId);
        if (hold) return refused(hold);
      }
    }
    if (args.confirmationId && !confirming) return refused("Review this post on its own.");
    const context = await bufferSubmissionContext(ctx, args, undefined, confirming, args.uploads);
    if (!context.eligible) return confirming ? refused(context.reason) : context;
    const post = (await ctx.db.get(args.postId))!;
    const intent = (await ctx.db.get(context.intentId))!;
    const idempotencyKey = context.idempotencyKey;
    const reviewedDestination = context.submission.expectedDestination;
    const allocation = await dispatchCapacity(ctx, post);
    const pin = await releasePin(ctx, post, allocation.capacity);
    let reviewRow: Doc<"queueReleaseRows"> | null = null;
    if (args.reviewRowId) {
      reviewRow = await ctx.db.get(args.reviewRowId);
      const review = reviewRow ? await ctx.db.get(reviewRow.reviewId) : null;
      const series = review?.seriesId
        ? await ctx.db.get(review.seriesId)
        : null;
      if (
        !reviewRow ||
        reviewRow.postId !== post._id ||
        review?.userId !== args.userId ||
        review.status !== "running" ||
        review.runId !== args.runId ||
        Date.now() - review.createdAt > 300000 ||
        reviewRow.status !== "ready" ||
        Boolean(reviewRow.retry) !== Boolean(args.retry) ||
        reviewRow.reviewVersion !== pin.reviewVersion ||
        (series && series.revision !== review?.seriesRevision)
      )
        return {
          eligible: false as const,
          brandId: post.brandId,
          intentId: intent._id,
          reason: "Queue review changed or expired; prepare a new review.",
        };
      const reservationReason = await reviewReservationsHold(
        ctx,
        review,
        allocation.capacity,
      );
      if (reservationReason)
        return {
          eligible: false as const,
          brandId: post.brandId,
          intentId: intent._id,
          reason: reservationReason,
        };
    }
    // Serialize concurrent claims by patching the intent document.
    const active = activeClaimHold(intent, idempotencyKey, args.retry);
    if (active && confirming) return refused(active);
    if (active)
      return {
        eligible: false as const,
        brandId: post.brandId,
        intentId: intent._id,
        reason: active,
      };

    const now = Date.now();
    const submissionSnapshot = {
      postId: String(post._id),
      brandId: post.brandId,
      channelId: post.channelId,
      title: post.title,
      content: context.submission.content,
      ...(args.uploads ? { media: args.uploads.media } : {}),
      firstComment: context.submission.firstComment,
      scheduledDate: intent.scheduledDate,
      scheduledTime: intent.scheduledTime,
      timezone: intent.timezone,
    };

    if (confirming) {
      if (!context.review || post.blogExportClaimKey) return refused("Review the post and account again.");
    }
    // What was confirmed earlier was approved and reviewed then, and did not change since.
    if (confirming && !args.confirmationId) {
      try {
        await assertPostPublishable(ctx, post);
      } catch (error) {
        if (error instanceof ConvexError) return refused("Check the post text before scheduling.");
        throw error;
      }
      await applyEditorialApproval(ctx, args.userId, post, "approved");
      await saveAccountReview(ctx, post, context.review!);
    }
    if (confirming && args.uploads) await saveAssets(ctx, post, args.uploads.media, args.uploads.organizationId);

    await ctx.db.patch(intent._id, {
      activeBufferClaimKey: idempotencyKey,
      updatedAt: now,
    });

    const attemptId = await ctx.db.insert("v2PublishAttempts", {
      postId: post._id,
      intentId: intent._id,
      userId: args.userId,
      providerId: "buffer",
      status: "pending",
      ...(confirming ? {reviewed: args.reviewed} : {}),
      idempotencyKey,
      retryCount: context.retryCount,
      submissionSnapshot,
      sanitizedResponse: { providerId: "buffer", phase: "claimed" },
      createdAt: now,
      updatedAt: now,
    });

    if (args.confirmationId) await ctx.db.patch(args.confirmationId, { attemptId, held: undefined, updatedAt: now });

    const claimId = await allocateDispatch(
      ctx,
      post,
      intent._id,
      attemptId,
      pin,
      allocation.capacity,
    );
    if (confirming) {
      const binding = await claimBinding((await ctx.db.get(attemptId))!, (await ctx.db.get(claimId))!);
      await ctx.db.patch(attemptId,{claimBinding:binding});
    }
    if (reviewRow) {
      await ctx.db.patch(claimId, { reviewRowId: reviewRow._id });
      await ctx.db.patch(reviewRow._id, {
        status: "executing",
        attemptId,
        updatedAt: now,
      });
    }

    return {
      eligible: true as const,
      brandId: post.brandId,
      intentId: intent._id,
      attemptId,
      retryCount: context.retryCount,
      idempotencyKey,
      contentFingerprint: confirming ? fingerprintPostContent(post) : intent.contentFingerprint,
      route: context.route,
      submission: {
        ...submissionSnapshot,
        idempotencyKey,
        expectedDestination: reviewedDestination,
      },
    };
  },
});

export const settleUnknownSend = mutation({
  args: { postId: v.id("v2Posts"), attemptId: v.id("v2PublishAttempts") },
  returns: v.null(),
  handler: async (ctx,{postId,attemptId}) => {
    const userId = await requireUserId(ctx);
    const {post,reason} = await bufferAccess(ctx,userId,postId);
    if (!post || reason) throw new Error("Editor access required.");
    const intent = await latestIntent(ctx,postId);
    const {recovery,claim} = await earlierSend(ctx,postId,intent);
    if (!intent || !claim || recovery?.attemptId !== attemptId || recovery.nextAction !== "settle")
      throw new Error("This send can no longer be checked this way. Check its current status.");
    const checkedAt = Date.now();
    // Close the local attempt so it no longer consumes a slot. Absence does
    // not prove non-dispatch and never grants permission to replay.
    await ctx.db.patch(attemptId, {
      status:"permanent-failure", outcome:"unknown", manualCheck:{userId,checkedAt}, updatedAt:checkedAt,
    });
    await ctx.db.patch(claim._id,{status:"released",updatedAt:checkedAt});
    await ctx.db.patch(intent._id,{activeBufferClaimKey:undefined,updatedAt:checkedAt});
    await ctx.db.patch(postId,{status:"needs-review",updatedAt:checkedAt});
    await audit(ctx,{
      userId,postId,brandId:post.brandId,intentId:intent._id,action:"provider.buffer_absence_checked",
      summary:"The editor checked drafts, scheduled and published posts on the original account. The send remains unverified.",
      metadata:{attemptId,checkedAt,allocationId:claim._id,identity:claim.identity},
    });
    return null;
  },
});

export const recordBufferSubmitResult = internalMutation({
  args: {
    postId: v.id("v2Posts"),
    userId: v.string(),
    intentId: v.id("v2PublishingIntents"),
    brandId: brandIdValidator,
    attemptId: v.id("v2PublishAttempts"),
    idempotencyKey: v.string(),
    retryCount: v.number(),
    submissionSnapshot: v.object({
      media: v.optional(snapshotMedia),
      postId: v.string(),
      brandId: brandIdValidator,
      channelId: channelIdValidator,
      title: v.string(),
      content: v.string(),
      firstComment: v.optional(v.string()),
      scheduledDate: v.optional(v.string()),
      scheduledTime: v.optional(v.string()),
      timezone: v.string(),
    }),
    bufferReceipt: v.optional(bufferReceiptValidator),
    dispatchProof: v.optional(dispatchProofValidator),
    ok: v.boolean(),
    status: bufferAttemptStatusValidator,
    providerStateStatus: bufferProviderStateStatusValidator,
    providerPostId: v.optional(v.string()),
    reason: v.optional(v.string()),
    sanitizedResponse: v.any(),
  },
  returns: v.object({
    recorded: v.literal(true),
    outcome: v.optional(reviewedOutcomeValidator),
    attemptId: v.id("v2PublishAttempts"),
    submitted: v.boolean(),
    stale: v.boolean(),
  }),
  handler: async (ctx, input) => {
    const post = await ctx.db.get(input.postId);
    if (!post || post.userId !== input.userId) {
      throw new Error("Post not found");
    }
    await requireBrandAccess(ctx, input.userId, post.brandId);

    const intent = await ctx.db.get(input.intentId);
    if (!intent) throw new Error("Publishing intent not found");

    const attempt = await ctx.db.get(input.attemptId);
    if (
      !attempt ||
      attempt.postId !== post._id ||
      attempt.intentId !== intent._id ||
      attempt.idempotencyKey !== input.idempotencyKey
    )
      throw new Error("Submission receipt identity mismatch");
    const late = attempt.status !== "pending";
    const unchanged = {
      recorded:true as const, attemptId:attempt._id,
      submitted:attempt.reviewed ? attempt.outcome==="scheduled" : attempt.status==="success",
      ...(attempt.reviewed ? {outcome:attempt.outcome} : {}), stale:false,
    };
    if (late && !attempt.reviewed) return unchanged;
    const now = Date.now();
    if (
      input.brandId !== post.brandId ||
      intent.postId !== post._id ||
      intent.userId !== input.userId
    )
      throw new Error("Receipt ownership or brand mismatch");
    for (const key of [
      "postId",
      "brandId",
      "channelId",
      "title",
      "content",
      "firstComment",
      "scheduledDate",
      "scheduledTime",
      "timezone",
    ] as const)
      if (attempt.submissionSnapshot[key] !== input.submissionSnapshot[key])
        throw new Error(
          "Submission snapshot does not match the immutable claim",
        );
    if (!sameSnapshot(attempt.submissionSnapshot.media, input.submissionSnapshot.media))
      throw new Error("Submission media does not match the immutable claim");
    const originalAllocation = attempt.reviewed ? await originalClaim(ctx,attempt,post) : await ctx.db
      .query("queueDispatchClaims")
      .withIndex("by_attempt", (q) => q.eq("attemptId", attempt._id))
      .first();
    if (attempt.reviewed && (!originalAllocation || input.retryCount!==attempt.retryCount || intent.brandId!==post.brandId))
      throw new Error("The original send could not be verified.");
    const result = attempt.reviewed ? reviewedResult(input, originalAllocation) : undefined;
    if (late && result) {
      // A replay cannot erase an accepted id, reverse a terminal refresh, or
      // turn an inconclusive response into proof that nothing was sent.
      if (attempt.status==="success" || (attempt.providerPostId && (attempt.providerPostId!==result.providerPostId || !result.ok)) ||
          (!result.providerPostId && (!result.dispatchProof || attempt.dispatchProof))) return unchanged;
    }
    const latest = !attempt.reviewed || (
      (!intent.activeBufferClaimKey || intent.activeBufferClaimKey===attempt.idempotencyKey) &&
      (await priorBufferAttempts(ctx,post._id)).rows[0]?._id===attempt._id
    );
    const args = result ? {...input, ...result} : input;
    const currentCapacity = (await dispatchCapacity(ctx, post)).capacity;
    const currentRelease = await releasePin(ctx, post, currentCapacity);
    const releaseStillValid =
      !originalAllocation?.reviewVersion ||
      currentRelease.version === originalAllocation.reviewVersion;
    const allocation = await reconcileAllocation(
      ctx,
      args.attemptId,
      result?.outcome === "held-as-draft" ? "uncertain"
      : result?.outcome === "scheduled" && result.providerStateStatus === "published" ? "released"
      : args.ok && args.providerPostId
        ? "confirmed"
        : args.status === "ambiguous" ||
            args.status === "pending" ||
            args.providerPostId
          ? "uncertain"
          : "released",
      args.providerPostId,
    );
    if (
      args.sanitizedResponse?.capacityHold === true &&
      allocation?.destination
    ) {
      const d = allocation.destination;
      await ctx.db.insert("queueObservations", {
        userId: post.userId,
        brandId: post.brandId,
        identity: allocation.identity,
        checkedAt: now,
        observation: {
          identity: allocation.identity,
          channelId: d.channelId,
          organizationId: d.organizationId,
          checkedAt: now,
          complete: false,
          providerPosts: [],
          error:
            "Buffer reported a full queue; refresh complete capacity evidence before a new review.",
        },
      });
    }
    if (latest && args.ok && args.providerPostId)
      await consumeReservation(
        ctx,
        post._id,
        args.providerPostId,
        allocation?.identity,
      );
    if (allocation?.reviewRowId)
      await ctx.db.patch(allocation.reviewRowId, {
        status:
          args.ok &&
          args.providerPostId &&
          !args.providerPostId.startsWith("mock-") &&
          ["queued", "publishing", "published"].includes(
            args.providerStateStatus,
          )
            ? "queued"
            : args.status === "ambiguous" || args.providerPostId
              ? "needs-review"
              : args.sanitizedResponse?.capacityHold ||
                  args.sanitizedResponse?.phase === "preflight"
                ? "held"
                : "failed",
        providerPostId: args.providerPostId,
        deliveryStatus: args.providerStateStatus,
        reason: args.reason,
        updatedAt: now,
      });
    if (args.sanitizedResponse?.firstCommentUnsupported === true) {
      const { row: destination } = await readPublishRoute(ctx, post);
      if (destination?.destination && attempt.submissionSnapshot.firstComment)
        await ctx.db.patch(destination._id, {
          destination: {
            ...destination.destination,
            firstComment: {
              value: "unsupported",
              source: "provider-observation",
              checkedAt: now,
              evidence:
                "Definitive Buffer response rejected first-comment entitlement for this account.",
            },
          },
        });
    }
    const intentStillValid =
      releaseStillValid &&
      post.title === args.submissionSnapshot.title &&
      post.approvedMediaVersion === post.mediaVersion &&
      intent.approvedMediaVersion === post.mediaVersion &&
      matchesMedia(post, await mediaRows(ctx, post), args.submissionSnapshot.media) &&
      post.approvalState === "approved" &&
      postScheduleVersion(post) ===
        postScheduleVersion(args.submissionSnapshot) &&
      postScheduleVersion(intent) ===
        postScheduleVersion(args.submissionSnapshot) &&
      intent.approvalState === "approved" &&
      intent.contentFingerprint ===
        contentFingerprint(
          post.title,
          post.content,
          post.linkedinFirstComment,
        ) &&
      assembleLinkedInSubmissionContent(post.content, post.platformSettings) ===
        args.submissionSnapshot.content &&
      (post.linkedinFirstComment?.trim() || "") ===
        (args.submissionSnapshot.firstComment ?? "");

    const effectiveOk = args.ok && intentStillValid;
    const effectiveStatus = !intentStillValid
      ? args.ok
        ? ("success" as const)
        : args.status === "pending"
          ? ("ambiguous" as const)
          : args.status
      : args.status === "pending"
        ? ("ambiguous" as const)
        : args.status;
    // The older submit path also records preflight holds. Only a definitive
    // refusal without any receipt is safe to edit and schedule again.
    const neverSent = !args.ok && !args.providerPostId && !args.bufferReceipt &&
      (args.status === "permanent-failure" || args.status === "retryable-failure") &&
      (args.sanitizedResponse?.phase === "preflight" || args.sanitizedResponse?.dispatched === false);
    const effectiveProviderStatus = !intentStillValid && !neverSent && !result?.dispatchProof
      ? ("needs-review" as const)
      : neverSent ? ("failed" as const) : args.providerStateStatus;
    if (!intentStillValid && allocation?.reviewRowId)
      await ctx.db.patch(allocation.reviewRowId, {
        status: "needs-review",
        reason:
          "Editorial version changed during submission; the known provider receipt is retained.",
      });
    const staleReason =
      "Approval or content changed while Buffer submission was in flight; provider receipt retained and post held for review.";

    const summary = !intentStillValid
      ? staleReason
      : effectiveOk
        ? `Buffer submission recorded${args.providerPostId ? ` (${args.providerPostId})` : ""}.`
        : (args.reason ?? "Buffer submission failed.");

    await ctx.db.patch(args.attemptId, {
      ...(result ? {
        outcome: result.outcome,
        dispatchProof: result.dispatchProof,
        stopGuidance: result.dispatchProof ? (args.reason === mediaChanged ? mediaChanged : stopGuidance(args.reason)) : undefined,
        bufferReceipt: result.bufferReceipt,
      } : {}),
      status: effectiveStatus,
      providerPostId: args.providerPostId,
      observedDeliveryStatus: args.providerStateStatus,
      sanitizedResponse: sanitizeProviderResponse(
        args.sanitizedResponse &&
          typeof args.sanitizedResponse === "object" &&
          !Array.isArray(args.sanitizedResponse)
          ? (args.sanitizedResponse as Record<string, unknown>)
          : { providerId: "buffer" },
      ),
      updatedAt: now,
    });

    if (!attempt.reviewed || intent.activeBufferClaimKey === args.idempotencyKey ||
        (latest && !intent.activeBufferClaimKey && effectiveStatus==="ambiguous"))
      await ctx.db.patch(args.intentId, {
        activeBufferClaimKey:
          effectiveStatus === "ambiguous" ? args.idempotencyKey : undefined,
        updatedAt: now,
      });

    // Only advance provider/post state when the claimed intent is still approved & unchanged.
    if (latest && (intentStillValid || args.providerPostId || (result && intent.activeBufferClaimKey === args.idempotencyKey))) {
      const providerState = await ctx.db
        .query("v2ProviderStates")
        .withIndex("by_intent", (q) => q.eq("intentId", args.intentId))
        .first();
      const providerPatch = {
        providerId: "buffer" as const,
        status: effectiveProviderStatus,
        simulated: false,
        providerPostId: args.providerPostId,
        lastAttemptId: args.attemptId,
        lastResponseSummary: summary,
        lastCheckedAt: now,
        lastReceipt: sanitizeProviderResponse(args.sanitizedResponse),
        dueAt: result ? result.bufferReceipt?.dueAt :
          typeof args.sanitizedResponse?.dueAt === "string"
            ? args.sanitizedResponse.dueAt
            : undefined,
        destination:
          allocation?.destination ??
          (await readPublishRoute(ctx, post)).row?.destination,

        updatedAt: now,
      };
      if (providerState) {
        await ctx.db.patch(providerState._id, providerPatch);
      } else {
        await ctx.db.insert("v2ProviderStates", {
          postId: args.postId,
          intentId: args.intentId,
          ...providerPatch,
          createdAt: now,
        });
      }

      await ctx.db.patch(args.postId, {
        status: mapProviderStateToPostStatus(effectiveProviderStatus),
        updatedAt: now,
      });
    }

    await audit(ctx, {
      userId: args.userId,
      brandId: args.brandId,
      postId: args.postId,
      intentId: args.intentId,
      action: effectiveOk
        ? "provider.buffer_submit"
        : !intentStillValid
          ? "provider.buffer_submit_stale"
          : "provider.buffer_submit_failed",
      summary,
      metadata: {
        attemptId: args.attemptId,
        providerPostId: args.providerPostId,
        ...(late ? {previousOutcome:attempt.outcome,previousProof:attempt.dispatchProof,
          previousReceipt:attempt.bufferReceipt,previousResponse:attempt.sanitizedResponse} : {}),
      },
    });

    return {
      recorded: true as const,
      attemptId: args.attemptId,
      ...(result ? {outcome:result.outcome} : {}),
      submitted: effectiveOk && (!result || result.outcome === "scheduled"),
      stale: !intentStillValid,
    };
  },
});

export const recordBufferCancelResult = internalMutation({
  args: {
    postId: v.id("v2Posts"),
    userId: v.string(),
    intentId: v.id("v2PublishingIntents"),
    brandId: brandIdValidator,
    intentType: providerIntentValidator,
    ok: v.boolean(),
    providerStateStatus: bufferProviderStateStatusValidator,
    providerPostId: v.optional(v.string()),
    reason: v.optional(v.string()),
    sanitizedResponse: v.any(),
  },
  handler: async (ctx, args) => {
    const post = await ctx.db.get(args.postId);
    if (!post || post.userId !== args.userId) {
      throw new Error("Post not found");
    }
    await requireBrandAccess(ctx, args.userId, post.brandId);

    const now = Date.now();
    const provisionalSummary = args.ok
      ? args.intentType === "unpublish"
        ? "Buffer unpublish/delete recorded."
        : "Buffer cancel/delete recorded."
      : args.reason ?? "Buffer cancel failed.";

    const providerState = await ctx.db
      .query("v2ProviderStates")
      .withIndex("by_intent", (q) => q.eq("intentId", args.intentId))
      .first();

    if(providerState?.providerPostId!==args.providerPostId)return {recorded:true as const,ok:false};
    const confirmed=args.ok && args.sanitizedResponse?.deletionConfirmed===true && args.providerPostId===providerState?.providerPostId;
    if(confirmed && providerState?.lastAttemptId)await reconcileAllocation(ctx,providerState.lastAttemptId,"released",args.providerPostId);
    const summary=confirmed?provisionalSummary:"Cancellation lacks definitive matching proof; delivery remains unverified.";
    const nextStatus = providerState?.status==="cancelled" ? "cancelled" as const : providerState?.status==="removed" ? "removed" as const : confirmed ? ((providerState?.publishedAt || providerState?.status === "published") ? "removed" as const : "cancelled" as const) : (providerState?.status === "published" ? "published" as const : "cancel-requested" as const);

    const providerPatch = {
      providerId: "buffer" as const,
      status: nextStatus,
      simulated: false,
      providerPostId: args.providerPostId ?? providerState?.providerPostId,
      lastResponseSummary: confirmed ? summary : "Cancellation remains unverified; inspect the receipt before retrying.",
      lastReceipt:sanitizeProviderResponse(args.sanitizedResponse),lastCheckedAt:now,
      cancelRequestedAt: nextStatus === "cancel-requested" ? now : undefined,
      updatedAt: now,
    };
    if (providerState) {
      await ctx.db.patch(providerState._id, providerPatch);
    } else if (args.ok) {
      await ctx.db.insert("v2ProviderStates", {
        postId: args.postId,
        intentId: args.intentId,
        ...providerPatch,
        createdAt: now,
      });
    }

    if(nextStatus!=="published")await ctx.db.patch(post._id,{status:nextStatus,updatedAt:now});
    await audit(ctx, {
      userId: args.userId,
      brandId: args.brandId,
      postId: args.postId,
      intentId: args.intentId,
      action:
        args.intentType === "unpublish"
          ? confirmed
            ? "provider.buffer_unpublish"
            : "provider.buffer_unpublish_failed"
          : confirmed
            ? "provider.buffer_cancel"
            : "provider.buffer_cancel_failed",
      summary,
      metadata: {
        providerPostId: args.providerPostId,
        sanitizedResponse: sanitizeProviderResponse(
          args.sanitizedResponse &&
            typeof args.sanitizedResponse === "object" &&
            !Array.isArray(args.sanitizedResponse)
            ? (args.sanitizedResponse as Record<string, unknown>)
            : { providerId: "buffer" }
        ),
      },
    });

    return { recorded: true as const, ok: confirmed };
  },
});

export const auditBufferSkip = internalMutation({
  args: {
    postId: v.id("v2Posts"),
    userId: v.string(),
    brandId: brandIdValidator,
    intentId: v.optional(v.id("v2PublishingIntents")),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    await audit(ctx, {
      userId: args.userId,
      brandId: args.brandId,
      postId: args.postId,
      intentId: args.intentId,
      action: "provider.skip",
      summary: args.reason,
    });
    return { recorded: true as const };
  },
});

export const getHeroPreparationContext = internalQuery({
  args: {postId: v.id("v2Posts"), userId: v.string()}, returns: v.any(),
  handler: async (ctx, args) => {
    const post = await getOwnedPost(ctx, args.userId, args.postId);
    await requireActivePost(ctx, post);
    if (post.channelId !== "corvo-blog" || !post.heroImageStorageId) throw new Error("Save an uploaded hero in the composer first.");
    return post;
  },
});
export const recordPreparedHero = internalMutation({
  args: {postId: v.id("v2Posts"), userId: v.string(), hero: preparedHeroValidator}, returns: v.null(),
  handler: async (ctx, args) => {
    const post = await getOwnedPost(ctx, args.userId, args.postId, true);
    if (post.blogExportClaimKey) throw new Error("Blog export is pending; reconcile it before editing this version.");
    if (post.heroImageStorageId !== args.hero.sourceStorageId) throw new Error("The source image changed during preparation; review the new image.");
    if (post.preparedHero?.sourceStorageId === args.hero.sourceStorageId && post.preparedHero.sha256 === args.hero.sha256 && post.preparedHero.crop === args.hero.crop) {
      await ctx.storage.delete(args.hero.storageId);
      return null;
    }
    await assertPostTransition(ctx, post);
    const intent = await latestIntent(ctx, post._id);
    const fingerprint = blogEditorialFingerprint({...post, preparedHero: args.hero});
    await ctx.db.patch(post._id, {preparedHero: args.hero, approvalState: "unapproved", status: "draft", contentFingerprint: fingerprint, updatedAt: Date.now()});
    if (intent) await ctx.db.patch(intent._id, {approvalState: "unapproved", contentFingerprint: fingerprint, updatedAt: Date.now()});
    await audit(ctx, {userId: args.userId, brandId: post.brandId, postId: post._id, action: "blog.hero_prepared", summary: "Prepared website hero; review the exported crop before approval.", metadata: args.hero});
    return null;
  },
});

export const claimBlogExport = mutation({
  args: { postId: v.id("v2Posts"), fingerprint: v.string(), schedule: v.string(), key: v.string(),
    expectedVisualSignature: v.optional(v.string()), expectedIntentId: v.optional(v.id("v2PublishingIntents")), expectedSchedule: v.optional(publicationScheduleValidator) },
  returns: v.string(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const post = await getOwnedPost(ctx, userId, args.postId, true);
    if (await hasVisualPublication(ctx, post._id)) {
      assertNewPublicationLifecycle(post);
      const intent = await latestIntent(ctx, post._id);
      const expected = args.expectedSchedule;
      const current = resolvePublicationSchedule(post, intent ?? {}, expected?.scheduledDate ?? "");
      if (!args.expectedVisualSignature || args.expectedVisualSignature !== await currentVisualApprovalSignature(ctx, post)) throw new Error("Reviewed visuals changed before export claim");
      if (!intent || intent._id !== args.expectedIntentId || intent.approvalState !== "approved" || intent.contentFingerprint !== blogEditorialFingerprint(post) || !expected ||
        current.scheduledDate !== expected.scheduledDate || current.scheduledTime !== expected.scheduledTime || current.timezone !== expected.timezone) throw new Error("Publication intent or schedule changed before export claim");
    }
    if (post.channelId !== "corvo-blog" || post.approvalState !== "approved" || post.contentFingerprint !== args.fingerprint || blogEditorialFingerprint(post) !== args.fingerprint || JSON.stringify([post.scheduledDate, post.scheduledTime, post.timezone]) !== args.schedule) throw new Error("Saved approved export or schedule changed; review again.");
    if (post.blogSyncPending || post.prUrl || (post.blogExportClaimKey && post.blogExportClaimKey !== args.key)) throw new Error("Existing article export requires reconciliation.");
    if (!post.blogExportClaimKey) {
      await ctx.db.patch(post._id, {blogExportClaimKey: args.key});
      await audit(ctx, {userId, brandId: post.brandId, postId: post._id, action: "blog.export_claim", summary: "Pinned the approved article and schedule for export."});
    }
    return args.key;
  },
});

export const isCurrentBlogSync = internalQuery({
  args: {postId: v.id("v2Posts"), userId: v.string(), syncKey: v.string()}, returns: v.boolean(),
  handler: async (ctx, args) => {
    const post = await getOwnedPost(ctx, args.userId, args.postId);
    return post.blogSyncPending === args.syncKey;
  },
});

/** Last server check after provider account discovery, immediately before createPost. */
export const revalidateBufferClaim = internalMutation({
  args: { attemptId: v.id("v2PublishAttempts"), userId: v.string(), channelName: v.optional(v.string()) },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (
      !attempt ||
      attempt.userId !== args.userId ||
      attempt.status !== "pending"
    )
      return "Submission claim is no longer pending.";
    const post = await ctx.db.get(attempt.postId);
    if (!post || post.userId !== args.userId) return "Post access changed.";
    const role = await requireBrandAccess(ctx, args.userId, post.brandId);
    if (role.role === "viewer") return "Editor access was revoked.";
    const archived = await archiveHold(ctx, post);
    if (archived) return archived;
    const published = await publicationHold(ctx, post);
    if (published) return publicationHoldMessage(published);
    // Resonate sends this one by itself, so what the owner confirmed has to stand up to now.
    const confirmation = await confirmationFor(ctx, post._id);
    const unconfirmed = confirmation?.attemptId === attempt._id
      ? await confirmationHold(ctx, confirmation, post, args.userId, attempt._id) : null;
    if (unconfirmed) return unconfirmed;
    const { route, row } = await readPublishRoute(ctx, post);
    if (route.kind !== "brand-route") return routeRefusal(route);
    const intent = await latestIntent(ctx, post._id);
    const rows = await mediaRows(ctx, post);
    const media = attempt.submissionSnapshot.media;
    if (intent?.approvedMediaVersion !== post.mediaVersion || post.approvedMediaVersion !== post.mediaVersion)
      return mediaChanged;
    if (rows.length || post.mediaVersion !== undefined || media) {
      if (!attempt.reviewed) return scheduleMedia;
      if (!media?.length || !row?.destination || !matchesMedia(post, rows, media) ||
          (await inspectMedia(ctx, post, rows)).reason ||
          JSON.parse(attempt.reviewed).media !== await mediaDigest(post, rows)) return mediaChanged;
      for (const [index, image] of rows.entries()) {
        const cached = await cachedAsset(post, image, row.destination.organizationId);
        if (!cached || cached.bufferAssetId !== media[index].bufferAssetId ||
            cached.bufferUploadedAt !== media[index].bufferUploadedAt) return mediaChanged;
      }
    }
    if (attempt.reviewed) {
      const earlier = await earlierSend(ctx,post._id,intent,false,{current:attempt._id});
      if (earlier.prior) return earlier.prior;
    }
    if (attempt.reviewed && (intent?.activeBufferClaimKey !== attempt.idempotencyKey ||
        bufferLiveRefusal() || bufferWaitUntil(await readBufferControl(ctx))))
      return "The send is no longer authorised. Review again.";
    if (intent?.placement === "unplaced") return UNPLACED_MESSAGE;
    if (
      !intent ||
      intent._id !== attempt.intentId ||
      post.approvalState !== "approved" ||
      intent.approvalState !== "approved" ||
      intent.contentFingerprint !==
        contentFingerprint(post.title, post.content, post.linkedinFirstComment)
    )
      return "Editorial approval or intent changed after the claim.";
    if (!route.routable || (args.channelName !== undefined && route.channelName !== args.channelName))
      return "Destination routing changed.";
    if (postScheduleVersion(post) !== postScheduleVersion(intent))
      return "Post and intent schedule changed.";
    const article = await companionSubmissionHold(ctx, post);
    if (article) return article;
    const destination = destinationSubmissionHold(post, row);
    if (destination) return destination;
    const claim = await ctx.db
      .query("queueDispatchClaims")
      .withIndex("by_attempt", (q) => q.eq("attemptId", attempt._id))
      .first();
    if (!claim || claim.status !== "active")
      return "Capacity claim requires reconciliation.";
    const capacity = (await dispatchCapacity(ctx, post)).capacity;
    if (capacity.projection.unknown) return capacity.projection.unknown;
    const pin = await releasePin(ctx, post, capacity);
    if (pin.version !== claim.reviewVersion)
      return "Payload, schedule, destination, article evidence, reservation or capacity changed after the claim.";
    if (claim.reviewRowId) {
      const row = await ctx.db.get(claim.reviewRowId);
      const review = row ? await ctx.db.get(row.reviewId) : null;
      if (
        !review ||
        review.status !== "running" ||
        Date.now() - review.createdAt > 300000
      )
        return "Queue review expired or stopped.";
      const reservationReason = await reviewReservationsHold(
        ctx,
        review,
        capacity,
      );
      if (reservationReason) return reservationReason;
      if (review.seriesId) {
        const series = await ctx.db.get(review.seriesId);
        if (!series || series.revision !== review.seriesRevision)
          return "Series membership changed.";
      }
    }
    return null;
  },
});
export const markDispatchUncertain = internalMutation({
  args: {
    attemptId: v.id("v2PublishAttempts"),
    userId: v.string(),
    providerPostId: v.optional(v.string()),
    receipt: v.optional(v.any()),
    bufferReceipt: v.optional(bufferReceiptValidator),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (!attempt || attempt.userId !== args.userId) return null;
    const late = attempt.status !== "pending";
    if (late && (!attempt.reviewed || !args.providerPostId || attempt.providerPostId ||
        attempt.status==="success")) return null;
    const post = attempt.reviewed ? await ctx.db.get(attempt.postId) : null;
    const original = post && await originalClaim(ctx,attempt,post);
    await ctx.db.patch(attempt._id, {
      status: "ambiguous",
      ...(attempt.reviewed ? {outcome:"unknown" as const, dispatchProof:undefined, bufferReceipt:args.bufferReceipt} : {}),
      providerPostId: args.providerPostId,
      sanitizedResponse: sanitizeProviderResponse(
        args.receipt ?? { outcome: "uncertain" },
      ),
      updatedAt: Date.now(),
    });
    // Preserve even a late id on its attempt when the allocation is unsafe to touch.
    if (attempt.reviewed && !original) return null;
    const claim = await reconcileAllocation(
      ctx,
      attempt._id,
      "uncertain",
      args.providerPostId,
    );
    if (post && attempt.reviewed) {
      const intent = await latestIntent(ctx,post._id);
      if(late) await audit(ctx,{
        userId:attempt.userId,postId:post._id,brandId:post.brandId,intentId:attempt.intentId,
        action:"provider.buffer_late_id",summary:"A late Buffer answer supplied an id. Check the original account.",
        metadata:{attemptId:attempt._id,providerPostId:args.providerPostId,previousOutcome:attempt.outcome,
          previousProof:attempt.dispatchProof,previousResponse:attempt.sanitizedResponse},
      });
      if(intent?._id!==attempt.intentId || (intent.activeBufferClaimKey && intent.activeBufferClaimKey!==attempt.idempotencyKey) ||
         (await priorBufferAttempts(ctx,post._id)).rows[0]?._id!==attempt._id) return null;
      if (!intent.activeBufferClaimKey) await ctx.db.patch(intent._id,{activeBufferClaimKey:attempt.idempotencyKey});
      await ctx.db.patch(post._id, {status:"needs-review", updatedAt:Date.now()});
    }
    if (args.providerPostId) {
      const state = await ctx.db
        .query("v2ProviderStates")
        .withIndex("by_intent", (q) => q.eq("intentId", attempt.intentId))
        .first();
      const patch = {
        providerId: "buffer" as const,
        status: "needs-review" as const,
        providerPostId: args.providerPostId,
        lastAttemptId: attempt._id,
        simulated: false,
        destination: claim?.destination,
        lastReceipt: sanitizeProviderResponse(args.receipt ?? {}),
        lastResponseSummary:
          "Known accepted identifier retained after receipt persistence interruption; read status to reconcile.",
        updatedAt: Date.now(),
      };
      if (state) await ctx.db.patch(state._id, patch);
      else
        await ctx.db.insert("v2ProviderStates", {
          postId: attempt.postId,
          intentId: attempt.intentId,
          ...patch,
          createdAt: Date.now(),
        });
    }
    if (claim?.reviewRowId)
      await ctx.db.patch(claim.reviewRowId, {
        status: "needs-review",
        providerPostId: args.providerPostId,
        reason:
          "Provider result could not be durably reconciled; inspect this attempt before any new review.",
        updatedAt: Date.now(),
      });
    return null;
  },
});

export const markLegacyGithubScheduleNeedsReview = internalMutation({
  args: {
    postId: v.id("v2Posts"),
    userId: v.string(),
    intentId: v.id("v2PublishingIntents"),
    prUrl: v.string(),
    branchName: v.string(),
    scheduledDate: v.string(),
    scheduledTime: v.optional(v.string()),
    timezone: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const post = await ctx.db.get(args.postId);
    const intent = await ctx.db.get(args.intentId);
    if (
      !post ||
      post.userId !== args.userId ||
      post.channelId !== "corvo-blog" ||
      post.blogSyncPending ||
      intent?.postId !== post._id ||
      post.prUrl !== args.prUrl ||
      post.branchName !== args.branchName ||
      post.scheduledDate !== args.scheduledDate ||
      post.scheduledTime !== args.scheduledTime ||
      (args.timezone && post.timezone !== args.timezone)
    )
      return null;
    const state = await ctx.db
      .query("v2ProviderStates")
      .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
      .first();
    if (state?.providerId === "github-pr")
      await ctx.db.patch(state._id, {
        status: "needs-review",
        lastResponseSummary:
          "Legacy schedule sync requires artifact review; GitHub was not changed.",
        updatedAt: Date.now(),
      });
    await ctx.db.patch(post._id, {
      status: "needs-review",
      updatedAt: Date.now(),
    });
    await audit(ctx, {
      userId: post.userId,
      brandId: post.brandId,
      postId: post._id,
      intentId: intent._id,
      action: "provider.github_pr_reschedule_needs_review",
      summary:
        "Legacy schedule callback lacks a bound artifact; review the PR schedule in the composer before retrying.",
    });
    return null;
  },
});
