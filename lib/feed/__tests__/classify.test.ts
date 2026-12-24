import { describe, expect, it } from "vitest";
import { feedAnswer, type AnswerItem } from "../answer";
import { answerWords } from "../words";
import { classifyPost, feedState, type FeedFacts } from "../classify";
import { feedWeeks } from "../schedule";

const now = Date.parse("2026-02-02T16:00:00Z");
const HOUR = 3_600_000;
const later = now + 48 * HOUR;
const facts = (over: Partial<FeedFacts> = {}): FeedFacts => ({
  now, hidden: false, approved: true, postStatus: "scheduled", dispatch: "unsent",
  provider: null, dueAt: later, dayAt: null, publishedAt: null, asked: false, held: false, sendingSince: null, confirmed: null, ...over,
});
const at = (ms: number) => new Date(ms).toISOString();
const is = (over: Partial<FeedFacts>) => { const p = classifyPost(facts(over)); return [p.status, p.need]; };

describe("one status and one next step per post", () => {
  it("separates approved, unapproved, undated and missed", () => {
    expect(is({})).toEqual(["not-confirmed", "send"]);
    expect(is({ approved: false })).toEqual(["not-confirmed", "approve"]);
    expect(is({ dueAt: null })).toEqual(["draft", "date"]);
    expect(is({ dueAt: now })).toEqual(["missed", "new-date"]);
    expect(is({ dueAt: now - HOUR, approved: false })).toEqual(["missed", "new-date"]);
  });
  it("keeps the day of a post without a time, and calls it missed once that day is over", () => {
    const day = (dayAt: number) => classifyPost(facts({ dueAt: null, dayAt }));
    expect(day(later)).toMatchObject({ status: "not-confirmed", need: "time", at: later, noTime: true });
    // `dayAt` is noon, so the day has twelve more hours.
    expect(day(now - 11 * HOUR)).toMatchObject({ status: "not-confirmed", need: "time" });
    expect(day(now - 12 * HOUR)).toMatchObject({ status: "missed", need: "new-date", noTime: true });
    // With a time, the day adds nothing.
    expect(classifyPost(facts({ dayAt: now - 12 * HOUR })).noTime).toBeFalsy();
  });
  it("says In Buffer only while Buffer will still send it", () => {
    const queued = (dueAt: number, status = "queued") => is({ dispatch: "sent", provider: { status, dueAt: at(dueAt) } });
    expect(queued(later)).toEqual(["in-buffer", null]);
    expect(queued(now - HOUR / 2)).toEqual(["in-buffer", null]);
    expect(queued(now - 2 * HOUR)).toEqual(["needs-check", "check"]);
    for (const status of ["provider-draft", "cancel-requested", "cancel-intent-recorded", "failed"])
      expect(queued(later, status)).toEqual(["needs-check", "check"]);
  });
  it("does not count a send as covered until Buffer has answered, and asks for a look when nobody is waiting any more", () => {
    const running = (minutes: number | null, provider: FeedFacts["provider"] = null) =>
      is({ dispatch: "in-flight", provider, sendingSince: minutes === null ? null : now - minutes * 60_000 });
    expect(running(1)).toEqual(["sending", null]);
    // A second try of a failed send.
    expect(running(1, { status: "failed" })).toEqual(["sending", null]);
    expect(running(11)).toEqual(["needs-check", "check"]);
    expect(running(null)).toEqual(["needs-check", "check"]);
    expect(is({ dispatch: "sent" })).toEqual(["needs-check", "check"]);
    expect(feedState({ status: "sending", at: later, need: null })).toBe("needs-you");
  });
  it("never offers a retry or a new date while an earlier send is not settled", () => {
    expect(is({ dispatch: "failed", held: true })).toEqual(["needs-check", "check"]);
    expect(is({ held: true })).toEqual(["needs-check", "check"]);
    expect(is({ dispatch: "failed", asked: true })).toEqual(["failed", "answer"]);
  });
  it("trusts Buffer’s date over the saved one", () => {
    expect(classifyPost(facts({ dispatch: "sent", provider: { status: "queued", dueAt: at(later + HOUR) } })).at).toBe(later + HOUR);
  });
  it("never shows an unclear, failed or cancelled send as planned", () => {
    expect(is({ dispatch: "unknown" })).toEqual(["needs-check", "check"]);
    expect(is({ dispatch: "failed" })).toEqual(["failed", "retry"]);
    expect(is({ dispatch: "withdrawn" })).toEqual(["cancelled", null]);
    expect(is({ dispatch: "sent", provider: { status: "removed" } })).toEqual(["cancelled", null]);
    expect(is({ dispatch: "inconsistent", postStatus: "queued" })).toEqual(["needs-check", "check"]);
  });
  it("shows a published post at the time it went out", () => {
    const place = classifyPost(facts({ dispatch: "sent", postStatus: "published", provider: { status: "published", publishedAt: at(now - HOUR), dueAt: at(now - 2 * HOUR) } }));
    expect(place).toEqual({ status: "live", at: now - HOUR, need: null });
    expect(is({ dispatch: "inconsistent", postStatus: "published" })).toEqual(["live", null]);
  });
  it("believes a post published by hand over every older record, and hides what is archived", () => {
    expect(is({ publishedAt: now - HOUR, dueAt: now - 24 * HOUR })).toEqual(["live", null]);
    expect(is({ hidden: true, dispatch: "failed" })).toEqual(["hidden", null]);
  });
  it("asks about a possible duplicate before anything else, but not after it was sent", () => {
    expect(is({ asked: true })).toEqual(["not-confirmed", "answer"]);
    expect(is({ asked: true, dueAt: now - HOUR })).toEqual(["missed", "answer"]);
    expect(is({ asked: true, dispatch: "sent", provider: { status: "queued", dueAt: at(later) } })).toEqual(["in-buffer", null]);
  });
  it("tells a confirmed post that waits for a place from one that cannot go", () => {
    expect(is({ confirmed: "waiting" })).toEqual(["confirmed", null]);
    expect(is({ confirmed: "stuck" })).toEqual(["confirmed", "held"]);
    expect(is({ confirmed: "waiting", asked: true })).toEqual(["confirmed", "answer"]);
    // One that Buffer refused before, and that was confirmed again.
    expect(is({ confirmed: "waiting", dispatch: "failed" })).toEqual(["confirmed", null]);
    expect(is({ confirmed: "waiting", dispatch: "failed", held: true })[0]).toBe("needs-check");
    // Anything that says more goes first.
    expect(is({ confirmed: "waiting", dueAt: now - HOUR })).toEqual(["missed", "new-date"]);
    // Failed once, confirmed again, and then its time passed without another try.
    expect(is({ confirmed: "missed", dispatch: "failed", dueAt: now - HOUR })).toEqual(["missed", "new-date"]);
    expect(is({ confirmed: "missed", dispatch: "failed", dueAt: now - HOUR, asked: true })).toEqual(["missed", "answer"]);
    expect(is({ confirmed: "missed", dispatch: "failed", dueAt: now - HOUR, held: true })[0]).toBe("needs-check");
    expect(is({ confirmed: "waiting", dispatch: "failed", dueAt: now - HOUR })).toEqual(["failed", "retry"]);
    expect(is({ confirmed: "waiting", dueAt: null })[0]).toBe("draft");
    expect(is({ confirmed: "waiting", hidden: true })[0]).toBe("hidden");
    expect(is({ confirmed: "waiting", dispatch: "unknown" })[0]).toBe("needs-check");
    expect(is({ confirmed: "waiting", dispatch: "sent", provider: { status: "queued", dueAt: at(later) } })).toEqual(["in-buffer", null]);
    expect(feedState({ status: "confirmed", at: later, need: null })).toBe("covered");
    for (const need of ["held", "answer"] as const) expect(feedState({ status: "confirmed", at: later, need })).toBe("needs-you");
  });
  it("counts only what goes out by itself as covered", () => {
    const states = (["live", "in-buffer", "not-confirmed", "needs-check", "failed", "missed", "draft", "cancelled", "hidden"] as const)
      .map((status) => feedState({ status, at: now, need: null }));
    expect(states).toEqual(["covered", "covered", "needs-you", "needs-you", "needs-you", "past", null, null, null]);
  });
});

describe("the sentence at the top", () => {
  const cadence = { perWeek: 3, weekdays: [2, 3, 4], time: "09:00", timezone: "UTC" };
  const item = (id: string, over: Partial<AnswerItem>): AnswerItem => ({ id, title: id, status: "in-buffer", need: null, at: later, ...over });
  const answer = (items: AnswerItem[], covered: string[] = [], clock = now) =>
    feedAnswer({ now: clock, items, weeks: feedWeeks({ cadence, now: clock, weeks: 4, items: [
      ...covered.map((day) => ({ id: day, at: Date.parse(`${day}T09:00:00Z`), state: "covered" as const })),
      ...items.flatMap((i) => { const state = feedState({ ...i, need: null }); return state ? [{ id: i.id, at: i.at!, state }] : []; }),
    ] }) });
  const full = ["02-03", "02-04", "02-05", "02-10", "02-11", "02-12", "02-17"].map((d) => `2026-${d}`);

  it("puts a failed send before everything", () => {
    expect(answer([item("bad", { status: "failed", need: "retry" }), item("m", { status: "missed", need: "answer" })]).action)
      .toEqual({ code: "retry", id: "bad" });
  });
  it("then a possible duplicate, then posts waiting for a yes, soonest first", () => {
    const waiting = [item("b", { status: "not-confirmed", need: "send", at: later + HOUR }), item("a", { status: "not-confirmed", need: "send" })];
    expect(answer([...waiting, item("dup", { status: "missed", need: "answer" })]).action).toEqual({ code: "answer", id: "dup" });
    expect(answer(waiting).action).toEqual({ code: "confirm", ids: ["a", "b"] });
  });
  it("then a confirmed post that cannot go, before what still needs a yes", () => {
    const held = [item("far", { status: "confirmed", need: "held", at: later + 480 * HOUR }), item("near", { status: "confirmed", need: "held" })];
    const rest = [item("b", { status: "not-confirmed", need: "send" }), item("w", { status: "confirmed" }), item("w2", { status: "confirmed", at: later + 480 * HOUR })];
    const result = answer([...held, ...rest]);
    expect(result.action).toEqual({ code: "held", id: "near" });
    expect(result.counts).toMatchObject({ held: 2, confirmed: 1, notConfirmed: 1, waiting: 3 });
    expect(answerWords(result, (id) => id)).toMatchObject({ sentence: "2 posts cannot go out as they are", button: "See why" });
    // What waits by itself asks for nothing, and its day is covered.
    const day = item("2026-02-10", { status: "confirmed", at: Date.parse("2026-02-10T09:00:00Z") });
    expect(answer([day], full.filter((d) => d !== "2026-02-10"))).toMatchObject({ action: { code: "none", through: "2026-02-17" }, counts: { waiting: 0, open: 0 } });
    expect(answer([item("dup", { status: "missed", need: "answer" }), ...held]).action).toEqual({ code: "answer", id: "dup" });
  });
  it("offers missed posts for open days, otherwise the first open day", () => {
    expect(answer([item("m", { status: "missed", need: "new-date", at: now - HOUR })]).action).toEqual({ code: "review-missed", count: 1 });
    expect(answer([]).action).toEqual({ code: "fill", day: "2026-02-03" });
  });
  it("says how far the feed is covered, stopping at the first gap", () => {
    const result = answer([], full);
    expect(result.action).toEqual({ code: "none", through: "2026-02-17" });
    expect(result.counts.open).toBe(0);
  });
  it("never calls the feed covered past a post Buffer has not accepted yet", () => {
    const words = (items: AnswerItem[], days: string[]) => answerWords(answer(items, days), () => undefined);
    const on = (day: string) => item("s", { status: "sending", at: Date.parse(`${day}T09:00:00Z`) });
    const rest = (day: string) => full.filter((d) => d !== day);
    expect(answer([on("2026-02-10")], rest("2026-02-10")).action).toEqual({ code: "none", through: "2026-02-05" });
    expect(words([on("2026-02-10")], rest("2026-02-10"))).toMatchObject({
      sentence: "Your feed is covered through Thursday, Feb 5", detail: "1 post is still being sent to Buffer.",
    });
    expect(words([on("2026-02-03")], rest("2026-02-03")).sentence).toBe("Your next post is on its way to Buffer");
    // Its time can pass while Buffer is still answering.
    expect(words([item("s", { status: "sending", at: now - 60_000 })], full.filter((d) => d !== "2026-02-02")).sentence)
      .not.toMatch(/Nothing is planned/);
    expect(answer([item("s", { status: "sending", at: now - 60_000 })], full).counts.sending).toBe(1);
    // One open day beside it: "everything else" is not covered either.
    expect(words([on("2026-02-03")], rest("2026-02-03").filter((d) => d !== "2026-02-10"))).toMatchObject({
      sentence: "Tuesday, Feb 10 is open", detail: "1 post is still being sent to Buffer.",
    });
    // A later post that still needs a yes ends the promise as well.
    const later = item("n", { status: "not-confirmed", need: "send", at: Date.parse("2026-02-17T09:00:00Z") });
    expect(answer([later], [...rest("2026-02-17"), "2026-02-18"]).action).toEqual({ code: "none", through: "2026-02-12" });
  });
  it("says how many posts the promised weeks stay behind when no good day is left", () => {
    // Friday: one post went out this week and the usual days are over.
    const friday = Date.parse("2026-02-06T12:00:00Z");
    const later = ["02-10", "02-11", "02-12", "02-17", "02-18", "02-19"].map((d) => `2026-${d}`);
    const result = answer([], ["2026-02-05", ...later], friday);
    expect(result).toMatchObject({ action: { code: "none", through: "2026-02-19" }, counts: { open: 0, short: 2 } });
    expect(answer([], full).counts.short).toBe(0);
    // Christmas makes the third week fall short, but nothing is promised about that week yet.
    const before = ["12-08", "12-09", "12-10", "12-15", "12-16", "12-17"].map((d) => `2026-${d}`);
    expect(answer([], before, Date.parse("2026-12-07T07:00:00Z")))
      .toMatchObject({ action: { code: "none", through: "2026-12-17" }, counts: { short: 0 } });
  });
  it("does not nag about missed posts when every day is covered", () => {
    expect(answer([item("m", { status: "missed", need: "new-date", at: now - HOUR })], full).action.code).toBe("none");
  });
  it("counts the same fourteen days it shows, whatever the time of day", () => {
    const last = (day: string) => item(day, { status: "not-confirmed", need: "send", at: Date.parse(`${day}T23:30:00Z`) });
    // Today is February 2, so the fourteenth day is February 15.
    const result = answer([last("2026-02-15"), last("2026-02-16")], [], Date.parse("2026-02-02T00:30:00Z"));
    expect(result.counts.notConfirmed).toBe(1);
    expect(result.action).toEqual({ code: "confirm", ids: ["2026-02-15"] });
    const held = (day: string) => item(day, { status: "in-buffer", need: null, at: Date.parse(`${day}T23:30:00Z`) });
    expect(answer([held("2026-02-15"), held("2026-02-16")], []).counts.inBuffer).toBe(1);
  });
  it("counts an unconfirmed post as not confirmed, never as in Buffer", () => {
    expect(answer([item("x", { status: "not-confirmed", need: "send" })]).counts).toMatchObject({ inBuffer: 0, notConfirmed: 1 });
  });
});
