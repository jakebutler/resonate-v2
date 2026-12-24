"use client";
import { useState, type ReactNode } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import { cadenceProblem } from "@/lib/feed/schedule";
import { agoWords, cadenceWords, mailProblemWords, weekdayName } from "@/lib/feed/words";
import { cn } from "@/lib/utils";
import type { BrandId, Overview } from "./types";
import { useSave } from "./useSave";

export type AccountForm = "rhythm" | "limit";
const importProblems = {
  provider: "Buffer did not answer completely last time.",
  "too-many": "There are more posts than one check can read.",
  "unreadable-rows": "Some posts could not be read last time.",
  disconnected: "This account is no longer connected in Buffer.",
  "request-limit": "Buffer’s monthly request limit is nearly used up.",
  interrupted: "The last check stopped before it was done.",
};

function RhythmForm({ brandId, page, onDone }: { brandId: BrandId; page: Overview; onDone: () => void }) {
  const saveCadence = useMutation(api.feed.saveCadence);
  const { busy, problem, setProblem, save } = useSave();
  const { perWeek, weekdays, time, timezone } = page.cadence;
  const [cadence, setCadence] = useState({ perWeek, weekdays, time, timezone });
  const change = (part: Partial<typeof cadence>) => { setCadence({ ...cadence, ...part }); setProblem(undefined); };
  const zones = [...new Set([cadence.timezone, ...Intl.supportedValuesOf("timeZone")])];
  return <form className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    const wrong = cadenceProblem(cadence);
    if (wrong) return setProblem(wrong);
    void save(() => saveCadence({ brandId, cadence })).then((ok) => ok && onDone());
  }}><fieldset disabled={busy} className="min-w-0 space-y-3">
    <FormField label="Posts a week"><Input type="number" autoFocus required min={0} max={7} value={Number.isNaN(cadence.perWeek) ? "" : cadence.perWeek} onChange={(event) => change({ perWeek: event.target.valueAsNumber })} /></FormField>
    <fieldset className="space-y-1"><legend className="font-medium">Best days</legend>
      <div className="flex flex-wrap gap-1">{[1, 2, 3, 4, 5, 6, 7].map((day) => {
        const on = cadence.weekdays.includes(day);
        return <Button key={day} type="button" size="sm" variant="secondary" aria-pressed={on} aria-label={weekdayName(day)}
          className={cn(on && "border-rs-action bg-rs-action-soft text-rs-action-hover")}
          onClick={() => change({ weekdays: on ? cadence.weekdays.filter((d) => d !== day) : [...cadence.weekdays, day].sort() })}>{weekdayName(day).slice(0, 2)}</Button>;
      })}</div>
    </fieldset>
    <FormField label="Time"><Input type="time" required value={cadence.time} onChange={(event) => change({ time: event.target.value })} /></FormField>
    <FormField label="Time zone"><select value={cadence.timezone} onChange={(event) => change({ timezone: event.target.value })}
      className="h-8 w-full rounded-control border border-rs-line-strong bg-rs-surface px-2 text-rs-md">{zones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}</select></FormField>
    {problem && <p role="alert" className="text-rs-sm text-rs-danger">{problem}</p>}
    <div className="flex gap-2"><Button type="submit" loading={busy}>Save</Button><Button type="button" variant="secondary" disabled={busy} onClick={onDone}>Cancel</Button></div>
  </fieldset></form>;
}

/** How many posts Buffer holds for this account. Also shown where a review asks for it. */
export function LimitForm({ brandId, buffer, onDone, onBusy }: {
  brandId: BrandId; buffer: NonNullable<Overview["buffer"]>; onDone: () => void; onBusy?: (busy: boolean) => void;
}) {
  const confirmLimit = useMutation(api.queuePlanning.confirmConstraint);
  const { busy, problem, save } = useSave(onBusy);
  // What is typed here was seen for this account in Buffer, and says nothing about another one.
  const [identity] = useState(buffer.identity);
  const moved = buffer.identity !== identity;
  const [limit, setLimit] = useState(buffer.limit ?? 10);
  const [evidence, setEvidence] = useState("");
  return <form className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    void save(() => confirmLimit({ brandId, identity: identity!, channelLimit: limit, evidence: evidence.trim() })).then((ok) => ok && onDone());
  }}><fieldset disabled={busy} className="min-w-0 space-y-3">
    <FormField label="Posts Buffer can hold for this account" hint="The free plan holds 10. With 0, Resonate sends nothing."><Input type="number" autoFocus required min={0} max={5000} value={Number.isNaN(limit) ? "" : limit} onChange={(event) => setLimit(event.target.valueAsNumber)} /></FormField>
    <FormField label="Where you saw this number"><Input required maxLength={500} value={evidence} placeholder="Buffer’s plan page" onChange={(event) => setEvidence(event.target.value)} /></FormField>
    {(moved || problem) && <p role="alert" className="text-rs-sm text-rs-danger">{moved ? "This brand now goes to another account in Buffer. Cancel, and set the limit for that one." : problem}</p>}
    <div className="flex gap-2"><Button type="submit" loading={busy} disabled={moved}>Save</Button><Button type="button" variant="secondary" disabled={busy} onClick={onDone}>Cancel</Button></div>
  </fieldset></form>;
}

function Row({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <li className="space-y-2 px-4 py-3">
    <div className="flex items-start justify-between gap-2"><h3 className="font-medium">{title}</h3>{action}</div>
    <div className="space-y-2 text-rs-ink-muted">{children}</div>
  </li>;
}

/** Emails about every account of this person: when something goes wrong, and on Mondays. */
function EmailRow({ now }: { now: number }) {
  const settings = useQuery(api.feedWatch.settings, {});
  const saveSettings = useMutation(api.feedWatch.saveSettings);
  const { busy, problem, setProblem, save } = useSave();
  const [address, setAddress] = useState<string>();
  // Nothing to offer without a linked account, or before the service that sends them is set up.
  if (!settings || (!settings.ready && !settings.on)) return null;
  const { on, sentAt } = settings;
  const store = (turnOn: boolean, to: string) =>
    save(() => saveSettings({ on: turnOn, address: to, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  const close = () => { setAddress(undefined); setProblem(undefined); };
  if (address !== undefined)
    return <Row title="Emails"><form className="space-y-3 text-rs-ink" onSubmit={(event) => {
      event.preventDefault();
      void store(true, address).then((ok) => ok && close());
    }}>
      <FormField label="Send them to"><Input type="email" autoFocus required disabled={busy} maxLength={254} autoComplete="email" value={address} onChange={(event) => { setAddress(event.target.value); setProblem(undefined); }} /></FormField>
      {problem && <p role="alert" className="text-rs-sm text-rs-danger">{problem}</p>}
      <div className="flex gap-2"><Button type="submit" loading={busy}>{on ? "Save" : "Turn on"}</Button><Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</Button></div>
    </form></Row>;
  return <Row title="Emails" action={<Button size="sm" variant="ghost" aria-label={on ? "Change where emails go" : undefined} onClick={() => setAddress(settings.address ?? "")}>{on ? "Change" : "Turn on"}</Button>}>
    {!on ? <p>Get an email when a post fails or misses its date, and a short one on Mondays about the week.</p> : <>
      <p className="break-words">To {settings.address}, when a post fails or misses its date, and on Mondays. For all your accounts.</p>
      {settings.problem ? <p className="text-rs-danger">{mailProblemWords[settings.problem]}</p>
        : <p>{sentAt === null ? "The first one is on its way." : `Last sent ${agoWords(sentAt, Math.max(now, sentAt))}.`}</p>}
      <Button size="sm" variant="link" className="px-0" loading={busy} onClick={() => void store(false, settings.address ?? "")}>Turn off</Button>
    </>}
    {problem && <p role="alert" className="text-rs-danger">{problem}</p>}
  </Row>;
}

/** A check that runs outside the page's own data, with its answer in words. */
function useCheck(run: () => Promise<string | undefined>) {
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<string>();
  const check = async () => {
    setBusy(true);
    setAnswer(undefined);
    try {
      setAnswer(await run());
    } catch {
      setAnswer("The check did not finish. Try again later.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, answer, check };
}

/** How often this account posts, what Buffer holds, and how fresh the LinkedIn history is. */
export function FeedAccount({ brandId, page, form, onForm }: {
  brandId: BrandId; page: Overview; form?: AccountForm; onForm: (form?: AccountForm) => void;
}) {
  const { buffer, cadence, canEdit, now } = page;
  const history = useQuery(api.linkedInHistory.status, { brandId });
  const refreshCapacity = useAction(api.bufferLive.refreshCapacity);
  const importNow = useAction(api.linkedInImport.importNow);
  const capacity = useCheck(async () => (await refreshCapacity({ brandId })).reason);
  const reading = useCheck(async () => {
    const { added, ok, reason } = await importNow({ brandId });
    return reason ?? (ok && !added ? "Nothing new on LinkedIn." : undefined);
  });
  const close = () => onForm(undefined);
  return <section aria-labelledby="this-account" className="space-y-2">
    <h2 id="this-account" className="text-rs-lg font-semibold break-words">{page.accountName ?? "This account"}</h2>
    <ul className="divide-y divide-rs-line overflow-hidden rounded-panel border border-rs-line bg-rs-surface">
      <Row title="Posting rhythm" action={canEdit && form !== "rhythm" && <Button size="sm" variant="ghost" onClick={() => onForm("rhythm")}>Change</Button>}>
        {form === "rhythm" && canEdit ? <RhythmForm brandId={brandId} page={page} onDone={close} />
          : <p>{cadenceWords(cadence)}{!cadence.saved && cadence.perWeek > 0 && " This is a starting point. Change it to fit."}</p>}
      </Row>
      {buffer ? <Row title="In Buffer" action={canEdit && <Button size="sm" variant="ghost" aria-label="Check the space in Buffer now" loading={capacity.busy} onClick={() => void capacity.check()}>Check now</Button>}>
        <p>{buffer.checkedAt === null ? "Not checked yet."
          : buffer.used === null ? `The last check, ${agoWords(buffer.checkedAt, now)}, did not finish. We do not know how many places are free.`
          : `${buffer.used}${buffer.limit === null ? "" : ` of ${buffer.limit}`} places used. Checked ${agoWords(buffer.checkedAt, now)}.`}</p>
        {capacity.answer && <p role="status">{capacity.answer}</p>}
        {form === "limit" && canEdit && buffer.identity ? <LimitForm brandId={brandId} buffer={buffer} onDone={close} />
          : canEdit && buffer.identity && (buffer.limit === null || form === "limit"
            ? <><p>Tell Resonate how many posts Buffer can hold before you send one.</p><Button size="sm" variant="secondary" onClick={() => onForm("limit")}>Set the limit</Button></>
            : <Button size="sm" variant="link" className="px-0" onClick={() => onForm("limit")}>Change the limit</Button>)}
      </Row> : <Row title="Sending"><p>Resonate does not send to this account. Copy a post from here and publish it yourself.</p></Row>}
      <Row title="LinkedIn history" action={history && canEdit && <Button size="sm" variant="ghost" aria-label="Check LinkedIn for new posts now" loading={reading.busy || history.running} onClick={() => void reading.check()}>Check now</Button>}>
        <p>{history === undefined ? "Reading…" : history === null ? "Not linked. Posts made outside Resonate are not counted here."
          : history.running ? "Looking for new posts…"
          : history.completeAt === null ? "No complete check yet." : `Checked ${agoWords(history.completeAt, now)}. Runs every day.`}</p>
        {history?.problem && !history.running && <p>{importProblems[history.problem]}</p>}
        {reading.answer && <p role="status">{reading.answer}</p>}
      </Row>
      <EmailRow now={now} />
    </ul>
  </section>;
}
