import { focusScheduleFix, ScheduleReviewTrigger, type ScheduleEditorState } from "./ScheduleReview";
import { PostedOutside } from "@/components/feed/PostedOutside";
import { MainCard } from "@/components/shell/MainCard";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { ChannelId } from "@/lib/domain";
import { useQuery } from "convex/react";
import {
  Ban,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  RotateCcw,
  Send,
  Trash2,
} from "lucide-react";
import Link from "next/link";

import {
  type BlogApprovalReview,
  type BlogPublishSnapshot,
  approvalReviewMatchesPost,
  blogPrBlockedReason,
  blogPrReady,
  visualPublicationReviewReason,
} from "./BlogFields";
import { type PersistedCalendarItem, channelLabel, hasLiveBufferProviderPost, hasSubmissionRoute, statusLabel } from "./calendarItem";
import { formatDateTime, formatRangeLabel, formatYMD, itemDelivery, itemWhen } from "./calendarView";
import { Badge, KeyValue, Metric, OpenPrButton, PrStatusBadge } from "./PostDetail";
import type { CalendarState } from "./useCalendarState";
import type { PublishingActions } from "./usePublishingActions";

export function PublishingCalendar({ calendar, actions, devMode, scheduleEditor }: {
  calendar: CalendarState; actions: PublishingActions; devMode: boolean; scheduleEditor?: ScheduleEditorState | null;
}) {
  const {
    selectedItem,
    providerSummary,
    calendarView,
    anchorDate,
    displayTimezone,
    setCalendarAnchor,
    setCalendarView,
    moveCalendar,
    isConvexAuthLoading,
    isConvexAuthenticated,
    loading,
    unavailableSeries,
    visibleItems,
    filtersChanged,
    resetFilters,
    defaults,
    visibleDates,
    itemsByDate,
    outsideByDate,
    today,
    setManualSelectedPostId,
    unscheduledItems,
    rangeItems,
    bufferLiveEnabled,
    bufferLiveGateResolved,
    visualUiEnabled,
  } = calendar;
  const {
    creating,
    createDisabled,
    handleCreateBlankPost,
    bufferLiveBusyPostId,
    openingPrPostIds,
    handleApprove,
    handleCheckPrStatus,
    handleCreatePr,
    handleProviderIntent,
    handleDelete,
    handleSimulate,
  } = actions;
  return (
        <MainCard className={selectedItem ? "order-2 min-w-0 lg:order-1" : undefined}>
            <div className="grid gap-3 border-b border-black/10 p-4 sm:grid-cols-3">
              <Metric label="Not submitted" value={providerSummary.notSubmitted} />
              <Metric label="Queued / publishing" value={providerSummary.queued} /><Metric label="Published" value={providerSummary.published} /><Metric label="Legacy unverified" value={providerSummary.submitted} /><Metric label="Simulated" value={providerSummary.simulated} />
              <Metric label="Needs review" value={providerSummary.needsReview} />
              {Object.keys(outsideByDate).length > 0 && <p className="text-xs text-gray-600 sm:col-span-3">These count posts made in Resonate. Posts you made on LinkedIn itself have a dashed border below.</p>}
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

            {isConvexAuthenticated && !loading && visibleItems.length === 0 && filtersChanged && !Object.keys(outsideByDate).length && (
              <div className="p-4 text-center">
                <p>No posts match your filters.</p>
                <button type="button" className="mt-2 rounded-md border px-3 py-2 text-sm" onClick={resetFilters}>
                  Reset filters
                </button>
              </div>
            )}

            {isConvexAuthenticated && !loading && visibleItems.length === 0 && !filtersChanged && !Object.keys(outsideByDate).length && (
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
                    const dayCount = dayItems.length + (outsideByDate[dateKey]?.length ?? 0);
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
                          {dayCount > 0 && (
                            <span className="rounded-full bg-[#15616d]/10 px-2 py-0.5 text-[11px] font-semibold text-[#15616d]">
                              {dayCount}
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
                        <PostedOutside posts={outsideByDate[dateKey]} timezone={displayTimezone} small={Boolean(selectedItem)} />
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
                          scheduleEditor={scheduleEditor}
                          onScheduleOutcome={actions.setMessage}
                          onScheduleFix={target => {
                            setManualSelectedPostId(item.post._id);
                            window.setTimeout(() => focusScheduleFix(document.querySelector('[aria-label="Publishing item detail"]'), target, item.post.brandId), 0);
                          }}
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
                          onSimulate={handleSimulate}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
        </MainCard>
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
  const scheduledTime = itemWhen(item).time ?? "--:--";
  const providerStatus = itemDelivery(item);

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

function AgendaItem(props: {
  scheduleEditor?: ScheduleEditorState | null;
  onScheduleOutcome?: (sentence: string) => void;
  onScheduleFix: (target: string) => void;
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
  onSimulate: (item: PersistedCalendarItem, retry?: boolean) => void;
}) {
  const { item } = props;
  const post = item.post;
  const targetReview = useQuery(api.publishing.getApprovalReview, props.visualUiEnabled && post.channelId === "corvo-blog" ? { postId: post._id } : "skip");
  const targetVisualHero = Boolean(approvalReviewMatchesPost(post, targetReview) && targetReview?.hasVisuals && !targetReview.blockedReason);
  const reviewReason = visualPublicationReviewReason(post, targetReview, props.visualUiEnabled);
  const intent = item.intent;
  const when = itemWhen(item);
  const providerState = item.providerState;
  const approved = post.approvalState === "approved";
  const providerIntentRecorded = providerState?.status === "cancel-intent-recorded";
  const providerIntentType = post.status === "published" ? "unpublish" : "cancel";
  const existingPrUrl = post.prUrl ?? providerState?.prUrl;
  const retryableAttempt =
    item.lastAttempt?.status === "retryable-failure" ||
    item.lastAttempt?.status === "ambiguous";
  const isLinkedIn = post.channelId === "linkedin";
  const hasRoute = hasSubmissionRoute(item);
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
    props.bufferLiveBusy;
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
          {!showLiveBuffer && <button
            aria-label={`Approve ${post.title}`}
            className="inline-flex items-center gap-1 rounded-md border border-black/15 px-2.5 py-1.5 text-xs font-medium hover:bg-black/5 disabled:opacity-50"
            disabled={approved}
            onClick={() => props.onApprove(post._id)}
            type="button"
          >
            <CheckCircle2 size={14} />
            Approve
          </button>}
          {showLiveBuffer && <ScheduleReviewTrigger postId={post._id} editor={props.scheduleEditor} embedded={false} onOutcome={props.onScheduleOutcome} onFix={target => props.onScheduleFix(target)} />}
          {showSimulate && hasRoute && (
            <button
              className="inline-flex items-center gap-1 rounded-md bg-[#ff7d00] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#dd6d00] disabled:opacity-50"
              disabled={submitDisabled}
              onClick={() => props.onSimulate(item)}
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
          {showSimulate && hasRoute && retryableAttempt && (
            <button
              className="inline-flex items-center gap-1 rounded-md border border-[#15616d]/25 px-2.5 py-1.5 text-xs font-medium text-[#15616d] hover:bg-[#15616d]/10"
              onClick={() => props.onSimulate(item, true)}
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
          value={formatDateTime(when.date, when.time, when.timezone)}
        />
        <KeyValue label="Approval" value={post.approvalState} />
        <KeyValue
          label="Submission status"
          value={itemDelivery(item)}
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
