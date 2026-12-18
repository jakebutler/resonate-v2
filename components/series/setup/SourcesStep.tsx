"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useAction, useMutation, useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { parseIssueUrl } from "@/lib/githubIssueSource";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { List } from "@/components/ui/list";
import { Notice } from "@/components/ui/notice";
import { EmptyState } from "@/components/ui/empty-state";
import type { SetupStepProps } from "./SeriesSetup";
import { cutCopy, eligibilityCopy, invalidIssueLink, sourceAccessNotice, sourceLimitNotice, sourceErrorCopy } from "./sourceCopy";

type Source = FunctionReturnType<typeof api.seriesSources.listSources>[number];
type Page = FunctionReturnType<typeof api.seriesSources.listSourcePassages>;
type Imported = Extract<FunctionReturnType<typeof api.githubSources.importIssue>, { ok: true }>;
type Cursors = Record<string, (string | null)[]>;
const control = "min-h-11 h-auto max-w-full whitespace-normal";
const pageKey = (sourceId: string, cursor: string | null) => JSON.stringify([sourceId, cursor]);

export function SourcesStep(props: SetupStepProps) {
  return <SourcesWorkspace key={props.setup.campaignId} {...props} />;
}

function SourcesWorkspace({ setup, onNext, onBack }: SetupStepProps) {
  const campaignId = setup.campaignId;
  const importIssue = useAction(api.githubSources.importIssue);
  const attachSource = useMutation(api.seriesSources.attachSource);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [message, setMessage] = useState("");
  const [accessRefused, setAccessRefused] = useState(false);
  const [unattached, setUnattached] = useState<Imported | null>(null);
  const [cursors, setCursors] = useState<Cursors>({});
  const operation = useRef(0);
  const active = useRef(true);
  const inFlight = useRef<number | null>(null);
  const navigationInFlight = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const reasonId = useId();
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  // Convex uses the query object identity to manage the subscription.
  const queries = useMemo(() => {
    const pageQueries = Object.fromEntries(Object.entries(cursors).flatMap(([sourceId, pages]) => pages.map(cursor => [
      pageKey(sourceId, cursor), { query: api.seriesSources.listSourcePassages,
        args: { campaignId, sourceId: sourceId as Id<"corpora">, ...(cursor === null ? {} : { cursor }) } },
    ])));
    return { sources: { query: api.seriesSources.listSources, args: { campaignId } }, ...pageQueries };
  }, [campaignId, cursors]);
  const results = useQueries(queries);
  const sources = results.sources as Source[] | Error | undefined;
  const pages = results as Record<string, Page | Error | undefined>;
  // No passage snapshots are stored in state: each loaded page stays subscribed
  // to live access and eligibility checks, including the earlier pages.
  const refused = accessRefused || Object.values(results).some(result => result instanceof Error);
  useEffect(() => {
    if (refused) operation.current++;
  }, [refused]);
  const invalid = url.length > 0 && "reason" in parseIssueUrl(url);
  const totalEligible = Array.isArray(sources) ? sources.reduce((sum, source) => sum + source.eligiblePassageCount, 0) : 0;
  const continueReason = !sources ? "Loading sources…" : !Array.isArray(sources) || sources.length === 0
    ? "Add a source to continue." : totalEligible < 1
      ? "None of the passages in these sources can be used. Add another source." : "";

  async function add(retry?: Imported) {
    if (inFlight.current || navigationInFlight.current || refused || (!retry && (!url || invalid))) return;
    const token = ++operation.current;
    const current = () => active.current && operation.current === token;
    inFlight.current = token; setBusy(true); setMessage("");
    let read: Imported | undefined = retry;
    try {
      if (!read) {
        const result = await importIssue({ brandId: setup.basics.brandId, url });
        if (!current()) return;
        if (!result.ok) { setMessage(result.message); return; }
        read = result;
      }
      if (!current()) return;
      await attachSource({ campaignId, sourceId: read.sourceId as Id<"corpora"> });
      if (!current()) return;
      setUnattached(null); setUrl("");
    } catch (error) {
      if (!current()) return;
      const copy = sourceErrorCopy(error);
      if (copy === sourceAccessNotice) setAccessRefused(true);
      else { setMessage(copy); if (read) setUnattached(read); }
    } finally {
      if (active.current && inFlight.current === token) { inFlight.current = null; setBusy(false); }
    }
  }

  async function navigate(next: boolean) {
    if (navigationInFlight.current || (next && (inFlight.current || totalEligible < 1))) return;
    operation.current++; inFlight.current = null; setBusy(false);
    navigationInFlight.current = true; setNavigating(true); setMessage("");
    try { await (next ? onNext() : onBack()); }
    catch { if (active.current) setMessage("This step could not be saved. Try again."); }
    finally { navigationInFlight.current = false; if (active.current) setNavigating(false); }
  }

  if (refused) {
    const errors = Object.values(results).filter(result => result instanceof Error);
    const onlySizeErrors = !accessRefused && errors.length > 0 && errors.every(error => sourceErrorCopy(error) === sourceLimitNotice);
    return <Notice tone="danger">{onlySizeErrors ? sourceLimitNotice : sourceAccessNotice}</Notice>;
  }
  return <div className="space-y-5">
    <Panel title="What should this series draw on?">
      <p className="mb-4 text-rs-ink-muted">Paste the link to a GitHub issue. Resonate reads the issue and its comments.</p>
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); void add(); }}>
        <FormField label="GitHub issue link" hint="https://github.com/owner/repo/issues/42" error={invalid ? invalidIssueLink : undefined}>
          <Input ref={input} type="url" value={url} disabled={busy || navigating} autoComplete="off" spellCheck={false}
            onChange={event => { setUrl(event.target.value); setMessage(""); }} />
        </FormField>
        <Button type="submit" className={control} disabled={!url || invalid || busy || navigating}>Add source</Button>
        {busy && <p role="status" className="text-rs-ink-muted">Reading the issue and its comments…</p>}
        {message && <Notice tone="danger">{message}</Notice>}
      </form>
    </Panel>
    <div aria-live="polite" aria-relevant="additions text">
      {sources === undefined ? <p role="status">Loading sources…</p> : Array.isArray(sources) && sources.length > 0 ?
        <List aria-label="Sources">{sources.map(source => <li key={source.sourceId} className="min-w-0 space-y-3 p-4">
          <SourceFacts source={source} />
          <SourceReview source={source} cursors={cursors[source.sourceId]} pages={pages}
            onToggle={() => setCursors(current => {
              const next = { ...current };
              if (next[source.sourceId]) delete next[source.sourceId]; else next[source.sourceId] = [null];
              return next;
            })}
            onMore={cursor => setCursors(current => ({ ...current,
              [source.sourceId]: [...(current[source.sourceId] ?? [null]), cursor],
            }))} />
        </li>)}</List> : <EmptyState title="No sources yet" body="Add a GitHub issue to give the series something to draw on."
          action={<Button variant="secondary" className={control} onClick={() => input.current?.focus()}>Add a GitHub issue</Button>} />}
      {unattached && !(Array.isArray(sources) && sources.some(source => source.sourceId === unattached.sourceId)) &&
        <Panel title={`${unattached.repo} #${unattached.issueNumber}`} className="mt-3">
          <p>{unattached.title}</p><p className="my-2">Read, but not added to this series.</p>
          <Button variant="secondary" className={control} disabled={busy || navigating} onClick={() => void add(unattached)}>Try again</Button>
        </Panel>}
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="secondary" className={control} disabled={navigating} onClick={() => void navigate(false)}>Back</Button>
      <Button className={control} disabled={totalEligible < 1 || busy || navigating} aria-describedby={continueReason ? reasonId : undefined}
        onClick={() => void navigate(true)}>Continue</Button>
      {continueReason && <p id={reasonId} className="text-rs-sm text-rs-ink-muted">{continueReason}</p>}
    </div>
  </div>;
}

function SourceFacts({ source }: { source: Source }) {
  const github = source.kind === "GitHub issue";
  const comments = github ? source.commentsKept ?? source.commentCount ?? 0 : 0;
  const cut = github ? cutCopy(source.cut, source.commentsKept) : null;
  return <div className="space-y-1 break-words">
    <h3 className="font-semibold">{github ? `${source.repo} #${source.issueNumber}` : source.label}</h3>
    {github && <p>{source.title}</p>}
    <p className="text-rs-sm text-rs-ink-muted">{github ? comments ? `Issue and ${comments} ${comments === 1 ? "comment" : "comments"}` : "Issue" : source.kind} · {source.passageCount} {source.passageCount === 1 ? "passage" : "passages"} found</p>
    {cut && <p className="text-rs-sm text-rs-ink-muted">{cut}</p>}
    {source.localPathExcludedCount > 0 && <p className="text-rs-sm text-rs-ink-muted">{source.localPathExcludedCount} {source.localPathExcludedCount === 1 ? "passage mentions" : "passages mention"} file paths on your computer. {source.localPathExcludedCount === 1 ? "It is" : "They are"} not sent to the drafting model.</p>}
  </div>;
}

function SourceReview({ source, cursors, pages, onToggle, onMore }: {
  source: Source; cursors?: (string | null)[];
  pages: Record<string, Page | Error | undefined>; onToggle: () => void; onMore: (cursor: string) => void;
}) {
  const reviewButton = useRef<HTMLButtonElement>(null);
  const requestedMore = useRef(false);
  const panelId = useId();
  const loaded = cursors?.map(cursor => pages[pageKey(source.sourceId, cursor)]);
  const last = loaded?.[loaded.length - 1];
  const lastPage = last && !(last instanceof Error) ? last : undefined;
  const waiting = loaded?.some(page => page === undefined);
  const passages = loaded?.flatMap(page => page && !(page instanceof Error) ? page.passages : []) ?? [];
  useEffect(() => {
    if (requestedMore.current && lastPage && !waiting) {
      requestedMore.current = false;
      if (!lastPage.hasMore) reviewButton.current?.focus();
    }
  }, [lastPage, waiting]);
  return <>
    <Button ref={reviewButton} variant="secondary" className={control} aria-expanded={!!cursors} aria-controls={panelId} onClick={onToggle}>
      {cursors ? "Hide passages" : "Review passages"}
    </Button>
    {cursors && <Panel id={panelId} title="Passages" tone="sunken">
      {passages.length > 0 && <List aria-label={`Passages from ${source.label}`}>{passages.map(passage => <li key={passage._id} className="space-y-2 p-4">
        <p className="whitespace-pre-wrap break-words">{passage.text}</p>
        <p className="text-rs-sm text-rs-ink-muted">{passage.provenance}</p>
        {!passage.eligibility.eligible && <p className="text-rs-sm text-rs-ink-muted">Not sent to the drafting model: {eligibilityCopy[passage.eligibility.reason]}</p>}
      </li>)}</List>}
      <p role="status" className="my-3 text-rs-sm text-rs-ink-muted">{waiting ? "Loading passages…" : `${passages.length} ${passages.length === 1 ? "passage" : "passages"} shown`}</p>
      {lastPage?.hasMore && lastPage.nextCursor && <Button variant="secondary" className={control} disabled={waiting}
        onClick={() => { requestedMore.current = true; onMore(lastPage.nextCursor!); }}>Show more</Button>}
    </Panel>}
  </>;
}
