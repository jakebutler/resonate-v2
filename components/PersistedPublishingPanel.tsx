"use client";
import { pickNewPostBrand } from "@/lib/newPostDefaults";
import { isClientE2eAuthBypassRequested } from "@/lib/e2eAuthBypass";
import {deliverySummary} from "@/lib/deliverySummary";
import {ArticleDependencyPanel} from "./ArticleDependencyPanel";
import { BufferDestinationPanel } from "./BufferDestinationPanel";
import { DeliveryReceiptPanel } from "./DeliveryReceiptPanel";
import { BlogExportPreview } from "./BlogExportPreview";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import {
  CalendarDays,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Eye,
  ExternalLink,
  FileText,
  History,
  Save,
  RotateCcw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { SocialConnectionsPanel } from "@/components/SocialConnectionsPanel";
import { EditorialVisualPanel } from "@/components/EditorialVisualPanel";
import { EditorialFigurePanel } from "@/components/EditorialFigurePanel";
import { LinkedFigureEvidencePanel } from "@/components/LinkedFigureEvidencePanel";
import { approvalArticleSignature, publicationMetadataSignature } from "@/lib/publicationReview";
import { localFixtureTokenUrl } from "@/lib/localFixtureAuth";
import { FilterGroup, toggleFilterSet } from "@/components/shell/FilterGroup";
import { MainCard } from "@/components/shell/MainCard";
import { MarkdownPreview } from "@/components/shell/MarkdownPreview";
import { Notice } from "@/components/shell/Notice";
import { PageHeader } from "@/components/shell/PageHeader";
import { SidebarCard } from "@/components/shell/SidebarCard";
import { WorkspaceLayout } from "@/components/shell/WorkspaceLayout";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { normalizeScheduledDate, parseScheduledDate } from "@/lib/calendarDates";
import {
  BRANDS,
  CHANNEL_LABELS,
  STATUS_LABELS,
  brandHasBufferLinkedInMapping,
  type BrandId,
  type ChannelId,
  type PostStatus,
} from "@/lib/domain";

type CalendarView = "month" | "week";
type BlogApprovalReview = FunctionReturnType<typeof api.publishing.getApprovalReview>;
function visualPanelsEnabled() {
  return process.env.NEXT_PUBLIC_EDITORIAL_VISUALS_ENABLED === "1" || Boolean(localFixtureTokenUrl({
    runtime: process.env.NODE_ENV, bypass: isClientE2eAuthBypassRequested(),
    convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL, tokenUrl: process.env.NEXT_PUBLIC_VISUAL_FIXTURE_TOKEN_URL,
    vercel: Boolean(process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL),
  }));
}
type PersistedCalendarItem = {
  post: {
    _id: Id<"v2Posts">;
    updatedAt: number;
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

function hasLiveBufferProviderPost(providerState: PersistedCalendarItem["providerState"]) {
  if (!providerState) return false;
  if (providerState.simulated === true) return false;
  if (providerState.providerId && providerState.providerId !== "buffer") return false;
  const providerPostId = providerState.providerPostId?.trim();
  if (!providerPostId || providerPostId.startsWith("mock-")) return false;
  return true;
}

const brandOptions = BRANDS.map((brand) => ({
  id: brand.id,
  name: brand.name,
}));

const platformOptions: Array<{ id: ChannelId; label: string }> = [
  { id: "linkedin", label: "LinkedIn" },
  { id: "reddit", label: "Reddit" },
  { id: "corvo-blog", label: "Corvo Blog" },
  { id: "x", label: "X" },
  { id: "youtube", label: "YouTube" },
  { id: "instagram", label: "Instagram" },
  { id: "tiktok", label: "TikTok" },
];

const statusOptions: Array<{ id: PostStatus; label: string }> = [
  { id: "draft", label: "Draft" },
  { id: "approved", label: "Approved" },
  { id: "scheduled", label: "Scheduled" },
  { id: "submitted", label: "Submitted (legacy)" },
  {id:"queued",label:"Queued"}, {id:"publishing",label:"Publishing"}, {id:"cancel-requested",label:"Cancel requested"}, {id:"cancelled",label:"Cancelled"}, {id:"removed",label:"Removed"}, {id:"provider-draft",label:"Provider draft"},
  { id: "published", label: "Published" },
  { id: "needs-review", label: "Needs Review" },
  { id: "failed", label: "Failed" },
  { id: "unavailable", label: "Unavailable" },
  { id: "pr-created", label: "PR Created" },
];

const defaultBrands = brandOptions.map(option => option.id);
const defaultPlatforms = platformOptions.map(option => option.id);
const defaultStatuses = statusOptions.map(option => option.id)
  .filter(id => id !== "cancelled" && id !== "removed") as PostStatus[];

const BLOG_CATEGORIES = [
  "strategy",
  "product",
  "engineering",
  "culture",
  "research",
] as const;

const DEFAULT_BLOG_AUTHOR = "Jake Butler";
const DEFAULT_BLOG_CATEGORY = "strategy";

function slugifyTitle(title: string) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

type BlogPublishSnapshot = {
  articleChanged?: boolean;
  title?: string; content?: string; publicationIntent?: "draft" | "published"; coverImageAlt?: string;
  excerpt?: string;
  author?: string;
  category?: string;
  tags: string[];
  slug?: string;
  heroImageUrl?: string;
};

function parseTagsInput(value: string) {
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function blogPrBlockedReason(
  post: PersistedCalendarItem["post"],
  snapshot?: BlogPublishSnapshot | null,
  approvedVisualHero = false
): string | null {
  if (!post.title.trim() || !post.content.trim()) {
    return "Title and content are required before opening a PR.";
  }
  const excerpt = snapshot?.excerpt?.trim() || post.blogExcerpt?.trim();
  if (!excerpt) return "Add an excerpt before opening a PR.";
  const author = snapshot?.author?.trim() || post.blogAuthor?.trim();
  if (!author) return "Add an author before opening a PR.";
  const category = snapshot?.category?.trim() || post.blogCategory?.trim();
  if (!category) return "Add a category before opening a PR.";
  const tags = snapshot?.tags?.length ? snapshot.tags : post.blogTags;
  if (!(tags?.length ?? 0)) {
    return "Add at least one tag in the Tags field before opening a PR.";
  }
  const hero =
    snapshot?.heroImageUrl?.trim() ||
    post.heroImageUrl?.trim() ||
    post.heroImageStorageId;
  if (!hero && !approvedVisualHero) return "Add a hero image before opening a PR.";
  if (!post.blogPublicationIntent || (!approvedVisualHero && !post.coverImageAlt?.trim())) return "Save and review publication intent and manual cover alt text.";
  if (!approvedVisualHero && !post.preparedHero) return "Prepare and review the exported hero crop before approval.";
  return null;
}

function blogPrReady(
  post: PersistedCalendarItem["post"],
  snapshot?: BlogPublishSnapshot | null,
  approvedVisualHero = false
) {
  return blogPrBlockedReason(post, snapshot, approvedVisualHero) === null;
}

function approvalReviewMatchesPost(post: PersistedCalendarItem["post"], review: BlogApprovalReview | undefined) {
  return Boolean(review && review.articleSignature === approvalArticleSignature(post) && review.metadataSignature === publicationMetadataSignature(post));
}
function visualPublicationReviewReason(post: PersistedCalendarItem["post"], review: BlogApprovalReview | undefined, enabled: boolean): string | null {
  if (!enabled || (post.contentFingerprint === undefined && !review?.hasVisuals)) return null;
  if (!approvalReviewMatchesPost(post, review)) return "Wait for the target's current saved article and visual review.";
  if (review?.blockedReason) return review.blockedReason;
  return review?.hasVisuals && !review.publicationQualified ? "Live visual provider qualification is required before opening a publication PR." : null;
}

function prStatusLabel(status?: string) {
  if (!status) return "Unknown";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function fallbackDisplayTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Los_Angeles";
  } catch {
    return "America/Los_Angeles";
  }
}

function formatYMD(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function addMonths(date: Date, months: number) {
  const next = new Date(date);
  // Clamp the day so paging from the 31st never skips a shorter month.
  next.setMonth(next.getMonth() + months + 1, 0);
  next.setDate(Math.min(date.getDate(), next.getDate()));
  return next;
}

function startOfWeek(date: Date) {
  return addDays(date, -date.getDay());
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1, 12);
}

function endOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 12);
}

function itemScheduledDate(item: PersistedCalendarItem) {
  return normalizeScheduledDate(item.intent?.scheduledDate ?? item.post.scheduledDate);
}

function channelLabel(channelId: string) {
  return CHANNEL_LABELS[channelId as ChannelId] ?? channelId;
}

function statusLabel(status: string) {
  return STATUS_LABELS[status as PostStatus] ?? status;
}

function formatDateLabel(date: string) {
  return parseScheduledDate(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatRangeLabel(view: CalendarView, anchor: Date) {
  if (view === "month") {
    return anchor.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
  }

  const start = startOfWeek(anchor);
  const end = addDays(start, 6);
  return `${start.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })} - ${end.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
}

function datesForView(view: CalendarView, anchor: Date) {
  if (view === "week") {
    const start = startOfWeek(anchor);
    return Array.from({ length: 7 }, (_, index) => addDays(start, index));
  }

  const firstVisible = startOfWeek(startOfMonth(anchor));
  const lastMonthDay = endOfMonth(anchor);
  const lastVisible = addDays(lastMonthDay, 6 - lastMonthDay.getDay());
  const dates: Date[] = [];
  for (let cursor = firstVisible; cursor <= lastVisible; cursor = addDays(cursor, 1)) {
    dates.push(cursor);
  }
  return dates;
}

function formatDateTime(date?: string, time?: string, timezone?: string) {
  if (!date) return "Unscheduled";
  const dateLabel = time ? `${formatDateLabel(date)} at ${time}` : formatDateLabel(date);
  return `${dateLabel} ${timezone || fallbackDisplayTimezone()}`;
}

function formatTimestamp(timestamp?: number) {
  if (!timestamp) return "Unknown time";
  return new Date(timestamp).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function renderJson(value: unknown) {
  if (value === undefined || value === null) return "No response stored.";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function PersistedPublishingPanel({
  initialPostId,
  initialSeriesId,
  devMode = false,
}: {
  initialPostId?: string;
  initialSeriesId?: string;
  devMode?: boolean;
} = {}) {
  const [seriesFilter, setSeriesFilter] = useState(initialSeriesId ?? "");
  const [brandFilters, setBrandFilters] = useState(defaultBrands);
  const [platformFilters, setPlatformFilters] = useState(defaultPlatforms);
  const [statusFilters, setStatusFilters] = useState(defaultStatuses);
  const filtersChanged = Boolean(seriesFilter) || brandFilters.length !== defaultBrands.length ||
    platformFilters.length !== defaultPlatforms.length || statusFilters.length !== defaultStatuses.length ||
    defaultStatuses.some(id => !statusFilters.includes(id));

  function resetFilters() {
    setSeriesFilter("");
    setBrandFilters(defaultBrands);
    setPlatformFilters(defaultPlatforms);
    setStatusFilters(defaultStatuses);
  }
  const [calendarView, setCalendarView] = useState<CalendarView>("month");
  const [calendarAnchor, setCalendarAnchor] = useState(() => formatYMD(new Date()));
  const [manualSelectedPostId, setManualSelectedPostId] = useState<
    Id<"v2Posts"> | null | undefined
  >(undefined);
  const [message, setMessage] = useState<ReactNode>(null);
  const [openingPrPostIds, setOpeningPrPostIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const openingPrPostIdsRef = useRef<Set<string>>(new Set());
  const [bufferLiveBusyPostId, setBufferLiveBusyPostId] = useState<Id<"v2Posts"> | null>(
    null
  );

  // Convex queries must wait for the Clerk token to reach the Convex client.
  // Firing them before that makes requireUserId throw "Unauthorized" server-side,
  // which surfaces as a client error on the calendar right after sign-in.
  const { isAuthenticated: isConvexAuthenticated, isLoading: isConvexAuthLoading } =
    useConvexAuth();

  const brands = useQuery(
    api.publishing.listBrands,
    isConvexAuthenticated ? {} : "skip"
  );
  const seriesList = useQuery(api.series.list, isConvexAuthenticated ? {} : "skip") as import("@/convex/_generated/dataModel").Doc<"postSeries">[] | undefined;
  const activeSeries = seriesList?.find(s => s._id === seriesFilter);
  const seriesResolved = !seriesFilter || Boolean(activeSeries);
  const unavailableSeries = Boolean(seriesFilter && seriesList !== undefined && !activeSeries);
  const effectiveBrandFilters = activeSeries ? [activeSeries.brandId] : brandFilters;
  // Empty arrays mean unrestricted on the server. No boxes checked means no matches here.
  const noMatches = !effectiveBrandFilters.length || !platformFilters.length || !statusFilters.length;
  const items = useQuery(
    api.publishing.listCalendarItems,
    isConvexAuthenticated && seriesResolved && !noMatches
      ? {
          ...(activeSeries ? {seriesId: activeSeries._id} : {}),
          brandIds: effectiveBrandFilters,
          platformIds: platformFilters,
          statuses: statusFilters,
        }
      : "skip"
  ) as PersistedCalendarItem[] | undefined;
  const bufferLiveGate = useQuery(
    api.publishing.bufferLiveSubmissionEnabled,
    isConvexAuthenticated ? {} : "skip"
  );
  const seedWorkspace = useMutation(api.publishing.seedMvpWorkspace);
  const createPostWithIntent = useMutation(api.publishing.createPostWithIntent);
  const setApproval = useMutation(api.publishing.setApproval);
  const reschedule = useMutation(api.publishing.reschedule);
  const updateContent = useMutation(api.publishing.updateContent);
  const submitMockProvider = useMutation(api.publishing.submitMockProvider);
  const recordProviderIntent = useMutation(api.publishing.recordProviderIntent);
  const submitBufferLive = useAction(api.bufferLive.submit);
  const cancelBufferLive = useAction(api.bufferLive.cancelOrUnpublish);
  const recordGithubPr = useMutation(api.publishing.recordGithubPr);
  const updateBlogMetadata = useMutation(api.publishing.updateBlogMetadata);
  const checkArticlePublication = useAction(api.articlePublication.refresh);
  const deletePost = useMutation(api.publishing.deletePost);
  const bufferLiveGateResolved = bufferLiveGate !== undefined;
  const bufferLiveEnabled = bufferLiveGate?.enabled === true;

  const visibleItems = useMemo(() => noMatches ? [] : items ?? [], [items, noMatches]);
  const loading = brands === undefined || !seriesResolved || (!noMatches && items === undefined);
  const defaults = useQuery(api.publishing.getNewPostDefaults, isConvexAuthenticated ? {} : "skip");
  const newPostBrand = defaults && pickNewPostBrand({ ...defaults, selectedBrandIds: effectiveBrandFilters });
  const [creating, setCreating] = useState<string | null>(null);
  const createInFlight = useRef(false);
  const [focusPostId, setFocusPostId] = useState<Id<"v2Posts"> | null>(null);
  const createDisabled = loading || !newPostBrand || creating !== null;

  useEffect(() => {
    if (brands === undefined || brands.length > 0) return;
    void seedWorkspace({}).catch((error: unknown) => {
      const message =
        error instanceof Error ? error.message : "Workspace setup requires sign-in.";
      setMessage(message);
    });
  }, [brands, seedWorkspace]);
  const anchorDate = useMemo(() => parseScheduledDate(calendarAnchor), [calendarAnchor]);
  const displayTimezone = fallbackDisplayTimezone();
  const visibleDates = useMemo(
    () => datesForView(calendarView, anchorDate),
    [calendarView, anchorDate]
  );
  const visibleDateKeys = useMemo(
    () => new Set(visibleDates.map((date) => formatYMD(date))),
    [visibleDates]
  );
  const itemsByDate = useMemo(() => {
    return visibleItems.reduce<Record<string, PersistedCalendarItem[]>>((acc, item) => {
      const date = itemScheduledDate(item);
      if (!date) return acc;
      acc[date] = [...(acc[date] ?? []), item];
      return acc;
    }, {});
  }, [visibleItems]);
  const unscheduledItems = visibleItems.filter((item) => !itemScheduledDate(item));
  const rangeItems = useMemo(
    () =>
      visibleItems
        .filter((item) => {
          const date = itemScheduledDate(item);
          return date ? visibleDateKeys.has(date) : false;
        })
        .sort((a, b) => {
          const aDate = itemScheduledDate(a) ?? "";
          const bDate = itemScheduledDate(b) ?? "";
          return `${aDate} ${a.intent?.scheduledTime ?? ""}`.localeCompare(
            `${bDate} ${b.intent?.scheduledTime ?? ""}`
          );
        }),
    [visibleDateKeys, visibleItems]
  );
  const [deliveryClock, setDeliveryClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setDeliveryClock(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const providerSummary = useMemo(() => deliverySummary(visibleItems, deliveryClock), [visibleItems, deliveryClock]);
  const today = formatYMD(new Date(deliveryClock));
  const selectedPostId = manualSelectedPostId === undefined ? initialPostId : manualSelectedPostId;
  const listedItem = visibleItems.find(item => item.post._id === selectedPostId);
  const lookup = isConvexAuthenticated && selectedPostId && !listedItem && (!loading || unavailableSeries);
  const fallbackItem = useQuery(
    api.publishing.getCalendarItem,
    lookup ? { postId: selectedPostId } : "skip"
  ) as PersistedCalendarItem | null | undefined;
  // Keep the same editor mounted while a filter change swaps subscriptions.
  const [lastItem, setLastItem] = useState<PersistedCalendarItem | null>(null);
  const currentItem = listedItem ?? (isConvexAuthenticated && selectedPostId ? fallbackItem : null);
  useEffect(() => {
    if (lookup && fallbackItem === null) setManualSelectedPostId(null);
    if (currentItem !== undefined) {
      setLastItem(previous => previous?.post._id === currentItem?.post._id &&
        previous?.post.updatedAt === currentItem?.post.updatedAt ? previous : currentItem);
    }
  }, [currentItem, lookup, fallbackItem]);
  const selectedItem = currentItem === undefined && lastItem?.post._id === selectedPostId
    ? lastItem : currentItem;
  const visualUiEnabled = visualPanelsEnabled();
  const approvalReview = useQuery(api.publishing.getApprovalReview, visualUiEnabled && isConvexAuthenticated && selectedItem?.post.channelId === "corvo-blog" ? { postId: selectedItem.post._id } : "skip");
  const approvalReviewMatches = Boolean(selectedItem && approvalReview && approvalReview.articleSignature === approvalArticleSignature(selectedItem.post) && approvalReview.metadataSignature === publicationMetadataSignature(selectedItem.post));
  const selectedVisualHero = Boolean(approvalReviewMatches && approvalReview?.hasVisuals && !approvalReview.blockedReason);

  async function handleSeed() {
    await seedWorkspace({});
    setMessage("Repaired workspace brands and channels.");
  }

  async function handleCreateBlankPost(channelId: "linkedin" | "reddit" | "corvo-blog", scheduledDate?: string) {
    const brandId = channelId === "linkedin" ? newPostBrand : channelId === "reddit" ? "freshproof" : "corvo";
    if (createInFlight.current || createDisabled || !brandId || !defaults?.editableBrandIds.includes(brandId)) return;
    createInFlight.current = true;
    setCreating(scheduledDate ?? channelId);
    setMessage(null);
    try {
      const { postId } = await createPostWithIntent({
        brandId,
        channelId,
        title: channelId === "corvo-blog" ? "Untitled blog post" : `Untitled ${CHANNEL_LABELS[channelId]} post`,
        content: "",
        ...(scheduledDate ? { scheduledDate } : {}),
      });
      setFocusPostId(postId);
      setManualSelectedPostId(postId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the draft. Try again.");
    } finally {
      createInFlight.current = false;
      setCreating(null);
    }
  }

  async function handleDelete(postId: Id<"v2Posts">, title: string) {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    try {
      await deletePost({ postId });
      if (selectedPostId === postId) {
        setManualSelectedPostId(null);
      }
      setMessage(`Deleted "${title}".`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Failed to delete draft.";
      setMessage(`Could not delete draft: ${detail}`);
    }
  }

  async function handleApprove(postId: Id<"v2Posts">) {
    const item = selectedItem?.post._id === postId ? selectedItem : visibleItems.find(item => item.post._id === postId);
    if (visualUiEnabled && item?.post.channelId === "corvo-blog") {
      if (selectedItem?.post._id !== postId) { setManualSelectedPostId(postId); setMessage("Review the saved article and visuals in the composer before approving."); return; }
      if (!approvalReviewMatches || !approvalReview || approvalReview.blockedReason) { setMessage(approvalReview?.blockedReason ?? "Wait for the current saved article and visual review before approving."); return; }
      try { await setApproval({ postId, approvalState: "approved", expectedArticleSignature: approvalReview.articleSignature, expectedVisualSignature: approvalReview.visualSignature ?? undefined }); }
      catch (error) { setMessage(error instanceof Error ? error.message : "Approval changed; reload and review."); return; }
    } else await setApproval({ postId, approvalState: "approved" });
    setMessage("Approved item. Date-only reschedules now preserve approval.");
  }

  async function handleSaveComposer(
    item: PersistedCalendarItem,
    values: {
      title: string;
      content: string;
      linkedinFirstComment?: string;
      expectedArticleSignature?: string;
      scheduledDate: string;
      scheduledTime: string;
      timezone: string;
      blogMetadata?: {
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
      };
    }
  ) {
    const titleChanged = values.title.trim() !== item.post.title;
    const contentChanged = values.content !== item.post.content;
    const firstCommentChanged =
      item.post.channelId === "linkedin" &&
      values.linkedinFirstComment !== undefined &&
      values.linkedinFirstComment.trim() !== (item.post.linkedinFirstComment ?? "").trim();
    const scheduleChanged =
      values.scheduledDate !== (item.intent?.scheduledDate ?? item.post.scheduledDate ?? "") ||
      values.scheduledTime !== (item.intent?.scheduledTime ?? item.post.scheduledTime ?? "") ||
      values.timezone !== (item.intent?.timezone ?? item.post.timezone ?? "America/Los_Angeles");
    const blogMetadata = values.blogMetadata;
    const blogMetadataChanged =
      item.post.channelId === "corvo-blog" &&
      blogMetadata !== undefined &&
      (blogMetadata.blogExcerpt !== (item.post.blogExcerpt ?? "") ||
        blogMetadata.blogAuthor !== (item.post.blogAuthor ?? "") ||
        blogMetadata.blogCategory !== (item.post.blogCategory ?? "") ||
        JSON.stringify(blogMetadata.blogTags ?? []) !==
          JSON.stringify(item.post.blogTags ?? []) ||
        blogMetadata.blogSlug !== (item.post.blogSlug ?? "") ||
        blogMetadata.heroImageUrl !== (item.post.heroImageUrl ?? "") ||
        blogMetadata.heroImageStorageId !== item.post.heroImageStorageId ||
        blogMetadata.blogPublicationIntent !== item.post.blogPublicationIntent ||
        blogMetadata.coverImageAlt !== item.post.coverImageAlt);

    if (titleChanged || contentChanged || firstCommentChanged) {
      await updateContent({
        postId: item.post._id,
        title: values.title.trim(),
        content: values.content,
        ...(values.expectedArticleSignature !== undefined ? { expectedArticleSignature: values.expectedArticleSignature } : {}),
        ...(item.post.channelId === "linkedin" && values.linkedinFirstComment !== undefined
          ? { linkedinFirstComment: values.linkedinFirstComment.trim() }
          : {}),
      });
    }
    if (blogMetadataChanged && blogMetadata) {
      await updateBlogMetadata({
        postId: item.post._id,
        metadata: blogMetadata,
      });
    }
    if (scheduleChanged) {
      await reschedule({
        postId: item.post._id,
        scheduledDate: values.scheduledDate,
        scheduledTime: values.scheduledTime,
        timezone: values.timezone,
      });
    }

    if (titleChanged || contentChanged || firstCommentChanged || blogMetadataChanged) {
      setMessage(
        blogMetadataChanged && !titleChanged && !contentChanged
          ? "Saved metadata changes and cleared approval for re-review."
          : "Saved composer changes and cleared approval for re-review."
      );
    } else if (scheduleChanged) {
      setMessage("Saved date/time changes without changing approval.");
    } else {
      setMessage("No composer changes to save.");
    }
  }

  async function handleSubmit(item: PersistedCalendarItem) {
    const postId = item.post._id;
    if (bufferLiveBusyPostId) return;
    if (item.post.channelId === "linkedin" && bufferLiveEnabled) {
      setBufferLiveBusyPostId(postId);
      try {
        const result = await submitBufferLive({ postId });
        if (result.liveGateOff) {
          const simulated = await submitMockProvider({ postId, mode: "success" });
          setMessage(
            simulated.submitted
              ? "Buffer live gate is off — simulated submission recorded. No post was sent to LinkedIn."
              : (simulated.reason ?? "Simulated submission was skipped.")
          );
          return;
        }
        setMessage(
          result.submitted
            ? "Queued in Buffer for LinkedIn; publication is still pending."
            : (result.reason ?? "Buffer submission was skipped.")
        );
      } catch (error) {
        setMessage(
          error instanceof Error
            ? `Buffer submission failed: ${error.message}`
            : "Buffer submission failed."
        );
      } finally {
        setBufferLiveBusyPostId(null);
      }
      return;
    }

    try {
      const result = await submitMockProvider({ postId, mode: "success" });
      setMessage(
        result.submitted
          ? "Simulated submission recorded. No post was sent to the platform."
          : (result.reason ?? "Simulated submission was skipped.")
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Submission failed: ${error.message}`
          : "Submission failed."
      );
    }
  }

  async function handleRetry(item: PersistedCalendarItem) {
    const postId = item.post._id;
    if (bufferLiveBusyPostId) return;
    if (item.post.channelId === "linkedin" && bufferLiveEnabled) {
      setBufferLiveBusyPostId(postId);
      try {
        const result = await submitBufferLive({ postId, retry: true });
        if (result.liveGateOff) {
          const simulated = await submitMockProvider({
            postId,
            mode: "success",
            retry: true,
          });
          setMessage(
            simulated.submitted
              ? "Buffer live gate is off — simulated retry recorded."
              : (simulated.reason ?? "Simulated submission retry was skipped.")
          );
          return;
        }
        setMessage(
          result.submitted
            ? "Buffer submission retry recorded."
            : (result.reason ?? "Buffer submission retry was skipped.")
        );
      } catch (error) {
        setMessage(
          error instanceof Error
            ? `Buffer retry failed: ${error.message}`
            : "Buffer retry failed."
        );
      } finally {
        setBufferLiveBusyPostId(null);
      }
      return;
    }

    try {
      const result = await submitMockProvider({ postId, mode: "success", retry: true });
      setMessage(
        result.submitted
          ? "Simulated submission retry recorded."
          : (result.reason ?? "Simulated submission retry was skipped.")
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Retry failed: ${error.message}`
          : "Retry failed."
      );
    }
  }

  async function handleProviderIntent(
    item: PersistedCalendarItem,
    intentType: "cancel" | "unpublish"
  ) {
    const postId = item.post._id;
    if (bufferLiveBusyPostId) return;
    if (item.post.channelId === "linkedin" && bufferLiveEnabled) {
      setBufferLiveBusyPostId(postId);
      try {
        const result = await cancelBufferLive({ postId, intentType });
        if (result.liveGateOff) {
          const recorded = await recordProviderIntent({ postId, intentType });
          setMessage(
            recorded.recorded
              ? intentType === "unpublish"
                ? "Buffer live gate is off — recorded an unpublish intent for operator follow-up."
                : "Buffer live gate is off — recorded a cancel intent for operator follow-up."
              : "Provider intent was not recorded."
          );
          return;
        }
        setMessage(
          result.ok
            ? intentType === "unpublish"
              ? "Buffer unpublish/delete completed."
              : "Buffer cancel/delete completed."
            : (result.reason ?? "Buffer cancel did not complete.")
        );
      } catch (error) {
        setMessage(
          error instanceof Error
            ? `Provider action failed: ${error.message}`
            : "Provider action failed."
        );
      } finally {
        setBufferLiveBusyPostId(null);
      }
      return;
    }

    try {
      const result = await recordProviderIntent({ postId, intentType });
      setMessage(
        result.recorded
          ? intentType === "unpublish"
            ? "Recorded an unpublish intent for operator follow-up."
            : "Recorded a cancel intent for operator follow-up."
          : "Provider intent was not recorded."
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Recording the provider intent failed: ${error.message}`
          : "Recording the provider intent failed."
      );
    }
  }
  async function handleCreatePr(
    item: PersistedCalendarItem,
    snapshot?: BlogPublishSnapshot | null,
    targetReview?: BlogApprovalReview
  ) {
    if (item.post.channelId !== "corvo-blog") {
      setMessage("Open PR is only available for Corvo Blog posts.");
      return;
    }
    if (item.post.approvalState !== "approved") {
      setMessage("Approve the post before opening a pull request.");
      return;
    }
    const review = targetReview ?? (item.post._id === selectedItem?.post._id ? approvalReview : undefined);
    const reviewReason = visualPublicationReviewReason(item.post, review, visualUiEnabled);
    if (reviewReason) { setMessage(reviewReason); return; }
    const targetVisualHero = Boolean(approvalReviewMatchesPost(item.post, review) && review?.hasVisuals && !review.blockedReason);
    if (!blogPrReady(item.post, snapshot, targetVisualHero)) {
      setMessage(
        "Fill in excerpt, author, category, at least one tag, content, and a hero image before opening a PR."
      );
      return;
    }
    const existingPrUrl = item.post.prUrl ?? item.providerState?.prUrl;
    if (existingPrUrl) {
      setMessage(`Pull request already exists: ${existingPrUrl}`);
      return;
    }

    if (openingPrPostIdsRef.current.has(item.post._id)) {
      return;
    }

    const snapshotDiffers =
      Boolean(snapshot) &&
      ((snapshot?.title !== item.post.title) || (snapshot?.content !== item.post.content) ||
        snapshot?.publicationIntent !== item.post.blogPublicationIntent || snapshot?.coverImageAlt !== item.post.coverImageAlt ||
        (snapshot?.excerpt?.trim() || "") !== (item.post.blogExcerpt?.trim() || "") ||
        (snapshot?.author?.trim() || "") !== (item.post.blogAuthor?.trim() || "") ||
        (snapshot?.category?.trim() || "") !== (item.post.blogCategory?.trim() || "") ||
        JSON.stringify(snapshot?.tags ?? []) !== JSON.stringify(item.post.blogTags ?? []) ||
        (snapshot?.slug?.trim() || "") !== (item.post.blogSlug?.trim() || "") ||
        (snapshot?.heroImageUrl?.trim() || "") !== (item.post.heroImageUrl?.trim() || ""));
    if (snapshotDiffers) {
      setMessage(
        "Save blog metadata and re-approve the post before opening a PR. Unsaved composer changes are not sent to publish."
      );
      return;
    }

    openingPrPostIdsRef.current.add(item.post._id);
    setOpeningPrPostIds(new Set(openingPrPostIdsRef.current));
    setMessage("Opening Corvo Blog pull request...");
    try {
      const response = await fetch("/api/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: item.post._id,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        const error = typeof data.error === "string" ? data.error : "GitHub PR creation failed.";
        const receipt = data.reviewReceipt;
        if (receipt && ["BLOG_PR_RECORDING_REQUIRES_REVIEW", "VISUAL_PR_RECORDING_REQUIRES_REVIEW"].includes(receipt.code) &&
          typeof receipt.prUrl === "string" && /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[1-9]\d*$/u.test(receipt.prUrl) &&
          typeof receipt.branchName === "string" && receipt.branchName.length > 0 && receipt.branchName.length <= 255) {
          setMessage(<>{error} <a href={receipt.prUrl} target="_blank" rel="noopener noreferrer" className="underline">Inspect created pull request</a>. Branch: <code>{receipt.branchName}</code>. Inspect this receipt before retrying.</>);
        } else setMessage(error);
        return;
      }

      const sanitized =
        data.sanitizedResponse &&
        typeof data.sanitizedResponse === "object" &&
        !Array.isArray(data.sanitizedResponse)
          ? (data.sanitizedResponse as Record<string, unknown>)
          : {};
      const prNumber =
        typeof sanitized.number === "number"
          ? sanitized.number
          : typeof data.number === "number"
            ? data.number
            : undefined;
      const prStatusRaw = typeof sanitized.state === "string" ? sanitized.state : "open";
      const prStatus =
        prStatusRaw === "merged" ||
        prStatusRaw === "closed" ||
        prStatusRaw === "draft" ||
        prStatusRaw === "open"
          ? prStatusRaw
          : "open";

      if (!data.recorded) await recordGithubPr({
        postId: item.post._id,
        result: {
          artifact: sanitized.artifact as import("@/lib/github").BlogArtifact | undefined,
          prUrl: data.prUrl,
          branchName: data.branchName,
          prNumber,
          prStatus,
          sanitizedResponse: data.sanitizedResponse ?? {
            prUrl: data.prUrl,
            branchName: data.branchName,
            number: prNumber,
            state: prStatus,
          },
        },
      });
      setMessage(`Opened Corvo Blog PR: ${data.prUrl}`);
    } finally {
      openingPrPostIdsRef.current.delete(item.post._id);
      setOpeningPrPostIds(new Set(openingPrPostIdsRef.current));
    }
  }

  async function handleCheckPrStatus(item: PersistedCalendarItem) {
    const prUrl = item.post.prUrl ?? item.providerState?.prUrl;
    if (!prUrl) {
      setMessage("No pull request URL to check.");
      return;
    }

    setMessage("Checking PR, exact Production deployment and canonical article...");
    try{const result=await checkArticlePublication({postId:item.post._id});setMessage(result.reason??"Article publication evidence checked.");}catch{setMessage("Article publication check failed; companion delivery remains held.");}

  }

  function moveCalendar(direction: -1 | 1) {
    const next =
      calendarView === "month"
        ? addMonths(anchorDate, direction)
        : addDays(anchorDate, direction * 7);
    setCalendarAnchor(formatYMD(next));
  }

  return (
    <WorkspaceLayout
      banner={unavailableSeries ? <Notice>This series is unavailable. Choose an accessible series or All series to view the calendar.</Notice> : message ? <Notice>{message}</Notice> : null}
      header={
        <PageHeader
          actions={
            <div className="flex flex-col items-start gap-1">
              <Button variant="accent" type="button" disabled={createDisabled} loading={creating === "linkedin"}
                onClick={() => void handleCreateBlankPost("linkedin")}>
                New post
              </Button>
              {defaults && !newPostBrand && <p className="text-sm">You need edit access to a brand to create a post.</p>}
            </div>
          }
          description="See scheduled posts across your brands, edit drafts, approve content, and open blog pull requests when ready."
          footer={
            devMode ? (
              <button
                className="mt-2 text-xs text-gray-400 underline hover:text-gray-600"
                onClick={() => void handleSeed()}
                type="button"
              >
                Repair workspace
              </button>
            ) : undefined
          }
          icon={<Calendar size={16} />}
          label="Publishing calendar"
          title="Plan, approve, and publish your content"
        />
      }
      sidebar={
        <>
          <SidebarCard className="space-y-3">
            <label className="block text-sm">Series<select aria-label="Calendar series filter" className="w-full rounded border p-2" value={seriesFilter} onChange={e => setSeriesFilter(e.target.value)}>{unavailableSeries && <option value={seriesFilter}>Unavailable series</option>}<option value="">All series</option>{seriesList?.map(series => <option key={series._id} value={series._id}>{series.title}</option>)}</select></label>
            <FilterGroup
              label="Brands"
              onChange={(id) => { setSeriesFilter(""); setBrandFilters(toggleFilterSet(effectiveBrandFilters, id)); }}
              options={brandOptions}
              selected={effectiveBrandFilters}
            />
            <FilterGroup
              label="Platforms"
              onChange={(id) => setPlatformFilters(toggleFilterSet(platformFilters, id))}
              options={platformOptions}
              selected={platformFilters}
            />
            <FilterGroup
              label="Status"
              onChange={(id) => setStatusFilters(toggleFilterSet(statusFilters, id))}
              options={statusOptions}
              selected={statusFilters}
            />
          </SidebarCard>
          <div id="connections">
            <SocialConnectionsPanel />
          </div>
        </>
      }
    >
      <div
        className={
          selectedItem
            ? "grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start"
            : undefined
        }
      >
        <MainCard className={selectedItem ? "order-2 min-w-0 lg:order-1" : undefined}>
            <div className="grid gap-3 border-b border-black/10 p-4 sm:grid-cols-3">
              <Metric label="Not submitted" value={providerSummary.notSubmitted} />
              <Metric label="Queued / publishing" value={providerSummary.queued} /><Metric label="Published" value={providerSummary.published} /><Metric label="Legacy unverified" value={providerSummary.submitted} /><Metric label="Simulated" value={providerSummary.simulated} />
              <Metric label="Needs review" value={providerSummary.needsReview} />
            </div>

            <div className="border-b border-black/10 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase text-gray-500">
                    <CalendarDays size={14} />
                    Calendar
                  </div>
                  <h3 className="mt-1 text-lg font-semibold">
                    {formatRangeLabel(calendarView, anchorDate)}
                  </h3>
                  <p className="mt-0.5 text-xs text-gray-500">
                    Display timezone: {displayTimezone}; scheduled intent timezone is
                    retained per item.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className="rounded-md border border-black/15 px-3 py-2 text-sm font-medium hover:bg-black/5"
                    onClick={() => setCalendarAnchor(formatYMD(new Date()))}>
                    Today
                  </button>
                  <div className="inline-grid grid-cols-2 rounded-md border border-black/10 bg-black/[0.03] p-1">
                    {(["month", "week"] as const).map((view) => (
                      <button
                        aria-pressed={calendarView === view}
                        className={`rounded px-3 py-1.5 text-xs font-semibold capitalize ${
                          calendarView === view
                            ? "bg-white text-[#15616d] shadow-sm"
                            : "text-gray-600 hover:bg-white/70"
                        }`}
                        key={view}
                        onClick={() => setCalendarView(view)}
                        type="button"
                      >
                        {view}
                      </button>
                    ))}
                  </div>
                  <button
                    aria-label={`Previous ${calendarView}`}
                    className="inline-flex size-8 items-center justify-center rounded-md border border-black/10 hover:bg-black/5"
                    onClick={() => moveCalendar(-1)}
                    type="button"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    aria-label={`Next ${calendarView}`}
                    className="inline-flex size-8 items-center justify-center rounded-md border border-black/10 hover:bg-black/5"
                    onClick={() => moveCalendar(1)}
                    type="button"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </div>

            {isConvexAuthLoading && (
              <p className="p-4 text-sm text-gray-600">Connecting to your workspace...</p>
            )}

            {!isConvexAuthLoading && !isConvexAuthenticated && (
              <p className="p-4 text-sm text-red-700">
                Convex authentication failed. Sign in again, or check that the Clerk Convex JWT
                template and CLERK_JWT_ISSUER_DOMAIN are configured.
              </p>
            )}

            {isConvexAuthenticated && loading && !unavailableSeries && (
              <p className="p-4 text-sm text-gray-600">Loading your publishing calendar...</p>
            )}

            {isConvexAuthenticated && !loading && visibleItems.length === 0 && filtersChanged && (
              <div className="p-4 text-center">
                <p>No posts match your filters.</p>
                <button type="button" className="mt-2 rounded-md border px-3 py-2 text-sm" onClick={resetFilters}>
                  Reset filters
                </button>
              </div>
            )}

            {isConvexAuthenticated && !loading && visibleItems.length === 0 && !filtersChanged && (
              <div className="p-8 text-center">
                <h3 className="text-lg font-semibold text-gray-900">Your calendar is empty</h3>
                <p className="mx-auto mt-2 max-w-md text-sm text-gray-600">
                  Brands organize content for Personal, Corvo Labs, the lower dB, and FreshProof.
                  Start from research or create a post directly.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <Link
                    className="inline-flex items-center gap-1 rounded-md border border-[#15616d]/25 px-3 py-2 text-sm font-medium text-[#15616d] hover:bg-[#15616d]/10"
                    href="/research"
                  >
                    Explore research &amp; ideas
                  </Link>
                  <Button variant="outline" type="button" loading={creating === "reddit"}
                    disabled={createDisabled || !defaults?.editableBrandIds.includes("freshproof")}
                    onClick={() => void handleCreateBlankPost("reddit")}>
                    + Create a Reddit post
                  </Button>
                  <Button variant="outline" type="button" loading={creating === "corvo-blog"}
                    disabled={createDisabled || !defaults?.editableBrandIds.includes("corvo")}
                    onClick={() => void handleCreateBlankPost("corvo-blog")}>
                    + Create a blog post
                  </Button>
                </div>
              </div>
            )}

            {isConvexAuthenticated && !loading && (
              <>
                <div className="grid grid-cols-7 border-b border-black/10 bg-black/[0.02] text-center text-[11px] font-semibold uppercase text-gray-500">
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                    <div className="px-2 py-2" key={day}>
                      {day}
                    </div>
                  ))}
                </div>
                <div
                  className={
                    calendarView === "month"
                      ? "grid grid-cols-7"
                      : "grid grid-cols-1 sm:grid-cols-7"
                  }
                >
                  {visibleDates.map((date) => {
                    const dateKey = formatYMD(date);
                    const dayItems = itemsByDate[dateKey] ?? [];
                    const outsideMonth =
                      calendarView === "month" && date.getMonth() !== anchorDate.getMonth();
                    return (
                      <div
                        className={`min-w-0 border-b border-r border-black/10 p-1 sm:p-2 last:border-r-0 ${
                          selectedItem ? "min-h-[88px]" : "min-h-[132px]"
                        } ${
                          outsideMonth ? "bg-black/[0.025] text-gray-400" : "bg-white"
                        }`}
                        aria-current={dateKey === today ? "date" : undefined}
                        key={dateKey}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="text-xs font-semibold">{date.getDate()}{dateKey === today && (
                            <span className="block text-[10px] font-bold text-[#15616d]">Today</span>
                          )}</span>
                          {dateKey >= today && (
                            <Button variant="ghost" size="xs" type="button"
                              className="size-7 p-0 text-base text-[#15616d]"
                              aria-label={`New post on ${date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}`}
                              disabled={createDisabled} loading={creating === dateKey}
                              onClick={() => void handleCreateBlankPost("linkedin", dateKey)}>
                              +
                            </Button>
                          )}
                          {dayItems.length > 0 && (
                            <span className="rounded-full bg-[#15616d]/10 px-2 py-0.5 text-[11px] font-semibold text-[#15616d]">
                              {dayItems.length}
                            </span>
                          )}
                        </div>
                        {selectedItem ? (
                          dayItems.length > 0 ? (
                            <CalendarDayDots
                              items={dayItems}
                              onSelect={(postId) => setManualSelectedPostId(postId)}
                            />
                          ) : null
                        ) : (
                          <div className="mt-2 space-y-1.5">
                            {dayItems.slice(0, 3).map((item) => (
                              <CalendarItemChip
                                item={item}
                                key={item.post._id}
                                onSelect={() => setManualSelectedPostId(item.post._id)}
                              />
                            ))}
                            {dayItems.length > 3 && (
                              <p className="text-[11px] font-medium text-gray-500">
                                +{dayItems.length - 3} more
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {unscheduledItems.length > 0 && (
                  <section className="border-t border-black/10 px-4 py-3" aria-label="Unscheduled drafts">
                    <h3 className="text-sm font-semibold">Unscheduled drafts</h3>
                    <div className="mt-3 flex flex-col items-start gap-2">
                      {unscheduledItems.map((item) => (
                        <Button
                          key={item.post._id}
                          variant="secondary"
                          onClick={() => setManualSelectedPostId(item.post._id)}
                        >
                          Open composer for {item.post.title}
                        </Button>
                      ))}
                    </div>
                  </section>
                )}

                <div className="border-t border-black/10 px-4 py-3">
                  <h3 className="text-sm font-semibold">Range agenda</h3>
                  {rangeItems.length === 0 ? (
                    <p className="mt-2 text-sm text-gray-600">
                      No scheduled items in this {calendarView}.
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-black/10">
                      {rangeItems.map((item) => (
                        <AgendaItem
                          bufferLiveBusy={bufferLiveBusyPostId === item.post._id}
                          bufferLiveEnabled={bufferLiveEnabled}
                          bufferLiveGateResolved={bufferLiveGateResolved}
                          devMode={devMode}
                          item={item}
                          visualUiEnabled={visualUiEnabled}
                          key={item.post._id}
                          openingPr={openingPrPostIds.has(item.post._id)}
                          onApprove={handleApprove}
                          onCheckPrStatus={() => void handleCheckPrStatus(item)}
                          onCreatePr={(snapshot, review) => void handleCreatePr(item, snapshot, review)}
                          onInspect={() => setManualSelectedPostId(item.post._id)}
                          onProviderIntent={handleProviderIntent}
                          onDelete={handleDelete}
                          onRetry={handleRetry}
                          onSubmit={handleSubmit}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
        </MainCard>
        {selectedItem && (
          <div className="order-1 min-w-0 lg:order-2">
            {!listedItem && !loading && <p role="status" className="mb-2 text-sm">This post is hidden by your filters.</p>}
            <PublishingDetailDrawer
              focusContent={focusPostId === selectedItem.post._id}
              onContentFocused={() => setFocusPostId(null)}
              key={selectedItem.post._id}
              bufferLiveBusy={bufferLiveBusyPostId === selectedItem.post._id}
              bufferLiveEnabled={bufferLiveEnabled}
              bufferLiveGateResolved={bufferLiveGateResolved}
              devMode={devMode}
              item={selectedItem}
              approvedVisualHero={selectedVisualHero}
              visualPublicationBlockedReason={visualPublicationReviewReason(selectedItem.post, approvalReview, visualUiEnabled) ?? undefined}
              approvalBlockedReason={visualUiEnabled && selectedItem.post.channelId === "corvo-blog" && selectedItem.post.contentFingerprint !== undefined ? (!approvalReviewMatches ? "Wait for the current saved article and visual review." : approvalReview?.blockedReason ?? undefined) : undefined}
              openingPr={openingPrPostIds.has(selectedItem.post._id)}
              onApprove={handleApprove}
              onCheckPrStatus={() => void handleCheckPrStatus(selectedItem)}
              onClose={() => setManualSelectedPostId(null)}
              onCreatePr={(snapshot) => void handleCreatePr(selectedItem, snapshot)}
              onProviderIntent={handleProviderIntent}
              onDelete={handleDelete}
              onRetry={handleRetry}
              onSaveComposer={(values) => handleSaveComposer(selectedItem, values)}
              onSubmit={handleSubmit}
            />
          </div>
        )}
      </div>
    </WorkspaceLayout>
  );
}

function channelAccentClass(channelId: ChannelId): string {
  switch (channelId) {
    case "corvo-blog":
      return "bg-[#15616d]";
    case "linkedin":
      return "bg-[#0a66c2]";
    case "reddit":
      return "bg-[#ff4500]";
    case "x":
      return "bg-gray-900";
    default:
      return "bg-gray-400";
  }
}

function CalendarDayDots({
  items,
  maxVisible = 6,
  onSelect,
}: {
  items: PersistedCalendarItem[];
  maxVisible?: number;
  onSelect: (postId: Id<"v2Posts">) => void;
}) {
  const visible = items.slice(0, maxVisible);
  const overflow = items.length - visible.length;

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      {visible.map((item) => (
        <button
          aria-label={`Inspect ${item.post.title}`}
          className="rounded-full p-0.5 hover:bg-[#15616d]/10"
          key={item.post._id}
          onClick={() => onSelect(item.post._id)}
          type="button"
        >
          <span
            aria-hidden
            className={`block h-2 w-2 rounded-full ${channelAccentClass(item.post.channelId)}`}
          />
        </button>
      ))}
      {overflow > 0 && (
        <span className="text-[10px] font-medium text-gray-500">+{overflow}</span>
      )}
    </div>
  );
}

function CalendarItemChip({
  item,
  onSelect,
}: {
  item: PersistedCalendarItem;
  onSelect: () => void;
}) {
  const post = item.post;
  const providerState = item.providerState;
  const scheduledTime = item.intent?.scheduledTime ?? "--:--";
  const providerStatus = providerState?.status ?? "not-submitted";

  return (
    <button
      aria-label={`Inspect ${post.title}`}
      className="w-full rounded-md border border-black/10 bg-white px-2 py-1.5 text-left shadow-sm hover:border-[#15616d]/40 hover:bg-[#f6fbfc]"
      onClick={onSelect}
      type="button"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-semibold">{post.title}</span>
        <span className="shrink-0 text-[10px] text-gray-500">
          {scheduledTime}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        <Badge>{channelLabel(post.channelId)}</Badge>
        <Badge>{post.approvalState}</Badge>
        <span className="rounded-full bg-[#ff7d00]/10 px-2 py-0.5 text-[10px] font-medium text-[#7a3b00]">
          {providerStatus}
        </span>
        {providerState?.simulated && (
          <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-medium text-violet-700">
            Simulated
          </span>
        )}
        {post.blogPrStatus && (
          <PrStatusBadge status={post.blogPrStatus} />
        )}
      </div>
    </button>
  );
}

function OpenPrButton(props: {
  disabled: boolean;
  existingPrUrl?: string;
  iconSize?: number;
  loading: boolean;
  onClick: () => void;
  size?: "sm" | "default";
  title?: string;
}) {
  const iconSize = props.iconSize ?? 15;
  return (
    <Button
      className="border-[#15616d]/25 text-[#15616d] hover:bg-[#15616d]/10"
      disabled={props.disabled}
      loading={props.loading}
      onClick={props.onClick}
      size={props.size}
      title={props.title}
      type="button"
      variant="outline"
    >
      {!props.loading ? <FileText size={iconSize} /> : null}
      {props.loading
        ? "Opening…"
        : props.existingPrUrl
          ? "PR opened"
          : "Open PR"}
    </Button>
  );
}

function AgendaItem(props: {
  bufferLiveBusy: boolean;
  bufferLiveEnabled: boolean;
  bufferLiveGateResolved: boolean;
  devMode: boolean;
  item: PersistedCalendarItem;
  visualUiEnabled: boolean;
  openingPr?: boolean;
  onApprove: (postId: Id<"v2Posts">) => void;
  onCheckPrStatus: () => void;
  onCreatePr: (snapshot: BlogPublishSnapshot | null, review?: BlogApprovalReview) => void;
  onDelete: (postId: Id<"v2Posts">, title: string) => void;
  onInspect: () => void;
  onProviderIntent: (
    item: PersistedCalendarItem,
    intentType: "cancel" | "unpublish"
  ) => void;
  onRetry: (item: PersistedCalendarItem) => void;
  onSubmit: (item: PersistedCalendarItem) => void;
}) {
  const { item } = props;
  const post = item.post;
  const targetReview = useQuery(api.publishing.getApprovalReview, props.visualUiEnabled && post.channelId === "corvo-blog" ? { postId: post._id } : "skip");
  const targetVisualHero = Boolean(approvalReviewMatchesPost(post, targetReview) && targetReview?.hasVisuals && !targetReview.blockedReason);
  const reviewReason = visualPublicationReviewReason(post, targetReview, props.visualUiEnabled);
  const intent = item.intent;
  const providerState = item.providerState;
  const approved = post.approvalState === "approved";
  const providerIntentRecorded = providerState?.status === "cancel-intent-recorded";
  const providerIntentType = post.status === "published" ? "unpublish" : "cancel";
  const existingPrUrl = post.prUrl ?? providerState?.prUrl;
  const retryableAttempt =
    item.lastAttempt?.status === "retryable-failure" ||
    item.lastAttempt?.status === "ambiguous";
  const isLinkedIn = post.channelId === "linkedin";
  const showLiveBuffer = isLinkedIn && props.bufferLiveEnabled;
  const showSimulate =
    props.devMode &&
    (!isLinkedIn || (props.bufferLiveGateResolved && !props.bufferLiveEnabled));
  const liveCancelAvailable = showLiveBuffer && hasLiveBufferProviderPost(providerState);
  const submitDisabled =
    !approved ||
    !intent?.scheduledDate ||
    ["submitted","queued","publishing","published","cancel-requested","cancelled","removed"].includes(providerState?.status ?? "") ||
    providerIntentRecorded ||
    props.bufferLiveBusy ||
    (showLiveBuffer && !brandHasBufferLinkedInMapping(post.brandId));
  const openPrDisabled =
    !approved || !blogPrReady(post, null, targetVisualHero) || Boolean(existingPrUrl) || Boolean(reviewReason);

  return (
    <article className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{post.title}</h3>
            <Badge>{channelLabel(post.channelId)}</Badge>
            <Badge>{statusLabel(post.status)}</Badge>
            {providerState?.simulated && <Badge>Simulated</Badge>}
            {post.blogPrStatus && <PrStatusBadge status={post.blogPrStatus} />}
            {post.sourceCampaignId ? (
              <Link
                href={`/campaigns/${post.sourceCampaignId}/queue`}
                className="inline-flex items-center rounded-full bg-[#e2eff1] px-2.5 py-0.5 text-xs font-medium text-[#0e4a54] hover:bg-[#d0e6ea]"
                title="Materialized from a campaign draft set"
                data-testid="campaign-provenance"
              >
                Campaign queue ↗
              </Link>
            ) : null}
          </div>
          <p className="mt-2 max-w-3xl text-sm text-gray-600">{post.content}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            aria-label={`Details ${post.title}`}
            className="inline-flex items-center gap-1 rounded-md border border-black/15 px-2.5 py-1.5 text-xs font-medium hover:bg-black/5"
            onClick={props.onInspect}
            type="button"
          >
            <Eye size={14} />
            Details
          </button>
          <button
            aria-label={`Approve ${post.title}`}
            className="inline-flex items-center gap-1 rounded-md border border-black/15 px-2.5 py-1.5 text-xs font-medium hover:bg-black/5 disabled:opacity-50"
            disabled={approved}
            onClick={() => props.onApprove(post._id)}
            type="button"
          >
            <CheckCircle2 size={14} />
            Approve
          </button>
          {showLiveBuffer && (
            <button
              className="inline-flex items-center gap-1 rounded-md bg-[#15616d] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0f4a53] disabled:opacity-50"
              disabled={submitDisabled}
              onClick={() => props.onSubmit(item)}
              title={!approved ? "Approval is required before Buffer submission." : undefined}
              type="button"
            >
              <Send size={14} />
              Submit to Buffer
            </button>
          )}
          {showSimulate && (
            <button
              className="inline-flex items-center gap-1 rounded-md bg-[#ff7d00] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#dd6d00] disabled:opacity-50"
              disabled={submitDisabled}
              onClick={() => props.onSubmit(item)}
              title={!approved ? "Approval is required before simulating submission." : undefined}
              type="button"
            >
              <Send size={14} />
              Simulate submission
            </button>
          )}
          {showLiveBuffer && liveCancelAvailable && (
            <button
              className="inline-flex items-center gap-1 rounded-md border border-[#15616d]/25 px-2.5 py-1.5 text-xs font-medium text-[#15616d] hover:bg-[#15616d]/10 disabled:opacity-50"
              disabled={providerIntentRecorded || props.bufferLiveBusy}
              onClick={() => props.onProviderIntent(item, providerIntentType)}
              type="button"
            >
              <Ban size={14} />
              {providerIntentType === "unpublish" ? "Unpublish in Buffer" : "Cancel in Buffer"}
            </button>
          )}
          {showSimulate && (
            <button
              className="inline-flex items-center gap-1 rounded-md border border-[#7a3b00]/25 px-2.5 py-1.5 text-xs font-medium text-[#7a3b00] hover:bg-[#ff7d00]/10 disabled:opacity-50"
              disabled={providerIntentRecorded}
              onClick={() => props.onProviderIntent(item, providerIntentType)}
              type="button"
            >
              <Ban size={14} />
              {providerIntentType === "unpublish" ? "Unpublish Intent" : "Cancel Intent"}
            </button>
          )}
          {post.channelId === "corvo-blog" && (
            <>
              <OpenPrButton
                disabled={openPrDisabled}
                existingPrUrl={existingPrUrl}
                iconSize={14}
                loading={Boolean(props.openingPr)}
                onClick={() => props.onCreatePr(null, targetReview)}
                size="sm"
                title={
                  !approved
                    ? "Approve the post before opening a PR."
                    : reviewReason
                      ? reviewReason
                      : !blogPrReady(post, null, targetVisualHero)
                      ? blogPrBlockedReason(post, null, targetVisualHero) ?? undefined
                      : existingPrUrl
                        ? "Pull request already exists."
                        : undefined
                }
              />
              {existingPrUrl && (
                <>
                  <a
                    className="inline-flex items-center gap-1 rounded-md border border-black/15 px-2.5 py-1.5 text-xs font-medium hover:bg-black/5"
                    href={existingPrUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <ExternalLink size={14} />
                    View PR
                  </a>
                  <button
                    className="inline-flex items-center gap-1 rounded-md border border-[#15616d]/25 px-2.5 py-1.5 text-xs font-medium text-[#15616d] hover:bg-[#15616d]/10"
                    onClick={props.onCheckPrStatus}
                    type="button"
                  >
                    Check PR status
                  </button>
                </>
              )}
            </>
          )}
          {showLiveBuffer && retryableAttempt && (
            <button
              className="inline-flex items-center gap-1 rounded-md border border-[#15616d]/25 px-2.5 py-1.5 text-xs font-medium text-[#15616d] hover:bg-[#15616d]/10 disabled:opacity-50"
              disabled={props.bufferLiveBusy}
              onClick={() => props.onRetry(item)}
              type="button"
            >
              <RotateCcw size={14} />
              Retry Buffer submit
            </button>
          )}
          {showSimulate && retryableAttempt && (
            <button
              className="inline-flex items-center gap-1 rounded-md border border-[#15616d]/25 px-2.5 py-1.5 text-xs font-medium text-[#15616d] hover:bg-[#15616d]/10"
              onClick={() => props.onRetry(item)}
              type="button"
            >
              <RotateCcw size={14} />
              Retry simulation
            </button>
          )}
          <button
            aria-label={`Delete ${post.title}`}
            disabled={Boolean(existingPrUrl) || hasLiveBufferProviderPost(providerState)}
            title={Boolean(existingPrUrl) || hasLiveBufferProviderPost(providerState) ? "Publication receipts are retained." : undefined}
            className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
            onClick={() => props.onDelete(post._id, post.title)}
            type="button"
          >
            <Trash2 size={14} />
            Delete
          </button>
        </div>
      </div>
      <dl className="mt-3 grid gap-2 text-xs text-gray-600 sm:grid-cols-4">
        <KeyValue label="Brand" value={post.brandId} />
        <KeyValue
          label="Schedule"
          value={formatDateTime(intent?.scheduledDate, intent?.scheduledTime, intent?.timezone)}
        />
        <KeyValue label="Approval" value={post.approvalState} />
        <KeyValue
          label="Submission status"
          value={providerState?.status ?? "not-submitted"}
        />
        {existingPrUrl && (
          <KeyValue label="Pull request" value={existingPrUrl} />
        )}
      </dl>
      {(props.devMode || showLiveBuffer) && item.attemptCount > 0 && (
        <p className="mt-2 text-xs text-gray-500">
          Attempts: {item.attemptCount >= 11 ? "10+" : item.attemptCount}; last result: {item.lastAttempt?.status ?? "unknown"}
        </p>
      )}
    </article>
  );
}

type DetailPanelTab = "compose" | "preview";

function PublishingDetailDrawer(props: {
  focusContent: boolean;
  onContentFocused: () => void;
  bufferLiveBusy: boolean;
  bufferLiveEnabled: boolean;
  bufferLiveGateResolved: boolean;
  devMode: boolean;
  item: PersistedCalendarItem;
  openingPr?: boolean;
  approvedVisualHero?: boolean;
  visualPublicationBlockedReason?: string;
  approvalBlockedReason?: string;
  onApprove: (postId: Id<"v2Posts">) => void;
  onCheckPrStatus: () => void;
  onClose: () => void;
  onCreatePr: (snapshot: BlogPublishSnapshot | null) => void;
  onDelete: (postId: Id<"v2Posts">, title: string) => void;
  onProviderIntent: (
    item: PersistedCalendarItem,
    intentType: "cancel" | "unpublish"
  ) => void;
  onRetry: (item: PersistedCalendarItem) => void;
  onSaveComposer: (values: {
    title: string;
    content: string;
    expectedArticleSignature?: string;
    scheduledDate: string;
    scheduledTime: string;
    timezone: string;
    blogMetadata?: {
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
    };
  }) => void;
  onSubmit: (item: PersistedCalendarItem) => void;
}) {
  const { item } = props;
  const post = item.post;
  const intent = item.intent;
  const providerState = item.providerState;
  // The list query no longer ships full attempt rows and audit events for
  // every post on every reactive tick; the open drawer loads the trail for
  // this one post on demand.
  const postTrail = useQuery(
    api.publishing.getPostAuditTrail,
    props.devMode ? { postId: post._id } : "skip"
  ) as
    | {
        attempts: PersistedCalendarItem["attempts"];
        auditEvents: PersistedCalendarItem["auditEvents"];
      }
    | undefined;
  const approved = post.approvalState === "approved";
  const providerIntentRecorded = providerState?.status === "cancel-intent-recorded";
  const providerIntentType = post.status === "published" ? "unpublish" : "cancel";
  const existingPrUrl = post.prUrl ?? providerState?.prUrl;
  const retryableAttempt =
    item.lastAttempt?.status === "retryable-failure" ||
    item.lastAttempt?.status === "ambiguous";
  const isLinkedIn = post.channelId === "linkedin";
  const showLiveBuffer = isLinkedIn && props.bufferLiveEnabled;
  const showSimulate =
    props.devMode &&
    (!isLinkedIn || (props.bufferLiveGateResolved && !props.bufferLiveEnabled));
  const liveCancelAvailable = showLiveBuffer && hasLiveBufferProviderPost(providerState);
  const submitDisabled =
    !approved ||
    !intent?.scheduledDate ||
    ["submitted","queued","publishing","published","cancel-requested","cancelled","removed"].includes(providerState?.status ?? "") ||
    providerIntentRecorded ||
    props.bufferLiveBusy ||
    (showLiveBuffer && !brandHasBufferLinkedInMapping(post.brandId));
  const [activeTab, setActiveTab] = useState<DetailPanelTab>("compose");
  const [publishSnapshot, setPublishSnapshot] = useState<BlogPublishSnapshot | null>(
    null
  );
  const openPrDisabled =
    !approved || !blogPrReady(post, publishSnapshot, props.approvedVisualHero) || Boolean(existingPrUrl) || Boolean(props.visualPublicationBlockedReason) || Boolean(publishSnapshot?.articleChanged);
  const openPrBlockedReason = !approved
    ? "Approve the post before opening a PR."
    : existingPrUrl
      ? "Pull request already exists."
      : props.visualPublicationBlockedReason ?? blogPrBlockedReason(post, publishSnapshot, props.approvedVisualHero);

  return (
    <aside
      aria-label="Publishing item detail"
      className="flex max-h-[calc(100vh-5rem)] flex-col overflow-hidden rounded-lg border border-black/10 bg-white shadow-sm lg:sticky lg:top-4"
    >
      <div className="shrink-0 border-b border-black/10 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{channelLabel(post.channelId)}</Badge>
              <Badge>{statusLabel(post.status)}</Badge>
              <Badge>{post.approvalState}</Badge>
              {providerState?.simulated && <Badge>Simulated</Badge>}
              {post.blogPrStatus && <PrStatusBadge status={post.blogPrStatus} />}
            </div>
            <h3 className="mt-2 text-lg font-semibold">{post.title}</h3>
            <p className="mt-1 text-sm text-gray-600">
              {formatDateTime(intent?.scheduledDate, intent?.scheduledTime, intent?.timezone)}
              {" · "}
              {providerState?.status ?? "not-submitted"}
            </p>
          </div>
          <button
            aria-label="Close publishing detail"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-black/10 hover:bg-black/5"
            onClick={props.onClose}
            type="button"
          >
            <X size={16} />
          </button>
        </div>

        <div
          className="mt-4 inline-grid grid-cols-2 rounded-md border border-black/10 bg-black/[0.03] p-1"
          role="tablist"
        >
          {(
            [
              { id: "compose" as const, label: "Compose" },
              { id: "preview" as const, label: "Preview" },
            ] as const
          ).map((tab) => (
            <button
              aria-selected={activeTab === tab.id}
              className={`rounded px-3 py-1.5 text-xs font-semibold ${
                activeTab === tab.id
                  ? "bg-white text-[#15616d] shadow-sm"
                  : "text-gray-600 hover:bg-white/70"
              }`}
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              role="tab"
              type="button"
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {activeTab === "preview" ? (
          <>
            <MarkdownPreview content={post.content} />
            {post.channelId === "linkedin" && post.linkedinFirstComment?.trim() && (
              <section className="mt-4 rounded-md border border-black/10 p-3">
                <h4 className="text-sm font-semibold">First comment</h4>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm">{post.linkedinFirstComment}</p>
              </section>
            )}
          </>
        ) : (
          <>
            {providerState?.simulated && (
              <div className="mb-4 rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-900">
                Simulated submission — no post was sent to {channelLabel(post.channelId)}.
              </div>
            )}

            {providerState?.lastResponseSummary && (props.devMode || showLiveBuffer) && (
              <div className="mb-4 rounded-md border border-black/10 bg-black/[0.02] p-3 text-sm text-gray-700">
                {providerState.lastResponseSummary}
              </div>
            )}

            {(isLinkedIn||post.channelId==="corvo-blog")&&<ArticleDependencyPanel postId={post._id}/>}
            {isLinkedIn && <><BufferDestinationPanel brandId={post.brandId} post={post}/><DeliveryReceiptPanel postId={post._id}/></>}
            <PersistedPostComposer
              embedded
              focusContent={props.focusContent}
              onContentFocused={props.onContentFocused}
              item={item}
              key={post._id}
              onPublishSnapshotChange={setPublishSnapshot}
              onSave={props.onSaveComposer}
            />

            <details className="mt-4 rounded-lg border border-black/10 p-4">
              <summary className="cursor-pointer text-sm font-semibold">Post details</summary>
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                <KeyValue label="Brand" value={post.brandId} />
                <KeyValue label="Platform" value={channelLabel(post.channelId)} />
                <KeyValue
                  label="Schedule"
                  value={formatDateTime(
                    intent?.scheduledDate,
                    intent?.scheduledTime,
                    intent?.timezone
                  )}
                />
                <KeyValue label="Approval" value={post.approvalState} />
                <KeyValue
                  label="Submission status"
                  value={providerState?.status ?? "not-submitted"}
                />
                {existingPrUrl && <KeyValue label="Pull request" value={existingPrUrl} />}
                {post.blogPrNumber !== undefined && (
                  <KeyValue label="PR number" value={`#${post.blogPrNumber}`} />
                )}
                {props.devMode && (
                  <>
                    <KeyValue label="Intent ID" value={String(intent?._id ?? "missing")} />
                    <KeyValue
                      label="Provider post"
                      value={providerState?.providerPostId ?? "not created"}
                    />
                    <KeyValue label="Branch" value={post.branchName ?? "not created"} />
                    <KeyValue label="Source idea" value={post.sourceIdeaId ?? "none"} />
                    <KeyValue
                      label="Research brief"
                      value={post.sourceResearchBriefId ?? "none"}
                    />
                  </>
                )}
              </dl>
            </details>

            {props.devMode && (
              <div className="mt-5 grid gap-4 lg:grid-cols-2">
                <section className="rounded-lg border border-black/10 p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Send size={15} />
                    Provider Attempts
                  </div>
                  {!postTrail?.attempts?.length ? (
                    <p className="mt-2 text-sm text-gray-600">No provider attempts recorded.</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {postTrail.attempts.map((attempt, index) => (
                        <div
                          className="rounded-md border border-black/10 bg-black/[0.02] p-3"
                          key={String(attempt._id ?? index)}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold">
                              {attempt.providerId ?? "unknown"} / {attempt.status ?? "unknown"}
                            </span>
                            <span className="text-gray-500">
                              {formatTimestamp(attempt.createdAt)}
                            </span>
                          </div>
                          <dl className="mt-2 grid gap-2 text-xs text-gray-600 sm:grid-cols-2">
                            <KeyValue
                              label="Idempotency key"
                              value={attempt.idempotencyKey ?? "missing"}
                            />
                            <KeyValue
                              label="Retry count"
                              value={String(attempt.retryCount ?? 0)}
                            />
                          </dl>
                          <pre className="mt-2 max-h-40 overflow-auto rounded bg-white p-2 text-[11px] text-gray-700">
                            {renderJson(attempt.sanitizedResponse)}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-lg border border-black/10 p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <History size={15} />
                    Audit Trail
                  </div>
                  {!postTrail?.auditEvents?.length ? (
                    <p className="mt-2 text-sm text-gray-600">No audit events recorded.</p>
                  ) : (
                    <ol className="mt-3 space-y-3">
                      {postTrail.auditEvents.map((event, index) => (
                        <li
                          className="rounded-md border border-black/10 p-3"
                          key={String(event._id ?? index)}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold">
                              {event.action ?? "audit.event"}
                            </span>
                            <span className="text-gray-500">
                              {formatTimestamp(event.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-gray-700">
                            {event.summary ?? "No summary."}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </div>

      <div className="shrink-0 border-t border-black/10 bg-white p-4">
        <div className="flex flex-wrap gap-2">
          <button
            aria-label={`Approve ${post.title}`}
            className="inline-flex items-center gap-1 rounded-md border border-black/15 px-3 py-2 text-sm font-medium hover:bg-black/5 disabled:opacity-50"
            disabled={approved || Boolean(props.approvalBlockedReason) || Boolean(publishSnapshot?.articleChanged)}
            title={props.approvalBlockedReason}
            onClick={() => props.onApprove(post._id)}
            type="button"
          >
            <CheckCircle2 size={15} />
            Approve
          </button>
          {showLiveBuffer && (
            <button
              className="inline-flex items-center gap-1 rounded-md bg-[#15616d] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0f4a53] disabled:opacity-50"
              disabled={submitDisabled}
              onClick={() => props.onSubmit(item)}
              title={
                !approved ? "Approval is required before Buffer submission." : undefined
              }
              type="button"
            >
              <Send size={15} />
              Submit to Buffer
            </button>
          )}
          {showLiveBuffer && !brandHasBufferLinkedInMapping(post.brandId) ? (
            <p className="w-full text-xs text-gray-500" role="note">
              No Buffer LinkedIn channel mapping for this brand — live submission is
              unavailable here; use the simulated path.
            </p>
          ) : null}
          {showSimulate && (
            <button
              className="inline-flex items-center gap-1 rounded-md bg-[#ff7d00] px-3 py-2 text-sm font-semibold text-white hover:bg-[#dd6d00] disabled:opacity-50"
              disabled={submitDisabled}
              onClick={() => props.onSubmit(item)}
              title={
                !approved ? "Approval is required before simulating submission." : undefined
              }
              type="button"
            >
              <Send size={15} />
              Simulate submission
            </button>
          )}
          {showLiveBuffer && liveCancelAvailable && (
            <button
              className="inline-flex items-center gap-1 rounded-md border border-[#15616d]/25 px-3 py-2 text-sm font-medium text-[#15616d] hover:bg-[#15616d]/10 disabled:opacity-50"
              disabled={providerIntentRecorded || props.bufferLiveBusy}
              onClick={() => props.onProviderIntent(item, providerIntentType)}
              type="button"
            >
              <Ban size={15} />
              {providerIntentType === "unpublish"
                ? "Unpublish in Buffer"
                : "Cancel in Buffer"}
            </button>
          )}
          {showSimulate && (
            <button
              className="inline-flex items-center gap-1 rounded-md border border-[#7a3b00]/25 px-3 py-2 text-sm font-medium text-[#7a3b00] hover:bg-[#ff7d00]/10 disabled:opacity-50"
              disabled={providerIntentRecorded}
              onClick={() => props.onProviderIntent(item, providerIntentType)}
              type="button"
            >
              <Ban size={15} />
              {providerIntentType === "unpublish"
                ? "Record Unpublish Intent"
                : "Record Cancel Intent"}
            </button>
          )}
          {post.channelId === "corvo-blog" && (
            <>
              <OpenPrButton
                disabled={openPrDisabled}
                existingPrUrl={existingPrUrl}
                loading={Boolean(props.openingPr)}
                onClick={() => props.onCreatePr(publishSnapshot)}
                title={openPrBlockedReason ?? undefined}
              />
              {openPrDisabled && openPrBlockedReason && !existingPrUrl && (
                <p className="w-full text-xs text-amber-800">{openPrBlockedReason}</p>
              )}
              {existingPrUrl && (
                <>
                  <a
                    className="inline-flex items-center gap-1 rounded-md border border-black/15 px-3 py-2 text-sm font-medium hover:bg-black/5"
                    href={existingPrUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <ExternalLink size={15} />
                    View PR
                  </a>
                  <button
                    className="inline-flex items-center gap-1 rounded-md border border-[#15616d]/25 px-3 py-2 text-sm font-medium text-[#15616d] hover:bg-[#15616d]/10"
                    onClick={props.onCheckPrStatus}
                    type="button"
                  >
                    Check PR status
                  </button>
                </>
              )}
            </>
          )}
          {showLiveBuffer && retryableAttempt && (
            <button
              className="inline-flex items-center gap-1 rounded-md border border-[#15616d]/25 px-3 py-2 text-sm font-medium text-[#15616d] hover:bg-[#15616d]/10 disabled:opacity-50"
              disabled={props.bufferLiveBusy}
              onClick={() => props.onRetry(item)}
              type="button"
            >
              <RotateCcw size={15} />
              Retry Buffer submit
            </button>
          )}
          {showSimulate && retryableAttempt && (
            <button
              className="inline-flex items-center gap-1 rounded-md border border-[#15616d]/25 px-3 py-2 text-sm font-medium text-[#15616d] hover:bg-[#15616d]/10"
              onClick={() => props.onRetry(item)}
              type="button"
            >
              <RotateCcw size={15} />
              Retry simulation
            </button>
          )}
          <button
            aria-label={`Delete ${post.title}`}
            disabled={Boolean(existingPrUrl) || hasLiveBufferProviderPost(providerState)}
            title={Boolean(existingPrUrl) || hasLiveBufferProviderPost(providerState) ? "Publication receipts are retained." : undefined}
            className="inline-flex items-center gap-1 rounded-md border border-red-200 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
            onClick={() => props.onDelete(post._id, post.title)}
            type="button"
          >
            <Trash2 size={15} />
            Delete draft
          </button>
        </div>
      </div>
    </aside>
  );
}

function PersistedPostComposer(props: {
  focusContent: boolean;
  onContentFocused: () => void;
  embedded?: boolean;
  item: PersistedCalendarItem;
  onPublishSnapshotChange?: (snapshot: BlogPublishSnapshot) => void;
  onSave: (values: {
    title: string;
    content: string;
    linkedinFirstComment?: string;
    expectedArticleSignature?: string;
    scheduledDate: string;
    scheduledTime: string;
    timezone: string;
    blogMetadata?: {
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
    };
  }) => void;
}) {
  const { item } = props;
  const post = item.post;
  const intent = item.intent;
  // v2-owned storage module — the legacy posts.generateUploadUrl retires at
  // the ADR 0004 cutover.
  const uploadImage = useAction(api.v2Storage.uploadImage);
  const prepareHero = useAction(api.blogHero.prepare);
  const [heroCrop, setHeroCrop] = useState<"centre" | "north" | "south">("centre");
  const exportedHeroUrl = useQuery(api.v2Storage.getFileUrl, post.preparedHero ? {fileId: post.preparedHero.storageId} : "skip");
  const [title, setTitle] = useState(post.title);
  const [content, setContent] = useState(post.content);
  const [linkedinFirstComment, setLinkedinFirstComment] = useState(post.linkedinFirstComment ?? "");
  const [savedArticle, setSavedArticle] = useState({ title: post.title, content: post.content, firstComment: post.linkedinFirstComment ?? "" });
  const [editorBaseSignature, setEditorBaseSignature] = useState(JSON.stringify({ title: post.title, content: post.content, linkedinFirstComment: post.linkedinFirstComment ?? "" }));
  const [externalConflict, setExternalConflict] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (savedArticle.title !== post.title || savedArticle.content !== post.content || savedArticle.firstComment !== (post.linkedinFirstComment ?? "")) {
    const clean = title === savedArticle.title && content === savedArticle.content && linkedinFirstComment === savedArticle.firstComment;
    const acknowledged = title.trim() === post.title && content === post.content && linkedinFirstComment.trim() === (post.linkedinFirstComment ?? "");
    setSavedArticle({ title: post.title, content: post.content, firstComment: post.linkedinFirstComment ?? "" });
    if (clean || acknowledged) {
      setTitle(post.title);
      setContent(post.content);
      setLinkedinFirstComment(post.linkedinFirstComment ?? "");
      setEditorBaseSignature(JSON.stringify({ title: post.title, content: post.content, linkedinFirstComment: post.linkedinFirstComment ?? "" }));
      setExternalConflict(false);
    } else {
      setExternalConflict(true);
    }
  }
  const [blogExcerpt, setBlogExcerpt] = useState(post.blogExcerpt ?? "");
  const [blogAuthor, setBlogAuthor] = useState(post.blogAuthor ?? DEFAULT_BLOG_AUTHOR);
  const [blogCategory, setBlogCategory] = useState(
    post.blogCategory ?? DEFAULT_BLOG_CATEGORY
  );
  const [blogTagsInput, setBlogTagsInput] = useState((post.blogTags ?? []).join(", "));
  const [blogSlug, setBlogSlug] = useState(post.blogSlug ?? slugifyTitle(post.title));
  const [blogPublicationIntent, setBlogPublicationIntent] = useState<"draft" | "published">(post.blogPublicationIntent ?? "draft");
  const [coverImageAlt, setCoverImageAlt] = useState(post.coverImageAlt ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(post.blogSlug));
  const [heroImageUrl, setHeroImageUrl] = useState(post.heroImageUrl ?? "");
  const [heroImageStorageId, setHeroImageStorageId] = useState<Id<"_storage"> | undefined>(
    post.heroImageStorageId
  );
  const [heroUploading, setHeroUploading] = useState(false);
  const [heroUploadError, setHeroUploadError] = useState<string | null>(null);
  const resolvedHeroUrl = useQuery(
    api.v2Storage.getFileUrl,
    heroImageStorageId ? { fileId: heroImageStorageId, postId: post._id } : "skip"
  );
  const [scheduledDate, setScheduledDate] = useState(
    normalizeScheduledDate(intent?.scheduledDate ?? post.scheduledDate) ?? ""
  );
  const [scheduledTime, setScheduledTime] = useState(
    intent?.scheduledTime ?? post.scheduledTime ?? ""
  );
  const [timezone, setTimezone] = useState(
    intent?.timezone ?? post.timezone ?? "America/Los_Angeles"
  );

  // Server-side link/fallback edits update an untouched composer field. Preserve
  // local typing when it already differs from the last saved value.
  const previousSaved = useRef({title:post.title, content:post.content, comment:post.linkedinFirstComment ?? "", date:normalizeScheduledDate(intent?.scheduledDate ?? post.scheduledDate) ?? "", time:intent?.scheduledTime ?? post.scheduledTime ?? "", timezone:intent?.timezone ?? post.timezone ?? "America/Los_Angeles"});
  useEffect(() => {
    const old=previousSaved.current;
    const next={title:post.title, content:post.content, comment:post.linkedinFirstComment ?? "", date:normalizeScheduledDate(intent?.scheduledDate ?? post.scheduledDate) ?? "", time:intent?.scheduledTime ?? post.scheduledTime ?? "", timezone:intent?.timezone ?? post.timezone ?? "America/Los_Angeles"};
    setTitle(current=>current===old.title?next.title:current);
    setContent(current=>current===old.content?next.content:current);
    setLinkedinFirstComment(current=>current===old.comment?next.comment:current);
    setScheduledDate(current=>current===old.date?next.date:current);
    setScheduledTime(current=>current===old.time?next.time:current);
    setTimezone(current=>current===old.timezone?next.timezone:current);
    previousSaved.current=next;
  },[post.title,post.content,post.linkedinFirstComment,post.scheduledDate,post.scheduledTime,post.timezone,intent?.scheduledDate,intent?.scheduledTime,intent?.timezone]);

  const contentChanged =
    title.trim() !== post.title ||
    content !== post.content ||
    (post.channelId === "linkedin" &&
      linkedinFirstComment.trim() !== (post.linkedinFirstComment ?? "").trim());
  const persistedScheduleDate =
    normalizeScheduledDate(intent?.scheduledDate ?? post.scheduledDate) ?? "";
  const scheduleChanged =
    scheduledDate !== persistedScheduleDate ||
    scheduledTime !== (intent?.scheduledTime ?? post.scheduledTime ?? "") ||
    timezone !== (intent?.timezone ?? post.timezone ?? "America/Los_Angeles");
  const blogTags = useMemo(() => parseTagsInput(blogTagsInput), [blogTagsInput]);
  const blogMetadataChanged =
    post.channelId === "corvo-blog" &&
    (blogExcerpt !== (post.blogExcerpt ?? "") ||
      blogAuthor !== (post.blogAuthor ?? "") ||
      blogCategory !== (post.blogCategory ?? "") ||
      JSON.stringify(blogTags) !== JSON.stringify(post.blogTags ?? []) ||
      blogSlug !== (post.blogSlug ?? "") ||
      heroImageUrl !== (post.heroImageUrl ?? "") ||
      heroImageStorageId !== post.heroImageStorageId ||
      blogPublicationIntent !== post.blogPublicationIntent || coverImageAlt !== (post.coverImageAlt ?? ""));
  const heroPreviewUrl = heroImageUrl.trim() || resolvedHeroUrl || "";
  const canSave =
    (contentChanged || scheduleChanged || blogMetadataChanged) && title.trim().length > 0;

  const notifyPublishSnapshot = props.onPublishSnapshotChange;
  useEffect(() => {
    if (post.channelId !== "corvo-blog" || !notifyPublishSnapshot) return;
    notifyPublishSnapshot({
      articleChanged: contentChanged || externalConflict || saving,
      title, content, publicationIntent: blogPublicationIntent, coverImageAlt,
      excerpt: blogExcerpt,
      author: blogAuthor,
      category: blogCategory,
      tags: blogTags,
      slug: blogSlug,
      heroImageUrl: heroPreviewUrl || undefined,
    });
  }, [
    title, content, blogPublicationIntent, coverImageAlt,
    blogAuthor,
    blogCategory,
    blogExcerpt,
    blogSlug,
    blogTags,
    contentChanged,
    externalConflict,
    saving,
    heroPreviewUrl,
    post.channelId,
    notifyPublishSnapshot,
  ]);

  async function handleHeroUpload(file: File) {
    setHeroUploadError("");
    setHeroUploading(true);
    try {
      const extension = file.name.match(/\.(png|jpe?g|webp)$/i)?.[1].toLowerCase();
      const extensionType = extension === "png" ? "image/png" : extension === "jpg" || extension === "jpeg" ? "image/jpeg" : extension === "webp" ? "image/webp" : "";
      const contentType = file.type || extensionType;
      if (!["image/png", "image/jpeg", "image/webp"].includes(contentType) || (file.type && extensionType && file.type !== extensionType)) throw new Error("Choose a PNG, JPEG or WebP image.");
      const { storageId } = await uploadImage({ brandId: post.brandId, fileName: file.name, contentType, bytes: await file.arrayBuffer() });
      setHeroImageStorageId(storageId);
      setHeroImageUrl("");
    } catch (error) {
      setHeroUploadError(
        error instanceof Error
          ? `Hero image upload failed: ${error.message}`
          : "Hero image upload failed — the image was not attached. Try again before saving."
      );
    } finally {
      setHeroUploading(false);
    }
  }

  return (
    <section
      className={
        props.embedded
          ? undefined
          : "mt-5 rounded-lg border border-black/10 p-4"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold">Composer</h4>
          <p className="mt-1 text-xs text-gray-500">
            Edit post content and metadata. Content changes require re-approval; date-only schedule
            edits keep the current approval state.
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          <Badge>{post.brandId}</Badge>
          <Badge>{channelLabel(post.channelId)}</Badge>
        </div>
      </div>

      <fieldset disabled={saving} className="contents">
      <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-gray-600">
            Title
            <input
              className="mt-1 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
              onChange={(event) => {
                const nextTitle = event.target.value;
                setTitle(nextTitle);
                if (!slugTouched) {
                  setBlogSlug(slugifyTitle(nextTitle));
                }
              }}
              value={title}
            />
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            Content
            <textarea
              autoFocus={props.focusContent}
              onFocus={props.focusContent ? props.onContentFocused : undefined}
              className="mt-1 min-h-40 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
              onChange={(event) => setContent(event.target.value)}
              value={content}
            />
          </label>
          {post.channelId === "linkedin" && (
            <label className="block text-xs font-semibold text-gray-600">
              First comment
              <textarea
                aria-label="First comment"
                className="mt-1 min-h-20 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
                onChange={(event) => setLinkedinFirstComment(event.target.value)}
                value={linkedinFirstComment}
              />
              <span className="mt-1 block font-normal text-gray-500">
                Published with the LinkedIn post. Changes require re-approval.
              </span>
            </label>
          )}
        </div>

        <div className="space-y-3">
          <label className="block text-xs font-semibold text-gray-600">
            Date
            <input
              className="mt-1 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
              onChange={(event) => setScheduledDate(event.target.value)}
              type="date"
              value={scheduledDate}
            />
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            Time
            <input
              className="mt-1 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
              onChange={(event) => setScheduledTime(event.target.value)}
              type="time"
              value={scheduledTime}
            />
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            Timezone
            <input
              className="mt-1 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
              onChange={(event) => setTimezone(event.target.value)}
              value={timezone}
            />
          </label>
          {post.channelId === "corvo-blog" && (
            <div className="space-y-2 rounded-md border border-black/10 bg-black/[0.02] p-3">
              <p className="text-xs font-semibold text-gray-700">Blog metadata</p>
              <label className="block text-xs font-semibold text-gray-600">
                Excerpt
                <textarea
                  className="mt-1 min-h-16 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => setBlogExcerpt(event.target.value)}
                  value={blogExcerpt}
                />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Author
                <input
                  className="mt-1 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => setBlogAuthor(event.target.value)}
                  value={blogAuthor}
                />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Category
                <select
                  className="mt-1 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => setBlogCategory(event.target.value)}
                  value={blogCategory}
                >
                  {BLOG_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Tags
                <input
                  className="mt-1 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => setBlogTagsInput(event.target.value)}
                  placeholder="Corvo Labs, strategy"
                  value={blogTagsInput}
                />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Slug
                <input
                  className="mt-1 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => {
                    setSlugTouched(true);
                    setBlogSlug(event.target.value);
                  }}
                  value={blogSlug}
                />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Publication intent
                <select aria-label="Publication intent" className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={blogPublicationIntent} onChange={e => setBlogPublicationIntent(e.target.value as "draft" | "published")}>
                  <option value="draft">Draft — keep hidden</option>
                  <option value="published">Published — visible when merged</option>
                </select>
              </label>
              <p className="text-xs text-amber-800">Published articles become visible when merged, even with a future date. Resonate never merges automatically.</p>
              <label className="block text-xs font-semibold text-gray-600">
                Cover image alt text
                <textarea aria-label="Cover image alt text" className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={coverImageAlt} onChange={e => setCoverImageAlt(e.target.value)} />
              </label>
              <label className="block text-xs font-semibold text-gray-600">Exported crop
                <select value={heroCrop} onChange={e => setHeroCrop(e.target.value as typeof heroCrop)} aria-label="Exported crop">
                  <option value="centre">Centre</option><option value="north">Top</option><option value="south">Bottom</option>
                </select>
              </label>
              <button type="button" disabled={!post.heroImageStorageId || heroUploading || blogMetadataChanged} className="rounded bg-[#15616d] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" onClick={async () => {
                setHeroUploading(true); setHeroUploadError(null);
                try { await prepareHero({postId: post._id, crop: heroCrop}); }
                catch (error) { setHeroUploadError(error instanceof Error ? error.message : "Hero preparation failed"); }
                finally { setHeroUploading(false); }
              }}>Prepare exported hero</button>
              <p className="text-xs text-gray-600">Save the original upload first, prepare the crop, then review it before approval. External URLs remain readable; new exports require an upload.</p>
              {exportedHeroUrl && <img alt={post.coverImageAlt ?? "Export crop preview"} src={exportedHeroUrl} className="aspect-video w-full rounded object-cover" />}
              {post.preparedHero && <p className="text-xs text-gray-600">1600×900 WebP · {post.preparedHero.byteLength.toLocaleString()} bytes · {post.preparedHero.crop}</p>}
              <BlogExportPreview post={post} />
              <label className="block text-xs font-semibold text-gray-600">
                Hero image URL
                <input
                  className="mt-1 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => {
                    setHeroImageUrl(event.target.value);
                    if (event.target.value.trim()) {
                      setHeroImageStorageId(undefined);
                    }
                  }}
                  placeholder="https://..."
                  value={heroImageUrl}
                />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Upload hero image
                <input
                  accept="image/png,image/jpeg,image/webp"
                  className="mt-1 block w-full text-xs"
                  disabled={heroUploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void handleHeroUpload(file);
                    event.target.value = "";
                  }}
                  type="file"
                />
              </label>
              {heroUploadError ? (
                <p role="alert" className="mt-1 text-xs font-semibold text-red-700">
                  {heroUploadError}
                </p>
              ) : null}
              {(heroImageUrl || resolvedHeroUrl) && (
                <div className="mt-2 space-y-1">
                  <img
                    alt="Hero preview"
                    className="h-auto max-w-full rounded"
                    referrerPolicy="no-referrer"
                    src={heroPreviewUrl}
                  />
                  <p className="line-clamp-2 break-all text-[11px] text-gray-500">
                    {heroPreviewUrl}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      </fieldset>
      {visualPanelsEnabled() && post.channelId === "corvo-blog" && <div className="mt-4">
        <EditorialVisualPanel key={`hero-${post._id}`} postId={post._id} brandId={post.brandId} savedContentChanged={contentChanged || externalConflict || saving} savedPostContext={{ title: post.title, blogSlug: post.blogSlug, channelId: post.channelId }} />
        {(post.sourceResearchBriefId || (post.sourceCampaignId && post.sourceExcerptIds?.length)) && <LinkedFigureEvidencePanel key={`linked-evidence-${post._id}`} postId={post._id} savedContentChanged={contentChanged || externalConflict || saving} />}
        <EditorialFigurePanel key={`figures-${post._id}`} postId={post._id} brandId={post.brandId} savedContentChanged={contentChanged || externalConflict || saving} />
      </div>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {externalConflict && <div role="alert" className="w-full text-sm text-amber-800">
          The saved article changed while you were editing. Your unsaved text is preserved. Reload the saved article before saving.
          <button type="button" className="ml-2 underline" onClick={() => {
            setTitle(post.title); setContent(post.content); setLinkedinFirstComment(post.linkedinFirstComment ?? "");
            setEditorBaseSignature(JSON.stringify({ title: post.title, content: post.content, linkedinFirstComment: post.linkedinFirstComment ?? "" })); setExternalConflict(false); setSaveError(null);
          }}>Reload saved article</button>
        </div>}
        {saveError && <p role="alert" className="w-full text-sm text-red-700">{saveError}</p>}
        <p className="text-xs text-gray-500">
          {contentChanged || blogMetadataChanged
            ? "Content or metadata changed: saving will clear approval."
            : scheduleChanged
              ? "Schedule-only change: approval is preserved."
              : "No unsaved composer changes."}
        </p>
        <button
          className="inline-flex items-center gap-1 rounded-md bg-[#15616d] px-3 py-2 text-sm font-semibold text-white hover:bg-[#104d56] disabled:opacity-50"
          disabled={!canSave || saving || externalConflict}
          onClick={async () => {
            setSaving(true); setSaveError(null);
            try { await props.onSave({
              title,
              content,
              expectedArticleSignature: post.contentFingerprint === undefined ? undefined : editorBaseSignature,
              linkedinFirstComment: post.channelId === "linkedin" ? linkedinFirstComment : undefined,
              scheduledDate,
              scheduledTime,
              timezone,
              blogMetadata: blogMetadataChanged
                ? {
                    blogExcerpt: blogExcerpt.trim(),
                    blogAuthor: blogAuthor.trim(),
                    blogCategory: blogCategory.trim(),
                    blogTags: blogTags,
                    blogSlug: blogSlug.trim(),
                    heroImageUrl:
                      heroImageUrl.trim() || resolvedHeroUrl || undefined,
                    heroImageStorageId,
                    blogPublicationIntent, coverImageAlt,
                  }
                : undefined,
            }); } catch (error) {
              setSaveError(error instanceof Error ? error.message : "Composer changes could not be saved.");
            } finally { setSaving(false); }
          }}
          type="button"
        >
          <Save size={15} />
          Save Composer Changes
        </button>
      </div>
    </section>
  );
}


function Metric(props: { label: string; value: number }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase text-gray-500">{props.label}</p>
      <p className="mt-1 text-2xl font-semibold">{props.value}</p>
    </div>
  );
}

function Badge(props: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-black/5 px-2 py-0.5 text-xs font-medium text-gray-700">
      {props.children}
    </span>
  );
}

function PrStatusBadge(props: { status: "open" | "merged" | "closed" | "draft" }) {
  const styles = {
    open: "bg-sky-100 text-sky-800",
    merged: "bg-emerald-100 text-emerald-800",
    closed: "bg-gray-200 text-gray-700",
    draft: "bg-amber-100 text-amber-800",
  } as const;
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${styles[props.status]}`}
    >
      PR {prStatusLabel(props.status)}
    </span>
  );
}

function KeyValue(props: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-medium text-gray-500">{props.label}</dt>
      <dd className="mt-0.5 break-words text-gray-800">{props.value}</dd>
    </div>
  );
}
