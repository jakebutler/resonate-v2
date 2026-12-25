"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { useMutation } from "convex/react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { afterDateWords, dateWords, dayWords, excerptWords, lastWords, posts, reasonWords, usualTime, weekWords } from "@/lib/feed/words";
import { MOST_DATES } from "@/lib/feed/schedule";
import { refusalPost, refusalText } from "@/lib/feed/refusal";
import { nothingMarked, type BrandId, type Overview, type PostRow } from "./types";
import { useReturnFocus } from "./useReturnFocus";
import { slowWords, useSlow } from "./useSave";
import type { WriteRequest } from "./useWriting";

const LEFT_OPEN = "";
/** Writing far ahead only makes posts old before they go out. */
const MOST_NEW = 3;
const postsOf = (page?: Overview) => new Map((page?.items ?? []).flatMap((item) => (item.kind === "post" ? [[item.id, item] as const] : [])));
const openDays = (page?: Overview) => (page?.weeks ?? []).flatMap((week, index) =>
  week.days.filter((day) => day.at !== null).map((day) => ({ ...day, week: weekWords(week, index) })));

function Title({ post, lost, onOpen }: { post: PostRow; lost?: boolean; onOpen: (id: string) => void }) {
  return <button type="button" onClick={() => onOpen(post.id)}
    className={cn("max-w-full text-left font-medium break-words underline decoration-rs-line-strong underline-offset-2 hover:decoration-current", lost && "text-rs-ink-muted")}>{post.title}</button>;
}

/** Several open days and a post for each, accepted in one step. */
export function FillPanel({ brandId, live, failed, day, shown: seen, title, onClose, onDone, onOpen, onWrite, home }: {
  brandId: BrandId; live: Overview | undefined; failed: boolean; day?: string; home: () => HTMLElement | null;
  /** The version of each post that was last opened and read. */
  shown: Readonly<Record<string, string>>;
  title: RefObject<HTMLHeadingElement | null>;
  onClose: () => void; onDone: (message: string, ids: readonly string[]) => void; onOpen: (id: string) => void;
  /** Opens on top of the plan. */
  onWrite: (request: WriteRequest) => void;
}) {
  const accept = useMutation(api.feed.acceptDates);
  const returnFocus = useReturnFocus(home);
  // The owner agrees to the plan as it was made. What changes afterwards is marked, never swapped in.
  // Without a post there is no plan yet to agree to.
  const [page, setPage] = useState(live);
  if (live && page !== live && !page?.candidates.length) setPage(live);
  const [only, setOnly] = useState(day);
  /** What the owner changed. Everything else follows the suggestions. */
  const [chosen, setChosen] = useState<Record<string, string>>({});
  /** Newer versions that the owner has read and wants to keep. */
  const [kept, setKept] = useState<Record<string, PostRow>>({});
  const [changing, setChanging] = useState<string>();
  const [everyDay, setEveryDay] = useState(false);
  const [busy, setBusy] = useState(false);
  const slow = useSlow(busy);
  const there = useRef(true);
  useEffect(() => { there.current = true; return () => { there.current = false; }; }, []);
  const [problem, setProblem] = useState<{ text: string; postId?: string }>();

  const rows = postsOf(page);
  const newest = postsOf(live);
  const stillOpen = new Set(openDays(live).map((d) => d.day));
  const waiting = live?.candidates ?? [];
  const stillWaiting = new Set(waiting.map((c) => c.id));
  /** A post as it is in this plan. One that came later is not in it yet. */
  const rowOf = (id: string) => kept[id] ?? rows.get(id) ?? newest.get(id);
  const open = openDays(page).filter((d) => !only || d.day === only).slice(0, MOST_DATES);
  const taken = new Set(open.map((d) => chosen[d.day]).filter(Boolean));
  const plan = open.map((d) => {
    const suggestion = page!.suggestions.find((s) => s.at === d.at);
    const suggested = suggestion && !taken.has(suggestion.candidateId) ? suggestion.candidateId : LEFT_OPEN;
    const postId = chosen[d.day] ?? suggested;
    const post = rowOf(postId);
    const now = newest.get(postId);
    const gone = !stillOpen.has(d.day);
    const lost = !post ? null : gone ? "This day is not open any more." : !stillWaiting.has(postId) ? "This post does not need a date any more." : null;
    return {
      ...d, postId, post, gone, lost, now, edited: Boolean(post && !lost && !busy && now?.version !== post.version),
      reason: postId === suggestion?.candidateId ? suggestion.reason : null,
    };
  });
  const moves = plan.filter((d) => d.post && !d.lost);
  const edited = moves.filter((d) => d.edited).length;
  // Weeks of days with nothing to put on them would bury the plan.
  const shown = everyDay || only ? plan : plan.filter((d) => d.post || chosen[d.day] !== undefined || changing === d.day);
  const used = new Set(moves.map((d) => d.postId));
  const unused = waiting.filter((c) => !used.has(c.id) && rowOf(c.id));
  const choices = unused.filter((c) => c.hold !== "article");
  const canEdit = Boolean(page?.canEdit);
  const hidden = plan.filter((d) => !shown.includes(d) && !d.gone).length;
  // Days that this plan leaves open and that no waiting post fits, each with an article to write about.
  const writing = open.flatMap((d) => {
    const idea = plan.some((p) => p.day === d.day && p.post) ? undefined : live?.writing.find((s) => s.at === d.at);
    const article = idea && live!.articles.find(({ id }) => id === idea.candidateId);
    return article ? [{ day: d.day, article }] : [];
  });
  const choose = (target: string, postId: string) => {
    setChosen({ ...chosen, [target]: postId });
    const added = !rows.has(postId) && newest.get(postId);
    if (added) setKept({ ...kept, [postId]: added });
    setChanging(undefined);
    setProblem(undefined);
  };

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      const { moved } = await accept({
        brandId,
        timezone: page!.cadence.timezone,
        moves: moves.map((d) => ({
          postId: d.postId as Id<"v2Posts">, expectedVersion: d.post!.version, scheduledDate: d.day, scheduledTime: page!.cadence.time,
        })),
      });
      // One that was closed in the meantime must not close the plan that took its place.
      if (there.current) onDone(`${posts(moved)} now ${moved === 1 ? "has" : "have"} a new date, starting ${dayWords(moves[0].day, "long")}. ${afterDateWords(moved, page!.sendable)}`, moves.map((d) => d.postId));
    } catch (error) {
      const postId = refusalPost(error);
      const title = postId && rowOf(postId)?.title;
      setProblem({ text: `${title ? `“${title}”: ` : ""}${refusalText(error)}`, postId });
      setBusy(false);
    }
  }

  const holdWords = ({ id, hold, kind, at }: Overview["candidates"][number]) =>
    hold === "article" ? "Its article is not confirmed as live" : hold === "sequence" ? "Part of a series"
      : kind === "missed" ? `Missed its date, ${dateWords(at, page!.cadence.timezone)}` : rowOf(id)?.approved ? "Never got a date" : "Draft, not approved yet";
  const option = (candidate: Overview["candidates"][number]) => <option key={candidate.id} value={candidate.id} disabled={candidate.hold === "article"}>
    {rowOf(candidate.id)!.title}{candidate.hold ? ` (${holdWords(candidate).toLowerCase()})` : ""}</option>;
  const group = (kind: "missed" | "undated", postId: string) =>
    waiting.filter((c) => c.kind === kind && rowOf(c.id) && (c.id === postId || !used.has(c.id))).map(option);
  const write = writing.length ? <Button onClick={() => onWrite({ day: writing[0].day, articleId: writing[0].article.id })}>Write about an article</Button>
    : <Button asChild><Link href="/">Write a post</Link></Button>;
  const ideas = <Button asChild variant="secondary"><Link href="/ideas">Look at your ideas</Link></Button>;

  return <Sheet open onOpenChange={(next) => { if (!next && (!busy || slow)) onClose(); }}>
    <SheetContent onCloseAutoFocus={returnFocus} className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
      <SheetHeader className="gap-1 border-b border-rs-line pr-12">
        <SheetTitle ref={title} tabIndex={-1} className="text-rs-xl font-semibold outline-none">{only ? `Fill ${dayWords(only, "long")}` : "Plan new dates"}</SheetTitle>
        <SheetDescription className="text-rs-ink-muted">
          {page && !page.candidates.length ? "Every open day needs a post first."
            : `${only ? "Choose a post for this day." : "One post for each open day. Change what you like, then accept all of it at once."} This only sets dates. Nothing is sent.`}
        </SheetDescription>
        {page && <p className="text-rs-sm break-words text-rs-ink-muted">{[page.accountName, usualTime(page.cadence)].filter(Boolean).join(" · ")}</p>}
      </SheetHeader>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {!page ? failed ? <Notice tone="danger">The open days could not be loaded. Close this and try again.</Notice>
            : <p role="status" className="text-rs-ink-muted">Finding open days…</p>
          : plan.length === 0 ? <Notice>{only ? "This day is not open any more." : "There are no open days in the next nine weeks."}</Notice>
          : !page.candidates.length ? <EmptyState title="No post is waiting for a day" action={write} secondaryAction={ideas}
              body={`${only ? "This day is" : plan.length === 1 ? "1 day is" : `${plan.length} days are`} open, but every post you have is dated, on its way or out. ${writing.length ? `A new post about “${writing[0].article.title}” would fit ${dayWords(writing[0].day, "long")}.` : nothingMarked(page) ? "Close this and mark the articles you would like to post about, or start from an idea you saved."
                : "Write a new one, or start from an idea you saved."}`} />
          : <ol className="space-y-2">
            {shown.map((d, index) => {
              const pick = canEdit && !d.gone && (changing === d.day || (only && !d.post));
              return <li key={d.day} className="space-y-2">
                {!only && d.week !== shown[index - 1]?.week && <h3 className="pt-2 text-rs-sm font-medium text-rs-ink-muted">{d.week}</h3>}
                <div className={cn("space-y-2 rounded-panel border border-rs-line p-3", (!d.post || d.lost) && "border-dashed",
                  d.edited && "border-rs-attention-mark", problem?.postId === d.postId && d.post && "border-rs-danger")}>
                  <div className="grid grid-cols-[1fr_auto] items-start gap-x-3 gap-y-1 sm:grid-cols-[6rem_1fr_auto]">
                    <p className="font-medium">{dayWords(d.day)}</p>
                    <div className="col-span-2 row-start-2 min-w-0 space-y-0.5 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                      {d.post ? <Title post={d.post} lost={Boolean(d.lost)} onOpen={onOpen} /> : <p className="text-rs-ink-muted">{d.gone ? "This day is not open any more." : "Left open"}</p>}
                      {d.post && !d.lost && <p className="line-clamp-2 text-rs-sm break-words text-rs-ink-muted">{excerptWords(d.post.title, d.post.excerpt)}</p>}
                      {d.lost ? <p className="text-rs-sm text-rs-ink-muted">{d.lost}</p>
                        : d.reason && <p className="text-rs-sm text-rs-ink-subtle">{reasonWords(d.reason, page.cadence.timezone)}</p>}
                    </div>
                    {canEdit && !pick && !d.gone && <Button size="sm" variant="ghost" disabled={busy} className="-my-1 sm:col-start-3"
                      aria-label={`Change ${dayWords(d.day, "long")}`} onClick={() => setChanging(d.day)}>Change</Button>}
                  </div>
                  {pick && <label className="block space-y-1 text-rs-sm text-rs-ink-muted">
                    <span>Post for {dayWords(d.day, "long")}</span>
                    <select disabled={busy} value={d.lost ? LEFT_OPEN : d.postId} onChange={(event) => choose(d.day, event.target.value)}
                      className="h-8 w-full rounded-control border border-rs-line-strong bg-rs-surface px-2 text-rs-md text-rs-ink">
                      <option value={LEFT_OPEN}>Leave this day open</option>
                      <optgroup label="Missed their date">{group("missed", d.postId)}</optgroup>
                      <optgroup label="Drafts without a date">{group("undated", d.postId)}</optgroup>
                    </select>
                  </label>}
                  {d.edited && <div className="flex flex-wrap items-center justify-between gap-2 text-rs-sm text-rs-attention">
                    {d.now && seen[d.postId] === d.now.version
                      ? <><p>You have read the newest version.</p>
                        <Button size="sm" variant="secondary" onClick={() => setKept({ ...kept, [d.postId]: d.now! })}>Keep it</Button></>
                      : <><p>This post changed after the plan was made.</p>
                        <Button size="sm" variant="secondary" onClick={() => onOpen(d.postId)}>Read it again</Button></>}
                  </div>}
                </div>
              </li>;
            })}
          </ol>}
        {page && page.candidates.length > 0 && hidden > 0 && <div className="flex flex-wrap items-center justify-between gap-2 text-rs-ink-muted">
          <p>{hidden === 1 ? "1 open day has" : `${hidden} open days have`} no post that fits yet.</p>
          {!canEdit ? null : choices.length ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEveryDay(true)}>Choose posts for them</Button>
            : <span className="flex flex-wrap gap-2">{ideas}</span>}
        </div>}
        {page && page.candidates.length > 0 && writing.length > 0 && <section aria-labelledby="new-posts" className="space-y-2">
          <h3 id="new-posts" className="font-medium">New posts you could write</h3>
          <ul className="space-y-2">{writing.slice(0, MOST_NEW).map(({ day, article }) => <li key={day} className="flex flex-wrap items-start justify-between gap-2 rounded-panel border border-dashed border-rs-line p-3">
            <div className="min-w-48 flex-1">
              <p className="break-words"><span className="font-medium">{dayWords(day)}</span> · {article.title}</p>
              <p className="text-rs-sm text-rs-ink-subtle">{lastWords(article, page.now, page.cadence.timezone)}</p>
            </div>
            <Button size="sm" variant="secondary" disabled={busy} aria-label={`Write a post for ${dayWords(day, "long")}`} onClick={() => onWrite({ day, articleId: article.id })}>Write a post</Button>
          </li>)}</ul>
        </section>}
        {page && !only && unused.length > 0 && <details className="rounded-control border border-rs-line px-3 py-2">
          <summary className="cursor-pointer font-medium">{posts(unused.length)} still {unused.length === 1 ? "waits" : "wait"} for a day</summary>
          <ul className="space-y-2 pt-3">{unused.map((candidate) => <li key={candidate.id}>
            <Title post={rowOf(candidate.id)!} onOpen={onOpen} />
            <p className="text-rs-sm text-rs-ink-muted">{holdWords(candidate)}</p>
          </li>)}</ul>
        </details>}
      </div>
      <SheetFooter className="border-t border-rs-line">
        {slow && <p role="status" className="text-rs-sm text-rs-attention">{slowWords}</p>}
        {problem && <p role="alert" className="text-rs-sm break-words text-rs-danger">{problem.text} No date was changed.</p>}
        {edited > 0 && <p className="text-rs-sm text-rs-attention">{posts(edited)} changed after this plan was made. Read {edited === 1 ? "it" : "them"} again, or choose another post first.</p>}
        <div className="flex flex-wrap gap-2">
          {canEdit && Boolean(page?.candidates.length) && plan.length > 0 && <Button disabled={!moves.length || edited > 0} loading={busy} onClick={() => void save()}>
            {moves.length === 1 ? "Set 1 date" : `Set ${moves.length} dates`}
          </Button>}
          <Button variant="secondary" disabled={busy && !slow} onClick={onClose}>{canEdit ? "Cancel" : "Close"}</Button>
          {only && <Button variant="ghost" disabled={busy} onClick={() => setOnly(undefined)}>Show every open day</Button>}
        </div>
      </SheetFooter>
    </SheetContent>
  </Sheet>;
}
