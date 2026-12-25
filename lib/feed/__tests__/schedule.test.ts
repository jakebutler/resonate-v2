import { describe, expect, it } from "vitest";
import { cadenceProblem, feedWeeks, holidayOn, type FeedCadence, type FeedItem } from "../schedule";

const LA = "America/Los_Angeles";
const cadence: FeedCadence = { perWeek: 3, weekdays: [2, 3, 4], time: "09:00", timezone: LA };
const at = (value: string) => Date.parse(value);
let n = 0;
const item = (value: string, state: FeedItem["state"] = "covered"): FeedItem => ({ id: `p${n++}`, at: at(value), state });
const weeks = (now: string, items: FeedItem[] = [], count = 1, over: Partial<FeedCadence> = {}) =>
  feedWeeks({ cadence: { ...cadence, ...over }, now: at(now), weeks: count, items });
const open = (list: ReturnType<typeof weeks>) => list.flatMap((w) => w.days.filter((d) => d.state === "open").map((d) => d.day));

describe("open days", () => {
  it("asks for the usual days in an empty week, at the usual local time", () => {
    const [week] = weeks("2026-02-02T08:00:00-08:00");
    expect(open([week])).toEqual(["2026-02-03", "2026-02-04", "2026-02-05"]);
    expect(week.days[1].at).toBe(at("2026-02-03T09:00:00-08:00"));
    expect(week).toMatchObject({ start: "2026-02-02", covered: 0, short: 0 });
  });
  it("does not call a week of unconfirmed drafts covered, and does not ask for more on top", () => {
    const [week] = weeks("2026-02-02T08:00:00-08:00", [
      item("2026-02-03T17:00:00Z", "needs-you"), item("2026-02-04T17:00:00Z", "needs-you"), item("2026-02-05T17:00:00Z", "needs-you"),
    ]);
    expect(week).toMatchObject({ covered: 0, needsYou: 3, open: 0, short: 0 });
  });
  it("counts days, not posts", () => {
    const [week] = weeks("2026-02-02T08:00:00-08:00", [
      item("2026-02-03T17:00:00Z"), item("2026-02-03T20:00:00Z"), item("2026-02-03T21:00:00Z", "needs-you"),
    ]);
    expect(week).toMatchObject({ covered: 1, needsYou: 0, open: 2 });
    expect(week.days[1].itemIds).toHaveLength(3);
  });
  it("leaves a daily series over New Year alone and never counts below zero", () => {
    const series = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"].map((d) => item(`${d}T17:00:00Z`));
    const [, week] = weeks("2026-12-24T20:00:00-08:00", series, 2);
    expect(week).toMatchObject({ start: "2026-12-28", covered: 5, open: 0, short: 0 });
    expect(week.days[4]).toMatchObject({ day: "2027-01-01", state: "covered", holiday: "New Year’s Day" });
  });
  it("skips holidays for suggestions only", () => {
    const [week] = weeks("2026-12-21T08:00:00-08:00", [], 1, { weekdays: [3, 4, 5] });
    expect(open([week])).toEqual(["2026-12-23"]);
    expect(week.days[3]).toMatchObject({ holiday: "Christmas Eve", state: "empty" });
  });
  it("says a late week falls short instead of squeezing posts into Friday", () => {
    const [week] = weeks("2026-02-05T12:00:00-08:00");
    expect(open([week])).toEqual(["2026-02-06"]);
    expect(week.short).toBe(2);
  });
  it("keeps a day free next to a post when it leaves the usual days", () => {
    const [week] = weeks("2026-02-05T07:30:00-08:00", [item("2026-02-04T17:00:00Z")]);
    expect(open([week])).toEqual(["2026-02-06"]);
    const [next] = weeks("2026-02-05T07:30:00-08:00", [item("2026-02-05T17:00:00Z")]);
    expect(open([next])).toEqual([]);
    expect(next.short).toBe(2);
  });
  it("does not count a post the rhythm is not about, but leaves its day alone", () => {
    const aside = (value: string, state?: FeedItem["state"]) => ({ ...item(value, state), aside: true });
    const one = { perWeek: 1, weekdays: [3, 4] };
    const [week] = weeks("2026-02-02T08:00:00-08:00", [aside("2026-02-03T17:00:00Z"), aside("2026-02-04T17:00:00Z", "needs-you")], 1, one);
    expect(week).toMatchObject({ covered: 0, needsYou: 0, open: 1, short: 0 });
    expect(week.days.map(({ state }) => state)).toEqual(["empty", "covered", "needs-you", "open", "empty", "empty", "empty"]);
    // A post it is about counts, also on a day it shares with another one.
    const [both] = weeks("2026-02-02T08:00:00-08:00", [aside("2026-02-04T17:00:00Z"), item("2026-02-04T20:00:00Z", "needs-you")], 1, one);
    expect(both).toMatchObject({ covered: 0, needsYou: 1, open: 0 });
    expect(both.days[2].state).toBe("covered");
  });
  it("never moves a missed usual day to one that should stay free", () => {
    // Christmas Eve is a Wednesday here.
    const now = "2025-12-22T08:00:00-08:00";
    const one = { perWeek: 1, weekdays: [3, 4] };
    expect(open(weeks(now, [], 1, one))).toEqual(["2025-12-23"]);
    expect(open(weeks(now, [], 1, { ...one, avoid: [2] }))).toEqual(["2025-12-26"]);
    // What the owner chose themselves is theirs.
    expect(open(weeks(now, [], 1, { perWeek: 1, weekdays: [2], avoid: [2] }))).toEqual(["2025-12-23"]);
  });
  it("needs two hours’ notice", () => {
    expect(open(weeks("2026-02-03T06:59:00-08:00"))[0]).toBe("2026-02-03");
    expect(open(weeks("2026-02-03T07:01:00-08:00"))[0]).toBe("2026-02-04");
  });
  it("puts a post saved in another time zone on the day it falls in the feed", () => {
    const [week] = weeks("2026-02-02T08:00:00-08:00", [item("2026-02-04T09:00:00+09:00")]);
    expect(week.days[1]).toMatchObject({ day: "2026-02-03", state: "covered" });
  });
  it("starts each week on Monday, also on a Sunday night", () => {
    expect(weeks("2026-02-08T23:30:00-08:00")[0].start).toBe("2026-02-02");
    expect(weeks("2026-02-09T00:30:00-08:00")[0].start).toBe("2026-02-09");
  });
  it("keeps the local time across a clock change and avoids a time that does not exist", () => {
    const [week] = weeks("2026-03-09T00:30:00-07:00");
    expect(week.days[1].at).toBe(at("2026-03-10T09:00:00-07:00"));
    const [spring] = weeks("2026-03-02T00:30:00-08:00", [], 1, { weekdays: [7], perWeek: 1, time: "02:30" });
    expect(open([spring])).not.toContain("2026-03-08");
  });
  it("a missed day neither counts as covered nor blocks the week", () => {
    const [week] = weeks("2026-02-04T07:00:00-08:00", [item("2026-02-03T17:00:00Z", "past")]);
    expect(week).toMatchObject({ covered: 0, needsYou: 0 });
    expect(open([week])).toEqual(["2026-02-04", "2026-02-05"]);
  });
  it("asks for nothing when the target is zero", () => {
    expect(weeks("2026-02-02T08:00:00-08:00", [], 2, { perWeek: 0 }).map((w) => [w.open, w.short])).toEqual([[0, 0], [0, 0]]);
  });
});

it("knows the days few people read", () => {
  expect(holidayOn("2026-11-26")).toBe("Thanksgiving");
  expect(holidayOn("2026-11-27")).toBe("Day after Thanksgiving");
  expect(holidayOn("2026-05-25")).toBe("Memorial Day");
  expect(holidayOn("2027-01-18")).toBe("Martin Luther King Jr. Day");
  expect(holidayOn("2026-09-07")).toBe("Labor Day");
  expect(holidayOn("2026-05-26")).toBeNull();
});

it("explains a target that cannot work", () => {
  expect(cadenceProblem(cadence)).toBeNull();
  expect(cadenceProblem({ ...cadence, perWeek: 4 })).toMatch(/at least as many/);
  expect(cadenceProblem({ ...cadence, weekdays: [2, 2, 3] })).toMatch(/once/);
  expect(cadenceProblem({ ...cadence, time: "9am" })).toMatch(/HH:MM/);
  expect(cadenceProblem({ ...cadence, timezone: "Mars" })).toMatch(/time zone/);
  expect(cadenceProblem({ ...cadence, perWeek: 8 })).toMatch(/0 to 7/);
});
