import { localDay } from "../cadence";
import { scheduleToUtcIso } from "../schedules";

/** How often one LinkedIn account should post. Weekdays run 1 (Monday) to 7 (Sunday). */
export type FeedCadence = {
  perWeek: number;
  weekdays: number[];
  time: string;
  timezone: string;
  /** Weekdays that are never proposed in place of a usual one. */
  avoid?: readonly number[];
};
/**
 * covered: live, or on its way without anything left to do.
 * needs-you: something is dated here, but it will not go out by itself.
 */
export type FeedItem = {
  id: string; at: number; state: "covered" | "needs-you" | "past";
  /** It takes its day, but the rhythm is not about posts like this one. */
  aside?: boolean;
};
export type FeedDay = {
  day: string;
  weekday: number;
  past: boolean;
  holiday: string | null;
  state: "covered" | "needs-you" | "open" | "empty";
  itemIds: string[];
  /** When a new post would go out. Only on open days. */
  at: number | null;
};
export type FeedWeek = {
  start: string;
  days: FeedDay[];
  covered: number;
  needsYou: number;
  open: number;
  /** Posts this week can no longer make up, even with every open day filled. */
  short: number;
};

export const defaultCadence: Omit<FeedCadence, "timezone"> = {
  perWeek: 3,
  weekdays: [2, 3, 4],
  time: "09:00",
};
export const LEAD_MS = 2 * 60 * 60_000;
/** The most dates that can be proposed, and accepted, in one step. */
export const MOST_DATES = 30;

export function cadenceProblem(cadence: FeedCadence): string | null {
  if (!Number.isInteger(cadence.perWeek) || cadence.perWeek < 0 || cadence.perWeek > 7)
    return "Choose 0 to 7 posts a week.";
  if (
    new Set(cadence.weekdays).size !== cadence.weekdays.length ||
    cadence.weekdays.some((day) => !Number.isInteger(day) || day < 1 || day > 7)
  )
    return "Choose each weekday once.";
  if (cadence.weekdays.length < cadence.perWeek)
    return "Choose at least as many weekdays as posts a week.";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(cadence.time)) return "Choose a time in HH:MM format.";
  try {
    localDay(0, cadence.timezone);
  } catch {
    return "Choose a valid time zone.";
  }
  return null;
}

export function addDays(day: string, count: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;

function nthWeekday(year: number, month: number, weekday: number, nth: number) {
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  return addDays(first, ((weekday - weekdayOf(first) + 7) % 7) + (nth - 1) * 7);
}

/** US days when few people read LinkedIn. Only new suggestions avoid them. */
export function holidayOn(day: string): string | null {
  const year = Number(day.slice(0, 4));
  const fixed: Record<string, string> = {
    "01-01": "New Year’s Day",
    "06-19": "Juneteenth",
    "07-04": "Independence Day",
    "12-24": "Christmas Eve",
    "12-25": "Christmas Day",
  };
  const thanksgiving = nthWeekday(year, 11, 4, 4);
  const lastMonday = addDays(nthWeekday(year, 6, 1, 1), -7);
  const moving: Record<string, string> = {
    [nthWeekday(year, 1, 1, 3)]: "Martin Luther King Jr. Day",
    [nthWeekday(year, 2, 1, 3)]: "Presidents’ Day",
    [lastMonday]: "Memorial Day",
    [nthWeekday(year, 9, 1, 1)]: "Labor Day",
    [thanksgiving]: "Thanksgiving",
    [addDays(thanksgiving, 1)]: "Day after Thanksgiving",
  };
  return fixed[day.slice(5)] ?? moving[day] ?? null;
}

/** One post that needs attention does not undo a covered day. */
const stateOf = (items: readonly FeedItem[]) =>
  (["covered", "needs-you"] as const).find((state) => items.some((item) => item.state === state)) ?? "empty";

function instant(day: string, cadence: FeedCadence) {
  try {
    return Date.parse(
      scheduleToUtcIso({ scheduledDate: day, scheduledTime: cadence.time, timezone: cadence.timezone }),
    );
  } catch {
    // The clocks change over this time. Suggest another day instead.
    return null;
  }
}

/**
 * Whole Monday-to-Sunday weeks, starting with the current one. Existing posts
 * are never moved. A week gets new suggestions only for what is left after
 * the days that already hold something, confirmed or not.
 */
export function feedWeeks(input: {
  cadence: FeedCadence;
  now: number;
  weeks: number;
  items: readonly FeedItem[];
}): FeedWeek[] {
  const { cadence, now, weeks, items } = input;
  const today = localDay(now, cadence.timezone);
  const byDay = new Map<string, FeedItem[]>();
  for (const item of [...items].sort((a, b) => a.at - b.at)) {
    const day = localDay(item.at, cadence.timezone);
    byDay.set(day, [...(byDay.get(day) ?? []), item]);
  }
  const monday = addDays(today, 1 - weekdayOf(today));
  return Array.from({ length: weeks }, (_, index) => {
    const start = addDays(monday, index * 7);
    const days = Array.from({ length: 7 }, (_, offset): FeedDay => {
      const day = addDays(start, offset);
      const here = byDay.get(day) ?? [];
      return {
        day,
        weekday: offset + 1,
        past: day < today,
        holiday: holidayOn(day),
        state: stateOf(here),
        itemIds: here.map((item) => item.id),
        at: null,
      };
    });
    const counted = days.map(({ day }) => stateOf((byDay.get(day) ?? []).filter((item) => !item.aside)));
    const covered = counted.filter((state) => state === "covered").length;
    const needsYou = counted.filter((state) => state === "needs-you").length;
    let wanted = Math.max(0, cadence.perWeek - covered - needsYou);
    const taken = () => days.filter((day) => day.state !== "empty").map((day) => day.weekday);
    const usable = (day: FeedDay) => {
      const at = instant(day.day, cadence);
      return day.state === "empty" && !day.holiday && at !== null && at >= now + LEAD_MS ? at : null;
    };
    const open = (day: FeedDay, at: number) => {
      day.state = "open";
      day.at = at;
      wanted--;
    };
    for (const day of days) {
      const at = wanted > 0 && cadence.weekdays.includes(day.weekday) ? usable(day) : null;
      if (at !== null) open(day, at);
    }
    // A missed usual day can move to another working day, but never next to a
    // post: three posts squeezed into the end of a week are not a cadence.
    for (const day of days) {
      if (wanted <= 0) break;
      if (cadence.weekdays.includes(day.weekday) || day.weekday > 5 || cadence.avoid?.includes(day.weekday)) continue;
      if (taken().some((weekday) => Math.abs(weekday - day.weekday) < 2)) continue;
      const at = usable(day);
      if (at !== null) open(day, at);
    }
    return { start, days, covered, needsYou, open: days.filter((day) => day.state === "open").length, short: wanted };
  });
}
