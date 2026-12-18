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

export function localDay(ms: number, timezone: string) {
  try {
    if (timezone !== "UTC" && !/^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)+$/.test(timezone))
      throw new RangeError();
    return new Intl.DateTimeFormat("sv-SE", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    }).format(ms);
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
  if (startDate < localDay(now, timezone))
    throw new CadenceError("startDate", "Choose a start date of today or later.");

  // Count Monday-based calendar weeks from the week containing the start
  // date. UTC here advances the civil date only, never the local send time.
  const dates: string[] = [];
  const firstWeekday = day.getUTCDay() || 7;
  for (let offset = firstWeekday - 1; dates.length < count; offset++, day.setUTCDate(day.getUTCDate() + 1)) {
    if (day.getUTCFullYear() > 9999)
      throw new CadenceError("startDate", "Choose an earlier start date.");
    if (Math.floor(offset / 7) % everyWeeks || !weekdays.includes(offset % 7 + 1)) continue;
    const scheduledDate = day.toISOString().slice(0, 10);
    if (taken.has(scheduledDate)) continue;
    let due: string;
    try {
      due = scheduleToUtcIso({ scheduledDate, scheduledTime: time, timezone });
    } catch {
      throw new CadenceError("time", `Choose another time. ${time} is missing or ambiguous on ${scheduledDate}.`);
    }
    if (Date.parse(due) > now) dates.push(scheduledDate);
  }
  return dates;
}
