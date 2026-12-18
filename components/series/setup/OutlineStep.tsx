"use client";

import { corvoWritingIssue } from "@/lib/corvoWriting";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAction, useMutation, useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { parseCorpusCitation } from "@/lib/campaignGrounding";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { List } from "@/components/ui/list";
import { Notice } from "@/components/ui/notice";
import { EmptyState } from "@/components/ui/empty-state";
import { voiceHref, type SetupStepProps } from "./types";

type Plan = FunctionReturnType<typeof api.shapes.getCampaignShape>;
type Cost = FunctionReturnType<typeof api.seriesDrafting.getDraftingCost>;
type Drafting = FunctionReturnType<typeof api.seriesDrafting.getDrafting>;
type Page = FunctionReturnType<typeof api.seriesSources.listSourcePassages>;
type Part = Plan["slots"][number];
type Refusal = { code: string; message: string };
type FieldName = "title" | "angle";
type Edit = { values: Partial<Record<FieldName, string>>; dirty: Partial<Record<FieldName, boolean>>; errors: Partial<Record<FieldName, string>> };
export type OutlineStepProps = SetupStepProps & {
  onDirtyChange?: (dirty: boolean) => void;
  registerBeforeNavigate?: (flush: (() => Promise<boolean>) | null) => void;
  onReopen?: () => Promise<void>;
  onAccepted?: (priorRun?: string | null) => Promise<void>;
};
const control = "min-h-11 h-auto max-w-full whitespace-normal";
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const accessMessage = "You don't have access to one of the sources of this series.";
const pageKey = (source: string, cursor: string | null) => JSON.stringify([source, cursor]);
function serverError(error: unknown) {
  const raw = error instanceof Error ? error.message : "";
  const known = raw.match(/Part \d+ (?:title must be at most 200 characters\.|angle must be at most 600 characters\.|needs a title\.|is invalid\.)/);
  if (known) return known[0];
  for (const message of [accessMessage, "You don't have access to edit this brand.", "A series needs 2 to 12 parts.", "All parts must use one channel and the same format.", "The outline revision is missing."]) {
    if (raw.includes(message)) return message;
  }
  return "The outline could not be saved. Try again.";
}
function refused(result: unknown): Refusal | null {
  return result && typeof result === "object" && "ok" in result && result.ok === false && "message" in result
    ? { code: "code" in result ? String(result.code) : "refused", message: String(result.message) } : null;
}

export function OutlineStep(props: OutlineStepProps) {
  return <OutlineWorkspace key={props.setup.campaignId} {...props} />;
}
function OutlineWorkspace({ setup, modelActionsDisabled, onNext, onBack, onReopen, onAccepted, registerBeforeNavigate, onDirtyChange }: OutlineStepProps) {
  const campaignId = setup.campaignId;
  const proposeOutline = useAction(api.seriesDrafting.proposeOutline);
  const updateSlot = useMutation(api.shapes.updateSlot);
  const moveSlot = useMutation(api.shapes.moveSlot);
  const addPart = useMutation(api.shapes.addPart);
  const removePart = useMutation(api.shapes.removePart);
  const acceptShape = useMutation(api.shapes.acceptShape);
  const reopenOutline = useMutation(api.seriesDrafting.reopenUndraftedOutline);
  const [refreshKey, setRefreshKey] = useState(0);
  const [manual, setManual] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [proposing, setProposing] = useState(false);
  const [message, setMessage] = useState<Refusal | null>(null);
  const [replace, setReplace] = useState(false);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [cursors, setCursors] = useState<Record<string, (string | null)[]>>({});
  const [, renderEdits] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const edits = useRef<Record<string, Edit>>({});
  const changed = useRef(false);
  const proposedHere = useRef(false);
  const pendingSave = useRef<Promise<boolean> | null>(null);
  const operation = useRef(false);
  const operationToken = useRef(0);
  const proposalToken = useRef(0);
  const proposalSawRun = useRef(false);
  const active = useRef(true);
  const accessible = useRef(true);
  const focusPart = useRef<{ id: string; previousOrder: string; moved: boolean } | null>(null);
  const titleInputs = useRef(new Map<string, HTMLInputElement>());
  const reasonId = useId();
  const queries = useMemo(() => ({
    plan: { query: api.shapes.getCampaignShape, args: { campaignId } },
    cost: { query: api.seriesDrafting.getDraftingCost, args: { campaignId, refreshKey } },
    drafting: { query: api.seriesDrafting.getDrafting, args: { campaignId, refreshKey } },
    ...Object.fromEntries(Object.entries(cursors).flatMap(([sourceId, pages]) => pages.map(cursor => [pageKey(sourceId, cursor), {
      query: api.seriesSources.listSourcePassages,
      args: { campaignId, sourceId: sourceId as Id<"corpora">, ...(cursor === null ? {} : { cursor }) },
    }]))),
  }), [campaignId, refreshKey, cursors]);
  const results = useQueries(queries);
  const plan = results.plan as Plan | Error | undefined;
  const cost = results.cost as Cost | Error | undefined;
  const drafting = results.drafting as Drafting | Error | undefined;
  const pages = results as Record<string, Page | Error | undefined>;
  const queryError = Object.values(results).find(result => result instanceof Error) as Error | undefined;
  const accessRefused = message?.code.includes("access") || (cost && !(cost instanceof Error) && cost.refusal?.code.includes("access")) ||
    (drafting && !(drafting instanceof Error) && drafting.refusal?.code.includes("access"));
  const inaccessible = !!queryError || !!accessRefused;
  accessible.current = !inaccessible;
  const wasInaccessible = useRef(false);
  // Keep page subscriptions: a revoked passage must keep the whole view hidden.
  if (inaccessible && !wasInaccessible.current) {
    edits.current = {}; changed.current = false; proposalToken.current++;
    setExpanded({}); setReplace(false); setRemoveId(null); setProposing(false);
  }
  wasInaccessible.current = inaccessible;
  const data = plan && !(plan instanceof Error) ? plan : undefined;
  const pricing = cost && !(cost instanceof Error) ? cost : undefined;
  const recovery = drafting && !(drafting instanceof Error) ? drafting : undefined;
  const parts = useMemo(() => data?.slots ?? [], [data?.slots]);
  const order = parts.map(part => part.partId ?? part._id).join(",");
  const accepted = data?.shape?.status === "accepted";
  const effectiveRunning = !!(pricing?.effectiveRunning || recovery?.effectiveRunning);
  const expired = !effectiveRunning && pricing?.latestRun?.kind === "outline" &&
    (pricing.latestRun.reason === "expired" || (pricing.latestRun.status === "running" && pricing.leaseUntil !== null && pricing.leaseUntil <= pricing.serverNow));
  // Once a live run has been observed, its server lease determines the writing
  // state. An action still awaiting transport cannot lock out explicit recovery.
  const writing = effectiveRunning || (proposing && !proposalSawRun.current);
  const locked = busy || saving || writing;
  const text = (part: Part, field: FieldName) => edits.current[part.partId ?? part._id]?.values[field] ?? part[field] ?? "";
  const failed = Object.values(edits.current).some(edit => Object.values(edit.errors).some(Boolean));
  const missingTitle = parts.findIndex(part => !text(part, "title").trim());
  const titleIssues = parts.map(part => corvoWritingIssue(setup.basics.brandId, text(part, "title")));
  const blockedTitle = titleIssues.findIndex(issue => issue?.blocks);
  const latest = pricing?.latestRun;
  const connectionFailure = !accepted && !writing && latest?.kind === "outline" && latest.status === "failed" &&
    latest.reason === "drafting-auth-failed" && latest.message
    ? { code: latest.reason, message: latest.message } : null;
  // A subscription can observe our own claim before the action returns.
  // The lease and the synchronous click guard already prevent a second run.
  const costRefusal = pricing?.refusal?.code === "already-running" ? null : pricing?.refusal;
  const refusal = (message?.code === "already-running" && writing ? null : message) ?? costRefusal ?? connectionFailure;
  const noVoice = pricing?.voice === null;
  const commonReason = !pricing ? "Loading drafting details…" : modelActionsDisabled
    ? "Choose a voice and finish setting up drafting to continue." : noVoice
      ? pricing.refusal?.message ?? "Choose a voice to continue." : !pricing.draftingSetUp ? "Drafting is not set up yet." : "";
  const modelReason = costRefusal?.message ?? commonReason;
  const draftReason = !pricing || !recovery ? "Loading drafting details…" : missingTitle >= 0 ? `Part ${missingTitle + 1} needs a title.` :
    blockedTitle >= 0 ? `Edit the title of part ${blockedTitle + 1} before drafting.` :
    failed ? "Save the changes before drafting." : saving ? "Saving the outline…" : writing ? "An outline or drafts are being written." :
    recovery.refusal?.message ?? recovery.budgetRefusal?.message ?? commonReason;

  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (!effectiveRunning || !pricing?.leaseUntil) return;
    const delay = Math.max(1, pricing.leaseUntil - pricing.serverNow + 1);
    const timer = setTimeout(() => setRefreshKey(key => key + 1), delay);
    return () => clearTimeout(timer);
  }, [effectiveRunning, pricing?.leaseUntil, pricing?.serverNow, refreshKey]);
  useEffect(() => {
    if (effectiveRunning) {
      proposalSawRun.current = true;
      setMessage(current => current?.code === "already-running" ? null : current);
    }
  }, [effectiveRunning]);
  useEffect(() => {
    const target = focusPart.current;
    if (!target || order === target.previousOrder || busy || saving) return;
    const input = titleInputs.current.get(target.id);
    if (input) {
      input.focus(); focusPart.current = null;
      if (target.moved) {
        const index = parts.findIndex(part => (part.partId ?? part._id) === target.id);
        // This is announced from the live server order, never a guessed order.
        const timer = setTimeout(() => setAnnouncement(`Moved to part ${index + 1} of ${parts.length}.`), 0);
        return () => clearTimeout(timer);
      }
    }
  }, [order, parts, busy, saving]);
  // Load only the pages needed to resolve the displayed references. Every page
  // remains subscribed, so access loss on an earlier page clears the whole view.
  useEffect(() => {
    if (inaccessible) return;
    const next: Record<string, (string | null)[]> = {};
    for (const part of parts) {
      if (!expanded[part.partId ?? part._id]) continue;
      for (const citation of part.excerptCitations ?? []) {
        const parsed = parseCorpusCitation(citation);
        if (!parsed) continue;
        const source = parsed.corpusId;
        const loaded = cursors[source];
        if (!loaded) { next[source] = [null]; continue; }
        const found = loaded.some(cursor => {
          const page = pages[pageKey(source, cursor)];
          return page && !(page instanceof Error) && page.passages.some(passage => passage.citation === citation);
        });
        const last = pages[pageKey(source, loaded[loaded.length - 1])];
        if (!found && last && !(last instanceof Error) && last.hasMore && last.nextCursor && !loaded.includes(last.nextCursor)) next[source] = [...loaded, last.nextCursor];
      }
    }
    if (!Object.keys(next).length) return;
    const timer = setTimeout(() => setCursors(current => ({ ...current, ...next })), 0);
    return () => clearTimeout(timer);
  }, [parts, expanded, cursors, pages, inaccessible]);

  const flush = useCallback(async (): Promise<boolean> => {
    const hasDirty = () => Object.values(edits.current).some(edit => Object.values(edit.dirty).some(Boolean));
    if (!hasDirty()) return true;
    if (pendingSave.current) { if (!await pendingSave.current) return false; return flush(); }
    if (!data?.shape || inaccessible || !active.current) return false;
    if (Object.values(edits.current).some(edit => Object.values(edit.errors).some(Boolean))) return false;
    const shapeId = data.shape._id;
    const dirtyParts = parts.filter(part => Object.values(edits.current[part.partId ?? part._id]?.dirty ?? {}).some(Boolean));
    if (!dirtyParts.length) return true;
    setSaving(true);
    const task = (async () => {
      for (const part of dirtyParts) {
        if (!active.current || !accessible.current) return false;
        const edit = edits.current[part.partId ?? part._id];
        const fields = (["title", "angle"] as const).filter(field => edit.dirty[field]);
        const values = Object.fromEntries(fields.map(field => [field, edit.values[field]]));
        try {
          const result = await updateSlot({ shapeId, slotId: part._id, ...values });
          if (!active.current || !accessible.current) return false;
          const refusal = refused(result); if (refusal) throw new Error(refusal.message);
          for (const field of fields) if (edit.values[field] === values[field]) { edit.dirty[field] = false; delete edit.errors[field]; }
        } catch (error) {
          const copy = serverError(error);
          if (!active.current || !accessible.current) return false;
          for (const field of fields) if (edit.values[field] === values[field]) edit.errors[field] = copy;
          if (copy === accessMessage || copy === "You don't have access to edit this brand.") setMessage({ code: "source-access-denied", message: copy });
          if (active.current) renderEdits(value => value + 1);
          return false;
        }
      }
      return active.current && accessible.current;
    })();
    pendingSave.current = task;
    let saved: boolean;
    try { saved = await task; }
    finally { if (pendingSave.current === task) pendingSave.current = null; if (active.current) { setSaving(false); renderEdits(value => value + 1); } }
    return saved && (!hasDirty() || await flush());
  }, [data?.shape, inaccessible, parts, updateSlot]);
  const dirty = Object.values(edits.current).some(edit => Object.values(edit.dirty).some(Boolean));
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    registerBeforeNavigate?.(flush);
    return () => registerBeforeNavigate?.(null);
  }, [registerBeforeNavigate, flush]);

  useEffect(() => {
    for (const part of parts) {
      const edit = edits.current[part.partId ?? part._id];
      if (!edit) continue;
      for (const field of ["title", "angle"] as const) {
        if (!edit.dirty[field] && edit.values[field] === (part[field] ?? "")) delete edit.values[field];
      }
    }
  }, [parts]);

  function change(part: Part, field: FieldName, value: string) {
    const id = part.partId ?? part._id;
    const edit = edits.current[id] ??= { values: {}, dirty: {}, errors: {} };
    edit.values[field] = value; edit.dirty[field] = true; delete edit.errors[field]; changed.current = true;
    renderEdits(value => value + 1);
  }
  async function navigate(action: () => Promise<void>) {
    if (!active.current) return;
    try { await action(); }
    catch { if (active.current) setMessage({ code: "navigation-failed", message: "This step could not be saved. Try again." }); }
  }
  async function back() {
    if (await flush() && active.current) await navigate(onBack);
  }
  async function perform(action: () => Promise<void>, flushFirst = true) {
    if (operation.current || inaccessible) return;
    const token = ++operationToken.current;
    operation.current = true; setBusy(true); setMessage(null);
    try { if (!flushFirst || await flush()) { if (active.current && accessible.current) await action(); } }
    catch (error) { if (active.current) setMessage({ code: "save-failed", message: serverError(error) }); }
    finally { if (token === operationToken.current) { operation.current = false; if (active.current) setBusy(false); } }
  }
  async function propose() {
    if (operation.current || modelReason || writing) return;
    // A timed-out proposal owns only its own token, not the retry's outcome.
    const token = ++proposalToken.current;
    setReplace(false);
    await perform(async () => {
      operation.current = false; operationToken.current++; setBusy(false); setProposing(true); proposalSawRun.current = false;
      try {
        const result = await proposeOutline({ campaignId });
        if (!active.current || !accessible.current || token !== proposalToken.current) return;
        const refusal = refused(result);
        if (refusal) setMessage(refusal);
        else { edits.current = {}; changed.current = false; proposedHere.current = true; setManual(false); renderEdits(value => value + 1); }
      } finally { if (active.current && token === proposalToken.current) setProposing(false); }
    });
  }
  function askAgain() {
    // After reload there is no trustworthy local baseline for whether a saved
    // outline contains his edits. Confirm before replacing that saved work.
    if (changed.current || (!proposedHere.current && parts.some(part => !!part.title?.trim()))) setReplace(true);
    else void propose();
  }
  async function move(part: Part, direction: -1 | 1) {
    await perform(async () => {
      await moveSlot({ shapeId: data!.shape!._id, slotId: part._id, direction });
      changed.current = true; focusPart.current = { id: part.partId ?? part._id, previousOrder: order, moved: true };
    });
  }
  const preserveFocus = (event: React.MouseEvent) => event.preventDefault();
  const noticeAction = refusal?.code === "no-usable-passages" ? <Button variant="secondary" className={control} onClick={() => void back()}>Back to Sources</Button> :
    noVoice || refusal?.code === "voice-not-chosen" ? <Link className="text-rs-action underline" href={voiceHref(setup.basics.brandId, setup.series._id)}>Set up a voice</Link> : undefined;

  const backAction = <Button variant="secondary" className={control} onClick={() => void back()}>Back to Sources</Button>;
  if (inaccessible) return <Notice tone="danger" action={backAction}>{accessRefused ? refusal?.message ?? accessMessage : queryError ? serverError(queryError) : accessMessage}</Notice>;
  if (!data || !pricing || !recovery) return <div className="space-y-5"><p role="status">Loading outline…</p>{backAction}</div>;
  if (!data.shape) return <Notice tone="attention" action={backAction}>This series has no outline to fill yet.</Notice>;
  const showParts = accepted || manual || writing || parts.some(part => !!part.title?.trim());
  return <div className="space-y-5">
    {pricing.voice && <p className="text-rs-ink-muted">Drafting in the {pricing.voice.name} voice, version {pricing.voice.version} · <Link className="text-rs-action underline" href={voiceHref(setup.basics.brandId, setup.series._id)}>View voice</Link></p>}
    {refusal && <Notice tone={refusal.code === "already-running" ? "info" : "danger"} action={noticeAction}>{refusal.message}</Notice>}
    {!refusal && noVoice && <Notice tone="attention" action={noticeAction}>No voice set up yet for this brand.</Notice>}
    {!refusal && modelReason && <Notice tone="attention">{modelReason}</Notice>}
    {accepted && <Notice action={<Button className={control} disabled={busy} onClick={() => void perform(() => navigate(onNext), false)}>Go to Drafts</Button>}>This outline has been accepted, so it can&apos;t be changed here.</Notice>}
    {accepted && recovery.canReopenUndraftedOutline && <Button variant="secondary" className={control} disabled={busy || writing} onClick={() => void perform(async () => {
      const result = await reopenOutline({ campaignId });
      if (!active.current || !accessible.current) return;
      const refusal = refused(result);
      if (refusal) { setMessage(refusal); return; }
      if (onReopen) await navigate(onReopen);
    }, false)}>Edit outline</Button>}
    {accepted && !writing && !recovery.canReopenUndraftedOutline && recovery.reopenRefusal && <Notice tone="attention">{recovery.reopenRefusal.message}</Notice>}
    {recovery.budgetRefusal && <Notice tone="attention">{recovery.budgetRefusal.message}</Notice>}
    {writing && <p role="status">{pricing.activeRun?.kind === "drafts" ? "Drafts are being written…" : `Writing an outline of ${parts.length} parts…`}</p>}
    {expired && !accepted && <Notice tone="attention" action={<Button className={control} disabled={!!modelReason || busy || saving} onMouseDown={preserveFocus} onClick={() => void propose()}>Try again</Button>}>The outline was interrupted. Try again.</Notice>}
    <Panel title="Outline">
      {writing && !parts.some(part => part.title?.trim()) ? <ol aria-hidden="true" className="divide-y divide-rs-line">
        {parts.map((part, i) => <li className="space-y-2 py-4" key={part._id}><span className="text-rs-sm text-rs-ink-muted">Part {i + 1}</span>
          <div className="h-4 w-2/3 rounded bg-rs-line motion-safe:animate-pulse" /><div className="h-3 w-5/6 rounded bg-rs-line motion-safe:animate-pulse" /></li>)}
      </ol> : !showParts ? <EmptyState title="No outline yet" body={`Resonate can propose ${parts.length} parts from your sources, in the ${pricing.voice?.name ?? "chosen"} voice.`}
        action={<Button className={control} disabled={!!modelReason || locked} onClick={() => void propose()}>Propose an outline</Button>}
        secondaryAction={<Button variant="ghost" className={control} onClick={() => setManual(true)}>Write the outline myself</Button>} /> :
        <List aria-label="Outline parts">{parts.map((part, index) => {
          const id = part.partId ?? part._id; const refs = part.excerptCitations ?? [];
          const errors = edits.current[id]?.errors;
          const preview = Object.entries(cursors).flatMap(([source, cursors]) => cursors.flatMap(cursor => {
            const page = pages[pageKey(source, cursor)];
            return page && !(page instanceof Error) ? page.passages.filter(passage => refs.includes(passage.citation)) : [];
          }));
          const unique = [...new Map(preview.map(passage => [passage.citation, passage])).values()];
          return <li key={id} data-part-id={id} className="min-w-0 space-y-4 p-4">
            <h3 className="font-semibold">Part {index + 1} of {parts.length}</h3>
            {accepted ? <><p className="break-words font-medium">{part.title}</p><p className="whitespace-pre-wrap break-words text-rs-ink-muted">{part.angle}</p></> : (["title", "angle"] as const).map(field => {
              const value = text(part, field); const count = Array.from(value).length; const limit = field === "title" ? 200 : 600;
              const props = { value, disabled: busy || writing, "aria-label": `Part ${index + 1} ${field}`,
                onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(part, field, event.target.value), onBlur: () => { void flush(); } };
              return <FormField key={field} label={field === "title" ? "Title" : "Angle"} error={errors?.[field]}
                hint={count >= limit * .9 ? `${count} of ${limit} characters` : field === "angle"
                  ? "One or two sentences is enough. Name the takeaway and an example to focus on. This guides the draft and won’t appear as a separate field in the post." : undefined}>
                {field === "title" ? <Input {...props} ref={input => { if (input) titleInputs.current.set(id, input); else titleInputs.current.delete(id); }} /> : <Textarea {...props} />}
              </FormField>;
            })}
            {titleIssues[index] && <Notice tone="attention">{titleIssues[index].message}</Notice>}
            {refs.length ? <Button variant="ghost" className={control} aria-expanded={!!expanded[id]} aria-controls={`${reasonId}-${id}`} onClick={() => setExpanded(current => ({ ...current, [id]: !current[id] }))}>Draws on {refs.length} {refs.length === 1 ? "passage" : "passages"}</Button> : <p className="text-rs-sm text-rs-ink-muted">Draws on no passages yet.</p>}
            {expanded[id] && <Panel id={`${reasonId}-${id}`} tone="sunken" title="Passages">
              {unique.map(passage => <div key={passage._id} className="space-y-2 py-3"><p className="whitespace-pre-wrap break-words">{passage.text}</p><p className="text-rs-sm text-rs-ink-muted">{passage.provenance}</p></div>)}
              {unique.length < refs.length && <p role="status">{Object.entries(cursors).some(([source, loaded]) => { const page = pages[pageKey(source, loaded[loaded.length - 1])]; return !page || (!(page instanceof Error) && page.hasMore); }) ? "Loading passages…" : "Some passages are no longer available. Return to Sources to review them."}</p>}
            </Panel>}
            {!accepted && (removeId === id ? <div className="flex flex-wrap items-center gap-2"><p>Remove part {index + 1}?</p>
              <Button variant="danger" className={control} disabled={locked} onMouseDown={preserveFocus} onClick={() => void perform(async () => { await removePart({ shapeId: data.shape!._id, slotId: part._id }); delete edits.current[id]; changed.current = true; setRemoveId(null); })}>Remove</Button>
              <Button variant="secondary" className={control} disabled={locked} onClick={() => setRemoveId(null)}>Keep</Button></div> : removeId ? null : <div className="flex flex-wrap gap-2">
              {index > 0 && <Button variant="secondary" className={control} disabled={locked} onMouseDown={preserveFocus} onClick={() => void move(part, -1)}>Move up</Button>}
              {index < parts.length - 1 && <Button variant="secondary" className={control} disabled={locked} onMouseDown={preserveFocus} onClick={() => void move(part, 1)}>Move down</Button>}
              {parts.length > 2 && <Button variant="ghost" className={control} disabled={locked} onMouseDown={preserveFocus} onClick={() => setRemoveId(id)}>Remove</Button>}
            </div>)}
          </li>;
        })}</List>}
      {showParts && !accepted && <div className="mt-4 flex flex-wrap gap-2">
        {parts.length < 12 && <Button variant="secondary" className={control} disabled={locked} onMouseDown={preserveFocus} onClick={() => void perform(async () => { const result = await addPart({ shapeId: data.shape!._id }); changed.current = true; focusPart.current = { id: result.partId, previousOrder: order, moved: false }; })}>Add a part</Button>}
        <Button variant="secondary" className={control} disabled={!!modelReason || locked} onMouseDown={preserveFocus} onClick={askAgain}>Propose again</Button>
      </div>}
      {replace && <Notice className="mt-4" tone="attention" action={<>
        <Button className={control} disabled={locked || !!modelReason} onMouseDown={preserveFocus} onClick={() => void propose()}>Replace</Button>
        <Button variant="secondary" className={control} onClick={() => setReplace(false)}>Keep mine</Button>
      </>}>This replaces the outline, including your changes.</Notice>}
    </Panel>
    <p className="text-rs-ink-muted">Drafting {parts.length} parts costs up to {money(pricing.draftingEstimateCents)}, including one possible edit per part. This series has used {money(pricing.spentCents)} of its {money(pricing.limitCents)} limit.</p>
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="secondary" className={control} disabled={busy || saving} onMouseDown={preserveFocus} onClick={() => void back()}>Back</Button>
      {!accepted && <Button className={control} disabled={!!draftReason || busy} aria-describedby={reasonId} onMouseDown={preserveFocus} onClick={() => void perform(async () => {
        const result = await acceptShape({ shapeId: data.shape!._id });
        if (!active.current || !accessible.current) return;
        const refusal = refused(result);
        if (refusal) { setMessage(refusal); return; }
        await navigate(onAccepted ? () => onAccepted(recovery.latestRun?.runId ?? null) : onNext);
      })}>Draft all {parts.length} parts</Button>}
      <p className="text-rs-sm text-rs-ink-muted">After drafts are saved, the outline can&apos;t be changed here.</p>
    </div>
    {!accepted && !writing && draftReason && <p id={reasonId} className="text-rs-sm text-rs-ink-muted">{draftReason}</p>}
    <p role="status" aria-live="polite" className="sr-only">{announcement}</p>
  </div>;
}
