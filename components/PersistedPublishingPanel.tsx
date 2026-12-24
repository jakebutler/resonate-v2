"use client";

import { useState } from "react";
import Link from "next/link";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { PageContainer } from "@/components/ui/page-container";
import { EmptyState } from "@/components/ui/empty-state";
import type { PersistedCalendarItem } from "./publishing/calendarItem";
import type { ScheduleEditorState } from "./publishing/ScheduleReview";
import { Notice } from "@/components/shell/Notice";
import { PageHeader } from "@/components/shell/PageHeader";
import { WorkspaceLayout } from "@/components/shell/WorkspaceLayout";
import { Button } from "@/components/ui/button";
import { Calendar } from "lucide-react";

import { ArchivedPost } from "./feed/ArchivedPost";
import { visualPublicationReviewReason } from "./publishing/BlogFields";
import { PublishingDetailDrawer, SeriesPostEditor } from "./publishing/PostDetail";
import { PublishingCalendar } from "./publishing/PublishingCalendar";
import { PublishingFilters } from "./publishing/PublishingFilters";
import { useCalendarState } from "./publishing/useCalendarState";
import { usePublishingActions } from "./publishing/usePublishingActions";

export function PersistedPublishingPanel({
  initialPostId,
  initialSeriesId,
  devMode = false,
}: {
  initialPostId?: string;
  initialSeriesId?: string;
  devMode?: boolean;
} = {}) {
  const [scheduleEditor, setScheduleEditor] = useState<ScheduleEditorState | null>(null);
  const calendar = useCalendarState({ initialPostId, initialSeriesId });
  const actions = usePublishingActions(calendar, devMode);
  /** The post whose editor was open before it was archived somewhere else. What was typed in it is still there. */
  const [editing, setEditing] = useState<string>();
  const {
    unavailableSeries,
    defaults,
    newPostBrand,
    selectedItem,
    listedItem,
    loading,
    bufferLiveEnabled,
    bufferLiveGateResolved,
    selectedVisualHero,
    approvalReview,
    visualUiEnabled,
    approvalReviewMatches,
    setManualSelectedPostId,
  } = calendar;
  const {
    message,
    creating,
    createDisabled,
    handleCreateBlankPost,
    handleSeed,
    focusPostId,
    setFocusPostId,
    bufferLiveBusyPostId,
    openingPrPostIds,
    handleApprove,
    handleCheckPrStatus,
    handleCreatePr,
    handleProviderIntent,
    handleDelete,
    handleSimulate,
    handleSaveComposer,
  } = actions;

  const archived = selectedItem?.post.archivedAt !== undefined;
  const selectedId = selectedItem?.post._id;
  if (selectedId !== editing && !archived) setEditing(selectedId);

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
        <PublishingFilters calendar={calendar} />
      }
    >
      <div
        className={
          selectedItem
            ? "grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start"
            : undefined
        }
      >
        <PublishingCalendar calendar={calendar} actions={actions} devMode={devMode} scheduleEditor={scheduleEditor} />
        {selectedItem?.archivedSeriesId ? (
          <Notice>This series is archived. <Link className="underline" href={`/series?seriesId=${selectedItem.archivedSeriesId}`}>Open series</Link></Notice>
        ) : selectedItem && <>
          {archived && <ArchivedPost key={selectedItem.post._id} postId={selectedItem.post._id} />}
          {(!archived || editing === selectedItem.post._id) && <div hidden={archived} className="order-1 min-w-0 lg:order-2">
            {!listedItem && !loading && <p role="status" className="mb-2 text-sm">This post is hidden by your filters.</p>}
            <PublishingDetailDrawer
              scheduleEditor={scheduleEditor}
              onScheduleEditorChange={setScheduleEditor}
              onScheduleOutcome={actions.setMessage}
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
              onSimulate={handleSimulate}
              onSaveComposer={(values) => handleSaveComposer(selectedItem, values)}
            />
          </div>}
        </>}
      </div>
    </WorkspaceLayout>
  );
}

// Opening a dated series part is read-only until the writer chooses to edit or
// review it. Do not start the calendar's workspace setup, filters or seed flow.
export function SeriesPostReview({ seriesId, postId }: { seriesId?: string; postId?: string }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const requested = Boolean(isAuthenticated && seriesId && postId);
  const setup = useQuery(api.seriesSetup.get, requested && seriesId ? { seriesId } : "skip");
  // A post the writer owns can belong to a different series. Require a real
  // sequence entry as well as the campaign, brand and post before showing it.
  // Setup series contain 2–12 parts, so one page covers the whole sequence.
  const entries = useQuery(api.series.entries, setup ? {
    seriesId: setup.series._id, paginationOpts: { cursor: null, numItems: 12 },
  } : "skip") as { page: { kind: string; sequence: number; posts: { post: { _id: string } }[] }[] } | undefined;
  const entry = entries?.page.find(row => row.kind === "sequence" && row.posts.length === 1 && row.posts[0].post._id === postId);
  const item = useQuery(api.publishing.getCalendarItem, requested && postId ? { postId } : "skip") as PersistedCalendarItem | null | undefined;
  const live = useQuery(api.publishing.bufferLiveSubmissionEnabled, requested ? {} : "skip");

  if (isLoading || (requested && (setup === undefined || item === undefined || (setup && !entries)))) {
    return <PageContainer width="narrow"><p role="status">Loading post…</p></PageContainer>;
  }
  if (setup?.series.archivedAt !== undefined || item?.archivedSeriesId)
    return <PageContainer width="narrow"><Notice>This series is archived. <Link className="underline" href={`/series?seriesId=${item?.archivedSeriesId ?? seriesId}`}>Open series</Link></Notice></PageContainer>;
  if (!setup || !entry || !item || item.post._id !== postId || item.post.channelId !== "linkedin" ||
    item.post.sourceCampaignId !== setup.campaignId || item.post.brandId !== setup.basics.brandId) {
    return <PageContainer width="narrow"><EmptyState title="This post is unavailable"
      body="Open the series to find its current posts."
      action={<Link className="text-rs-action underline" href="/series">Back to Series</Link>} /></PageContainer>;
  }
  return <SeriesPostEditor key={item.post._id} item={item} series={setup.series}
    position={entry.sequence} count={setup.basics.partCount} live={live?.enabled} />;
}
