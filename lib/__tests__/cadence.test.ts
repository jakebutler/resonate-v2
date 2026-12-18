import { afterEach, expect, it, vi } from "vitest";
import { cadenceDates, type Cadence } from "../cadence";

const rhythm: Cadence = {
  everyWeeks: 1, weekdays: [2], time: "09:00", startDate: "2035-04-03", timezone: "America/Los_Angeles",
};
const now = Date.parse("2035-04-03T15:59Z");

afterEach(() => vi.useRealTimers());

it.each([
  ["weekly", {}, ["2035-04-03", "2035-04-10", "2035-04-17"]],
  ["two days in calendar order", { weekdays: [4, 2] }, ["2035-04-03", "2035-04-05", "2035-04-10"]],
  ["fortnightly with Monday weeks", { everyWeeks: 2, weekdays: [1, 2] }, ["2035-04-03", "2035-04-16", "2035-04-17"]],
  ["every fourth week", { everyWeeks: 4 }, ["2035-04-03", "2035-05-01"]],
  ["daily including Sunday", { weekdays: [1,2,3,4,5,6,7], startDate: "2035-04-07" }, ["2035-04-07", "2035-04-08", "2035-04-09"]],
  ["off day", { startDate: "2035-04-04" }, ["2035-04-10", "2035-04-17"]],
  ["fortnightly after an off-day start", { everyWeeks: 2, startDate: "2035-04-04" }, ["2035-04-10", "2035-04-24"]],
  ["fortnightly after today's selected time", { everyWeeks: 2, time: "08:58" }, ["2035-04-10", "2035-04-24"]],
  ["calendar weeks anchored by the first future selected day", { everyWeeks: 2, weekdays: [1, 7], startDate: "2035-04-04" }, ["2035-04-08", "2035-04-16", "2035-04-22"]],
  ["past time today", { time: "08:58" }, ["2035-04-10"]],
  ["exactly now", { time: "08:59" }, ["2035-04-10"]],
  ["year boundary", { startDate: "2035-12-24" }, ["2035-12-25", "2036-01-01"]],
  ["clock change keeps local time", { startDate: "2035-11-03", weekdays: [6,7,1] }, ["2035-11-03", "2035-11-04", "2035-11-05"]],
] satisfies [string, Partial<Cadence>, string[]][])("calculates %s", (_, patch, expected) => {
  expect(cadenceDates({ ...rhythm, ...patch }, expected.length, { now, taken: new Set() })).toEqual(expected);
});

it("skips taken days without modifying them or reading the system clock", () => {
  const taken = new Set(["2035-04-03", "2035-04-17"]);
  vi.useFakeTimers();
  for (const year of [2024, 2040]) {
    vi.setSystemTime(new Date(year, 0, 1));
    expect(cadenceDates(rhythm, 2, { now, taken })).toEqual(["2035-04-10", "2035-04-24"]);
  }
  expect([...taken]).toEqual(["2035-04-03", "2035-04-17"]);
});

it("compares the start date with today in the selected timezone", () => {
  const input = { now: Date.parse("2035-04-04T01:00Z"), taken: new Set<string>() };
  expect(cadenceDates({ ...rhythm, time: "19:00" }, 1, input)).toEqual(["2035-04-03"]);
  expect(() => cadenceDates({ ...rhythm, timezone: "Asia/Tokyo" }, 1, input)).toThrow(/start date/i);
});

it.each([["2035-03-11", "02:30"], ["2035-11-04", "01:30"]])("names the invalid clock change date %s", (startDate, time) => {
  const input = { now: Date.parse("2035-01-01"), taken: new Set<string>() };
  expect(() => cadenceDates({ ...rhythm, startDate, time, weekdays: [7] }, 1, input)).toThrow(startDate);
});

it("allows a historical start only when no dates are needed", () => {
  expect(cadenceDates(rhythm, 0, { now: Date.parse("2036-01-01"), taken: new Set() })).toEqual([]);
  expect(() => cadenceDates(rhythm, 1, { now: Date.parse("2036-01-01"), taken: new Set() })).toThrow(/start date/i);
});
it("keeps the first future selected week as the anchor even when that day is taken", () => {
  expect(cadenceDates({ ...rhythm, everyWeeks: 2, startDate: "2035-04-04" }, 2,
    { now, taken: new Set(["2035-04-10"]) })).toEqual(["2035-04-24", "2035-05-08"]);
});
