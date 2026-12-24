import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { nextFortnight } from "@/lib/feed/answer";
import { answerWords, dayWords } from "@/lib/feed/words";
import type { Overview } from "./types";

type Day = Overview["weeks"][number]["days"][number];
const dayState = {
  covered: { word: "going out", mark: "bg-rs-action text-rs-on-action" },
  "needs-you": { word: "not confirmed", mark: "bg-rs-attention-soft text-rs-attention ring-1 ring-inset ring-rs-attention-mark" },
  open: { word: "open", mark: "border border-dashed border-rs-line-strong text-rs-ink" },
  empty: { word: "nothing planned", mark: "text-rs-ink-subtle" },
} as const;

function Fortnight({ days, onDay }: { days: Day[]; onDay: (day: string) => void }) {
  return <div className="space-y-3">
    <ol aria-label="Next 14 days" className="grid grid-cols-7 gap-1.5 sm:grid-cols-14">
      {days.map((day, index) => {
        const { word, mark } = dayState[day.state];
        const cell = <>
          <span aria-hidden="true" className={cn("text-rs-xs", index ? "text-rs-ink-muted" : "font-medium text-rs-ink")}>{index ? dayWords(day.day).slice(0, 2) : "Today"}</span>
          <span aria-hidden="true" className={cn("flex h-9 w-full items-center justify-center rounded-control text-rs-md font-medium", mark)}>
            {day.state === "covered" ? <Check className="size-4" /> : Number(day.day.slice(8))}
          </span>
        </>;
        const label = `${index ? "" : "Today, "}${dayWords(day.day, "long")}: ${word}`;
        return <li key={day.day} className="min-w-0">
          {day.state === "empty"
            ? <div aria-label={label} role="img" className="flex flex-col items-center gap-1">{cell}</div>
            : <button type="button" aria-label={label} onClick={() => onDay(day.day)}
                className="flex w-full flex-col items-center gap-1 rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rs-action">{cell}</button>}
        </li>;
      })}
    </ol>
    <ul aria-hidden="true" className="flex flex-wrap gap-x-4 gap-y-1 text-rs-xs text-rs-ink-muted">
      <li className="flex items-center gap-1.5"><span className="size-3 rounded-sm bg-rs-action" />Going out</li>
      <li className="flex items-center gap-1.5"><span className="size-3 rounded-sm bg-rs-attention-soft ring-1 ring-inset ring-rs-attention-mark" />Not confirmed</li>
      <li className="flex items-center gap-1.5"><span className="size-3 rounded-sm border border-dashed border-rs-line-strong" />Open</li>
    </ul>
  </div>;
}

/** The top of the page: is the feed covered, and the one next step. */
export function FeedAnswer({ page, onAct, onDay }: { page: Overview; onAct: () => void; onDay: (day: string) => void }) {
  const words = answerWords(page.answer, (id) => page.items.find((item) => item.id === id)?.title,
    { sendable: page.sendable, perWeek: page.cadence.perWeek });
  return <section aria-label="Is my feed covered?" className="space-y-5 rounded-panel border border-rs-line bg-rs-surface p-4 sm:p-6">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1">
        <h2 className="text-rs-xl font-semibold text-balance break-words">{words.sentence}</h2>
        {words.detail && <p className="break-words text-rs-ink-muted">{words.detail}</p>}
      </div>
      {words.button && page.canEdit && <Button size="lg" className="self-start" onClick={onAct}>{words.button}</Button>}
    </div>
    <Fortnight days={nextFortnight(page.weeks)} onDay={onDay} />
  </section>;
}
