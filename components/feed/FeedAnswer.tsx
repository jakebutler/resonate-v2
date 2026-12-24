import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { nextFortnight } from "@/lib/feed/answer";
import { answerWords, dayWords } from "@/lib/feed/words";
import type { Overview } from "./types";

type Day = Overview["weeks"][number]["days"][number];
const dayMark = {
  covered: "bg-rs-action text-rs-on-action",
  "needs-you": "bg-rs-attention-soft text-rs-attention ring-1 ring-inset ring-rs-attention-mark",
  open: "border border-dashed border-rs-line-strong text-rs-ink",
  empty: "text-rs-ink-subtle",
} as const;

function Fortnight({ days, sendable, canEdit, onDay }: { days: Day[]; sendable: boolean; canEdit: boolean; onDay: (day: string) => void }) {
  const words = {
    covered: sendable ? "going out" : "posted", "needs-you": sendable ? "not confirmed" : canEdit ? "you post this" : "an editor posts this", open: "open", empty: "nothing planned",
  };
  const legend = (["covered", "needs-you", "open"] as const).map((state) => ({ state, count: days.filter((day) => day.state === state).length }));
  return <div className="space-y-3">
    <ol aria-label="Next 14 days" className="grid grid-cols-7 gap-1.5 sm:grid-cols-14">
      {days.map((day, index) => {
        const mark = dayMark[day.state];
        const cell = <>
          <span aria-hidden="true" className={cn("text-rs-xs", index ? "text-rs-ink-muted" : "font-medium text-rs-ink")}>{index ? dayWords(day.day).slice(0, 2) : "Today"}</span>
          <span aria-hidden="true" className={cn("flex h-9 w-full items-center justify-center rounded-control text-rs-md font-medium", mark)}>
            {day.state === "covered" ? <Check className="size-4" /> : Number(day.day.slice(8))}
          </span>
        </>;
        const label = `${index ? "" : "Today, "}${dayWords(day.day, "long")}: ${words[day.state]}`;
        return <li key={day.day} className="min-w-0">
          {day.state === "empty"
            ? <div aria-label={label} role="img" className="flex flex-col items-center gap-1">{cell}</div>
            : <button type="button" aria-label={label} onClick={() => onDay(day.day)}
                className="flex w-full flex-col items-center gap-1 rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rs-action">{cell}</button>}
        </li>;
      })}
    </ol>
    <ul aria-label="These 14 days, counted" className="flex flex-wrap gap-x-4 gap-y-1 text-rs-xs text-rs-ink-muted">
      {legend.map(({ state, count }) => <li key={state} className="flex items-center gap-1.5">
        <span aria-hidden="true" className={cn("size-3 rounded-sm", dayMark[state])} />{count} {state === "needs-you" && !sendable ? `for ${canEdit ? "you" : "an editor"} to post` : words[state]}</li>)}
    </ul>
  </div>;
}

/** The top of the page: is the feed covered, and the one next step. */
export function FeedAnswer({ page, onAct, onDay }: { page: Overview; onAct: () => void; onDay: (day: string) => void }) {
  const words = answerWords(page.answer, (id) => page.items.find((item) => item.id === id)?.title,
    { sendable: page.sendable, perWeek: page.cadence.perWeek, canEdit: page.canEdit });
  return <section aria-label="Is my feed covered?" className="space-y-5 rounded-panel border border-rs-line bg-rs-surface p-4 sm:p-6">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1">
        <h2 className="text-rs-xl font-semibold text-balance break-words">{words.sentence}</h2>
        {words.detail && <p className="break-words text-rs-ink-muted">{words.detail}</p>}
      </div>
      {words.button && <Button size="lg" className="self-start" onClick={onAct}>{words.button}</Button>}
    </div>
    <Fortnight days={nextFortnight(page.weeks)} sendable={page.sendable} canEdit={page.canEdit} onDay={onDay} />
  </section>;
}
