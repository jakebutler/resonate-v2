import { describe, expect, it } from "vitest";
import { answerWords, clockWords, excerptWords, needWords, statusFor, viewsWords, whenWords } from "../words";

const counts = { inBuffer: 0, live: 0, notConfirmed: 0, open: 0, problems: 0, missed: 0, sending: 0, short: 0 };
const say = (action: Parameters<typeof answerWords>[0]["action"], over = {}, account?: { sendable: boolean; perWeek: number }) =>
  answerWords({ action, counts: { ...counts, ...over } }, () => "A title", account);

describe("words for the queue", () => {
  it("does not repeat the title under itself", () => {
    expect(excerptWords("Why we log every tide", "Why we log every tide. It started in March.")).toBe("It started in March.");
    expect(excerptWords("Why we log every…", "Why we log every tide. It started in March.")).toBe("tide. It started in March.");
    expect(excerptWords("Internal name", "The text itself")).toBe("The text itself");
    expect(excerptWords("All of it.", "All of it.")).toBeNull();
    expect(excerptWords("", "The text itself")).toBe("The text itself");
  });
  it("counts views, and says nothing when they are unknown", () => {
    expect([viewsWords(null), viewsWords(0), viewsWords(1), viewsWords(1204)]).toEqual([null, "0 views", "1 view", "1,204 views"]);
  });
  it("never offers to confirm a post for an account Resonate cannot send to", () => {
    expect(statusFor("not-confirmed", true).word).toBe("Not confirmed");
    expect(statusFor("not-confirmed", false).word).toBe("You post this");
    expect(statusFor("live", false).word).toBe("Live");
    for (const need of ["approve", "time"] as const) expect(needWords(need, false)).toMatch(/publish it on LinkedIn/);
    const hand = say({ code: "confirm", ids: ["a"] }, { notConfirmed: 1 }, { sendable: false, perWeek: 0 });
    expect(hand).toMatchObject({ sentence: "1 post for you to publish in the next two weeks", button: "Open the first one" });
  });
  it("never shows a time for a post that only has a day", () => {
    const at = Date.parse("2026-02-19T20:00:00Z");
    expect([clockWords({ at }, "America/Los_Angeles"), whenWords({ at }, "America/Los_Angeles")]).toEqual(["12:00 PM", "Thursday, Feb 19 at 12:00 PM"]);
    expect([clockWords({ at, noTime: true }, "America/Los_Angeles"), whenWords({ at, noTime: true }, "America/Los_Angeles")])
      .toEqual(["No time yet", "Thursday, Feb 19, no time yet"]);
    expect(needWords("time")).toMatch(/no time/);
  });
  it("does not call a week covered without saying what it misses", () => {
    const through = { code: "none" as const, through: "2026-02-19" };
    expect(say(through, { short: 2 })).toMatchObject({
      sentence: "Your feed is covered through Thursday, Feb 19", detail: "2 posts short of your rhythm, with no good days left for them.",
    });
    expect(say(through, { short: 1, sending: 1 }).detail)
      .toBe("1 post is still being sent to Buffer. 1 post short of your rhythm, with no good days left for it.");
    expect(say(through).detail).toBeNull();
    expect(say({ code: "none", through: null }, { short: 1 }).detail).toMatch(/1 post short/);
  });
  it("offers a rhythm only where none is set", () => {
    expect(say({ code: "none", through: null }, {}, { sendable: false, perWeek: 0 }).button).toBe("Set a rhythm");
    expect(say({ code: "none", through: null }).button).toBeNull();
  });
});
