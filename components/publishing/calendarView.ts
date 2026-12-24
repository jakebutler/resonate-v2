import { normalizeScheduledDate, parseScheduledDate } from "@/lib/calendarDates";

import type { PersistedCalendarItem } from "./calendarItem";

export type CalendarView = "month" | "week";

export function fallbackDisplayTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Los_Angeles";
  } catch {
    return "America/Los_Angeles";
  }
}

export function formatYMD(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function addMonths(date: Date, months: number) {
  const next = new Date(date);
  // Clamp the day so paging from the 31st never skips a shorter month.
  next.setMonth(next.getMonth() + months + 1, 0);
  next.setDate(Math.min(date.getDate(), next.getDate()));
  return next;
}

export function startOfWeek(date: Date) {
  return addDays(date, -date.getDay());
}

export function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1, 12);
}

export function endOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 12);
}

export function itemScheduledDate(item: PersistedCalendarItem) {
  return normalizeScheduledDate(itemWhen(item).date ?? item.post.scheduledDate);
}

/** The day and time to show: the saved ones, or the real ones of a post that went out by hand. */
export function itemWhen({ intent, post, postedAt }: PersistedCalendarItem) {
  if (!postedAt) return { date: intent?.scheduledDate, time: intent?.scheduledTime, timezone: intent?.timezone };
  const show = (timezone: string) => {
    const [date, time] = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short", timeStyle: "short" })
      .format(postedAt).split(" ");
    return { date, time, timezone };
  };
  try {
    return show(intent?.timezone ?? post.timezone ?? fallbackDisplayTimezone());
  } catch {
    // Older posts can hold a timezone that does not exist.
    return show(fallbackDisplayTimezone());
  }
}

export const itemDelivery = (item: PersistedCalendarItem) =>
  item.postedAt ? "posted by hand" : (item.providerState?.status ?? "not-submitted");

export function formatDateLabel(date: string) {
  return parseScheduledDate(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatRangeLabel(view: CalendarView, anchor: Date) {
  if (view === "month") {
    return anchor.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
  }

  const start = startOfWeek(anchor);
  const end = addDays(start, 6);
  return `${start.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })} - ${end.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
}

export function datesForView(view: CalendarView, anchor: Date) {
  if (view === "week") {
    const start = startOfWeek(anchor);
    return Array.from({ length: 7 }, (_, index) => addDays(start, index));
  }

  const firstVisible = startOfWeek(startOfMonth(anchor));
  const lastMonthDay = endOfMonth(anchor);
  const lastVisible = addDays(lastMonthDay, 6 - lastMonthDay.getDay());
  const dates: Date[] = [];
  for (let cursor = firstVisible; cursor <= lastVisible; cursor = addDays(cursor, 1)) {
    dates.push(cursor);
  }
  return dates;
}

export function formatDateTime(date?: string, time?: string, timezone?: string) {
  if (!date) return "Unscheduled";
  const dateLabel = time ? `${formatDateLabel(date)} at ${time}` : formatDateLabel(date);
  return `${dateLabel} ${timezone || fallbackDisplayTimezone()}`;
}

export function formatTimestamp(timestamp?: number) {
  if (!timestamp) return "Unknown time";
  return new Date(timestamp).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
