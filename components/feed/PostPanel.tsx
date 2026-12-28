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
import { marksArticles } from "@/lib/feed/accounts";
import { draftChecks } from "@/lib/feed/draftChecks";
import { afterDateWords, changedWords, closeWords, dateWords, dayWords, keepWords, needWords, placeWords, statusFor, viewsWords, whenWords } from "@/lib/feed/words";
import { scheduleToUtcIso } from "@/lib/schedules";
import { CompareCopies } from "./AlreadyPosted";
import { ArchivedPost } from "./ArchivedPost";
import { CopyButton } from "./CopyButton";
import { LimitForm } from "./FeedAccount";
import { imagesSeen, PostImages, takeImagesWords } from "./PostImages";
import { Section } from "./Section";
import type { BrandId, Overview } from "./types";
import { usePin } from "./usePin";
import { usePostDetail, type Detail } from "./usePostDetail";
import { useReturnFocus } from "./useReturnFocus";
import { slowWords, useSave, useSlow } from "./useSave";

type Saving = ReturnType<typeof useSave>;
/** What was just saved, and how to tell from the post itself that it is still true. */
type Saved = { text: string; tone?: "attention"; holds: (post: Detail) => boolean };
/** What was typed so far. It outlives its form, which can go for a moment while something about the post is open. */
type Draft = { day?: string; time?: string; postedDay?: string; url?: string };
type FormProps = { page: Overview; saving: Saving; blocked: boolean; onSaved: (saved: Saved) => void; draft: Draft; onDraft: (part: Draft) => void };
const dateFixes = ["publishing.reschedule", "scheduledDate", "scheduledTime", "timezone"];

function More({ summary, open, children }: { summary: string; open?: boolean; children: ReactNode }) {
  return <details open={open} className="rounded-control border border-rs-line px-3 py-2">
    <summary className="cursor-pointer font-medium">{summary}</summary>
    <div className="pt-3">{children}</div>
  </details>;
}

/** A new day for this one post. The same check as planning several at once. */
function DateForm({ id, version, brandId, page, own, saving, blocked, onSaved, draft, onDraft }: FormProps & {
  id: string; version: string; brandId: BrandId;
  /** The day it already has, when only the time is missing. */
  own?: string;
}) {
  const accept = useMutation(api.feed.acceptDates);
  const { busy, problem, setProblem, save } = saving;
  const { cadence, sendable } = page;
  const { timezone } = cadence;
  const days = page.weeks.flatMap((week) => week.days).filter((day) => day.at !== null);
  const planned = page.suggestions.find((s) => s.candidateId === id);
  // What is proposed when the form opens stays, also when the plan around it changes.
  const [proposed] = useState(own ?? (days.find((d) => d.at === planned?.at) ?? days[0])?.day ?? "");
  const { day = proposed, time = cadence.time } = draft;
  return <form className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    let at: number;
    try {
      at = Date.parse(scheduleToUtcIso({ scheduledDate: day, scheduledTime: time, timezone }));
    } catch {
      return setProblem("The clocks change on that day, so this time does not exist or comes twice. Choose another time.");
    }
    void save(() => accept({ brandId, timezone, moves: [{
      postId: id as Id<"v2Posts">, expectedVersion: version, scheduledDate: day, scheduledTime: time,
    }] })).then((ok) => ok && onSaved({
      text: `${day === own ? "Set for" : "Moved to"} ${dayWords(day, "long")}. ${afterDateWords(1, sendable)}`,
      // A failed post keeps that status until it is sent again.
      holds: (post) => ["not-confirmed", "failed"].includes(post.status) && post.at === at,
    }));
  }}>
    <div className="grid grid-cols-2 gap-3">
      <FormField label={own ? "Date" : "New date"}><Input type="date" required data-feed-date disabled={busy} min={localDay(page.now, timezone)} value={day} onChange={(event) => onDraft({ day: event.target.value })} /></FormField>
      <FormField label="Time" hint={placeWords(timezone)}><Input type="time" required disabled={busy} value={time} onChange={(event) => onDraft({ time: event.target.value })} /></FormField>
    </div>
    {problem && <p role="alert" className="text-rs-sm text-rs-danger">{problem}</p>}
    <Button type="submit" variant={own ? "primary" : "secondary"} loading={busy} disabled={!day || !time || blocked}>{own ? "Set the time" : "Set this date"}</Button>
  </form>;
}

/** "I posted this myself", for a post the import has not seen. */
function PostedForm({ id, seen, page, saving, blocked, onSaved, draft, onDraft }: FormProps & { id: string; seen: string }) {
  const mark = useMutation(api.feed.markPosted);
  const { busy, problem, save } = saving;
  const { timezone } = page.cadence;
  const today = localDay(page.now, timezone);
  const { postedDay: day = today, url = "" } = draft;
  return <form className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    void save(() => mark({
      postId: id as Id<"v2Posts">, seen, ...(url.trim() ? { url: url.trim() } : {}),
      at: Math.min(Date.now(), Date.parse(scheduleToUtcIso({ scheduledDate: day, scheduledTime: "12:00", timezone }))),
    })).then((ok) => ok && onSaved({ text: "Marked as posted. Resonate will never send it.", holds: (post) => post.status === "live" }));
  }}>
    <FormField label="The day it went out"><Input type="date" required disabled={busy} max={today} value={day} onChange={(event) => onDraft({ postedDay: event.target.value })} /></FormField>
    <FormField label="Its address on LinkedIn (optional)"><Input type="url" disabled={busy} value={url} placeholder="https://www.linkedin.com/…" onChange={(event) => onDraft({ url: event.target.value })} /></FormField>
    {problem && <p role="alert" className="text-rs-sm text-rs-danger">{problem}</p>}
    <Button type="submit" variant="secondary" loading={busy} disabled={!day || blocked}>Mark as posted</Button>
  </form>;
}

type BodyProps = Pick<PanelProps, "brandId" | "page" | "onOpen" | "onRead" | "onWrite" | "note"> & {
  post: Detail;
  /** A save is running. Until it ends, nothing else may start and the panel stays. */
  busy: boolean; onBusy: (busy: boolean) => void;
  /** Counts what the owner did in the review that covers this. */
  reviews: number;
};

function PostBody({ post, brandId, page, note, onOpen, onRead, onWrite, busy, onBusy, reviews }: BodyProps) {
  const { timezone } = page.cadence;
  const { sendable } = page;
  const editable = post.kind === "post" && ["missed", "draft", "not-confirmed", "confirmed", "failed"].includes(post.status);
  const unsent = editable && !post.question;
  const movable = post.kind === "post" && post.canMove;
  const version = usePin(movable ? post.version : null);
  // Everything there is to read. Only the first part goes back to the server with an answer.
  const read = usePin(post.canEdit ? JSON.stringify([post.seen, post.title, post.firstComment]) : null);
  const seen = read.value === null ? null : (JSON.parse(read.value) as [string | null])[0];
  // Also while the text is compared with another post: the images are part of neither. An older server says nothing about them.
  const pictures = usePin(post.canEdit && post.images?.list ? JSON.stringify(imagesSeen(post.images)) : null);
  const [draft, setDraft] = useState<Draft>({});
  const forms = { page, draft, onDraft: (part: Draft) => setDraft((old) => ({ ...old, ...part })) };
  const date = useSave(onBusy);
  const posted = useSave(onBusy);
  const takeBack = useMutation(api.sendConfirmations.takeBack);
  const back = useSave(onBusy);
  const [saved, setSaved] = useState<Saved>();
  const [own, setOwn] = useState<Saved["holds"]>();
  const [reviewed, setReviewed] = useState(reviews);
  // Confirming approves the text, so the post is another one after it.
  if (reviewed !== reviews) {
    setReviewed(reviews);
    setOwn(() => ({ status }: Detail) => status === "confirmed");
  }
  // The owner's own save is no surprise. Everything else that came with it is, and so is another text.
  if (own) {
    setOwn(undefined);
    if (own(post)) version.release();
  }
  const changed = !busy && ((movable && version.changed) || ((movable || unsent) && read.changed) || (editable && pictures.changed));
  const onSaved = (saved: Saved) => { setOwn(() => saved.holds); setSaved(saved); };
  const shown = movable && !version.changed && !read.changed && !pictures.changed ? post.version : null;
  useEffect(() => { if (shown) onRead?.(post.id, shown); }, [post.id, shown, onRead]);
  // On an account Resonate cannot send to, the owner picks the moment. Only the day matters there.
  const needsTime = post.need === "time" && sendable;
  const confirmed = post.kind === "post" && post.status === "confirmed";
  const held = post.need === "held";
  function undo() {
    let said: { sentence: string; sending?: true } | undefined;
    void back.save(async () => { said = await takeBack({ postId: post.id as Id<"v2Posts"> }); }).then((ok) => ok && said && onSaved({
      text: said.sentence, ...(said.sending && { tone: "attention" }),
      holds: said.sending ? ({ status }) => !["not-confirmed", "confirmed"].includes(status) : ({ status }) => status === "not-confirmed",
    }));
  }
  const imageProblem = unsent && sendable ? post.images?.problem : null;
  const need = post.kind !== "post" || held ? null
    : post.changed && sendable && (post.need === "approve" || post.need === "send") ? changedWords(post.changed, post.canEdit) : needWords(post.need, sendable, post.canEdit);
  return <>
    {post.archivedAt !== null && <ArchivedPost postId={post.id as Id<"v2Posts">} canEdit={post.canEdit} blocked={busy} onBusy={onBusy} />}
    {note && !saved && <Notice tone="success" title="The draft is written">{note}</Notice>}
    {saved?.holds(post) && <Notice tone={saved.tone ?? "success"}>{saved.text}</Notice>}
    {changed && <Notice tone="attention" title="This post changed while you had it open" action={<Button size="sm" variant="secondary" onClick={() => { version.release(); read.release(); pictures.release(); }}>I have read it</Button>}>
      What you see now is the newest version. Read it again before you go on.</Notice>}
    {need && <Notice tone={post.need === "check" || post.need === "retry" ? "danger" : "attention"}>{need}</Notice>}
    {confirmed && <Notice tone={held ? "attention" : "info"} title={held ? "You confirmed this, but it cannot go out yet" : undefined}
      action={post.canEdit && <>
        <Button size="sm" variant="secondary" loading={back.busy} disabled={busy} onClick={undo}>Take it back</Button>
        {back.problem && <p role="alert" className="text-rs-sm text-rs-danger">{back.problem}</p>}</>}>
      {held ? `${post.hold} ${post.tooLate ? "Give it another date." : "Resonate keeps checking, and sends it once this is solved."}`
        : page.buffer?.topUps ? "This is confirmed. Resonate sends it to Buffer as soon as a place is free."
          : "This is confirmed, but Resonate does not send confirmed posts by itself now. Review it again once Buffer has room."}</Notice>}
    {/* Stays when there is nothing to compare, so that it knows what was compared before. */}
    {post.kind === "post" && <CompareCopies postId={post.id as Id<"v2Posts">} post={post} blocked={busy} onBusy={onBusy} onAnswered={() => setOwn(() => () => true)}
      sentence={post.receipt ? "You marked this as posted, so Resonate never sends it." : undefined} />}
    {imageProblem && <Notice tone="attention" title="The images are not ready to be sent" action={<Button asChild size="sm" variant="secondary"><Link target="_blank" href={editorOf(post.id)}>Open in the editor</Link></Button>}>{imageProblem}</Notice>}
    {post.tooClose && <p role="status" className="text-rs-attention">{closeWords(post.tooClose, timezone)} {keepWords}</p>}
    {movable && version.value && <More summary={needsTime ? "Choose a time" : ["missed", "draft"].includes(post.status) ? "Choose a new date" : "Change the date"}
      open={needsTime || ["missed", "draft"].includes(post.status)}>
      {confirmed && <p className="pb-3 text-rs-ink-muted">With another date, you have to confirm it again.</p>}
      <DateForm {...forms} id={post.id} version={version.value} brandId={brandId} saving={date} blocked={changed || busy} onSaved={onSaved}
        own={needsTime && post.at !== null ? localDay(post.at, timezone) : undefined} /></More>}
    {/* An older server does not say who wrote it. */}
    {unsent && post.written && marksArticles(brandId) && <Notice title="Before you post this"><ul className="list-disc space-y-1 pl-4">{draftChecks(post.text).map((line) => <li key={line}>{line}</li>)}</ul></Notice>}
    <Section title="Text"><p className="rounded-control border border-rs-line p-3 break-words whitespace-pre-wrap">{post.text}</p></Section>
    {/* An older server says nothing about images. */}
    {post.images && <PostImages images={post.images} editor={editorOf(post.id)} unsent={unsent} byHand={postedByHand(post, sendable)} gone={post.status === "live"} />}
    {post.firstComment && <Section title="First comment"><p className="break-words whitespace-pre-wrap">{post.firstComment}</p></Section>}
    {post.article && <Section title="Article">
      <p className="break-words">{post.articleUrl && post.article.live
        ? <a className="text-rs-action underline" href={post.articleUrl} target="_blank" rel="noreferrer">{post.article.title}</a> : post.article.title}
        {!post.article.live && <span className="text-rs-ink-muted"> · Not confirmed as live</span>}</p>
      {post.status === "live" && page.articles.some(({ id }) => id === post.article!.id) &&
        <Button size="sm" variant="link" className="px-0" disabled={busy} onClick={() => onWrite(post.article!.id)}>Write another post about it</Button>}
    </Section>}
    {post.kind === "post" && post.series.length > 0 && <Section title="Series">
      {post.series.map((series) => <p key={series.id} className="break-words"><Link className="text-rs-action underline" target="_blank" href={`/series?seriesId=${encodeURIComponent(series.id)}`}>{series.title}</Link>{series.kind === "sequence" && `, part ${series.order}`}</p>)}
    </Section>}
    {post.others.length > 0 && <Section title="Other posts about this article">
      <ul className="space-y-1">{post.others.map((other) => <li key={other.id} className="break-words">
        <button type="button" disabled={busy} className="max-w-full text-left break-words text-rs-action underline" onClick={() => onOpen(other.id)}>{other.title}</button>
        <span className="text-rs-sm text-rs-ink-muted"> · {[other.status === "cancelled" || other.status === "hidden" ? null : statusFor(other.status, sendable, post.canEdit).word,
          other.at === null ? null : dateWords(other.at, timezone)].filter(Boolean).join(", ")}</span>
      </li>)}</ul>
    </Section>}
    {unsent && seen && <More summary="I posted this myself" open={!sendable}><PostedForm {...forms} id={post.id} seen={seen} saving={posted} blocked={changed || busy} onSaved={onSaved} /></More>}
  </>;
}

/** The owner takes the text and the images to LinkedIn. */
const postedByHand = (post: Detail, sendable: boolean) => post.kind === "post" && !sendable && ["not-confirmed", "missed", "draft"].includes(post.status);

type PanelProps = {
  id: string; brandId: BrandId; page: Overview; left: number;
  onOpen: (id: string) => void; onNext?: () => void;
  /** Another post about this article. */
  onWrite: (articleId: string) => void;
  /** What to know about a draft that was just written. */
  note?: string;
  /** This version of a post was on the screen. */
  onRead?: (id: string, version: string) => void;
};

const editorOf = (id: string) => `/?postId=${encodeURIComponent(id)}`;
/** In a tab of its own, so that nothing that is typed or planned on this page is lost. */
const elsewhere = (url: string) => window.open(url, "_blank", "noopener");

/** What just opened is the next thing to do. Always the same function, so that it only runs then. */
const focusOnce = (link: HTMLElement | null) => link?.focus();

function PostContent({ id, brandId, page, left, note, onOpen, onNext, onRead, onWrite, busy, onBusy, panel }:
  PanelProps & Pick<BodyProps, "busy" | "onBusy"> & { panel: RefObject<HTMLDivElement | null> }) {
  const { failed, post: found } = usePostDetail(id);
  const slow = useSlow(busy);
  const [reviews, setReviews] = useState(0);
  // Asked for here, on top of everything that is open, so that no plan or form is lost over it.
  const [limits, setLimits] = useState(false);
  const { timezone } = page.cadence;
  const status = found && found.status !== "hidden" && found.status !== "cancelled" ? statusFor(found.status, page.sendable, page.canEdit, found.kind === "post" ? found.need : null) : null;
  const editor = editorOf(id);

  function fix(target: string) {
    if (target === "queuePlanning.confirmConstraint") return setLimits(true);
    const input = panel.current?.querySelector<HTMLInputElement>("[data-feed-date]");
    if (dateFixes.includes(target) && input) {
      const closed = input.closest("details");
      if (closed) closed.open = true;
      return input.focus();
    }
    elsewhere(target === "Connections" || target === "Settings" ? "/#connections" : target === "seriesPlacement.placeSequence" ? "/series" : editor);
  }

  const archive = useMutation(api.postArchive.archive);
  const putAway = useSave(onBusy);
  const canReview = found?.kind === "post" && page.sendable && found.canEdit && !found.question && found.need !== "time" &&
    ["not-confirmed", "confirmed", "failed", "needs-check", "in-buffer", "sending"].includes(found.status);
  const reviewLabel = found?.status === "not-confirmed" ? "Review and confirm" : found?.status === "confirmed" ? "Review it again" : found?.status === "failed" ? "Review and try again" : "Check the status";
  const byHand = found && postedByHand(found, page.sendable) ? found : null;
  const takeImages = byHand?.images?.list ? takeImagesWords(byHand.images.list) : null;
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
      {slow && <Notice tone="attention">{slowWords}</Notice>}
      {limits && <Section title="Space in Buffer">{page.buffer?.identity
        ? <LimitForm brandId={brandId} buffer={page.buffer} onDone={() => setLimits(false)} onBusy={onBusy} blocked={busy} />
        : <Notice tone="attention" action={<Button asChild size="sm" variant="secondary"><a ref={focusOnce} href="/#connections" target="_blank" rel="noreferrer">Open Settings</a></Button>}>
          Resonate has not checked this account in Buffer yet. Check it in Settings first, then come back here.</Notice>}</Section>}
      {found && failed && <Notice tone="attention">This post could not be read again. You see it as it was a moment ago.</Notice>}
      {found ? <PostBody post={found} brandId={brandId} page={page} note={note} onOpen={onOpen} onRead={onRead} onWrite={onWrite} busy={busy} onBusy={onBusy} reviews={reviews} />
        : found === null ? <Notice tone="danger">This post is not there any more.</Notice>
        : failed ? <Notice tone="danger">This post could not be loaded. Close it and try again.</Notice>
        : <p role="status" className="text-rs-ink-muted">Opening the post…</p>}
    </div>
    <SheetFooter className="border-t border-rs-line">
      {takeImages && <p className="text-rs-sm text-rs-ink-muted">{takeImages}</p>}
      {byHand && /https?:\/\//.test(byHand.text) && <p className="text-rs-sm text-rs-ink-muted">Once you paste this, LinkedIn adds a preview card for the link. Remove the card, and leave the link in the text.</p>}
      {putAway.problem && <p role="alert" className="text-rs-sm text-rs-danger">{putAway.problem}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {canReview && <ScheduleReviewTrigger embedded plain disabled={busy} overdue={found.status === "needs-check"} postId={found.id as Id<"v2Posts">} label={reviewLabel}
          variant={found.status === "confirmed" && found.need !== "held" ? "secondary" : undefined} onFix={fix} onOutcome={() => setReviews((count) => count + 1)} />}
        {byHand && <><CopyButton primary text={byHand.text} />
          <Button asChild variant="secondary"><a href="https://www.linkedin.com/feed/" target="_blank" rel="noreferrer">Open LinkedIn</a></Button></>}
        {onNext && <Button variant={!found || found.status === "not-confirmed" ? "secondary" : "primary"} disabled={busy} onClick={onNext}>Next post{left > 1 ? ` (${left} left)` : ""}</Button>}
        {found?.url && <Button asChild variant="secondary"><a href={found.url} target="_blank" rel="noreferrer">Open on LinkedIn</a></Button>}
        {found?.kind === "post" && <Button asChild variant="ghost"><Link target="_blank" href={editor}>Open in the editor</Link></Button>}
        {found && !byHand && <CopyButton primary={false} text={found.text} />}
        {found?.canArchive && <Button variant="ghost" loading={putAway.busy} disabled={busy} onClick={() => void putAway.save(() => archive({ postId: found.id as Id<"v2Posts"> }))}>Archive</Button>}
      </div>
    </SheetFooter>
  </>;
}

/** One post, with everything needed to decide what happens to it. */
export function PostPanel({ onClose, home, ...props }: PanelProps & { onClose: () => void; home: () => HTMLElement | null }) {
  const panel = useRef<HTMLDivElement>(null);
  const returnFocus = useReturnFocus(home);
  const [busy, setBusy] = useState(false);
  const slow = useSlow(busy);
  // The review covers this panel. Escape or a click outside must not hide a send that is still running.
  const guard = (event: Event) => { if (panel.current?.querySelector("[data-schedule-open]")) event.preventDefault(); };
  return <Sheet open onOpenChange={(next) => { if (!next && (!busy || slow)) onClose(); }}>
    <SheetContent ref={panel} onEscapeKeyDown={guard} onInteractOutside={guard} onCloseAutoFocus={returnFocus}
      className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
      <PostContent key={props.id} {...props} busy={busy} onBusy={setBusy} panel={panel} />
    </SheetContent>
  </Sheet>;
}
