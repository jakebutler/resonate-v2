"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useAction, useMutation, useQuery } from "convex/react";
import { Button, buttonVariants } from "@/components/ui/button";
import { FormField } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import { marksArticles } from "@/lib/feed/accounts";
import { cadenceProblem } from "@/lib/feed/schedule";
import { agoWords, cadenceWords, weekdayName } from "@/lib/feed/words";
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

/** The most posts the owner wants in Buffer at once. Also shown where a review asks for it. */
export function LimitForm({ brandId, buffer, onDone, onBusy, blocked = false }: {
  brandId: BrandId; buffer: NonNullable<Overview["buffer"]>; onDone: () => void; onBusy?: (busy: boolean) => void;
  /** Something else is being saved around it. */
  blocked?: boolean;
}) {
  const confirmLimit = useMutation(api.queuePlanning.confirmConstraint);
  const { busy, problem, save } = useSave(onBusy);
  // What is chosen here is for this account in Buffer, and says nothing about another one.
  const [identity] = useState(buffer.identity);
  const moved = buffer.identity !== identity;
  const [limit, setLimit] = useState(buffer.ownLimit ?? buffer.limit ?? 10);
  return <form className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    void save(() => confirmLimit({ brandId, identity: identity!, channelLimit: limit, evidence: "Chosen on the Queue page." })).then((ok) => ok && onDone());
  }}><fieldset disabled={busy || blocked} className="min-w-0 space-y-3">
    <FormField label="The most posts to have in Buffer at once" hint={`${buffer.allowed === null ? "" : `Buffer allows ${buffer.allowed}. `}With 0, Resonate sends nothing.`}><Input type="number" autoFocus required min={0} max={5000} value={Number.isNaN(limit) ? "" : limit} onChange={(event) => setLimit(event.target.valueAsNumber)} /></FormField>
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

/** The way to the chosen voice and what these posts could change in it. Not there when it would lead to nothing. */
function VoiceLink({ brandId }: { brandId: BrandId }) {
  const grants = useQuery(api.accessGrants.myGrants, {});
  const voices = useQuery(api.voice.listForBrand, { brandId });
  if (!voices?.some(({ chosen }) => chosen) || !grants?.grants.some(({ capability, scope }) => capability === "voice:edit" && scope === brandId)) return null;
  return <Link className={cn(buttonVariants({ size: "sm", variant: "link" }), "px-0")}
    href={`/settings/voice?brand=${brandId}&open=chosen&return=${encodeURIComponent(`/queue?brandId=${brandId}`)}`}>Compare your voice with these posts</Link>;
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
  /** What Buffer takes. The owner's own limit is told apart from it. */
  const places = buffer && (buffer.allowed ?? buffer.limit);
  return <section aria-labelledby="this-account" className="space-y-2">
    <h2 id="this-account" className="text-rs-lg font-semibold break-words">{page.accountName ?? "This account"}</h2>
    <ul className="divide-y divide-rs-line overflow-hidden rounded-panel border border-rs-line bg-rs-surface">
      <Row title="Posting rhythm" action={canEdit && form !== "rhythm" && <Button size="sm" variant="ghost" onClick={() => onForm("rhythm")}>Change</Button>}>
        {form === "rhythm" && canEdit ? <RhythmForm brandId={brandId} page={page} onDone={close} />
          : <p>{cadenceWords(cadence)}{!cadence.saved && cadence.perWeek > 0 && " This is a starting point. Change it to fit."}
            {marksArticles(brandId) && cadence.perWeek > 0 && " Only posts about an article count here. Whatever else you post is extra."}</p>}
      </Row>
      {buffer ? <Row title="In Buffer" action={canEdit && <Button size="sm" variant="ghost" aria-label="Check the space in Buffer now" loading={capacity.busy} onClick={() => void capacity.check()}>Check now</Button>}>
        <p>{buffer.checkedAt === null ? "Not checked yet."
          : buffer.used === null ? `The last check, ${agoWords(buffer.checkedAt, now)}, did not finish. We do not know how many places are free.`
          : `${buffer.used}${places === null ? "" : ` of ${places}`} places used. Checked ${agoWords(buffer.checkedAt, now)}.`}</p>
        {buffer.ownLimit === 0 ? <p>You set your own limit to 0, so Resonate sends nothing.</p>
          : buffer.ownLimit !== null && buffer.allowed !== null && buffer.ownLimit < buffer.allowed && <p>You set your own limit to {buffer.ownLimit}.</p>}
        {buffer.topUps && buffer.ownLimit !== 0 && <p>While no place is free, a post you confirm waits here and goes to Buffer as soon as there is one.</p>}
        {capacity.answer && <p role="status">{capacity.answer}</p>}
        {form === "limit" && canEdit && buffer.identity ? <LimitForm brandId={brandId} buffer={buffer} onDone={close} />
          : canEdit && buffer.identity && <Button size="sm" variant="link" className="px-0" onClick={() => onForm("limit")}>{buffer.ownLimit === null ? "Set" : "Change"} your own limit</Button>}
      </Row> : <Row title="Sending"><p>Resonate does not send to this account. Copy a post from here and publish it yourself.</p></Row>}
      <Row title="LinkedIn history" action={history && canEdit && <Button size="sm" variant="ghost" aria-label="Check LinkedIn for new posts now" loading={reading.busy || history.running} onClick={() => void reading.check()}>Check now</Button>}>
        <p>{history === undefined ? "Reading…" : history === null ? "Not linked. Posts made outside Resonate are not counted here."
          : history.running ? "Looking for new posts…"
          : history.completeAt === null ? "No complete check yet." : `Checked ${agoWords(history.completeAt, now)}. Runs every day.`}</p>
        {history?.problem && !history.running && <p>{importProblems[history.problem]}</p>}
        {reading.answer && <p role="status">{reading.answer}</p>}
        {history && canEdit && <VoiceLink brandId={brandId} />}
      </Row>
    </ul>
  </section>;
}
