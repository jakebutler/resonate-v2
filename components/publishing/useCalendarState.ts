import { deliverySummary } from "@/lib/deliverySummary";
import { pickNewPostBrand } from "@/lib/newPostDefaults";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { OutsidePost } from "@/components/feed/PostedOutside";
import { parseScheduledDate } from "@/lib/calendarDates";
import { approvalArticleSignature, publicationMetadataSignature } from "@/lib/publicationReview";
import { useConvexAuth, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";

import { visualPanelsEnabled } from "./BlogFields";
import type { PersistedCalendarItem } from "./calendarItem";
import {
  type CalendarView,
  addDays,
  addMonths,
  datesForView,
  fallbackDisplayTimezone,
  formatYMD,
  itemScheduledDate,
  itemWhen,
} from "./calendarView";
import { defaultBrands, defaultPlatforms, defaultStatuses } from "./filterOptions";

export function useCalendarState({ initialPostId, initialSeriesId }: {
  initialPostId?: string; initialSeriesId?: string;
}) {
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
  const bufferLiveGateResolved = bufferLiveGate !== undefined;
  const bufferLiveEnabled = bufferLiveGate?.enabled === true;

  const visibleItems = useMemo(() => noMatches ? [] : (items ?? []).filter((item) => !item.postedCopy), [items, noMatches]);
  const loading = brands === undefined || !seriesResolved || (!noMatches && items === undefined);
  const defaults = useQuery(api.publishing.getNewPostDefaults, isConvexAuthenticated ? {} : "skip");
  const newPostBrand = defaults && pickNewPostBrand({ ...defaults, selectedBrandIds: effectiveBrandFilters });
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
  // Only what the filters still allow: a published LinkedIn post that belongs to no series here.
  const showOutside = isConvexAuthenticated && !noMatches && !seriesFilter &&
    platformFilters.includes("linkedin") && statusFilters.includes("published");
  const outside = useQuery(api.linkedInHistory.published, showOutside ? {
    from: new Date(visibleDates[0]).setHours(0, 0, 0, 0), to: addDays(visibleDates.at(-1)!, 1).setHours(0, 0, 0, 0), brandIds: effectiveBrandFilters,
    timezone: displayTimezone,
  } : "skip");
  const outsideByDate = useMemo(() => {
    const days: Record<string, OutsidePost[]> = {};
    for (const post of outside?.posts ?? []) (days[formatYMD(new Date(post.sentAt))] ??= []).push(post);
    return days;
  }, [outside]);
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
          return `${aDate} ${itemWhen(a).time ?? ""}`.localeCompare(`${bDate} ${itemWhen(b).time ?? ""}`);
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
    // Preserve the panel's existing fallback/editor synchronization in this pure move.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (lookup && fallbackItem === null) setManualSelectedPostId(null);
    if (currentItem !== undefined) {
      setLastItem(previous => previous?.post._id === currentItem?.post._id &&
        previous?.post.updatedAt === currentItem?.post.updatedAt &&
        previous?.route?.kind === currentItem?.route?.kind &&
        previous?.route?.destinationIdentity === currentItem?.route?.destinationIdentity ? previous : currentItem);
    }
  }, [currentItem, lookup, fallbackItem]);
  const selectedItem = currentItem === undefined && lastItem?.post._id === selectedPostId
    ? lastItem : currentItem;
  const visualUiEnabled = visualPanelsEnabled();
  const approvalReview = useQuery(api.publishing.getApprovalReview, visualUiEnabled && isConvexAuthenticated && selectedItem?.post.channelId === "corvo-blog" ? { postId: selectedItem.post._id } : "skip");
  const approvalReviewMatches = Boolean(selectedItem && approvalReview && approvalReview.articleSignature === approvalArticleSignature(selectedItem.post) && approvalReview.metadataSignature === publicationMetadataSignature(selectedItem.post));
  const selectedVisualHero = Boolean(approvalReviewMatches && approvalReview?.hasVisuals && !approvalReview.blockedReason);

  function moveCalendar(direction: -1 | 1) {
    const next =
      calendarView === "month"
        ? addMonths(anchorDate, direction)
        : addDays(anchorDate, direction * 7);
    setCalendarAnchor(formatYMD(next));
  }

  return {
    seriesFilter,
    setSeriesFilter,
    brandFilters,
    setBrandFilters,
    platformFilters,
    setPlatformFilters,
    statusFilters,
    setStatusFilters,
    filtersChanged,
    resetFilters,
    calendarView,
    setCalendarView,
    calendarAnchor,
    setCalendarAnchor,
    setManualSelectedPostId,
    isConvexAuthenticated,
    isConvexAuthLoading,
    brands,
    seriesList,
    activeSeries,
    seriesResolved,
    unavailableSeries,
    effectiveBrandFilters,
    noMatches,
    items,
    bufferLiveGateResolved,
    bufferLiveEnabled,
    visibleItems,
    loading,
    defaults,
    newPostBrand,
    anchorDate,
    displayTimezone,
    visibleDates,
    itemsByDate,
    outsideByDate,
    /** Nothing was posted here, as far as we know. False while the posts from LinkedIn are still being read. */
    noOutside: !showOutside || outside?.posts.length === 0,
    unscheduledItems,
    rangeItems,
    providerSummary,
    today,
    selectedPostId,
    listedItem,
    selectedItem,
    visualUiEnabled,
    approvalReview,
    approvalReviewMatches,
    selectedVisualHero,
    moveCalendar
  };
}

export type CalendarState = ReturnType<typeof useCalendarState>;
