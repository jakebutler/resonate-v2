"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useAction, useConvex, useMutation, useQueries, type RequestForQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { PublishReadiness, ReadinessCheck } from "@/convex/publishReadiness";
import type { PublishRecovery } from "@/lib/publishRecovery";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { List } from "@/components/ui/list";
import { Notice } from "@/components/ui/notice";
import { Field, FieldTitle } from "@/components/ui/field";
import { StatusPill } from "@/components/ui/status-pill";
import { AlreadyPosted } from "@/components/feed/AlreadyPosted";

// Keep the optional recovery contract shared with UX-19c as it lands.
type Readiness = PublishReadiness & { recovery?: PublishRecovery };
type Preview = NonNullable<Readiness["preview"]>;
type Place = Pick<Preview, "accountLabel" | "date" | "time" | "timezone">;
type Standing = NonNullable<Readiness["confirmation"]>;
type Confirmation = { outcome: "scheduled" | "waiting" | "stale-review" | "refused" | "cancelled-before-send" | "rejected" | "held-as-draft" | "unknown"; sentence: string; changed?: string[]; attemptId?: string; providerPostId?: string };
export type ScheduleEditorState = { postId: Id<"v2Posts">; unsavedChanges: boolean; canSave?: boolean; save: () => void };
export type ScheduleReviewProps = {
  postId: Id<"v2Posts">;
  unsavedChanges: boolean;
  onSave?: () => void;
  saveDisabled?: boolean;
  onClose: () => void;
  onFix?: (target: string) => void;
  /** What is said here stays on the screen below, so it is only what cannot stop being true. */
  onOutcome?: (sentence: string) => void;
  /** No references or setting names. For screens that are not for finding faults. */
  plain?: boolean;
  /** Its time passed and nobody confirmed that it went out, so "scheduled" is old news. */
  overdue?: boolean;
};

const unknownSentence = "We could not confirm this went out. Check the account before trying again.";
const unavailableSentence = "We could not check this post. Check again before scheduling.";
const changeNames: Record<string, string> = { post: "post", text: "text", media: "media", hashtags: "hashtags", firstComment: "first comment", time: "time", timezone: "timezone", account: "account", evidence: "checks", attempt: "earlier send", approval: "approval" };
const unknownChecks: Record<string, string> = { account: "the account", "first-comment": "first-comment support", "earlier-send": "the earlier send", "service-wait": "when Buffer can be checked again", article: "the article", access: "your access" };
const fixNames: Record<string, string> = {
  "bufferLive.refreshPostDestination": "Check account",
  "bufferLive.refreshPostCapacity": "Check free spaces",
  "bufferDestinations.confirmFirstComment": "Check first comment",
  "bufferDestinations.bodyLinkAlternative": "Put the link in the text",
  "bufferDestinations.pin": "Review account",
  "bufferLive.refreshStatus": "Check sending status",
  "articlePublication.refresh": "Check article",
  "queuePlanning.confirmConstraint": "Change the limit",
  "articleDependencies.link": "Choose article",
  "articleDependencies.applyLink": "Review link",
  "publishing.reschedule": "Edit date and time",
  media: "Edit media",
  "seriesPlacement.placeSequence": "Open series",
  "postArchive.restore": "Open post",
};
/** Nothing but the owner's yes is missing: it can go to Buffer now, or as soon as there is a place. */
const confirmable = (readiness: Readiness) => readiness.ready || Boolean(readiness.waits);
function checkSentence(check: ReadinessCheck) {
  // The server says in plain words what it does not know about the space.
  if (check.id === "capacity") return check.sentence;
  if (check.result === "unknown") return `We could not check ${unknownChecks[check.id] ?? "this requirement"}. Check it before scheduling.`;
  if (check.fix?.kind === "setting") return "The Buffer connection needs to be set up.";
  return check.sentence;
}
function fixName(check: ReadinessCheck, target: string) {
  return fixNames[target] ?? (check.fix?.kind === "connections" ? "Open Connections" : check.fix?.kind === "field" ? "Edit post" : check.fix?.kind === "wait" ? "Check again" : "How to fix");
}
function accountUrl(channelId?: string) {
  return channelId ? `https://publish.buffer.com/channels/${encodeURIComponent(channelId)}` : "https://publish.buffer.com/";
}
/** Dates are calendar dates in the reviewed timezone, not browser instants. */
function whenThere({ date, time, timezone }: Place) {
  const at = new Date(`${date}T${time}:00Z`);
  // Whatever is saved is shown, also when it is no date.
  if (Number.isNaN(at.getTime())) return `${date} ${time} ${timezone}`.trim();
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(at);
  return `${format({ weekday: "long", month: "long", day: "numeric", year: "numeric" })} at ${format({ hour: "numeric", minute: "2-digit" })} (${timezone.split("/").pop()!.replaceAll("_", " ")} time)`;
}
const whenAndWhere = (preview: Place) => `${whenThere(preview)} on ${preview.accountLabel}`;
const PLACE_FREE = "Resonate sends it to Buffer as soon as a place is free.";
/** A confirmation can end with any change of the post, and then nobody takes back what another screen says about it. */
const CONFIRMED = "You confirmed a post. Until it goes out, the Queue page shows where it stands.";
const heldWords = ({ stands, sentence }: Standing) => (stands && sentence ? `${sentence} Resonate keeps checking, and sends it once this is solved.` : null);
/** What was confirmed, and what comes next. */
export const standingWords = (standing: Standing, start = "You confirmed this") =>
  `${start}${standing.given ? ` for ${whenAndWhere(standing.given)}` : ""}. ${heldWords(standing) ?? PLACE_FREE}`;
function outcomeSentence(result: Confirmation, preview?: Place) {
  switch (result.outcome) {
    case "scheduled": return preview ? `Scheduled for ${whenAndWhere(preview)}.` : result.sentence;
    case "waiting": return preview ? `Confirmed for ${whenAndWhere(preview)}. ${PLACE_FREE}` : result.sentence;
    case "stale-review": return `This post changed after you reviewed it: ${(result.changed ?? ["post"]).map(field => changeNames[field] ?? "post").join(", ")}. Review it again.`;
    case "cancelled-before-send": return `Nothing was sent. ${result.sentence}`;
    case "rejected": return `Buffer did not accept this post: ${result.sentence} Nothing was sent.`;
    case "held-as-draft": return "Buffer holds this as a draft. It is not scheduled.";
    case "unknown": return unknownSentence;
    case "refused": return result.sentence;
  }
}

export function ScheduleReview({ postId, unsavedChanges, onSave, saveDisabled = false, onClose, onFix, onOutcome, plain = false, overdue = false }: ScheduleReviewProps) {
  const client = useConvex();
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    if (unsavedChanges) return;
    const timer = window.setInterval(() => setRefreshKey(key => key + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [unsavedChanges]);
  // useQueries returns query errors as values so stale or unavailable status can
  // close the confirmation path without leaving an older review actionable.
  const queries = useMemo(() => {
    const map: RequestForQueries = {};
    if (!unsavedChanges) map.readiness = { query: api.publishReadiness.getPublishReadiness, args: { postId, refreshKey } };
    return map;
  }, [postId, unsavedChanges, refreshKey]);
  const live = useQueries(queries).readiness as Readiness | Error | undefined;
  const prepare = useAction(api.prepareForPublish.prepareForPublish);
  const confirm = useAction(api.bufferLive.confirmAndSchedule);
  const refresh = useAction(api.bufferLive.refreshStatus);
  const settle = useMutation(api.publishing.settleUnknownSend);
  const confirmAhead = useMutation(api.sendConfirmations.confirm);
  const takeBack = useMutation(api.sendConfirmations.takeBack);
  const [read, setRead] = useState<{ base: typeof live; result: Readiness }>();
  const current = live === undefined || live instanceof Error ? live : read && read.base === live ? read.result : live;
  const [prepared, setPrepared] = useState<Readiness>();
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [result, setResult] = useState<Confirmation>();
  /** Whether the last check brought an answer from Buffer. */
  const [asked, setAsked] = useState<"answered" | "no-answer">();
  const [settlement, setSettlement] = useState<PublishRecovery>();
  const [reviewedAttempt, setReviewedAttempt] = useState<string>();
  const [taken, setTaken] = useState<string>();
  /** The last thing the server said about the owner's yes. Loading, or a check that did not work, says nothing about it. */
  const [standing, setStanding] = useState<Standing>();
  const preparing = useRef(false);
  const preparedOnce = useRef(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const statusRead = useRef(0);
  const liveRef = useRef(live);
  liveRef.current = live;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function readStatus(): Promise<Readiness> {
    const base = liveRef.current;
    const value = await client.query(api.publishReadiness.getPublishReadiness, { postId, refreshKey: -(++statusRead.current) }) as Readiness;
    if (!value) throw new Error("Status unavailable");
    if (mounted.current) { setRead({ base, result: value }); setError(false); }
    return value;
  }
  async function reviewAgain() {
    if (unsavedChanges || preparing.current || inFlight.current) return;
    preparing.current = true; preparedOnce.current = true;
    setBusy(true); setError(false); setPrepared(undefined); setResult(undefined); setSettlement(undefined);
    try {
      // Explicit fresh review still reads recovery first. Never prepare a send
      // while the server says the earlier attempt needs reconciliation.
      const status = await readStatus();
      if (status.recovery && status.recovery.nextAction !== "review") return;
      const base = liveRef.current;
      const next = await prepare({ postId }) as Readiness;
      setReviewedAttempt(status.recovery?.attemptId);
      if (mounted.current) { setPrepared(next); setRead({ base, result: next }); }
    } catch { if (mounted.current) setError(true); }
    finally { preparing.current = false; if (mounted.current) setBusy(false); }
  }
  useEffect(() => {
    if (unsavedChanges) { preparedOnce.current = false; return; }
    if (!current || current instanceof Error || current.recovery || preparedOnce.current) return;
    preparedOnce.current = true; preparing.current = true; setBusy(true);
    const base = liveRef.current;
    void prepare({ postId }).then(value => {
      if (mounted.current) { setPrepared(value as Readiness); setRead({ base, result: value as Readiness }); }
    }).catch(() => { if (mounted.current) setError(true); }).finally(() => {
      preparing.current = false; if (mounted.current) setBusy(false);
    });
    // Preparation is once per open/fresh review. Reactive checks never send.
  }, [current, postId, prepare, unsavedChanges, round]);

  const originalRecovery = current && !(current instanceof Error) ? current.recovery : undefined;
  const late = overdue && originalRecovery?.outcome === "scheduled";
  const recovery = originalRecovery?.nextAction === "review" && originalRecovery.attemptId === reviewedAttempt ? undefined : originalRecovery;
  useEffect(() => {
    if (unsavedChanges || recovery?.outcome !== "pending" || recovery.deadline === undefined) return;
    // Account for clock skew by measuring from the server's reported time.
    const remaining = Math.max(0, recovery.deadline - recovery.serverTime);
    const timer = window.setTimeout(() => { void readStatus().catch(() => setError(true)); }, Math.min(remaining, 2_147_483_647));
    return () => window.clearTimeout(timer);
    // A new pending snapshot resets the server-relative deadline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recovery, unsavedChanges, postId]);

  const currentAvailable = current && !(current instanceof Error);
  const reviewCurrent = Boolean(currentAvailable && confirmable(current) && current.reviewed && prepared?.reviewed === current.reviewed && !recovery);
  if (currentAvailable && current.confirmation && current.confirmation !== standing) setStanding(current.confirmation);
  const told: Confirmation | undefined = result?.outcome === "waiting" && !busy && standing?.stands === false && !standing.used
    ? { outcome: "refused", sentence: `This does not go out by itself any more. ${standing.sentence ?? ""}`.trim() } : result;
  const stands = Boolean(standing?.stands);
  const held = standing ? heldWords(standing) : null;
  // As things are now: a place can have come free, or have been taken, since this was opened.
  const waits = reviewCurrent && currentAvailable && !current.ready;
  const confirmName = waits ? "Confirm" : "Confirm and schedule";
  async function confirmReview() {
    if (unsavedChanges || !reviewCurrent || !prepared?.reviewed || inFlight.current || busy || error) return;
    inFlight.current = true; setBusy(true); setSettlement(undefined);
    let received: Confirmation | undefined;
    try {
      const answer = await (waits ? confirmAhead : confirm)({ postId, reviewed: prepared.reviewed }) as Confirmation;
      if (!mounted.current) return;
      received = answer;
      setResult(answer);
      onOutcome?.(answer.outcome === "waiting" ? CONFIRMED : outcomeSentence(answer, prepared.preview));
      if (answer.outcome === "refused") {
        const status = await readStatus();
        if (!status.recovery) { const next = await prepare({ postId }) as Readiness; setPrepared(next); setRead({ base: liveRef.current, result: next }); }
      } else if (answer.outcome !== "stale-review") await readStatus();
    } catch {
      if (received) { if (!["scheduled", "waiting", "held-as-draft"].includes(received.outcome)) setError(true); return; }
      // This only writes down the owner's yes. Without an answer, reading the post again tells whether it was.
      if (waits) { setError(true); return; }
      // The action may have completed after the connection was lost. Never
      // convert a rejected promise into permission to send another attempt.
      setResult({ outcome: "unknown", sentence: unknownSentence });
      onOutcome?.(unknownSentence);
      try { await readStatus(); } catch { setError(true); }
    } finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }
  async function checkStatus() {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(false); setSettlement(undefined); setAsked(undefined);
    try {
      let answered = true;
      if (recovery?.providerPostId && (recovery.nextAction === "refresh" || late))
        answered = Boolean((await refresh({ postId, attemptId: recovery.attemptId }) as { updated?: boolean } | null)?.updated);
      await readStatus();
      if (mounted.current) setAsked(answered ? "answered" : "no-answer");
      // The first check may be what failed. Now that the post can be read again, it gets another chance.
      if (mounted.current && !prepared) { preparedOnce.current = false; setRound(count => count + 1); }
    } catch { setError(true); }
    finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }
  async function confirmSettlement() {
    const target = settlement;
    if (!target || inFlight.current || error || !currentAvailable || recovery?.nextAction !== "settle" || recovery.providerPostId || recovery.attemptId !== target.attemptId) return;
    inFlight.current = true; setBusy(true); setSettlement(undefined);
    try { await settle({ postId, attemptId: target.attemptId }); await readStatus(); }
    catch { setError(true); }
    finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }

  async function changeMind() {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true);
    try {
      const { sentence } = await takeBack({ postId });
      if (mounted.current) { setTaken(sentence); setStanding({ stands: false }); }
      onOutcome?.(sentence);
      await readStatus();
    } catch { if (mounted.current) setError(true); }
    finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }

  let body: ReactNode;
  let controls: ReactNode;
  // An earlier send must not hide the way to answer, or to take a wrong answer back.
  const published = recovery && currentAvailable
    ? current.checks?.find(check => check.id === "already-published" && check.result === "fail") : undefined;
  const cancel = <Button variant="secondary" onClick={onClose} disabled={inFlight.current}>Cancel</Button>;
  if (unsavedChanges) {
    body = <Notice>Save your changes before scheduling.</Notice>;
    controls = <><Button onClick={onSave} disabled={!onSave || saveDisabled}>Save</Button>{saveDisabled ? <Button variant="secondary" onClick={onClose}>Back to post</Button> : cancel}</>;
  } else if (error || current instanceof Error) {
    body = <Notice tone="danger">{unavailableSentence}</Notice>;
    controls = <><Button onClick={() => void checkStatus()} disabled={busy}>Check status</Button>{cancel}</>;
  } else if (busy && !prepared && !recovery) {
    body = <Notice>Checking the account and its free slots…</Notice>; controls = cancel;
  } else if (inFlight.current && prepared && !recovery) {
    body = <ReviewText preview={prepared.preview} />;
    controls = <><Button disabled>{confirmName}</Button>{cancel}</>;
  } else if (recovery) {
    const sentence = late ? `Buffer accepted this post, but ${asked === "answered" ? "still has" : "has"} not said that it went out. Look for it on LinkedIn or in Buffer.` : recovery.outcome === "scheduled" ? outcomeSentence({ outcome: "scheduled", sentence: recovery.sentence }, recovery) : recovery.outcome === "pending" ? "Checking whether Buffer accepted this post" : recovery.outcome === "unknown" && ["settle", "refresh"].includes(recovery.nextAction) ? unknownSentence : recovery.outcome === "held-as-draft" ? "Buffer holds this as a draft. It is not scheduled." : recovery.sentence;
    body = <div className="space-y-4"><Notice tone={recovery.outcome === "scheduled" && !late ? "success" : "attention"}>{sentence}</Notice>
      {asked === "no-answer" && <p role="alert" className="text-rs-danger">Buffer gave no new answer just now. Try again in a few minutes.</p>}
      {standing?.stands && <Notice>{standingWords(standing, "After that, you confirmed it again")}</Notice>}
      {published && <AlreadyPosted postId={postId} sentence={published.sentence} />}
      {stands && <p className="font-medium">The earlier try</p>}
      <ReviewAccount preview={recovery} />
      <a className="text-rs-action underline" href={accountUrl(recovery.channelId)} target="_blank" rel="noreferrer">{plain ? "Open it in Buffer" : "Open original account"}</a>
      {!plain && <details><summary>Send details</summary><dl className="space-y-2"><dt>Send reference</dt><dd>{recovery.attemptId}</dd><dt>Account reference</dt><dd>{recovery.channelId}</dd><dt>Organization reference</dt><dd>{recovery.organizationId}</dd>{recovery.checkedAt && <><dt>Last checked</dt><dd>{new Date(recovery.checkedAt).toLocaleString()}</dd></>}</dl></details>}
      {settlement && recovery.nextAction === "settle" && recovery.attemptId === settlement.attemptId && !recovery.providerPostId && <Notice tone="attention"><p>Check drafts, scheduled and published posts in {settlement.accountLabel} for {settlement.date} at {settlement.time} {settlement.timezone}. Confirm only if this post is not in any of them.</p><div className="mt-3 flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void confirmSettlement()}>Confirm it is not there</Button><Button variant="secondary" onClick={() => setSettlement(undefined)}>Go back</Button></div></Notice>}
    </div>;
    controls = <>
      {late ? <>{recovery.providerPostId && <Button disabled={busy} onClick={() => void checkStatus()}>Ask Buffer again</Button>}{cancel}</>
        : recovery.outcome === "scheduled" ? <Button onClick={onClose}>Done</Button> : <>
        {recovery.providerPostId && recovery.nextAction === "refresh" && <Button disabled={busy} onClick={() => void checkStatus()}>Refresh status</Button>}
        {!recovery.providerPostId && recovery.nextAction === "settle" && !settlement && <Button disabled={busy} onClick={() => setSettlement(recovery)}>I checked: it is not there</Button>}
        {recovery.nextAction === "review" && <Button disabled={busy} onClick={() => void reviewAgain()}>Review again</Button>}
        {cancel}
      </>}
    </>;
  } else if (told?.outcome === "waiting" && standing?.used) {
    // The attempt says the rest, as soon as it is read.
    body = <Notice>Resonate handed this on to Buffer. Checking what came of it…</Notice>;
    controls = <Button onClick={onClose}>Done</Button>;
  } else if (told && told.outcome !== "refused") {
    const done = told.outcome === "scheduled" || told.outcome === "waiting";
    // While something holds it, a free place alone does not send it.
    body = told.outcome === "waiting" && standing && held ? <Notice tone="attention">{standingWords(standing)}</Notice>
      : <Notice tone={done ? "success" : "attention"}>{outcomeSentence(told, (told.outcome === "waiting" && standing?.given) || prepared?.preview)}</Notice>;
    controls = done ? <Button onClick={onClose}>Done</Button> : <>
      {told.outcome === "held-as-draft" && <Button asChild variant="secondary"><a href={accountUrl()} target="_blank" rel="noreferrer">Open account</a></Button>}
      {told.outcome === "stale-review" && <Button disabled={busy} onClick={() => void reviewAgain()}>Review again</Button>}
      {(["cancelled-before-send", "rejected"].includes(told.outcome)) && currentAvailable && confirmable(current) && <Button disabled={busy} onClick={() => void reviewAgain()}>Review again</Button>}
      {told.outcome === "unknown" && <Button disabled={busy} onClick={() => void checkStatus()}>Check status</Button>}{cancel}
    </>;
  } else if (prepared && !reviewCurrent) {
    const blocked = [currentAvailable ? current : undefined, prepared].find(readiness => readiness && !confirmable(readiness));
    const checks = blocked?.checks.filter(check => check.result === "fail" || check.result === "unknown") ?? [];
    body = <>{stands && <Notice>You confirmed this, and that still counts.</Notice>}
      {checks.length ? <ReadinessBlockers plain={plain} postId={postId} checks={checks} onFix={target => onFix?.(target)} onRecheck={() => void reviewAgain()} /> : <Notice tone="attention">The post or its checks changed. Review it again before scheduling.</Notice>}</>;
    controls = <><Button disabled={busy} onClick={() => void reviewAgain()}>Review again</Button>{cancel}</>;
  } else if (prepared && waits && stands) {
    body = <><Notice tone={held ? "attention" : "success"}>You confirmed this. {held ?? PLACE_FREE}</Notice><ReviewText preview={prepared.preview} given /></>;
    controls = <><Button onClick={onClose}>Done</Button><Button variant="secondary" disabled={busy} onClick={() => void changeMind()}>Take it back</Button></>;
  } else if (prepared) {
    body = <>{waits && <Notice>No place in Buffer is free now. Confirm this, and Resonate sends it there as soon as there is one. If none is free before its time, it will not go out.</Notice>}
      {!waits && stands && <Notice>You confirmed this already. {held ?? "A place in Buffer is free now, and Resonate sends it there by itself if nothing else is in the way."} You can also do it yourself now.</Notice>}
      <ReviewText preview={prepared.preview} /></>;
    controls = <><Button disabled={busy || !prepared.preview} onClick={() => void confirmReview()}>{confirmName}</Button>{cancel}</>;
  } else {
    body = <Notice>Checking the account and its free slots…</Notice>; controls = cancel;
  }
  return <ScheduleReviewPanel footer={controls}>
    {told?.outcome === "refused" && !recovery && !unsavedChanges && !inFlight.current &&
      <Notice tone="attention">{told.sentence}</Notice>}
    {taken && !result && !recovery && !unsavedChanges && !stands && <Notice>{taken}</Notice>}
    {body}
  </ScheduleReviewPanel>;
}

export function ScheduleReviewPanel({ children, footer, autoFocus = true }: { children: ReactNode; footer: ReactNode; autoFocus?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  // A pending confirmation disables the focused button before the response
  // replaces it. Keep the next Tab inside the review even before first paint.
  useLayoutEffect(() => {
    const root = panel.current;
    if (!autoFocus || !root) return;
    const active = document.activeElement;
    if (!root.contains(active) || active?.matches(":disabled")) root.focus();
  }, [autoFocus, footer]);
  return <div ref={panel} tabIndex={-1} aria-label="Schedule review" className="w-full min-w-0 outline-none">
    <Panel title="Schedule review" className="w-full" footer={<div className="flex flex-wrap gap-2">{footer}</div>}>
      <div className="max-h-[55dvh] min-w-0 space-y-4 overflow-y-auto overscroll-contain" aria-live="polite" aria-atomic="false">{children}</div>
    </Panel>
  </div>;
}
function ReviewAccount({ preview }: { preview: Place }) {
  return <div className="space-y-3"><Field><FieldTitle>Account</FieldTitle><p>{preview.accountLabel}</p></Field><Field><FieldTitle>Date and time</FieldTitle><p>{whenThere(preview)}</p></Field></div>;
}
export function ReviewText({ preview, given = false }: { preview?: Preview; /** Confirmed already. */ given?: boolean }) {
  if (!preview) return <Notice tone="attention">The review is unavailable. Check again before scheduling.</Notice>;
  return <div className="space-y-4">{!given && <StatusPill tone="action">Ready to review</StatusPill>}<Field><FieldTitle>Text to send</FieldTitle><p data-testid="schedule-review-text" className="whitespace-pre-wrap break-words">{preview.text}</p></Field>{preview.firstComment && <Field><FieldTitle>First comment</FieldTitle><p className="whitespace-pre-wrap break-words">{preview.firstComment}</p></Field>}{Boolean(preview.media?.length) && <Field><FieldTitle>Images to send</FieldTitle><ol className="space-y-3">{preview.media!.map((image, index) => <li key={image.id} className="flex items-start gap-3"><img src={image.thumbnailUrl} alt="" className="h-20 w-20 shrink-0 rounded-control object-cover" /><div className="min-w-0 space-y-1"><p className="text-rs-sm font-medium">Image {index + 1}</p><p className="break-words">{image.decorative ? "Decorative, no description" : image.altText}</p></div></li>)}</ol></Field>}<ReviewAccount preview={preview} /></div>;
}
function ReadinessBlockers({ postId, checks, onFix, onRecheck, plain }: { plain: boolean; postId: Id<"v2Posts">; checks: ReadinessCheck[]; onFix: (target: string) => void; onRecheck: () => void }) {
  return <List aria-label="What needs attention">{checks.map(check => <li key={check.id} className="space-y-3 p-3"><p>{checkSentence(check)}</p>{check.id === "already-published" ? <AlreadyPosted postId={postId} onAnswered={onRecheck} /> : check.fix?.kind === "setting" ? plain ? <Button variant="secondary" onClick={() => onFix("Settings")}>Open Settings</Button> : <details><summary>How to fix</summary><p>Open Settings and check {check.fix.target}{check.fix.alternatives?.map(target => `, ${target}`)}.</p><Button variant="secondary" onClick={() => onFix("Settings")}>Open Settings</Button></details> : <div className="flex flex-wrap gap-2">{[check.fix?.target ?? "review", ...(check.fix?.alternatives ?? [])].map(target => <Button key={target} variant="secondary" onClick={() => check.fix?.kind === "wait" || target === "review" || ["bufferDestinations.pin", "bufferLive.refreshPostCapacity", "articlePublication.refresh"].includes(target) ? onRecheck() : onFix(target)}>{fixName(check, target)}</Button>)}</div>}</li>)}</List>;
}

// Both entry points route a blocker to the same existing account/editor control.
export function focusScheduleFix(root: ParentNode | null, target: string, brandId?: string) {
  if (target === "Connections" || target === "Settings") { window.location.assign("/#connections"); return; }
  if (target === "seriesPlacement.placeSequence") { window.location.assign("/series"); return; }
  if (target === "queuePlanning.confirmConstraint" && brandId) {
    window.location.assign(`/queue?brandId=${encodeURIComponent(brandId)}&section=limits`);
    return;
  }
  if (!root) return;
  let control = [...root.querySelectorAll<HTMLElement>("[data-schedule-fix]")].find(element => element.dataset.scheduleFix === target);
  if (!control && target === "bufferLive.refreshStatus") control = root.querySelector<HTMLElement>('[aria-label="Delivery receipt"] button') ?? undefined;
  if (!control && target === "series") control = root.querySelector<HTMLElement>('[aria-label="Article publication dependency"] select') ?? undefined;
  const fields: Record<string, string> = { scheduledDate: 'input[type="date"]', scheduledTime: 'input[type="time"]', "publishing.reschedule": 'input[type="date"]', linkedinFirstComment: 'textarea[aria-label="First comment"]' };
  if (!control && fields[target]) control = root.querySelector<HTMLElement>(fields[target]) ?? undefined;
  if (!control && (target === "title" || target === "timezone")) {
    const label = [...root.querySelectorAll("label")].find(label => label.textContent?.trim().toLowerCase().startsWith(target));
    control = label?.querySelector<HTMLElement>("input, select") ?? undefined;
  }
  control ??= root.querySelector<HTMLElement>("textarea") ?? undefined;
  if (!control) return;
  for (let parent = control.parentElement; parent; parent = parent.parentElement) if (parent instanceof HTMLDetailsElement) parent.open = true;
  control.scrollIntoView?.({ block: "center" }); control.focus();
}

/** Everything in the panel under the review cannot be reached until it closes, also what appears there meanwhile. */
function cover(review: HTMLElement) {
  const panel = review.closest('[role="dialog"], aside');
  if (!panel) return;
  const covered = new Set<HTMLElement>();
  const apply = () => {
    for (let layer = review; layer !== panel && layer.parentElement; layer = layer.parentElement)
      for (const other of layer.parentElement.children)
        if (other !== layer && other instanceof HTMLElement && !other.inert) { other.inert = true; covered.add(other); }
  };
  apply();
  const watch = new MutationObserver(apply);
  watch.observe(panel, { childList: true, subtree: true });
  return () => { watch.disconnect(); covered.forEach((other) => { other.inert = false; }); };
}

export function ScheduleReviewTrigger({ postId, editor, embedded = false, disabled, onFix, onOutcome, plain, overdue, label = "Schedule…", variant }: { label?: string; variant?: "secondary"; disabled?: boolean; plain?: boolean; overdue?: boolean; postId: Id<"v2Posts">; editor?: ScheduleEditorState | null; embedded?: boolean; onFix?: (target: string) => void; onOutcome?: (sentence: string) => void }) {
  const [open, setOpen] = useState(false);
  const [waitingForSave, setWaitingForSave] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const dirty = editor?.postId === postId && editor.unsavedChanges;
  if (waitingForSave && editor?.postId === postId && !editor.unsavedChanges) {
    setWaitingForSave(false); setOpen(true);
  }
  useLayoutEffect(() => (embedded && open && dialog.current ? cover(dialog.current) : undefined), [embedded, open]);
  // What it covered has to be back before it can take the focus.
  function close() { flushSync(() => setOpen(false)); trigger.current?.focus(); }
  function saveThenReview() {
    // The editor owns approval acknowledgement, stale-save errors and refusals.
    // Reveal it during saving so those controls remain reachable, then reopen
    // only after the editor reports that the saved version is clean.
    setWaitingForSave(true); close(); editor?.save();
  }
  return <div className={embedded && open ? "w-full" : undefined}>
    <Button ref={trigger} variant={variant} disabled={disabled && !open} onClick={() => { setWaitingForSave(false); setOpen(true); }} aria-expanded={open}>{label}</Button>
    {open && <div ref={dialog} role={embedded ? undefined : "dialog"} aria-modal={embedded ? undefined : true} aria-label={embedded ? undefined : "Schedule post"}
      data-schedule-open="true" className={embedded ? "absolute inset-0 z-20 flex items-center bg-rs-surface" : "fixed inset-0 z-50 flex items-center justify-center bg-rs-ink/30 p-0 sm:p-6"}
      onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); if (!dialog.current?.querySelector('button:disabled')?.textContent?.startsWith("Confirm")) close(); }
        if (event.key === "Tab") {
          const buttons = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], summary, [tabindex="0"]') ?? [])].filter(element => element.getClientRects().length > 0);
          const first = buttons[0], last = buttons.at(-1);
          if (event.shiftKey && (document.activeElement === first || !buttons.includes(document.activeElement as HTMLElement))) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
      <div className={embedded ? undefined : "w-full max-w-2xl"}><ScheduleReview key={`${postId}:${dirty ? "unsaved" : "saved"}`} postId={postId} unsavedChanges={Boolean(dirty)} saveDisabled={editor?.postId === postId && editor.canSave === false} onSave={editor?.postId === postId ? saveThenReview : undefined} onClose={close} onFix={target => { close(); onFix?.(target); }} onOutcome={onOutcome} plain={plain} overdue={overdue} /></div>
    </div>}
  </div>;
}
