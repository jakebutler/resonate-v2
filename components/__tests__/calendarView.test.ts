import { describe, expect, it } from "vitest";
import {
  addDays, addMonths, datesForView, endOfMonth, formatDateLabel, formatDateTime,
  formatRangeLabel, formatTimestamp, formatYMD, itemDelivery, itemScheduledDate, itemWhen, startOfMonth, startOfWeek,
} from "@/components/publishing/calendarView";
import type { PersistedCalendarItem } from "@/components/publishing/calendarItem";

const localDate = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12);

describe("publishing calendar date helpers", () => {
  it.each([
    ["month", 2026, 6, 30, "2026-05-31", "2026-07-04", 35],
    ["week", 2026, 6, 30, "2026-06-28", "2026-07-04", 7],
    ["month", 2026, 12, 31, "2026-11-29", "2027-01-02", 35],
    ["week", 2026, 12, 31, "2026-12-27", "2027-01-02", 7],
    ["month", 2024, 2, 29, "2024-01-28", "2024-03-02", 35],
    ["week", 2024, 2, 29, "2024-02-25", "2024-03-02", 7],
  ] as const)("%s range for %i-%i-%i", (view, year, month, day, first, last, length) => {
    const dates = datesForView(view, localDate(year, month, day));
    expect(dates).toHaveLength(length);
    expect(formatYMD(dates[0])).toBe(first);
    expect(formatYMD(dates.at(-1)!)).toBe(last);
    expect(dates.every((date, index) => index === 0 || formatYMD(date) === formatYMD(addDays(dates[index - 1], 1)))).toBe(true);
    expect(dates[0].getDay()).toBe(0);
    expect(dates.at(-1)!.getDay()).toBe(6);
  });
  it("includes leap day and clamps month paging without mutating the anchor", () => {
    const anchor = localDate(2024, 1, 31);
    expect(formatYMD(addMonths(anchor, 1))).toBe("2024-02-29");
    expect(formatYMD(addMonths(localDate(2025, 1, 31), 1))).toBe("2025-02-28");
    expect(formatYMD(addMonths(localDate(2026, 12, 31), 1))).toBe("2027-01-31");
    expect(formatYMD(addMonths(localDate(2027, 1, 31), -1))).toBe("2026-12-31");
    expect(formatYMD(anchor)).toBe("2024-01-31");
    expect(datesForView("month", localDate(2024, 2, 1)).map(formatYMD)).toContain("2024-02-29");
    expect(formatYMD(startOfMonth(localDate(2024, 2, 29)))).toBe("2024-02-01");
    expect(formatYMD(endOfMonth(localDate(2024, 2, 1)))).toBe("2024-02-29");
    expect(formatYMD(startOfWeek(localDate(2024, 2, 29)))).toBe("2024-02-25");
  });
  it("labels weeks spanning month and year ends", () => {
    expect(formatRangeLabel("week", localDate(2026, 6, 30))).toBe("Jun 28 - Jul 4, 2026");
    expect(formatRangeLabel("week", localDate(2026, 12, 31))).toBe("Dec 27 - Jan 2, 2027");
    expect(formatRangeLabel("month", localDate(2024, 2, 29))).toBe("February 2024");
    expect(formatDateLabel("2024-02-29")).toBe("Feb 29, 2024");
    expect(formatDateTime("2024-02-29", "09:00", "America/Los_Angeles")).toBe("Feb 29, 2024 at 09:00 America/Los_Angeles");
    expect(formatDateTime()).toBe("Unscheduled");
    expect(formatTimestamp()).toBe("Unknown time");
    expect(formatTimestamp(localDate(2024, 2, 29).getTime())).toBe("Feb 29, 12:00 PM");
  });
  it("prefers intent dates and normalizes stored timestamps", () => {
    const item = { post: { scheduledDate: "2026-12-31" }, intent: { scheduledDate: "2024-02-29T12:00:00.000Z" } } as PersistedCalendarItem;
    expect(itemScheduledDate(item)).toBe("2024-02-29");
    expect(itemScheduledDate({ ...item, intent: null })).toBe("2026-12-31");
    expect(itemScheduledDate({ post: {} } as PersistedCalendarItem)).toBeUndefined();
  });
  it("puts a post that went out by hand on its real day, even without a planned one", () => {
    const post = { post: { timezone: "America/Los_Angeles" }, postedAt: Date.parse("2026-02-12T06:30:00Z") } as PersistedCalendarItem;
    const planned = { ...post, intent: { scheduledDate: "2026-02-20", scheduledTime: "09:00", timezone: "America/Los_Angeles" } };
    for (const item of [post, planned]) {
      expect(itemScheduledDate(item)).toBe("2026-02-11");
      expect(itemWhen(item)).toEqual({ date: "2026-02-11", time: "22:30", timezone: "America/Los_Angeles" });
      expect(itemDelivery(item)).toBe("posted by hand");
    }
    expect(itemWhen({ ...post, post: { ...post.post, timezone: "PSTX" } }).date).toMatch(/^2026-02-1[12]$/);
    expect(itemWhen({ ...planned, postedAt: null })).toMatchObject({ date: "2026-02-20", time: "09:00" });
    expect(itemDelivery({ ...planned, postedAt: null })).toBe("not-submitted");
  });
});
