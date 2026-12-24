"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { dayWords, excerptWords, posts, reasonWords, weekWords } from "@/lib/feed/words";
import { MOST_DATES } from "@/lib/feed/schedule";
import { refusalPost, refusalText } from "@/lib/feed/refusal";
import type { BrandId, Overview } from "./types";

const LEFT_OPEN = "";

/** Several open days and a post for each, accepted in one step. */
export function FillPanel({ brandId, page, failed, day, onClose, onDone }: {
  brandId: BrandId; page: Overview | undefined; failed: boolean; day?: string; onClose: () => void; onDone: (message: string) => void;
}) {
  const accept = useMutation(api.feed.acceptDates);
  const [only, setOnly] = useState(day);
  /** What the owner changed. Everything else follows the suggestions. */
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [changing, setChanging] = useState<string>();
  const [everyDay, setEveryDay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; postId?: string }>();

  const rows = new Map((page?.items ?? []).flatMap((item) => (item.kind === "post" ? [[item.id, item] as const] : [])));
  const open = (page?.weeks ?? []).flatMap((week, index) =>
    week.days.filter((d) => d.at !== null && (!only || d.day === only)).map((d) => ({ ...d, week: weekWords(week, index) }))).slice(0, MOST_DATES);
  const taken = new Set(open.map((d) => chosen[d.day]).filter(Boolean));
  const plan = open.map((d) => {
    const suggestion = page!.suggestions.find((s) => s.at === d.at);
    const suggested = suggestion && !taken.has(suggestion.candidateId) ? suggestion.candidateId : LEFT_OPEN;
    const postId = chosen[d.day] ?? suggested;
    return { ...d, postId, post: rows.get(postId), reason: postId === suggestion?.candidateId ? suggestion.reason : null };
  });
  const moves = plan.filter((d) => d.post);
  // Weeks of days with nothing to put on them would bury the plan.
  const shown = everyDay || only ? plan : plan.filter((d) => d.post || chosen[d.day] !== undefined || changing === d.day);
  const used = new Set(moves.map((d) => d.postId));
  const waiting = page?.candidates.filter((c) => !used.has(c.id) && !c.hold).length ?? 0;
  const choose = (target: string, postId: string) => {
    setChosen({ ...chosen, [target]: postId });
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
          postId: d.postId as Id<"v2Posts">, expectedVersion: d.post!.version,
          scheduledDate: d.day, scheduledTime: page!.cadence.time,
        })),
      });
      onDone(`${posts(moved)} now ${moved === 1 ? "has" : "have"} a new date, starting ${dayWords(moves[0].day, "long")}. Nothing goes out until you confirm ${moved === 1 ? "it" : "each one"}.`);
    } catch (error) {
      setProblem({ text: refusalText(error), postId: refusalPost(error) });
      setBusy(false);
    }
  }

  const option = (candidate: Overview["candidates"][number]) => {
    const post = rows.get(candidate.id);
    if (!post) return null;
    const note = candidate.hold === "article" ? " (its article is not confirmed as live)" : candidate.hold === "sequence" ? " (part of a series)" : "";
    return <option key={candidate.id} value={candidate.id} disabled={candidate.hold === "article"}>{post.title}{note}</option>;
  };

  return <Sheet open onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
    <SheetContent className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
      <SheetHeader className="border-b border-rs-line pr-12">
        <SheetTitle className="text-rs-xl font-semibold">{only ? `Fill ${dayWords(only, "long")}` : "Plan new dates"}</SheetTitle>
        <SheetDescription className="text-rs-ink-muted">
          {only ? "Choose a post for this day." : "One post for each open day. Change what you like, then accept all of it at once."} This only sets dates. Nothing is sent.
        </SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {problem && !problem.postId && <Notice tone="danger">{problem.text}</Notice>}
        {failed ? <Notice tone="danger">The open days could not be loaded. Close this and try again.</Notice>
          : !page ? <p role="status" className="text-rs-ink-muted">Finding open days…</p>
          : plan.length === 0 ? <Notice>There are no open days in the next nine weeks.</Notice>
          : <ol className="space-y-2">
            {shown.map((d, index) => <li key={d.day} className="space-y-2">
              {!only && d.week !== shown[index - 1]?.week && <h3 className="pt-2 text-rs-sm font-medium text-rs-ink-muted">{d.week}</h3>}
              <div className={cn("space-y-2 rounded-panel border border-rs-line p-3", !d.post && "border-dashed", problem?.postId === d.postId && d.post && "border-rs-danger")}>
                <div className="grid grid-cols-[1fr_auto] items-start gap-x-3 gap-y-1 sm:grid-cols-[6rem_1fr_auto]">
                  <p className="font-medium">{dayWords(d.day)}</p>
                  <div className="col-span-2 row-start-2 min-w-0 space-y-0.5 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                    <p className={cn("break-words", d.post ? "font-medium" : "text-rs-ink-muted")}>{d.post?.title ?? "Left open"}</p>
                    {d.post && <p className="line-clamp-2 text-rs-sm break-words text-rs-ink-muted">{excerptWords(d.post.title, d.post.excerpt)}</p>}
                    {d.reason && <p className="text-rs-sm text-rs-ink-subtle">{reasonWords(d.reason, page.cadence.timezone)}</p>}
                  </div>
                  <Button size="sm" variant="ghost" disabled={busy} aria-expanded={changing === d.day} className="-my-1 sm:col-start-3"
                    aria-label={`Change ${dayWords(d.day, "long")}`} onClick={() => setChanging(changing === d.day ? undefined : d.day)}>Change</Button>
                </div>
                {changing === d.day && <label className="block space-y-1 text-rs-sm text-rs-ink-muted">
                  <span>Post for {dayWords(d.day, "long")}</span>
                  <select value={d.postId} onChange={(event) => choose(d.day, event.target.value)}
                    className="h-8 w-full rounded-control border border-rs-line-strong bg-rs-surface px-2 text-rs-md text-rs-ink">
                    <option value={LEFT_OPEN}>Leave this day open</option>
                    <optgroup label="Missed their date">{page.candidates.filter((c) => c.kind === "missed" && (c.id === d.postId || !used.has(c.id))).map(option)}</optgroup>
                    <optgroup label="Drafts without a date">{page.candidates.filter((c) => c.kind === "undated" && (c.id === d.postId || !used.has(c.id))).map(option)}</optgroup>
                  </select>
                </label>}
                {problem?.postId === d.postId && d.post && <p role="alert" className="text-rs-sm text-rs-danger">{problem.text}</p>}
              </div>
            </li>)}
            {shown.length < plan.length && <li className="flex flex-wrap items-center justify-between gap-2 pt-2 text-rs-ink-muted">
              {plan.length - shown.length === 1 ? "1 open day has" : `${plan.length - shown.length} open days have`} no post that fits yet.
              <Button size="sm" variant="secondary" onClick={() => setEveryDay(true)}>Choose posts for them</Button>
            </li>}
          </ol>}
      </div>
      <SheetFooter className="border-t border-rs-line">
        {page && !only && waiting > 0 && <p className="text-rs-sm text-rs-ink-muted">{waiting} more {waiting === 1 ? "post is" : "posts are"} waiting for a day.</p>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!moves.length || !page?.canEdit} loading={busy} onClick={() => void save()}>
            {moves.length === 1 ? "Set 1 date" : `Set ${moves.length} dates`}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          {only && <Button variant="ghost" disabled={busy} onClick={() => setOnly(undefined)}>Show every open day</Button>}
        </div>
      </SheetFooter>
    </SheetContent>
  </Sheet>;
}
