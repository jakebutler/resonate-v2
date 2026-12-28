"use client";
import { useMutation, useQuery } from "convex/react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import { agoWords, mailProblemWords } from "@/lib/feed/words";
import { useSave } from "./useSave";

/**
 * Emails about every linked account of this person: when something goes wrong, and on Mondays.
 * What is being typed is kept by the page, so another account can be looked at meanwhile.
 */
export function Emails({ now, linked, typed, onTyped }: {
  now: number;
  /** The account on the page. One that was never linked is in no email. */
  linked: boolean;
  typed?: string; onTyped: (address?: string) => void;
}) {
  const settings = useQuery(api.feedWatch.settings, {});
  const saveSettings = useMutation(api.feedWatch.saveSettings);
  const { busy, problem, setProblem, save } = useSave();
  if (!settings) return null;
  const { address, on, ready, sentAt } = settings;
  const store = (turnOn: boolean, to: string) =>
    save(() => saveSettings({ on: turnOn, address: to, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  const close = () => { onTyped(undefined); setProblem(undefined); };
  const wrong = ready ? settings.problem : "setup";
  // What was typed is kept by the page, for when emails can be sent again.
  const open = typed !== undefined && ready;
  return <section aria-labelledby="emails" className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <h2 id="emails" className="text-rs-lg font-semibold">Emails</h2>
      {!open && ready && <Button size="sm" variant="ghost" aria-label={on ? "Change where emails go" : undefined} onClick={() => onTyped(address ?? "")}>{on ? "Change" : "Turn on"}</Button>}
    </div>
    <div className="space-y-2 rounded-panel border border-rs-line bg-rs-surface px-4 py-3 text-rs-ink-muted">
      {open ? <form className="space-y-3 text-rs-ink" onSubmit={(event) => {
        event.preventDefault();
        void store(true, typed).then((ok) => ok && close());
      }}>
        <FormField label="Send them to"><Input type="email" autoFocus required disabled={busy} maxLength={254} autoComplete="email" value={typed} onChange={(event) => { onTyped(event.target.value); setProblem(undefined); }} /></FormField>
        {problem && <p role="alert" className="text-rs-sm text-rs-danger">{problem}</p>}
        <div className="flex gap-2"><Button type="submit" loading={busy}>{on ? "Save" : "Turn on"}</Button><Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</Button></div>
      </form> : <>
        {!on ? <p>{ready ? "Get an email when a post fails or misses its date, and a short one on Mondays about the week." : mailProblemWords.setup}</p> : <>
          <p className="break-words">To {address}, when a post fails or misses its date, and on Mondays. For all your linked accounts.</p>
          {wrong ? <p className="text-rs-danger">{mailProblemWords[wrong]}</p>
            : <p>{sentAt === null ? "The first one is on its way." : `Last sent ${agoWords(sentAt, now)}.`}</p>}
          <Button size="sm" variant="link" className="px-0" loading={busy} onClick={() => void store(false, address ?? "")}>Turn off</Button>
        </>}
        {problem && <p role="alert" className="text-rs-danger">{problem}</p>}
      </>}
      {!linked && (ready || on) && <p>The account on this page is not linked, so no email is about it.</p>}
    </div>
  </section>;
}
