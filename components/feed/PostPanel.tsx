"use client";
import { useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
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
import { dateWords, dayWords, needWords, statusFor, viewsWords, whenWords } from "@/lib/feed/words";
import { scheduleToUtcIso } from "@/lib/schedules";
import { AlreadyPosted } from "./AlreadyPosted";
import type { BrandId, Overview } from "./types";
import { useSave } from "./useSave";

type Detail = NonNullable<FunctionReturnType<typeof api.feed.detail>>;
const dateFixes = ["publishing.reschedule", "scheduledDate", "scheduledTime", "timezone"];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-1"><h3 className="text-rs-sm font-medium text-rs-ink-muted">{title}</h3>{children}</section>;
}

/** A new day for this one post. The same check as planning several at once. */
function DateForm({ id, version, brandId, page, own, onSaved }: {
  id: string; version: string; brandId: BrandId; page: Overview; onSaved: (text: string) => void;
  /** The day it already has, when only the time is missing. */
  own?: string;
}) {
  const accept = useMutation(api.feed.acceptDates);
  const { busy, problem, save } = useSave();
  const { cadence } = page;
  const days = page.weeks.flatMap((week) => week.days).filter((day) => day.at !== null);
  const planned = page.suggestions.find((s) => s.candidateId === id);
  const [day, setDay] = useState(own ?? (days.find((d) => d.at === planned?.at) ?? days[0])?.day ?? "");
  const [time, setTime] = useState(cadence.time);
  return <form className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    void save(() => accept({ brandId, timezone: cadence.timezone, moves: [{
      postId: id as Id<"v2Posts">, expectedVersion: version, scheduledDate: day, scheduledTime: time,
    }] })).then((ok) => ok && onSaved(`${day === own ? "Set for" : "Moved to"} ${dayWords(day, "long")}. It will not go out until you confirm it.`));
  }}>
    <div className="grid grid-cols-2 gap-3">
      <FormField label={own ? "Date" : "New date"}><Input type="date" required data-feed-date min={localDay(page.now, cadence.timezone)} value={day} onChange={(event) => setDay(event.target.value)} /></FormField>
      <FormField label="Time"><Input type="time" required value={time} onChange={(event) => setTime(event.target.value)} /></FormField>
    </div>
    {problem && <p role="alert" className="text-rs-sm text-rs-danger">{problem}</p>}
    <Button type="submit" variant={own ? "primary" : "secondary"} loading={busy} disabled={!day || !time}>{own ? "Set the time" : "Set this date"}</Button>
  </form>;
}

/** "I posted this myself", for a post the import has not seen. */
function PostedForm({ id, seen, page, onSaved }: { id: string; seen: string; page: Overview; onSaved: (text: string) => void }) {
  const mark = useMutation(api.feed.markPosted);
  const { busy, problem, save } = useSave();
  const { timezone } = page.cadence;
  const today = localDay(page.now, timezone);
  const [day, setDay] = useState(today);
  const [url, setUrl] = useState("");
  return <form className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    void save(() => mark({
      postId: id as Id<"v2Posts">, seen, ...(url.trim() ? { url: url.trim() } : {}),
      at: Math.min(Date.now(), Date.parse(scheduleToUtcIso({ scheduledDate: day, scheduledTime: "12:00", timezone }))),
    })).then((ok) => ok && onSaved("Marked as posted. Resonate will never send it."));
  }}>
    <FormField label="The day it went out"><Input type="date" required max={today} value={day} onChange={(event) => setDay(event.target.value)} /></FormField>
    <FormField label="Its address on LinkedIn (optional)"><Input type="url" value={url} placeholder="https://www.linkedin.com/…" onChange={(event) => setUrl(event.target.value)} /></FormField>
    {problem && <p role="alert" className="text-rs-sm text-rs-danger">{problem}</p>}
    <Button type="submit" variant="secondary" loading={busy} disabled={!day}>Mark as posted</Button>
  </form>;
}

function CopyButton({ text, primary }: { text: string; primary: boolean }) {
  const [copied, setCopied] = useState<boolean>();
  return <Button variant={primary ? "primary" : "ghost"} size={primary ? "default" : "sm"} onClick={() => {
    navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false));
  }}>{copied ? "Copied" : copied === false ? "Select the text to copy it" : "Copy the text"}</Button>;
}

function More({ summary, children }: { summary: string; children: ReactNode }) {
  return <details className="rounded-control border border-rs-line px-3 py-2">
    <summary className="cursor-pointer font-medium">{summary}</summary>
    <div className="pt-3">{children}</div>
  </details>;
}

function PostBody({ post, brandId, page, onOpen, onSaved }: {
  post: Detail; brandId: BrandId; page: Overview; onOpen: (id: string) => void; onSaved: (text: string) => void;
}) {
  const { timezone } = page.cadence;
  const unsent = post.kind === "post" && ["missed", "draft", "not-confirmed", "failed"].includes(post.status);
  // On an account Resonate cannot send to, the owner picks the moment. Only the day matters there.
  const needsTime = post.need === "time" && page.sendable;
  const dateForm = post.kind === "post" && post.canMove && post.version &&
    <DateForm key={post.version} id={post.id} version={post.version} brandId={brandId} page={page} onSaved={onSaved}
      own={needsTime && post.at !== null ? localDay(post.at, timezone) : undefined} />;
  const dateFirst = needsTime || ["missed", "draft"].includes(post.status);
  const need = post.kind === "post" ? needWords(post.need, page.sendable) : null;
  return <>
    {need && <Notice tone={post.need === "check" || post.need === "retry" ? "danger" : "attention"}>{need}</Notice>}
    {post.kind === "post" && (post.question || post.receipt) && <AlreadyPosted postId={post.id as Id<"v2Posts">}
      sentence={post.receipt ? "You marked this as posted, so Resonate never sends it." : undefined} />}
    {dateFirst && dateForm}
    <Section title="Text"><p className="rounded-control border border-rs-line p-3 break-words whitespace-pre-wrap">{post.text}</p></Section>
    {post.firstComment && <Section title="First comment"><p className="break-words whitespace-pre-wrap">{post.firstComment}</p></Section>}
    {post.article && <Section title="Article">
      <p className="break-words">{post.articleUrl && post.article.live
        ? <a className="text-rs-action underline" href={post.articleUrl} target="_blank" rel="noreferrer">{post.article.title}</a> : post.article.title}
        {!post.article.live && <span className="text-rs-ink-muted"> · Not confirmed as live</span>}</p>
    </Section>}
    {post.kind === "post" && post.series.length > 0 && <Section title="Series">
      {post.series.map((series) => <p key={series.id}><Link className="text-rs-action underline" href={`/series?seriesId=${encodeURIComponent(series.id)}`}>{series.title}</Link>{series.kind === "sequence" && `, part ${series.order}`}</p>)}
    </Section>}
    {post.others.length > 0 && <Section title="Other posts about this article">
      <ul className="space-y-1">{post.others.map((other) => <li key={other.id}>
        <button type="button" className="text-left text-rs-action underline" onClick={() => onOpen(other.id)}>{other.title}</button>
        <span className="text-rs-sm text-rs-ink-muted"> · {[other.status === "cancelled" || other.status === "hidden" ? null : statusFor(other.status, page.sendable).word,
          other.at === null ? null : dateWords(other.at, timezone)].filter(Boolean).join(", ")}</span>
      </li>)}</ul>
    </Section>}
    {dateForm && !dateFirst && <More summary="Change the date">{dateForm}</More>}
    {unsent && post.canEdit && post.seen && !post.question && <More summary="I posted this myself"><PostedForm id={post.id} seen={post.seen} page={page} onSaved={onSaved} /></More>}
  </>;
}

/** One post, with everything needed to decide what happens to it. */
export function PostPanel({ id, brandId, page, left, onClose, onOpen, onNext, onLimits }: {
  id: string; brandId: BrandId; page: Overview; left: number;
  onClose: () => void; onOpen: (id: string) => void; onNext?: () => void; onLimits: () => void;
}) {
  const queries = useMemo<RequestForQueries>(() => ({ post: { query: api.feed.detail, args: { id } } }), [id]);
  const post = useQueries(queries).post as Detail | null | Error | undefined;
  const [message, setMessage] = useState<string>();
  const panel = useRef<HTMLDivElement>(null);
  const { timezone } = page.cadence;
  const found = post && !(post instanceof Error) ? post : null;
  const status = found && found.status !== "hidden" && found.status !== "cancelled" ? statusFor(found.status, page.sendable) : null;
  const editor = `/?postId=${encodeURIComponent(id)}`;
  // The review covers this panel. Escape or a click outside must not hide a send that is still running.
  const guard = (event: Event) => { if (panel.current?.querySelector("[data-schedule-open]")) event.preventDefault(); };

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
  return <Sheet open onOpenChange={(next) => { if (!next) onClose(); }}>
    <SheetContent ref={panel} onEscapeKeyDown={guard} onInteractOutside={guard} className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
      <SheetHeader className="gap-2 border-b border-rs-line pr-12">
        <SheetTitle className="text-rs-xl font-semibold break-words">{found?.title ?? "Post"}</SheetTitle>
        <SheetDescription asChild><div className="flex flex-wrap items-center gap-2 text-rs-ink-muted">
          {status && <StatusPill tone={status.tone}>{status.word}</StatusPill>}
          {found && <span>{found.at === null ? "No date" : whenWords({ ...found, at: found.at }, timezone)}</span>}
          {found && viewsWords(found.impressions) && <span>· {viewsWords(found.impressions)}</span>}
        </div></SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {message && <Notice tone="success">{message}</Notice>}
        {post === undefined ? <p role="status" className="text-rs-ink-muted">Opening the post…</p>
          : found ? <PostBody post={found} brandId={brandId} page={page} onOpen={onOpen} onSaved={setMessage} />
          : <Notice tone="danger">{post === null ? "This post is not there any more." : "This post could not be loaded. Close it and try again."}</Notice>}
      </div>
      <SheetFooter className="border-t border-rs-line">
        <div className="flex flex-wrap items-center gap-2">
          {canReview && <ScheduleReviewTrigger embedded postId={found.id as Id<"v2Posts">} label={reviewLabel} onFix={fix} />}
          {found?.kind === "post" && !page.sendable && ["not-confirmed", "missed", "draft"].includes(found.status) && <CopyButton primary text={found.text} />}
          {onNext && <Button variant={!found || found.status === "not-confirmed" ? "secondary" : "primary"} onClick={onNext}>Next post{left > 1 ? ` (${left} left)` : ""}</Button>}
          {found?.url && <Button asChild variant="secondary"><a href={found.url} target="_blank" rel="noreferrer">Open on LinkedIn</a></Button>}
          {found?.kind === "post" && <Button asChild variant="ghost"><Link href={editor}>Open in the editor</Link></Button>}
          {found && page.sendable && <CopyButton primary={false} text={found.text} />}
        </div>
      </SheetFooter>
    </SheetContent>
  </Sheet>;
}
