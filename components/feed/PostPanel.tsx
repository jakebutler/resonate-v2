"use client";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import { useMutation } from "convex/react";
import { ScheduleReviewTrigger } from "@/components/publishing/ScheduleReview";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { localDay } from "@/lib/cadence";
import { afterDateWords, dateWords, dayWords, needWords, placeWords, statusFor, viewsWords, whenWords } from "@/lib/feed/words";
import { scheduleToUtcIso } from "@/lib/schedules";
import { CompareCopies } from "./AlreadyPosted";
import type { BrandId, Overview } from "./types";
import { usePin } from "./usePin";
import { usePostDetail, type Detail } from "./usePostDetail";
import { useReturnFocus } from "./useReturnFocus";
import { useSave } from "./useSave";

type Saving = ReturnType<typeof useSave>;
/** What was just saved, and how to tell from the post itself that it is still true. */
type Saved = { text: string; holds: (post: Detail) => boolean };
const dateFixes = ["publishing.reschedule", "scheduledDate", "scheduledTime", "timezone"];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-1"><h3 className="text-rs-sm font-medium text-rs-ink-muted">{title}</h3>{children}</section>;
}

function More({ summary, open, children }: { summary: string; open?: boolean; children: ReactNode }) {
  return <details open={open} className="rounded-control border border-rs-line px-3 py-2">
    <summary className="cursor-pointer font-medium">{summary}</summary>
    <div className="pt-3">{children}</div>
  </details>;
}

/** A new day for this one post. The same check as planning several at once. */
function DateForm({ id, version, brandId, page, own, saving, blocked, onSaved }: {
  id: string; version: string; brandId: BrandId; page: Overview; saving: Saving; blocked: boolean; onSaved: (saved: Saved) => void;
  /** The day it already has, when only the time is missing. */
  own?: string;
}) {
  const accept = useMutation(api.feed.acceptDates);
  const { busy, problem, save } = saving;
  const { cadence, sendable } = page;
  const { timezone } = cadence;
  const days = page.weeks.flatMap((week) => week.days).filter((day) => day.at !== null);
  const planned = page.suggestions.find((s) => s.candidateId === id);
  const [day, setDay] = useState(own ?? (days.find((d) => d.at === planned?.at) ?? days[0])?.day ?? "");
  const [time, setTime] = useState(cadence.time);
  return <form className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    const at = Date.parse(scheduleToUtcIso({ scheduledDate: day, scheduledTime: time, timezone }));
    void save(() => accept({ brandId, timezone, moves: [{
      postId: id as Id<"v2Posts">, expectedVersion: version, scheduledDate: day, scheduledTime: time,
    }] })).then((ok) => ok && onSaved({
      text: `${day === own ? "Set for" : "Moved to"} ${dayWords(day, "long")}. ${afterDateWords(1, sendable)}`,
      holds: (post) => post.status === "not-confirmed" && post.at === at,
    }));
  }}>
    <div className="grid grid-cols-2 gap-3">
      <FormField label={own ? "Date" : "New date"}><Input type="date" required data-feed-date min={localDay(page.now, timezone)} value={day} onChange={(event) => setDay(event.target.value)} /></FormField>
      <FormField label="Time" hint={placeWords(timezone)}><Input type="time" required value={time} onChange={(event) => setTime(event.target.value)} /></FormField>
    </div>
    {problem && <p role="alert" className="text-rs-sm text-rs-danger">{problem}</p>}
    <Button type="submit" variant={own ? "primary" : "secondary"} loading={busy} disabled={!day || !time || blocked}>{own ? "Set the time" : "Set this date"}</Button>
  </form>;
}

/** "I posted this myself", for a post the import has not seen. */
function PostedForm({ id, seen, page, saving, blocked, onSaved }: {
  id: string; seen: string; page: Overview; saving: Saving; blocked: boolean; onSaved: (saved: Saved) => void;
}) {
  const mark = useMutation(api.feed.markPosted);
  const { busy, problem, save } = saving;
  const { timezone } = page.cadence;
  const today = localDay(page.now, timezone);
  const [day, setDay] = useState(today);
  const [url, setUrl] = useState("");
  return <form className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    void save(() => mark({
      postId: id as Id<"v2Posts">, seen, ...(url.trim() ? { url: url.trim() } : {}),
      at: Math.min(Date.now(), Date.parse(scheduleToUtcIso({ scheduledDate: day, scheduledTime: "12:00", timezone }))),
    })).then((ok) => ok && onSaved({ text: "Marked as posted. Resonate will never send it.", holds: (post) => post.status === "live" }));
  }}>
    <FormField label="The day it went out"><Input type="date" required max={today} value={day} onChange={(event) => setDay(event.target.value)} /></FormField>
    <FormField label="Its address on LinkedIn (optional)"><Input type="url" value={url} placeholder="https://www.linkedin.com/…" onChange={(event) => setUrl(event.target.value)} /></FormField>
    {problem && <p role="alert" className="text-rs-sm text-rs-danger">{problem}</p>}
    <Button type="submit" variant="secondary" loading={busy} disabled={!day || blocked}>Mark as posted</Button>
  </form>;
}

function CopyButton({ text, primary }: { text: string; primary: boolean }) {
  const [last, setLast] = useState<{ text: string; ok: boolean }>();
  // "Copied" is only true for the text that was copied.
  const now = last?.text === text ? last : undefined;
  return <Button variant={primary ? "primary" : "ghost"} size={primary ? "default" : "sm"} onClick={() => {
    navigator.clipboard.writeText(text).then(() => setLast({ text, ok: true }), () => setLast({ text, ok: false }));
  }}>{now ? (now.ok ? "Copied" : "Select the text to copy it") : "Copy the text"}</Button>;
}

type BodyProps = Pick<PanelProps, "brandId" | "page" | "onOpen" | "onRead"> & {
  post: Detail;
  /** A save is running. Until it ends, nothing else may start and the panel stays. */
  busy: boolean; onBusy: (busy: boolean) => void;
};

function PostBody({ post, brandId, page, onOpen, onRead, busy, onBusy }: BodyProps) {
  const { timezone } = page.cadence;
  const { sendable } = page;
  const unsent = post.kind === "post" && ["missed", "draft", "not-confirmed", "failed"].includes(post.status) && !post.question;
  const movable = post.kind === "post" && post.canMove;
  const version = usePin(movable ? post.version : null);
  const seen = usePin(post.canEdit ? post.seen : null);
  const date = useSave(onBusy);
  const posted = useSave(onBusy);
  const [saved, setSaved] = useState<Saved>();
  const [own, setOwn] = useState<Saved["holds"]>();
  // The owner's own save is no surprise. Everything else that came with it is, and so is another text.
  if (own) {
    setOwn(undefined);
    if (own(post)) version.release();
  }
  const changed = !busy && ((movable && version.changed) || ((movable || unsent) && seen.changed));
  const onSaved = (saved: Saved) => { setOwn(() => saved.holds); setSaved(saved); };
  const shown = movable && !version.changed && !seen.changed ? post.version : null;
  useEffect(() => { if (shown) onRead?.(post.id, shown); }, [post.id, shown, onRead]);
  // On an account Resonate cannot send to, the owner picks the moment. Only the day matters there.
  const needsTime = post.need === "time" && sendable;
  const need = post.kind === "post" ? needWords(post.need, sendable, post.canEdit) : null;
  return <>
    {saved?.holds(post) && <Notice tone="success">{saved.text}</Notice>}
    {changed && <Notice tone="attention" title="This post changed while you had it open" action={<Button size="sm" variant="secondary" onClick={() => { version.release(); seen.release(); }}>I have read it</Button>}>
      What you see now is the newest version. Read it again before you go on.</Notice>}
    {need && <Notice tone={post.need === "check" || post.need === "retry" ? "danger" : "attention"}>{need}</Notice>}
    {post.kind === "post" && (post.question || post.receipt) && <CompareCopies postId={post.id as Id<"v2Posts">} post={post} onBusy={onBusy} onAnswered={() => setOwn(() => () => true)}
      sentence={post.receipt ? "You marked this as posted, so Resonate never sends it." : undefined} />}
    {movable && version.value && <More summary={needsTime ? "Choose a time" : ["missed", "draft"].includes(post.status) ? "Choose a new date" : "Change the date"}
      open={needsTime || ["missed", "draft"].includes(post.status)}>
      <DateForm id={post.id} version={version.value} brandId={brandId} page={page} saving={date} blocked={changed || busy} onSaved={onSaved}
        own={needsTime && post.at !== null ? localDay(post.at, timezone) : undefined} /></More>}
    <Section title="Text"><p className="rounded-control border border-rs-line p-3 break-words whitespace-pre-wrap">{post.text}</p></Section>
    {post.firstComment && <Section title="First comment"><p className="break-words whitespace-pre-wrap">{post.firstComment}</p></Section>}
    {post.article && <Section title="Article">
      <p className="break-words">{post.articleUrl && post.article.live
        ? <a className="text-rs-action underline" href={post.articleUrl} target="_blank" rel="noreferrer">{post.article.title}</a> : post.article.title}
        {!post.article.live && <span className="text-rs-ink-muted"> · Not confirmed as live</span>}</p>
    </Section>}
    {post.kind === "post" && post.series.length > 0 && <Section title="Series">
      {post.series.map((series) => <p key={series.id} className="break-words"><Link className="text-rs-action underline" href={`/series?seriesId=${encodeURIComponent(series.id)}`}>{series.title}</Link>{series.kind === "sequence" && `, part ${series.order}`}</p>)}
    </Section>}
    {post.others.length > 0 && <Section title="Other posts about this article">
      <ul className="space-y-1">{post.others.map((other) => <li key={other.id} className="break-words">
        <button type="button" disabled={busy} className="max-w-full text-left break-words text-rs-action underline" onClick={() => onOpen(other.id)}>{other.title}</button>
        <span className="text-rs-sm text-rs-ink-muted"> · {[other.status === "cancelled" || other.status === "hidden" ? null : statusFor(other.status, sendable).word,
          other.at === null ? null : dateWords(other.at, timezone)].filter(Boolean).join(", ")}</span>
      </li>)}</ul>
    </Section>}
    {unsent && seen.value && <More summary="I posted this myself" open={!sendable}><PostedForm id={post.id} seen={seen.value} page={page} saving={posted} blocked={changed || busy} onSaved={onSaved} /></More>}
  </>;
}

type PanelProps = {
  id: string; brandId: BrandId; page: Overview; left: number;
  onOpen: (id: string) => void; onNext?: () => void; onLimits: () => void;
  /** This version of a post was on the screen. */
  onRead?: (id: string, version: string) => void;
};

function PostContent({ id, brandId, page, left, onOpen, onNext, onLimits, onRead, busy, onBusy, panel }:
  PanelProps & Pick<BodyProps, "busy" | "onBusy"> & { panel: RefObject<HTMLDivElement | null> }) {
  const { failed, post: found } = usePostDetail(id);
  const { timezone } = page.cadence;
  const status = found && found.status !== "hidden" && found.status !== "cancelled" ? statusFor(found.status, page.sendable) : null;
  const editor = `/?postId=${encodeURIComponent(id)}`;

  function fix(target: string) {
    if (target === "queuePlanning.confirmConstraint") return onLimits();
    const input = panel.current?.querySelector<HTMLInputElement>("[data-feed-date]");
    if (dateFixes.includes(target) && input) {
      const closed = input.closest("details");
      if (closed) closed.open = true;
      return input.focus();
    }
    window.location.assign(target === "Connections" || target === "Settings" ? "/#connections" : target === "seriesPlacement.placeSequence" ? "/series" : editor);
  }

  const canReview = found?.kind === "post" && page.sendable && found.canEdit && !found.question && found.need !== "time" &&
    ["not-confirmed", "failed", "needs-check", "in-buffer", "sending"].includes(found.status);
  const reviewLabel = found?.status === "not-confirmed" ? "Review and confirm" : found?.status === "failed" ? "Review and try again" : "Check the status";
  const byHand = found?.kind === "post" && !page.sendable && ["not-confirmed", "missed", "draft"].includes(found.status);
  return <>
    <SheetHeader className="gap-2 border-b border-rs-line pr-12">
      <SheetTitle className="line-clamp-3 text-rs-xl font-semibold break-words">{found?.title ?? "Post"}</SheetTitle>
      <SheetDescription asChild><div className="flex flex-wrap items-center gap-2 text-rs-ink-muted">
        {status && <StatusPill tone={status.tone}>{status.word}</StatusPill>}
        {found && <span>{found.at === null ? "No date" : whenWords({ ...found, at: found.at }, timezone)}</span>}
        {found && viewsWords(found.impressions) && <span>· {viewsWords(found.impressions)}</span>}
      </div></SheetDescription>
    </SheetHeader>
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      {found && failed && <Notice tone="attention">This post could not be read again. You see it as it was a moment ago.</Notice>}
      {found ? <PostBody post={found} brandId={brandId} page={page} onOpen={onOpen} onRead={onRead} busy={busy} onBusy={onBusy} />
        : found === null ? <Notice tone="danger">This post is not there any more.</Notice>
        : failed ? <Notice tone="danger">This post could not be loaded. Close it and try again.</Notice>
        : <p role="status" className="text-rs-ink-muted">Opening the post…</p>}
    </div>
    <SheetFooter className="border-t border-rs-line">
      <div className="flex flex-wrap items-center gap-2">
        {canReview && <ScheduleReviewTrigger embedded plain overdue={found.status === "needs-check"} postId={found.id as Id<"v2Posts">} label={reviewLabel} onFix={fix} />}
        {byHand && <><CopyButton primary text={found.text} />
          <Button asChild variant="secondary"><a href="https://www.linkedin.com/feed/" target="_blank" rel="noreferrer">Open LinkedIn</a></Button></>}
        {onNext && <Button variant={!found || found.status === "not-confirmed" ? "secondary" : "primary"} disabled={busy} onClick={onNext}>Next post{left > 1 ? ` (${left} left)` : ""}</Button>}
        {found?.url && <Button asChild variant="secondary"><a href={found.url} target="_blank" rel="noreferrer">Open on LinkedIn</a></Button>}
        {found?.kind === "post" && <Button asChild variant="ghost"><Link href={editor}>Open in the editor</Link></Button>}
        {found && !byHand && <CopyButton primary={false} text={found.text} />}
      </div>
    </SheetFooter>
  </>;
}

/** One post, with everything needed to decide what happens to it. */
export function PostPanel({ onClose, home, ...props }: PanelProps & { onClose: () => void; home: () => HTMLElement | null }) {
  const panel = useRef<HTMLDivElement>(null);
  const returnFocus = useReturnFocus(home);
  const [busy, setBusy] = useState(false);
  // The review covers this panel. Escape or a click outside must not hide a send that is still running.
  const guard = (event: Event) => { if (panel.current?.querySelector("[data-schedule-open]")) event.preventDefault(); };
  return <Sheet open onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
    <SheetContent ref={panel} onEscapeKeyDown={guard} onInteractOutside={guard} onCloseAutoFocus={returnFocus}
      // A refusal has to find the form it is about, so a link in here waits for a running save too.
      onClickCapture={(event) => { if (busy && (event.target as Element).closest('a[href^="/"]')) event.preventDefault(); }}
      className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
      <PostContent key={props.id} {...props} busy={busy} onBusy={setBusy} panel={panel} />
    </SheetContent>
  </Sheet>;
}
