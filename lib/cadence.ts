import { scheduleToUtcIso } from "./schedules";

export type Cadence = {
  everyWeeks: number;
  weekdays: number[];
  time: string;
  startDate: string;
  timezone: string;
};

export class CadenceError extends Error {
  constructor(readonly field: keyof Cadence, message: string) {
    super(message);
  }
}

/** Making one takes far longer than using it, and a calendar needs hundreds of days. */
const dayFormats = new Map<string, Intl.DateTimeFormat>();
export function localDay(ms: number, timezone: string) {
  try {
    if (timezone !== "UTC" && !/^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)+$/.test(timezone))
      throw new RangeError();
    let format = dayFormats.get(timezone);
    if (!format) dayFormats.set(timezone, (format = new Intl.DateTimeFormat("sv-SE", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    })));
    return format.format(ms);
  } catch {
    throw new CadenceError("timezone", "Choose a valid time zone.");
  }
}

export function cadenceDates(
  cadence: Cadence,
  count: number,
  { now, taken }: { now: number; taken: ReadonlySet<string> },
): string[] {
  const { everyWeeks, weekdays, time, startDate, timezone } = cadence;
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError("Invalid count.");
  if (!Number.isInteger(everyWeeks) || everyWeeks < 1 || everyWeeks > 4)
    throw new CadenceError("everyWeeks", "Choose an interval of 1 to 4 weeks.");
  if (!weekdays.length || new Set(weekdays).size !== weekdays.length ||
      weekdays.some(day => !Number.isInteger(day) || day < 1 || day > 7))
    throw new CadenceError("weekdays", "Choose one to seven different weekdays.");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new CadenceError("time", "Choose a time in HH:MM format.");
  const day = new Date(startDate + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isFinite(day.getTime()) ||
      day.toISOString().slice(0, 10) !== startDate)
    throw new CadenceError("startDate", "Choose a valid start date.");
  const today = localDay(now, timezone);
  if (count > 0 && startDate < today)
    throw new CadenceError("startDate", "Choose a start date of today or later.");

  // Anchor Monday-based calendar weeks to the first selected day whose
  // time is still ahead, even if that day is taken. UTC advances civil dates
  // only; a fortnight does not delay the first date or become a rolling span.
  const dates: string[] = [];
  const firstWeekday = day.getUTCDay() || 7;
  let firstWeek: number | undefined;
  for (let offset = firstWeekday - 1; dates.length < count; offset++, day.setUTCDate(day.getUTCDate() + 1)) {
    if (day.getUTCFullYear() > 9999)
      throw new CadenceError("startDate", "Choose an earlier start date.");
    const week = Math.floor(offset / 7);
    if (!weekdays.includes(offset % 7 + 1) || (firstWeek !== undefined && (week - firstWeek) % everyWeeks)) continue;
    const scheduledDate = day.toISOString().slice(0, 10);
    let due: string;
    try {
      due = scheduleToUtcIso({ scheduledDate, scheduledTime: time, timezone });
    } catch {
      throw new CadenceError("time", `Choose another time. ${time} is missing or ambiguous on ${scheduledDate}.`);
    }
    if (Date.parse(due) <= now) continue;
    firstWeek ??= week;
    if (!taken.has(scheduledDate)) dates.push(scheduledDate);
  }
  return dates;
}
