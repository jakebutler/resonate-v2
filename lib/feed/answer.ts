import { localDay } from "../cadence";
import { dayAt, dueAt } from "../schedules";
import { LATE_MS, LEAST_LEAD_MS, type FeedNeed, type FeedStatus } from "./classify";
import { addDays, type FeedWeek } from "./schedule";

export type AnswerItem = { id: string; title: string; status: FeedStatus; need: FeedNeed | null; at: number | null };
export type FeedAnswer = {
  /** What the first button should do. */
  action:
    | { code: "check" | "retry" | "answer" | "held"; id: string }
    | { code: "review-missed"; count: number }
    | { code: "confirm"; ids: string[] }
    | { code: "fill"; day: string }
    | { code: "none"; through: string | null };
  counts: {
    inBuffer: number; live: number; notConfirmed: number; open: number; missed: number;
    /** Failed ones, and ones that may not have gone out. */
    problems: number; failed: number;
    /** On their way to Buffer, which has not said yes yet. */
    sending: number;
    /** Confirmed and waiting for a place in Buffer, and confirmed ones that cannot go even when there is one. */
    confirmed: number; held: number;
    /** Posts that the weeks up to the promised day stay behind, with no good day left for them. */
    short: number;
    /** Posts that ask something of the owner now. Old missed ones can wait. */
    waiting: number;
  };
};

const DAY = 86_400_000;
/** How many days the answer is about, with today. */
const NEAR_DAYS = 14;
/** A post that missed its date asks for something this long. */
const MISSED_MS = 7 * DAY;
/** The owner hears about a confirmed post that is not in Buffer this long before its time: one that cannot go, and any. */
export const HELD_MS = 2 * DAY;
export const WAITING_MS = DAY;

/** Today and the thirteen days after it, as the page lists them. Every count uses these same days. */
export function nextFortnight(weeks: readonly FeedWeek[]) {
  const days = weeks.flatMap((week) => week.days);
  const today = days.findIndex((day) => !day.past);
  return today < 0 ? [] : days.slice(today, today + NEAR_DAYS);
}

/**
 * Answers "is my feed covered?" for the next two weeks. A post in trouble
 * comes before anything about empty days, and only posts that will go out by
 * themselves count as covered.
 */
export function feedAnswer(input: {
  now: number; items: readonly AnswerItem[]; weeks: readonly FeedWeek[];
  /** Without this, nothing has to be confirmed: posts are the owner's to publish. */
  sendable?: boolean;
}): FeedAnswer {
  const { now, items, weeks, sendable = true } = input;
  const days = weeks.flatMap((week) => week.days);
  const fortnight = nextFortnight(weeks);
  const near = new Set(fortnight.flatMap((day) => day.itemIds));
  const soon = (item: AnswerItem) => near.has(item.id) && item.at !== null && item.at > now;
  const byDate = (a: AnswerItem, b: AnswerItem) => (a.at ?? 0) - (b.at ?? 0);
  const problems = items.filter((i) => i.status === "failed" || i.status === "needs-check").sort(byDate);
  const missed = items.filter((i) => i.status === "missed");
  // Of a post without a time only the day is known, and `at` can lie behind us on that day.
  const unconfirmed = items.filter((i) => i.status === "not-confirmed" && near.has(i.id)).sort(byDate);
  const confirmed = items.filter((i) => i.status === "confirmed");
  // It can be solved whenever there is time for it, so one in three weeks counts too.
  const held = confirmed.filter((i) => i.need === "held").sort(byDate);
  const open = fortnight.filter((day) => day.state === "open");
  // The promise ends at the first day that is empty, or that still needs something.
  const gap = days.findIndex((day) => !day.past && (day.state === "open" || day.state === "needs-you"));
  const through = days.slice(0, gap < 0 ? undefined : gap).filter((day) => day.state === "covered").at(-1)?.day ?? null;
  const until = [through ?? "", fortnight.at(-1)?.day ?? ""].sort().at(-1)!;
  const counts = {
    inBuffer: items.filter((i) => i.status === "in-buffer" && soon(i)).length,
    live: items.filter((i) => i.status === "live" && i.at !== null && i.at > now - 7 * DAY).length,
    notConfirmed: unconfirmed.length,
    open: open.length,
    problems: problems.length,
    failed: problems.filter((i) => i.status === "failed").length,
    missed: missed.length,
    sending: items.filter((i) => i.status === "sending").length,
    confirmed: confirmed.filter((i) => !i.need && soon(i)).length,
    held: held.length,
    short: weeks.filter((week) => week.start <= until).reduce((sum, week) => sum + week.short, 0),
    waiting: problems.length + confirmed.filter((i) => i.need).length + (sendable ? unconfirmed.length : 0) + missed.filter((i) => i.at !== null && i.at > now - MISSED_MS).length,
  };
  if (problems.length)
    return { counts, action: { code: problems[0].status === "failed" ? "retry" : "check", id: problems[0].id } };
  const asked = items.filter((i) => i.need === "answer").sort(byDate);
  if (asked.length) return { counts, action: { code: "answer", id: asked[0].id } };
  if (held.length) return { counts, action: { code: "held", id: held[0].id } };
  // Missed posts are material for open days, so they come first only when
  // there is an open day for them or nothing else to do.
  if (unconfirmed.length) return { counts, action: { code: "confirm", ids: unconfirmed.map((i) => i.id) } };
  if (open.length)
    return { counts, action: missed.length ? { code: "review-missed", count: missed.length } : { code: "fill", day: open[0].day } };
  return { counts, action: { code: "none", through } };
}

/**
 * The next moment at which another number of posts can wait, or at which the
 * owner has to hear about one, though nobody changes anything. Null when there is none. That a post misses its own date is not in it.
 */
export function nextTurn({ now, items, timezone }: {
  now: number; items: readonly { status: FeedStatus; at: number | null }[]; timezone: string;
}): number | null {
  const turns = items.flatMap(({ status, at }) => {
    if (at === null) return [];
    if (status === "in-buffer") return [at + LATE_MS];
    if (status === "missed") return [at + MISSED_MS];
    if (status === "confirmed") return [at - HELD_MS, at - WAITING_MS, at - LEAST_LEAD_MS];
    if (status !== "not-confirmed") return [];
    // It counts from when its day comes near enough until that day is over. Without a time it can still
    // be waiting then, where it is a day earlier.
    return [1 - NEAR_DAYS, 1].map((days) => {
      const day = { scheduledDate: addDays(localDay(at, timezone), days), timezone };
      // In some places the clocks change at midnight, and that day begins at one.
      return dueAt({ ...day, scheduledTime: "00:00" }) ?? dueAt({ ...day, scheduledTime: "01:00" }) ?? dayAt(day)!;
    });
  }).filter((at) => at > now);
  return turns.length ? Math.min(...turns) : null;
}
