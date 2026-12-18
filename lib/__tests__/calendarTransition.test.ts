import { expect, it } from "vitest";
import { decideCalendarTransition } from "../calendarTransition";

const draft = { status: "draft", approvalState: "unapproved" };
const date = {
  scheduledDate: "2030-01-02",
  scheduledTime: "12:00",
  timezone: "UTC",
};
const scheduled = { ...draft, ...date, status: "scheduled" };
const empty = { approvalState: "unapproved", contentFingerprint: "current" };
const dated = { ...empty, ...date };
const conflict = { ...dated, scheduledTime: "11:00" };
const approved = { ...draft, approvalState: "approved" };

it.each([
  [
    "1 unplaced",
    draft,
    { ...empty, placement: "unplaced" },
    "unsent",
    "refuse",
    "unplaced",
  ],
  ["2 unknown", draft, null, "unknown", "refuse", "unknown"],
  ["2 inconsistent", draft, null, "inconsistent", "refuse", "inconsistent"],
  ["3 time", scheduled, conflict, "unsent", "refuse", "dates-disagree"],
  [
    "3 timezone",
    scheduled,
    { ...dated, timezone: "Europe/London" },
    "unsent",
    "refuse",
    "dates-disagree",
  ],
  ["3 missing date", scheduled, empty, "unsent", "refuse", "dates-disagree"],
  ["3 missing record", scheduled, null, "unsent", "refuse", "dates-disagree"],
  ["4 protected", draft, null, "sent", "keep", "protected"],
  [
    "5 approved record",
    draft,
    { ...dated, approvalState: "approved" },
    "unsent",
    "keep",
    "approved",
  ],
  [
    "5 status",
    { ...draft, status: "approved" },
    empty,
    "unsent",
    "keep",
    "status",
  ],
  ["6 absent", draft, null, "unsent", "schedule", "no-record"],
  ["7 undated", draft, empty, "unsent", "schedule", "no-date"],
  ["8 draft", { ...draft, ...date }, dated, "unsent", "refresh", "draft"],
  [
    "8 missing post date",
    { ...draft, status: "scheduled" },
    dated,
    "unsent",
    "refresh",
    "missing-date",
  ],
  [
    "8 stale",
    scheduled,
    { ...dated, contentFingerprint: "old" },
    "unsent",
    "refresh",
    "stale",
  ],
  ["9 current", scheduled, dated, "unsent", "keep", "already-on-calendar"],
  [
    "1 before 2",
    draft,
    { ...empty, placement: "unplaced" },
    "unknown",
    "refuse",
    "unplaced",
  ],
  ["2 before 3", scheduled, conflict, "inconsistent", "refuse", "inconsistent"],
  ["3 before 4", scheduled, conflict, "sent", "refuse", "dates-disagree"],
  ["4 before 5", approved, null, "reserved", "keep", "protected"],
  ["5 before 6", approved, null, "unsent", "keep", "approved"],
  [
    "6 before 7 absent also lacks date",
    { ...draft, status: "scheduled" },
    null,
    "unsent",
    "schedule",
    "no-record",
  ],
  [
    "7 before 8 stale draft",
    draft,
    { ...empty, contentFingerprint: "old" },
    "unsent",
    "schedule",
    "no-date",
  ],
  [
    "8 before 9 draft with current date",
    draft,
    dated,
    "unsent",
    "refresh",
    "draft",
  ],
] as const)("%s", (_, post, intent, state, action, reason) => {
  expect(decideCalendarTransition(post, intent, state, "current")).toEqual({
    action,
    reason,
  });
});
