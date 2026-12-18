"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useAction, useMutation, useQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Panel } from "@/components/ui/panel";
import { List } from "@/components/ui/list";
import { Notice } from "@/components/ui/notice";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { humanizerStatus } from "@/lib/humanizer/revision";
import { DraftProgress } from "./DraftProgress";
import { DraftPartEditor } from "./DraftPartEditor";
import { draftingRefusal, isAccessRefusal, money, recoveryFor, type DraftingData, type DraftingRefusal } from "./draftingCopy";
import { voiceHref, type SetupStepProps } from "./types";

export type DraftsStepProps = SetupStepProps & {
  launchError?: DraftingRefusal | null;
  launching?: boolean;
  launchPriorRun?: string | null;
  onSources?: () => void | Promise<void>;
  onClearLaunchError?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
};
const control = "min-h-11 h-auto max-w-full whitespace-normal";
export function DraftsStep(props: DraftsStepProps) {
  return <DraftsWorkspace key={props.setup.campaignId} {...props} />;
}
function DraftsWorkspace({ setup, onNext, onBack, modelActionsDisabled, launchError, launching = false, launchPriorRun, onSources, onClearLaunchError, onDirtyChange }: DraftsStepProps) {
  const campaignId = setup.campaignId;
  const startDrafts = useAction(api.seriesDrafting.draftParts);
  const reopen = useMutation(api.seriesDrafting.reopenUndraftedOutline);
  const [refreshKey, setRefreshKey] = useState(0);
  const queries = useMemo(() => ({ drafting: { query: api.seriesDrafting.getDrafting, args: { campaignId, refreshKey } } }), [campaignId, refreshKey]);
  const { drafting } = useQueries(queries);
  const data = drafting instanceof Error ? undefined : drafting as DraftingData | undefined;
  const [selected, setSelected] = useState<string | null>(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("part"));
  const [editorDirty, setEditorDirty] = useState(false);
  const [pending, setPending] = useState<{ token: number; priorRun: string | null } | null>(null);
  const [navigating, setNavigating] = useState(false);
  const [error, setError] = useState<DraftingRefusal | null>(null);
  const [navigationError, setNavigationError] = useState("");
  const operation = useRef(0);
  const navigationInFlight = useRef(false);
  const startInFlight = useRef<{ token: number; priorRun: string | null } | null>(null);
  const restoreFocus = useRef<string | null>(null);
  const active = useRef(true);
  const opens = useRef(new Map<string, HTMLButtonElement>());
  const reasonId = useId();
  // Date.now-based queries do not invalidate themselves. A new query identity
  // at the server's lease deadline reads the server clock again, without writes.
  useEffect(() => {
    if (!data?.effectiveRunning || data.leaseUntil === null) return;
    const timer = window.setTimeout(() => setRefreshKey(key => key + 1), Math.max(1, data.leaseUntil - data.serverNow + 1));
    return () => window.clearTimeout(timer);
  }, [data?.effectiveRunning, data?.leaseUntil, data?.serverNow]);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    const pop = () => { if (!editorDirty) setSelected(new URLSearchParams(window.location.search).get("part")); };
    window.addEventListener("popstate", pop); return () => window.removeEventListener("popstate", pop);
  }, [editorDirty]);
  useEffect(() => {
    if (selected === null && restoreFocus.current) { opens.current.get(restoreFocus.current)?.focus(); restoreFocus.current = null; }
  }, [selected]);
  const awaitingClaim = pending !== null && (data?.latestRun?.runId ?? null) === pending.priorRun;
  const launch = useRef<{ priorRun: string | null; claimed: boolean } | null>(null);
  if (!launching) launch.current = null;
  else if (data) {
    launch.current ??= { priorRun: launchPriorRun === undefined ? data.latestRun?.runId ?? null : launchPriorRun, claimed: false };
    if ((data.effectiveRunning && data.activeRun?.kind === "drafts") || (data.latestRun?.runId ?? null) !== launch.current.priorRun) launch.current.claimed = true;
  }
  const launchPending = launching && !launch.current?.claimed;
  const starting = awaitingClaim || launchPending;
  const running = data?.effectiveRunning ?? false;
  const refusal = data ? starting && !isAccessRefusal(data.refusal?.code) ? null : draftingRefusal(data, error ?? launchError) : null;
  const accessRefused = drafting instanceof Error || isAccessRefusal(refusal?.code);
  const wasAccessRefused = useRef(false);
  if (accessRefused && !wasAccessRefused.current) {
    operation.current++; startInFlight.current = null;
    setSelected(null); setEditorDirty(false); setPending(null); setError(null);
  }
  wasAccessRefused.current = accessRefused;
  useEffect(() => { onDirtyChange?.(editorDirty && !accessRefused); }, [editorDirty, accessRefused, onDirtyChange]);
  useEffect(() => {
    if (!accessRefused) return;
    const url = new URL(window.location.href); url.searchParams.delete("part");
    window.history.replaceState(window.history.state, "", url);
  }, [accessRefused]);
  const recovery = refusal && recoveryFor(refusal.code);
  const parts = accessRefused ? [] : data?.parts ?? [];
  const openPart = parts.find(row => row.partId === selected);
  const firstBlock = data?.notes.find(note => note.blocks);
  const reason = editorDirty ? "Save your changes or close the part before continuing." : running || starting
    ? "Wait for drafting to finish before choosing dates." : !data ? "Loading drafts…" : !parts.length
      ? "Draft the parts before choosing dates." : data.blocked ? firstBlock?.message ?? "Fix the marked parts before choosing dates." : "";
  function address(partId: string | null) {
    const url = new URL(window.location.href);
    if (partId) url.searchParams.set("part", partId); else url.searchParams.delete("part");
    window.history.replaceState(window.history.state, "", url);
    setSelected(partId);
  }
  function close() {
    restoreFocus.current = selected; address(null); setEditorDirty(false);
  }
  async function draft() {
    if (!data || running || starting || (startInFlight.current && startInFlight.current.priorRun === (data.latestRun?.runId ?? null)) || navigationInFlight.current || modelActionsDisabled || parts.length || data.budgetRefusal || accessRefused) return;
    const token = ++operation.current;
    startInFlight.current = { token, priorRun: data.latestRun?.runId ?? null }; setPending(startInFlight.current);
    setError(null); onClearLaunchError?.();
    try {
      const result = await startDrafts({ campaignId });
      if (active.current && operation.current === token && !result.ok) setError(result);
    } catch { if (active.current && operation.current === token) setError({ code: "drafting-interrupted", message: "The drafting answer did not reach this page. Check the saved progress before trying again." }); }
    finally {
      if (active.current && operation.current === token) { setPending(null); setRefreshKey(key => key + 1); }
      if (startInFlight.current?.token === token) startInFlight.current = null;
    }
  }
  async function navigate(to: "next" | "back" | "sources" | "recover") {
    if (navigationInFlight.current || editorDirty || (to === "next" && reason)) return;
    navigationInFlight.current = true; setNavigating(true); setNavigationError("");
    try {
      if (to === "recover") {
        if (!data?.canReopenUndraftedOutline || running || starting) return;
        const result = await reopen({ campaignId });
        if (!active.current) return;
        if (!result.ok) { setNavigationError(result.message); return; }
      }
      await (to === "next" ? onNext() : to === "sources" ? onSources?.() : onBack());
    } catch { if (active.current) setNavigationError("This step could not be saved. Try again."); }
    finally { navigationInFlight.current = false; if (active.current) setNavigating(false); }
  }
  const currentPart = data?.activeRun?.partsStarted ?? data?.activeRun?.callsMade ?? 0;
  const costLine = data && `Up to ${money(data.draftingEstimateCents)} to draft all ${data.partCount} parts, including one possible edit per part. ${money(data.spentCents)} spent of a ${money(data.limitCents)} limit.`;
  return <div className="space-y-5">
    {accessRefused ? <Notice tone="danger" action={onSources && <Button className={control} variant="secondary" disabled={navigating} onClick={() => void navigate("sources")}>Sources</Button>}>
      {refusal?.message ?? "You don't have access to one of the sources of this series."}
    </Notice> : !data ? <p role="status">Loading drafts…</p> : <>
      {running || starting ? <Notice><p>{running && data.activeRun?.kind === "drafts" ? `Drafting part ${Math.max(1, Math.min(currentPart, data.partCount))} of ${data.partCount}…` : running ? "Writing the outline…" : "Starting drafts…"}</p><p>You can leave this step and return to see the progress.</p></Notice> : refusal && recovery ? <Notice tone="danger" action={<>
        {recovery.retry && <Button className={control} disabled={modelActionsDisabled || navigating} onClick={() => void draft()}>Try again</Button>}
        {recovery.voice && <a className="inline-flex min-h-11 items-center text-rs-action underline" href={voiceHref(setup.basics.brandId, setup.series._id)}>Voice</a>}
        {recovery.outline && <Button className={control} variant="secondary" disabled={!data.canReopenUndraftedOutline || navigating} onClick={() => void navigate("recover")}>Edit outline</Button>}
      </>}>
        <p>{refusal.message}</p>
        {recovery.retry && !refusal.message.includes("Nothing was saved.") && <p>Nothing was saved.</p>}
        {refusal.code === "drafting-not-set-up" && <p>Drafting needs to be set up on this server.</p>}
        {refusal.code === "over-limit" && <><p>This series has reached its drafting limit.</p><p>{money(data.spentCents)} spent of a {money(data.limitCents)} limit. Reopening the outline or removing a source does not restore spent budget.</p></>}
      </Notice> : !parts.length && <EmptyState title="Nothing drafted yet" body={costLine} action={<Button className={control} disabled={modelActionsDisabled || navigating || data.planStatus !== "accepted"} onClick={() => void draft()}>Draft all {data.partCount} parts</Button>} />}
      {(running || starting) && data.activeRun?.kind !== "outline" && !parts.length && <DraftProgress
        total={data.partCount} current={running ? currentPart : 0} statuses={data.previewStatuses} previews={running ? data.previews ?? [] : []} />}
      {refusal && recovery?.outline && !data.canReopenUndraftedOutline && data.reopenRefusal && <p className="text-rs-ink-muted">{data.reopenRefusal.message}</p>}
      {parts.length > 0 && <Panel title={`${parts.length} of ${data.partCount} drafted`}>
        <List aria-label="Drafts">{parts.map(row => <li key={row.partId} aria-current={selected === row.partId ? "true" : undefined}
          className={`space-y-2 px-4 py-3 ${selected === row.partId ? "border-l-4 border-rs-action bg-rs-action-soft" : ""}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1"><p className="text-rs-sm text-rs-ink-muted">Part {row.part.seq} of {data.partCount}
              {row.post.humanizer && !row.post.editedAt && !(selected === row.partId && editorDirty) &&
                <span className="ml-2">{humanizerStatus(row.post.humanizer)}</span>}
              {selected === row.partId && editorDirty ? <span className="ml-2 font-medium text-rs-attention">Unsaved changes</span> :
                row.post.editedAt && <span className="ml-2 font-medium text-rs-action">Edited</span>}</p><h3 className="font-medium">{row.post.title}</h3><p className="line-clamp-3 whitespace-pre-wrap text-rs-ink-muted">{row.post.content}</p></div>
            <Button className={control} variant="secondary" ref={button => { if (button) opens.current.set(row.partId, button); else opens.current.delete(row.partId); }} aria-expanded={selected === row.partId} disabled={editorDirty || selected === row.partId}
              onClick={() => address(row.partId)}>{selected === row.partId ? "Editing" : "Open"}</Button>
          </div>
          {data.notes.filter(note => note.partId === row.partId).map((note, index) => <p key={`${note.code}-${index}`} className={note.blocks ? "text-rs-attention" : "text-rs-ink-muted"}>{note.blocks && <span className="mr-2 font-medium">Fix before scheduling</span>}{note.message}</p>)}
        </li>)}</List>
      </Panel>}
      {openPart && <DraftPartEditor postId={openPart.post._id} campaignId={campaignId} onClose={close} onDirtyChange={setEditorDirty} />}
      {selected && !openPart && <Notice tone="attention" action={<Button className={control} variant="secondary" onClick={close}>Close</Button>}>This part is not available in this series.</Notice>}
    </>}
    {navigationError && <Notice tone="danger">{navigationError}</Notice>}
    <div className="flex flex-wrap items-center gap-3">
      <Button className={control} variant="secondary" disabled={navigating || editorDirty} onClick={() => void navigate("back")}>Back</Button>
      <Button className={control} disabled={navigating || !!reason || accessRefused} aria-describedby={reason ? reasonId : undefined} onClick={() => void navigate("next")}>Choose dates</Button>
      {reason && <p id={reasonId} className="text-rs-sm text-rs-ink-muted">{reason}</p>}
    </div>
  </div>;
}
