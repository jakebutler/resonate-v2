"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { List } from "@/components/ui/list";
import { Notice } from "@/components/ui/notice";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusPill } from "@/components/ui/status-pill";
import type { SetupStepProps } from "./types";
import { cadenceFailure, dateWords, defaultCadence, localDate, rhythmSentence, timeWords, timezoneWords, weekdays,
  type CadenceFailure, type CadencePart, type CadencePreview, type ScheduleCadence } from "./scheduleCopy";

const control = "min-h-11 h-auto max-w-full whitespace-normal";
export function ScheduleStep(props: SetupStepProps) {
  return <ScheduleWorkspace key={props.setup.campaignId} {...props} />;
}
function ScheduleWorkspace({ setup, onNext, onBack }: SetupStepProps) {
  const format = setup.basics.format ?? "linkedin";
  const [cadence, setCadence] = useState<ScheduleCadence>(() => setup.series.cadence ?? defaultCadence());
  const [checkedCadence, setCheckedCadence] = useState(cadence);
  useEffect(() => {
    const timer = setTimeout(() => setCheckedCadence(cadence), 250);
    return () => clearTimeout(timer);
  }, [cadence]);
  const [refreshKey, setRefreshKey] = useState<string>();
  const queries = useMemo(() => ({ preview: { query: api.seriesPlacement.previewCadence,
    args: { campaignId: setup.campaignId, cadence: checkedCadence, ...(refreshKey ? { refreshKey } : {}) } } }), [setup.campaignId, checkedCadence, refreshKey]);
  const results = useQueries(queries);
  const previewResult = results.preview as CadencePreview | Error | undefined;
  const stale = cadence !== checkedCadence;
  const preview = !stale && previewResult && !(previewResult instanceof Error) ? previewResult : undefined;
  const previewError = !stale && previewResult instanceof Error ? cadenceFailure(previewResult) : undefined;
  const place = useMutation(api.seriesPlacement.placeByCadence);
  const [placing, setPlacing] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [failure, setFailure] = useState<CadenceFailure>();
  const [done, setDone] = useState<CadencePart[]>();
  const [progressError, setProgressError] = useState(false);
  const inFlight = useRef(false);
  const placed = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const reasonId = useId();
  useEffect(() => { if (done) heading.current?.focus(); }, [done]);
  const parts = preview?.parts ?? [];
  const remaining = parts.filter(part => part.status !== "already-placed").length;
  const alreadyPlaced = parts.filter(part => part.status === "already-placed").length;
  const problem = failure ?? previewError;
  const needsRefresh = failure?.code === "cadence-blocked" && failure.field === "preview";
  const datesPreview = problem?.code === "invalid-cadence" || needsRefresh ? undefined : preview;
  const reason = placing ? "Adding drafts to the calendar…" : navigating ? "Saving this step…" : (failure?.code === "invalid-cadence" || needsRefresh ? failure?.message : undefined) ?? previewError?.message ??
    (!preview ? "Checking dates…" : !parts.length ? "Return to Drafts and finish the parts before choosing dates." :
      !preview.canPlace ? preview.reason ?? parts.find(part => part.clash)?.clash?.message ?? "Check the dates before adding the drafts." : "");
  const blocked = !!reason;
  function update(patch: Partial<ScheduleCadence>) {
    setCadence(current => ({ ...current, ...patch })); setFailure(undefined);
  }
  function chooseRhythm(kind: "daily" | "weekdays") {
    const everyDay = kind === "daily";
    const weekdays = everyDay ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5];
    // A weekday run starts on a Monday so five parts fit a single workweek.
    const next = new Date(cadence.startDate + "T12:00:00Z");
    if (!everyDay && Number.isFinite(next.getTime())) {
      next.setUTCDate(next.getUTCDate() + (8 - next.getUTCDay()) % 7);
      update({ everyWeeks: 1, weekdays, startDate: next.toISOString().slice(0, 10) });
    } else update({ everyWeeks: 1, weekdays });
  }
  async function saveProgress() {
    setProgressError(false);
    try { await onNext(); } catch { setProgressError(true); }
  }
  async function add() {
    if (inFlight.current || placed.current || blocked || !preview?.canPlace) return;
    inFlight.current = true; setPlacing(true); setFailure(undefined);
    try {
      if (remaining > 0) await place({ campaignId: setup.campaignId, cadence,
        expectedDates: parts.map(({ partId, scheduledDate, scheduledTime, timezone }) => ({ partId, scheduledDate, scheduledTime, timezone })) });
      placed.current = true;
      setDone(parts.map(part => ({ ...part, status: "already-placed" })));
      await saveProgress();
    } catch (error) {
      setFailure(cadenceFailure(error, "The drafts could not be added. Try again."));
    } finally { inFlight.current = false; setPlacing(false); }
  }
  async function back() {
    if (inFlight.current || navigating) return;
    inFlight.current = true; setNavigating(true);
    try { await onBack(); } catch { setFailure({ code: "unknown", message: "Drafts could not be opened. Try again." }); }
    finally { inFlight.current = false; setNavigating(false); }
  }
  const fieldError = (field: string) => problem?.code === "invalid-cadence" && problem.field === field ? problem.message : undefined;

  if (done) {
    const first = [...done].sort((a, b) => a.seq - b.seq)[0];
    return <Panel><div className="space-y-5" data-testid="schedule-done">
      <h2 ref={heading} tabIndex={-1} className="text-rs-xl font-semibold focus-visible:outline-2 focus-visible:outline-rs-action">{done.length} drafts are on the calendar</h2>
      <p>These dates are saved in Resonate. Nothing has been scheduled for publication.</p>
      <PartDates parts={done} done />
      <div className="space-y-3">
        {first && <Button asChild className={control}><Link href={format === "linkedin"
          ? `/series/review?seriesId=${encodeURIComponent(setup.series._id)}&postId=${encodeURIComponent(first.postId)}`
          : `/?postId=${encodeURIComponent(first.postId)}`}>Open part 1</Link></Button>}
        <p className="text-rs-ink-muted">{format === "linkedin" ? "Review part 1 and confirm its time to send it to Buffer. The other parts stay drafts." :
          format === "corvo-blog" ? "Review each blog post before opening its pull request." : "Copy each draft into LinkedIn’s article editor to publish it manually."}</p>
        <Link href={`/series?seriesId=${encodeURIComponent(setup.series._id)}`} className="inline-block text-rs-action underline">View series</Link>
      </div>
      {progressError && <Notice tone="attention" action={<Button variant="secondary" className={control} onClick={() => void saveProgress()}>Save progress again</Button>}>The drafts are on the calendar, but this step could not be saved.</Notice>}
    </div></Panel>;
  }
  return <div className="min-w-0 space-y-5" data-testid="schedule-step">
    <Panel title="Choose dates"><div className="space-y-5">
      <fieldset disabled={placing || navigating} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <p className="font-medium">Quick choices</p>
          <div className="flex flex-wrap gap-2">
            {(["daily", "weekdays"] as const).map(kind => {
              const chosen = cadence.everyWeeks === 1 && (kind === "daily" ? cadence.weekdays.length === 7 :
                cadence.weekdays.length === 5 && cadence.weekdays.every(day => day <= 5));
              return <Button key={kind} type="button" variant={chosen ? "primary" : "secondary"} aria-pressed={chosen}
                className={control} onClick={() => chooseRhythm(kind)}>{kind === "daily" ? "Every day" : "Monday–Friday"}</Button>;
            })}
          </div>
          <p className="text-rs-sm text-rs-ink-muted">Monday–Friday starts on the first Monday on or after your start date. You can adjust the dates below.</p>
        </div>
        <FormField label="Every" error={fieldError("everyWeeks")}>
          <select value={cadence.everyWeeks} className="min-h-11 w-full rounded-control border border-rs-line bg-rs-surface px-3" onChange={event => update({ everyWeeks: Number(event.target.value) })}>
            {[1, 2, 3, 4].map(n => <option value={n} key={n}>{n === 1 ? "Week" : `${n} weeks`}</option>)}
          </select>
        </FormField>
        <FormField label="On" error={fieldError("weekdays")} hint="Choose at least one day.">
          <div role="group" aria-label="On" className="flex min-w-0 flex-wrap gap-1">
            {weekdays.map((day, i) => <Button type="button" key={day} aria-label={day} aria-pressed={cadence.weekdays.includes(i + 1)}
              variant={cadence.weekdays.includes(i + 1) ? "primary" : "secondary"} className="min-h-11 min-w-11 px-2"
              onClick={() => { const selected = cadence.weekdays.includes(i + 1); if (!selected || cadence.weekdays.length > 1) update({ weekdays: selected ? cadence.weekdays.filter(n => n !== i + 1) : [...cadence.weekdays, i + 1].sort((a, b) => a - b) }); }}>{day.slice(0, 3)}</Button>)}
          </div>
        </FormField>
        <FormField label="At" error={fieldError("time")} hint={timezoneWords(cadence.timezone)}>
          <Input type="time" value={cadence.time} className="min-h-11 min-w-0 w-full" onChange={event => update({ time: event.target.value })} />
        </FormField>
        <FormField label="Starting" error={fieldError("startDate")}>
          <Input type="date" min={localDate(new Date())} value={cadence.startDate} className="min-h-11 min-w-0 w-full" onChange={event => update({ startDate: event.target.value })} />
        </FormField>
      </fieldset>
      <p aria-live="polite">{rhythmSentence(cadence)}</p>
      {format === "linkedin-article" ? <p>Plan dates here and publish manually in LinkedIn’s article editor.</p> :
      format === "corvo-blog" ? <p>Corvo Labs blog · Each post needs a separate review.</p> : setup.account ? <p>Publishing from {setup.account.name}</p> : <Notice tone="attention" action={<Link href="/#connections" className="text-rs-action underline">Connections</Link>}>No LinkedIn account is connected that can send. You can add drafts to the calendar now and connect one before scheduling.</Notice>}
    </div></Panel>
    {problem && !(problem.code === "invalid-cadence" && problem.field && ["everyWeeks", "weekdays", "time", "startDate"].includes(problem.field)) &&
      <Notice tone="danger" action={needsRefresh ? <Button variant="secondary" className={control} disabled={placing || navigating}
        onClick={() => { setRefreshKey(crypto.randomUUID()); setFailure(undefined); }}>Refresh dates</Button> : problem.code === "cadence-blocked" ? <Button variant="secondary" className={control} disabled={placing || navigating} onClick={() => void back()}>Back to Drafts</Button> : undefined}>{problem.message}</Notice>}
    {datesPreview?.outOfOrder && datesPreview.note && <p className="text-rs-sm text-rs-ink-muted">{datesPreview.note}</p>}
    {datesPreview && parts.length > 0 ? <PartDates parts={parts} /> : datesPreview && <EmptyState title="No drafts to date" body="Return to Drafts to finish the parts." action={<Button className={control} onClick={() => void back()}>Back to Drafts</Button>} />}
    <div className="sticky bottom-3 z-10 space-y-3 rounded-xl border border-rs-line bg-rs-surface p-4 shadow-sm">
      <p className="text-rs-sm text-rs-ink-muted">This saves draft dates in Resonate. Nothing will be published automatically.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" className={control} disabled={placing || navigating} onClick={() => void back()}>Back</Button>
        <Button className={control} disabled={blocked} aria-describedby={reason ? reasonId : undefined} onClick={() => void add()}>
          {preview && remaining === 0 && parts.length > 0 ? "Continue" : alreadyPlaced > 0 ? `Add the remaining ${remaining} drafts to the calendar` : `Add ${preview ? remaining : setup.basics.partCount} drafts to the calendar`}
        </Button>
      </div>
      {reason && <p id={reasonId} role={preview ? undefined : "status"} className="text-rs-sm text-rs-ink-muted">{reason}</p>}
    </div>
  </div>;
}
function PartDates({ parts, done = false }: { parts: CadencePart[]; done?: boolean }) {
  return <List aria-label="Dates for each part">{parts.map(part => <li key={part.partId} className="min-w-0 space-y-2 break-words p-4">
    <p>Part {part.seq} · {!done && part.status === "already-placed" ? "already on the calendar · " : ""}{dateWords(part.scheduledDate, true)} · {timeWords(part.scheduledTime)}</p>
    {!done && part.status !== "already-placed" && <StatusPill tone={part.status === "clash" ? "danger" : "neutral"}>{part.status === "clash" ? "Choose another date" : "Not on the calendar"}</StatusPill>}
    {part.clash && <p className="text-rs-danger">{part.clash.message}</p>}
  </li>)}</List>;
}
