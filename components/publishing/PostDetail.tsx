import { focusScheduleFix, ScheduleReviewTrigger, standingWords, type ScheduleEditorState } from "./ScheduleReview";
import { useComposerSave, type ComposerValues } from "./usePublishingActions";
import { ArticleDependencyPanel } from "../ArticleDependencyPanel";
import { BufferDestinationPanel } from "../BufferDestinationPanel";
import { DeliveryReceiptPanel } from "../DeliveryReceiptPanel";

import { MarkdownPreview } from "@/components/shell/MarkdownPreview";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { BRANDS } from "@/lib/domain";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { StatusPill } from "@/components/ui/status-pill";
import { Panel } from "@/components/ui/panel";
import { Notice } from "@/components/ui/notice";
import { useQuery } from "convex/react";
import { Ban, CheckCircle2, ExternalLink, FileText, History, RotateCcw, Send, Trash2, X } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { type BlogPublishSnapshot, blogPrBlockedReason, blogPrReady } from "./BlogFields";
import { type PersistedCalendarItem, channelLabel, hasLiveBufferProviderPost, hasSubmissionRoute, statusLabel } from "./calendarItem";
import { formatDateTime, formatTimestamp, itemDelivery, itemWhen } from "./calendarView";
import { PersistedPostComposer } from "./PostComposer";

function prStatusLabel(status?: string) {
  if (!status) return "Unknown";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function renderJson(value: unknown) {
  if (value === undefined || value === null) return "No response stored.";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

type DetailPanelTab = "compose" | "preview";

export function PublishingDetailDrawer(props: {
  scheduleEditor?: ScheduleEditorState | null;
  onScheduleEditorChange?: (state: ScheduleEditorState | null) => void;
  onScheduleOutcome?: (sentence: string) => void;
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
  onSimulate: (item: PersistedCalendarItem, retry?: boolean) => void;
  onSaveComposer: (values: ComposerValues) => Promise<boolean>;
}) {
  const drawer = useRef<HTMLElement>(null);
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
  const when = itemWhen(item);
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
    <aside ref={drawer}
      aria-label="Publishing item detail"
      className="relative flex max-h-[calc(100vh-5rem)] flex-col overflow-hidden rounded-lg border border-black/10 bg-white shadow-sm lg:sticky lg:top-4"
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
              {formatDateTime(when.date, when.time, when.timezone)}
              {" · "}
              {itemDelivery(item)}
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
            {isLinkedIn && <><BufferDestinationPanel brandId={post.brandId} post={post} hideReview={showLiveBuffer}/><DeliveryReceiptPanel postId={post._id}/></>}
            <PersistedPostComposer
              embedded
              onScheduleEditorChange={showLiveBuffer ? props.onScheduleEditorChange : undefined}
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
                  value={formatDateTime(when.date, when.time, when.timezone)}
                />
                <KeyValue label="Approval" value={post.approvalState} />
                <KeyValue
                  label="Submission status"
                  value={itemDelivery(item)}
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
          {!showLiveBuffer && <button
            aria-label={`Approve ${post.title}`}
            className="inline-flex items-center gap-1 rounded-md border border-black/15 px-3 py-2 text-sm font-medium hover:bg-black/5 disabled:opacity-50"
            disabled={approved || Boolean(props.approvalBlockedReason) || Boolean(publishSnapshot?.articleChanged)}
            title={props.approvalBlockedReason}
            onClick={() => props.onApprove(post._id)}
            type="button"
          >
            <CheckCircle2 size={15} />
            Approve
          </button>}
          {showLiveBuffer && <ScheduleReviewTrigger postId={post._id} editor={props.scheduleEditor} embedded={true} onOutcome={props.onScheduleOutcome} onFix={target => focusScheduleFix(drawer.current, target, post.brandId)} />}
          {isLinkedIn && hasRoute && props.bufferLiveGateResolved && !props.bufferLiveEnabled && !props.devMode && (
            <p className="w-full text-xs text-gray-500" role="note">Live sending is turned off.</p>
          )}
          {showSimulate && hasRoute && (
            <button
              className="inline-flex items-center gap-1 rounded-md bg-[#ff7d00] px-3 py-2 text-sm font-semibold text-white hover:bg-[#dd6d00] disabled:opacity-50"
              disabled={submitDisabled}
              onClick={() => props.onSimulate(item)}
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
          {showSimulate && hasRoute && retryableAttempt && (
            <button
              className="inline-flex items-center gap-1 rounded-md border border-[#15616d]/25 px-3 py-2 text-sm font-medium text-[#15616d] hover:bg-[#15616d]/10"
              onClick={() => props.onSimulate(item, true)}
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

export function OpenPrButton(props: {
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

export function Metric(props: { label: string; value: number }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase text-gray-500">{props.label}</p>
      <p className="mt-1 text-2xl font-semibold">{props.value}</p>
    </div>
  );
}

export function Badge(props: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-black/5 px-2 py-0.5 text-xs font-medium text-gray-700">
      {props.children}
    </span>
  );
}

export function PrStatusBadge(props: { status: "open" | "merged" | "closed" | "draft" }) {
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

export function KeyValue(props: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-medium text-gray-500">{props.label}</dt>
      <dd className="mt-0.5 break-words text-gray-800">{props.value}</dd>
    </div>
  );
}

/** What the server says about sending this post. Time alone ends a confirmation, so one that stands is asked about again. */
function useSending(postId: Id<"v2Posts">, asks: boolean) {
  const [refreshKey, setRefreshKey] = useState(0);
  const read = useQuery(api.publishReadiness.getPublishReadiness, asks ? { postId, refreshKey } : "skip");
  const [last, setLast] = useState(read);
  if (read !== undefined && read !== last) setLast(read);
  const known = asks ? read ?? last : undefined;
  const stands = Boolean(known?.confirmation?.stands);
  useEffect(() => {
    if (!stands) return;
    const timer = window.setInterval(() => setRefreshKey(key => key + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [stands]);
  return known;
}

export function SeriesPostEditor({ item, series, position, count, live }: {
  item: PersistedCalendarItem;
  series: Doc<"postSeries">;
  position: number;
  count: number;
  live?: boolean;
}) {
  const { post, providerState } = item;
  const root = useRef<HTMLElement>(null);
  const [editor, setEditor] = useState<ScheduleEditorState | null>(null);
  const [outcome, setOutcome] = useState("");
  const [accountOpen, setAccountOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const save = useComposerSave(() => setSaved(true));
  const brand = BRANDS.find(brand => brand.id === post.brandId)?.name;
  const dirty = Boolean(editor?.unsavedChanges);

  function fix(target: string) {
    if (target.startsWith("bufferLive.") || target.startsWith("bufferDestinations.")) {
      setAccountOpen(true);
      window.setTimeout(() => focusScheduleFix(root.current, target, post.brandId), 0);
    } else focusScheduleFix(root.current, target, post.brandId);
  }

  // A local date or even a "scheduled" post status is not proof of a send.
  // Ask what Schedule review asks: what came of an earlier attempt, and whether
  // the owner confirmed it, because then it goes out without another click.
  const attempted = item.attemptCount > 0 || Boolean(providerState?.providerPostId) ||
    Boolean(providerState?.status && providerState.status !== "not-submitted");
  const asks = attempted || Boolean(live);
  const prior = useSending(post._id, asks);
  const confirmed = prior?.recovery?.outcome === "scheduled";
  const posted = Boolean(item.postedAt);
  const standing = prior?.confirmation;
  const waits = Boolean(standing?.stands);
  const status = posted ? "Published"
    : confirmed ? (providerState?.status === "published" ? "Published" : "Scheduled")
    : waits ? (standing!.sentence ? "Cannot go out" : "Confirmed")
    : attempted ? "Check status" : asks && prior === undefined ? "Checking" : "Draft";

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    function protectLink(event: MouseEvent) {
      if (!(event.target instanceof Element) || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest<HTMLAnchorElement>('a[href]');
      if (!link || link.target === "_blank") return;
      if (!window.confirm("Leave without saving your changes?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", protectLink, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", protectLink, true);
    };
  }, [dirty]);

  return (
    <PageContainer width="narrow">
      <PageHeader title={series.title}
        back={{ href: `/series?seriesId=${encodeURIComponent(series._id)}`, label: "Back to series" }}
        description={`Part ${position} of ${count} · ${brand} · LinkedIn`} />
      <main ref={root} aria-label="Review series post" className="min-w-0 space-y-4">
        <Panel title={post.title} actions={<StatusPill tone={posted || confirmed ? "success" : waits ? (standing!.sentence ? "attention" : "action") : "neutral"}>{status}</StatusPill>}>
          <PersistedPostComposer
            embedded
            item={item}
            focusContent={false}
            onContentFocused={() => {}}
            onSave={values => save(item, values)}
            onScheduleEditorChange={setEditor}
            seriesReview={{ saved, readOnly: posted || confirmed || hasLiveBufferProviderPost(providerState) }}
          />
          <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-rs-line pt-4">
            {live === undefined ? <p role="status">Checking scheduling access…</p>
              : !live ? <Notice tone="attention">Live sending is turned off. You can still save a draft.</Notice>
              : <>
                <p className="min-w-48 flex-1 text-rs-md text-rs-ink-muted">
                  {posted ? "You posted this yourself on LinkedIn."
                    : waits ? standingWords(standing!)
                    : attempted ? "Check the result of the earlier scheduling request."
                    : prior === undefined ? "Checking whether this goes out…"
                    : `This date is only a plan. ${standing?.sentence ?? "Review the post, account and time before you confirm."}`}
                </p>
                <ScheduleReviewTrigger
                  postId={post._id}
                  label={waits ? "Review it again" : posted || attempted ? "View status" : "Schedule…"}
                  editor={editor}
                  onFix={fix}
                  onOutcome={setOutcome}
                />
              </>}
          </div>
          {outcome && !dirty && <Notice className="mt-4">{outcome}</Notice>}
        </Panel>
        <details className="space-y-3 text-rs-md" open={accountOpen} onToggle={event => setAccountOpen(event.currentTarget.open)}>
          <summary className="cursor-pointer font-medium text-rs-action">LinkedIn account and queue limits</summary>
          {accountOpen && <>
            <BufferDestinationPanel brandId={post.brandId} post={post} hideReview />
            <a className="inline-block text-rs-action underline"
              href={`/queue?brandId=${encodeURIComponent(post.brandId)}&section=limits`}>Change the queue limit</a>
            {attempted && <DeliveryReceiptPanel postId={post._id} />}
          </>}
        </details>
        <ArticleDependencyPanel postId={post._id} linkedOnly />
      </main>
    </PageContainer>
  );
}
