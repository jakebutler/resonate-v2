import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/status-pill";
import { cn } from "@/lib/utils";
import { nextFortnight } from "@/lib/feed/answer";
import { clockWords, dayWords, excerptWords, lastWords, reasonWords, statusFor, weekLine, weekWords } from "@/lib/feed/words";
import type { Article, FeedRow, Overview } from "./types";
import type { WriteRequest } from "./useWriting";

function DateBlock({ day }: { day: string }) {
  const [weekday, date] = dayWords(day).split(", ");
  return <span className="w-14 shrink-0"><span className="block font-medium">{weekday}</span><span className="block text-rs-sm text-rs-ink-muted">{date}</span></span>;
}

function PostLine({ row, day, timezone, sendable, canEdit, marked, onOpen }: {
  row: FeedRow; day: string; timezone: string; sendable: boolean; canEdit: boolean; marked: boolean; onOpen: () => void;
}) {
  // Cancelled and archived posts never reach this list.
  const { word, tone } = statusFor(row.status as Parameters<typeof statusFor>[0], sendable, canEdit, row.need);
  const where = row.kind === "linkedin" ? "Posted on LinkedIn"
    : row.series.length ? row.series.map((s) => (s.kind === "sequence" ? `Part ${s.order} of ${s.title}` : s.title)).join(" · ") : null;
  const excerpt = excerptWords(row.title, row.excerpt);
  return <button type="button" onClick={onOpen}
    className={cn("flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left hover:bg-rs-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-rs-action", marked && "bg-rs-action-soft")}>
    <DateBlock day={day} />
    <span className="flex min-w-0 flex-1 flex-col items-start gap-1.5 sm:flex-row sm:justify-between sm:gap-3">
      <span className="min-w-0 space-y-0.5">
        <span className="line-clamp-2 font-medium break-words">{row.title}</span>
        {excerpt && <span className="line-clamp-1 text-rs-sm break-words text-rs-ink-muted">{excerpt}</span>}
        <span className="block text-rs-sm text-rs-ink-subtle">{[row.at === null ? null : clockWords({ ...row, at: row.at }, timezone), where].filter(Boolean).join(" · ")}</span>
      </span>
      <StatusPill tone={tone} className="shrink-0">{word}</StatusPill>
    </span>
  </button>;
}

type Suggestion = Overview["suggestions"][number];
function OpenLine({ day, suggestion, title, article, now, timezone, onFill, onWrite }: {
  day: string; suggestion?: Suggestion; title?: string; now: number; timezone: string;
  /** What to write about on a day that no waiting post fits. */
  article?: Article;
  /** Left out for someone who cannot change anything, or when there is nothing to choose from. */
  onFill?: () => void; onWrite: () => void;
}) {
  return <div className="flex flex-wrap items-start gap-3 px-4 py-3">
    <DateBlock day={day} />
    <div className="min-w-48 flex-1 space-y-0.5">
      <p className="font-medium">Open day</p>
      {suggestion && title
        ? <p className="text-rs-sm break-words text-rs-ink-muted">You could use “{title}”. {reasonWords(suggestion.reason, timezone)}.</p>
        : <p className="text-rs-sm break-words text-rs-ink-muted">{article ? `You could write about “${article.title}”. ${lastWords(article, now, timezone)}.` : "No waiting post fits this day."}</p>}
    </div>
    {onFill && <Button size="sm" variant={article ? "ghost" : "secondary"} aria-label={`Fill ${dayWords(day, "long")}`} onClick={onFill}>Fill this day</Button>}
    {article && <Button size="sm" variant="secondary" aria-label={`Write a post for ${dayWords(day, "long")}`} onClick={onWrite}>Write a post</Button>}
  </div>;
}

export const dayId = (day: string) => `day-${day}`;

/** Every week that was read. Otherwise only the ones the answer above is about. */
export function shownWeeks({ weeks }: Overview, more: boolean) {
  const soon = new Set(nextFortnight(weeks).map(({ day }) => day));
  return weeks.filter((week) => more || week.days.some(({ day }) => soon.has(day)));
}

/** Every day that holds something or could, week by week. */
export function FeedWeeks({ page, more, seriesId, onOpen, onFill, onWrite, onMore }: {
  more: boolean;
  page: Overview; seriesId?: string; onOpen: (id: string) => void; onFill: (day: string) => void; onWrite: (request: WriteRequest) => void; onMore?: () => void;
}) {
  const rows = new Map(page.items.map((item) => [item.id, item]));
  const { timezone, perWeek } = page.cadence;
  return <div className="space-y-6">
    {shownWeeks(page, more).map((week, index) => {
      const days = week.days.filter((day) => day.itemIds.length || day.state === "open");
      const label = weekWords(week, index);
      return <section key={week.start} aria-label={label} className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 className="text-rs-lg font-semibold">{label}</h2>
          <p className="text-rs-sm text-rs-ink-muted">{weekLine(week, perWeek, page)}</p>
        </div>
        {days.length === 0
          ? <p className="rounded-panel border border-rs-line px-4 py-3 text-rs-ink-muted">Nothing planned.</p>
          : <ul className="divide-y divide-rs-line overflow-hidden rounded-panel border border-rs-line bg-rs-surface">
            {days.map((day) => {
              const suggestion = page.suggestions.find((s) => s.at === day.at);
              const writing = page.writing.find((s) => s.at === day.at);
              return <li key={day.day} id={dayId(day.day)} tabIndex={-1} className="scroll-mt-4 divide-y divide-rs-line outline-none focus:bg-rs-action-soft">
                {day.itemIds.map((id) => rows.get(id)).filter((row) => row !== undefined).map((row) =>
                  <PostLine key={row.id} row={row} day={day.day} timezone={timezone} sendable={page.sendable} canEdit={page.canEdit} onOpen={() => onOpen(row.id)}
                    marked={Boolean(seriesId && row.kind === "post" && row.series.some((s) => s.id === seriesId))} />)}
                {day.state === "open" && <OpenLine day={day.day} suggestion={suggestion} timezone={timezone}
                  title={suggestion && rows.get(suggestion.candidateId)?.title}
                  now={page.now} article={writing && page.articles.find(({ id }) => id === writing.candidateId)}
                  onFill={page.canEdit && (!writing || page.candidates.length > 0) ? () => onFill(day.day) : undefined}
                  onWrite={() => onWrite({ day: day.day, articleId: writing?.candidateId })} />}
              </li>;
            })}
          </ul>}
      </section>;
    })}
    {onMore && <Button variant="secondary" onClick={onMore}>Show more weeks</Button>}
  </div>;
}
