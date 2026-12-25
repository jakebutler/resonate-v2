"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useAction, useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useSave } from "@/components/feed/useSave";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { refusalText } from "@/lib/feed/refusal";
import { dollarWords } from "@/lib/feed/words";

type State = FunctionReturnType<typeof api.voiceComparison.state>;
type Result = NonNullable<State["result"]>;
type Suggestion = Result["suggestions"][number];

const control = "min-h-11 h-auto max-w-full whitespace-normal text-left";
const day = (at: number) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(at);
const posts = (count: number) => `${count} ${count === 1 ? "post" : "posts"}`;

function SuggestionRow({ suggestion, ticked, disabled, onTick }: { suggestion: Suggestion; ticked: boolean; disabled: boolean; onTick: (ticked: boolean) => void }) {
  const id = useId();
  const { find, text, why, quotes } = suggestion;
  return <li className="space-y-3 p-4">
    <label className="flex min-h-11 items-start gap-3">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-rs-action" checked={ticked} disabled={disabled}
        aria-labelledby={`${id}-kind ${find ? `${id}-from ${id}-find ${id}-to ` : ""}${id}-text`} aria-describedby={`${id}-why`} onChange={(event) => onTick(event.target.checked)} />
      <span className="min-w-0 space-y-2">
        <span id={`${id}-kind`} className="block text-rs-sm font-medium text-rs-ink-muted">{find ? "Change" : "Add"}</span>
        {find && <span className="block break-words whitespace-pre-wrap text-rs-ink-muted"><span id={`${id}-from`} className="sr-only">From </span><del id={`${id}-find`}>{find}</del></span>}
        <span className="block break-words whitespace-pre-wrap font-medium">{find && <span id={`${id}-to`} className="sr-only">To </span>}<span id={`${id}-text`}>{text}</span></span>
      </span>
    </label>
    <div className="space-y-2 pl-8 text-rs-sm">
      <p id={`${id}-why`}>{why}</p>
      <ul className="space-y-2 border-l-2 border-rs-line pl-3 text-rs-ink-muted">
        {quotes.map((quote, index) => <li key={index} className="break-words">“{quote.text}” {quote.url
          ? <a className="inline! min-h-0! text-rs-action underline" href={quote.url} target="_blank" rel="noreferrer" aria-label={`Post of ${day(quote.sentAt)} on LinkedIn`}>{day(quote.sentAt)}</a> : day(quote.sentAt)}</li>)}
      </ul>
    </div>
  </li>;
}

/** What a comparison brought. It belongs to the version it was made for, and one save uses it up. */
function ComparisonResult({ result, onSaved, onBusy }: { result: Result; onSaved: (version: number) => void; onBusy: (busy: boolean) => void }) {
  const { runId, version, suggestions, outdated } = result;
  const save = useMutation(api.voiceComparison.save);
  const close = useMutation(api.voiceComparison.close);
  const saving = useSave(onBusy);
  const [ticked, setTicked] = useState<string[]>([]);
  // One that is gone since then cannot be saved with the others.
  const chosen = ticked.filter((id) => suggestions.some((one) => one.id === id));
  const saveChosen = async () => {
    let saved: { version: number } | undefined;
    await saving.save(async () => { saved = await save({ runId, ids: chosen }); });
    // Also when this list is gone already: the new version can arrive before the answer does.
    if (saved) onSaved(saved.version);
  };
  const put = () => void saving.save(() => close({ runId }));
  const from = result.from !== null && result.to !== null && ` from ${day(result.from)} to ${day(result.to)}`;
  return <div className="space-y-3">
    {suggestions.length === 0
      ? <Notice tone={outdated ? "attention" : "info"} action={<Button className={control} variant="secondary" loading={saving.busy} onClick={put}>OK</Button>}>
        {outdated ? "The posts these suggestions quoted have changed on LinkedIn since then, so there is nothing left of them. You can compare again."
          : `No changes stood out in ${posts(result.posts)}${from || ""}.`}</Notice>
      : <>
        <p>Suggestions from {posts(result.posts)}{from}. Tick what fits. The quotes are examples and are not saved with it.</p>
        {outdated > 0 && <p className="text-rs-sm text-rs-ink-muted">{outdated === 1 ? "1 suggestion is gone, because a post it quoted has changed." : `${outdated} suggestions are gone, because posts they quoted have changed.`}</p>}
        <ul aria-label="Suggestions" className="divide-y divide-rs-line overflow-hidden rounded-panel border border-rs-line">
          {suggestions.map((one) => <SuggestionRow key={one.id} suggestion={one} ticked={chosen.includes(one.id)} disabled={saving.busy}
            onTick={(on) => setTicked(on ? [...chosen, one.id] : chosen.filter((id) => id !== one.id))} />)}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button className={control} disabled={!chosen.length || saving.busy} loading={saving.busy} onClick={() => void saveChosen()}>
            {chosen.length ? `Save ${chosen.length} ${chosen.length === 1 ? "change" : "changes"} as version ${version + 1}` : `Save as version ${version + 1}`}</Button>
          <Button className={control} variant="secondary" disabled={saving.busy} onClick={put}>None of these</Button>
        </div>
      </>}
    {saving.problem && <Notice tone="danger">{saving.problem}</Notice>}
  </div>;
}

/** Holds a saved voice against what was really published, and suggests. Nothing changes without a save. */
export function VoiceComparison({ profileId, version, onSaved, onBusy }: {
  profileId: Id<"voiceProfiles">; version: number; onSaved: (version: number) => void; onBusy: (busy: boolean) => void;
}) {
  const title = useId();
  const [refreshKey, setRefreshKey] = useState(0);
  const queries = useMemo((): RequestForQueries => ({ state: { query: api.voiceComparison.state, args: { profileId, refreshKey } } }), [profileId, refreshKey]);
  const read = useQueries(queries).state as State | Error | undefined;
  // Reading it again takes a moment, and what was there does not go away for that.
  const [state, setState] = useState<State>();
  if (read && !(read instanceof Error) && read !== state) setState(read);
  const compare = useAction(api.voiceComparison.compare);
  const close = useMutation(api.voiceComparison.close);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string>();
  const latest = state?.latest, result = state?.result;
  // Its answer got lost on the way, but it worked.
  if (result && problem) setProblem(undefined);
  const comparing = asking || latest?.state === "comparing";
  useEffect(() => {
    if (!comparing) return;
    // A comparison that broke off only shows once its time is over.
    const timer = window.setInterval(() => setRefreshKey((key) => key + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [comparing]);
  async function start() {
    setAsking(true); setProblem(undefined);
    if (latest?.state === "failed") void close({ runId: latest.runId }).catch(() => {});
    try { await compare({ profileId, version, requestId: crypto.randomUUID() }); }
    // What the server wrote down says more than an answer that got lost.
    catch (error) { setProblem(refusalText(error)); }
    finally { setAsking(false); }
  }
  const failed = comparing ? undefined : latest?.state === "failed" ? latest.problem : problem;
  return <section aria-labelledby={title} className="space-y-3">
    <h3 id={title} className="text-rs-lg font-semibold">Compare with your posts</h3>
    {failed && <Notice tone="attention">{failed}</Notice>}
    {read instanceof Error && !state ? <p className="text-rs-ink-muted">This cannot be read at the moment. The voice itself is not affected.</p>
      : !state ? <p role="status" className="text-rs-ink-muted">Reading…</p>
      : result && !comparing ? <ComparisonResult key={result.runId} result={result} onSaved={onSaved} onBusy={onBusy} />
      : <>
        {state.posts > 0 && state.since !== null && !comparing && !state.refusal && <p>
          Looks at how {posts(state.posts)} of yours on LinkedIn {state.posts === 1 ? "is" : "are"} written, the oldest from {day(state.since)}, and suggests what this voice could say about it.
          Posts that came from Resonate do not count. Nothing changes until you save.</p>}
        {comparing ? <p role="status">Comparing. This can take a minute, and the answer stays here if you leave.</p>
          : state.refusal ? <p className="text-rs-ink-muted">{state.refusal}</p>
          : state.cost && <p className="text-rs-sm text-rs-ink-muted">Costs up to {dollarWords(state.cost.estimate)}. {dollarWords(state.cost.used)} of {dollarWords(state.cost.limit)} was used in the last 24 hours.</p>}
        {(comparing || !state.refusal) && <Button className={control} variant="secondary" loading={comparing} disabled={comparing} onClick={() => void start()}>Compare with my posts</Button>}
      </>}
  </section>;
}
