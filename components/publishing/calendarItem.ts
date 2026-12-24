import type { Id } from "@/convex/_generated/dataModel";
import { CHANNEL_LABELS, STATUS_LABELS, type BrandId, type ChannelId, type PostStatus } from "@/lib/domain";

export type PersistedCalendarItem = {
  archivedSeriesId?: Id<"postSeries">;
  route: { kind: import("@/lib/publishRoute").PublishRoute["kind"]; destinationIdentity?: string };
  saveVersion: string;
  post: {
    _id: Id<"v2Posts">;
    updatedAt: number;
    /** Set while the owner has put this one post away. */
    archivedAt?: number;
    brandId: BrandId;
    channelId: ChannelId;
    platformId: string;
    title: string;
    content: string;
    linkedinFirstComment?: string;
    contentFingerprint?: string;
    platformSettings?: unknown;
    status: PostStatus;
    approvalState: string;
    scheduledDate?: string;
    scheduledTime?: string;
    timezone?: string;
    sourceIdeaId?: string;
    sourceResearchBriefId?: string;
    sourceCampaignId?: string;
    sourceExcerptIds?: string[];
    prUrl?: string;
    branchName?: string;
    blogExcerpt?: string;
    blogAuthor?: string;
    blogCategory?: string;
    blogTags?: string[];
    blogSlug?: string;
    blogPublicationIntent?: "draft" | "published";
    coverImageAlt?: string;
    heroImageUrl?: string;
    heroImageStorageId?: Id<"_storage">;
    preparedHero?: import("@/convex/_generated/dataModel").Doc<"v2Posts">["preparedHero"];
    blogArtifact?: import("@/convex/_generated/dataModel").Doc<"v2Posts">["blogArtifact"];
    blogPrNumber?: number;
    blogPrStatus?: "open" | "merged" | "closed" | "draft";
  };
  /** When the owner posted it by hand, if they did. */
  postedAt?: number | null;
  /** Another post already stands for that publication. */
  postedCopy?: boolean;
  articlePublication?: import("@/convex/_generated/dataModel").Doc<"articlePublications">|null;
  intent?: {
    _id?: Id<"v2PublishingIntents">;
    scheduledDate?: string;
    scheduledTime?: string;
    timezone?: string;
    approvalState?: string;
    contentFingerprint?: string;
  } | null;
  providerState?: {
    providerId?: string;
    status?: string;
    providerPostId?: string;
    prUrl?: string;
    lastResponseSummary?: string;
    simulated?: boolean;
  } | null;
  attemptCount: number;
  lastAttempt?: {
    status?: string;
  } | null;
  attempts?: Array<{
    _id?: Id<"v2PublishAttempts">;
    providerId?: string;
    status?: string;
    idempotencyKey?: string;
    retryCount?: number;
    sanitizedResponse?: unknown;
    createdAt?: number;
  }>;
  auditEvents?: Array<{
    _id?: Id<"v2AuditEvents">;
    action?: string;
    summary?: string;
    createdAt?: number;
  }>;
};

export function hasSubmissionRoute(item: PersistedCalendarItem) {
  return item.route?.kind !== "account" &&
    (item.post.channelId !== "linkedin" || item.route?.kind === "brand-route");
}

export function hasLiveBufferProviderPost(providerState: PersistedCalendarItem["providerState"]) {
  if (!providerState) return false;
  if (providerState.simulated === true) return false;
  if (providerState.providerId && providerState.providerId !== "buffer") return false;
  const providerPostId = providerState.providerPostId?.trim();
  if (!providerPostId || providerPostId.startsWith("mock-")) return false;
  return true;
}

export function channelLabel(channelId: string) {
  return CHANNEL_LABELS[channelId as ChannelId] ?? channelId;
}

export function statusLabel(status: string) {
  return STATUS_LABELS[status as PostStatus] ?? status;
}
