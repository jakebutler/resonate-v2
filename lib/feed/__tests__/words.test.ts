import { describe, expect, it } from "vitest";
import { afterDateWords, answerWords, changedWords, clockWords, excerptWords, needWords, statusFor, usualTime, viewsWords, waitingWords, weekLine, whenWords } from "../words";

const counts = { inBuffer: 0, live: 0, notConfirmed: 0, open: 0, problems: 0, missed: 0, sending: 0, confirmed: 0, held: 0, short: 0 };
const say = (action: Parameters<typeof answerWords>[0]["action"], over = {}, account?: Parameters<typeof answerWords>[2]) =>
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
    expect(hand).toMatchObject({ sentence: "1 post for you to publish in the next two weeks", button: "Open it" });
    expect([afterDateWords(1, true), afterDateWords(2, true)]).toEqual(["Nothing goes out until you confirm it.", "Nothing goes out until you confirm each one."]);
    expect(afterDateWords(2, false)).not.toMatch(/confirm/);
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
  it("tells of posts that wait for a place, and asks nothing for them", () => {
    const through = { code: "none" as const, through: "2026-02-19" };
    expect(say(through, { confirmed: 1 })).toEqual({
      sentence: "Your feed is covered through Thursday, Feb 19", detail: "1 post waits for a free place in Buffer. You have nothing to do for it.", button: null,
    });
    expect(say(through, { confirmed: 3, sending: 1 }).detail)
      .toBe("1 post is still being sent to Buffer. 3 posts wait for a free place in Buffer. You have nothing to do for them.");
  });
  it("does not call a post confirmed that will not go", () => {
    expect([statusFor("confirmed", true).word, statusFor("confirmed", true, true, "held").word, statusFor("confirmed", true, true, "answer").word])
      .toEqual(["Confirmed", "Cannot go out", "Confirmed"]);
    expect(say({ code: "held", id: "a" }, { held: 1 })).toEqual({ sentence: "1 post cannot go out as it is", detail: "“A title”", button: "See why" });
  });
  it("says what changed after a post was confirmed", () => {
    expect(changedWords(["text"])).toBe("It was confirmed, and then its text changed. It will not go out until you confirm it again.");
    expect(changedWords(["media", "time", "firstComment"])).toBe("It was confirmed, and then its images, date or time, and first comment changed. It will not go out until you confirm it again.");
    // Its article, its series or its approval.
    expect(changedWords(["post"], false)).toBe("It was confirmed, and then something about it changed. It will not go out until an editor confirms it again.");
  });
  it("says what a week misses, whatever the next step is", () => {
    const fill = { code: "fill" as const, day: "2026-02-19" };
    expect(say(fill, { open: 1 }).detail).toBe("Everything else in the next two weeks is covered.");
    expect(say(fill, { open: 1, short: 3 }).detail).toBe("3 posts short of your rhythm, with no good days left for them.");
    for (const [action, over] of [
      [fill, { open: 2 }], [{ code: "review-missed", count: 2 }, { open: 2 }], [{ code: "confirm", ids: ["a"] }, { notConfirmed: 2 }],
      [{ code: "check", id: "a" }, { problems: 1 }], [{ code: "retry", id: "a" }, { problems: 1 }], [{ code: "answer", id: "a" }, {}],
      [{ code: "none", through: null }, { sending: 1 }],
    ] as const) for (const sendable of [true, false])
      expect(say(action as typeof fill, { ...over, short: 1 }, { sendable, perWeek: 3 }).detail).toMatch(/1 post short of your rhythm/);
    expect(weekLine({ days: [], covered: 1, needsYou: 1, open: 0, short: 1 }, 3, { sendable: true, items: [] })).toBe("1 of 3 posts going out · 1 not confirmed · no good day left for 1");
    expect(weekLine({ days: [], covered: 0, needsYou: 0, open: 3, short: 0 }, 3, { sendable: true, items: [] })).toBe("0 of 3 posts going out · 3 open");
    expect(weekLine({ days: [], covered: 1, needsYou: 2, open: 0, short: 0 }, 0, { sendable: false, items: [] })).toBe("1 posted · 2 for you to post");
    expect(weekLine({ days: [], covered: 1, needsYou: 2, open: 0, short: 0 }, 0, { sendable: false, canEdit: false, items: [] })).toBe("1 posted · 2 for an editor to post");
  });
  it("says that a day is not confirmed only when that is what is missing", () => {
    const at = 1;
    const items = [
      { id: "new", at, status: "not-confirmed", need: "send" }, { id: "held", at, status: "confirmed", need: "held" },
      { id: "failed", at, status: "failed", need: "retry" }, { id: "check", at, status: "needs-check", need: "check" },
      { id: "sure", at, status: "confirmed", need: null }, { id: "old", at, status: "missed", need: "new-date" },
    ] as const;
    const day = (...itemIds: string[]) => ({ state: "needs-you" as const, itemIds });
    const page = { sendable: true, items };
    expect(waitingWords([day("new")], page)).toBe("not confirmed");
    expect(waitingWords([day("held")], page)).toBe("cannot go out");
    expect(waitingWords([day("failed")], page)).toBe("failed");
    expect(waitingWords([day("check")], page)).toBe("needs a check");
    // What passed its time before says nothing about the post that still has to go.
    expect(waitingWords([day("old", "new")], page)).toBe("not confirmed");
    expect(waitingWords([day("new", "held")], page)).toBe("needs a look");
    // A covered day does not count here, whatever else is on it.
    expect(waitingWords([{ state: "covered", itemIds: ["failed", "sure"] }, day("new")], page, 1)).toBe("not confirmed");
    expect(waitingWords([day("new"), day("held")], page, 2)).toBe("need a look");
    expect(waitingWords([day("check"), day("check")], page, 2)).toBe("need a check");
    expect(waitingWords([day("new")], { ...page, sendable: false })).toBe("you post this");
    expect(waitingWords([day("new")], { ...page, sendable: false, canEdit: false })).toBe("an editor posts this");
    expect(waitingWords([day("new")], { ...page, sendable: false }, 1)).toBe("for you to post");
    expect(waitingWords([day("check")], { ...page, sendable: false }, 1)).toBe("needs a check");
    expect(weekLine({ days: [day("held"), day("new")], covered: 1, needsYou: 2, open: 0, short: 0 }, 3, page)).toBe("1 of 3 posts going out · 2 need a look");
  });
  it("does not ask a reader to do what only an editor can", () => {
    const reader = { sendable: true, perWeek: 3, canEdit: false };
    expect(say({ code: "confirm", ids: ["a"] }, { notConfirmed: 1 }, reader)).toMatchObject({ sentence: "1 post will not go out until an editor confirms it", button: "Open it" });
    expect(say({ code: "fill", day: "2026-02-19" }, { open: 1 }, reader).button).toBeNull();
    for (const need of ["check", "send", "approve"] as const) expect(needWords(need, true, false)).toMatch(/an editor/i);
    expect(needWords("send", false, false)).not.toMatch(/Copy/);
  });
  it("names the place a time counts for", () => {
    expect(usualTime({ time: "09:00", timezone: "America/Los_Angeles" })).toBe("9:00 AM (Los Angeles time)");
  });
  it("offers a rhythm only where none is set", () => {
    expect(say({ code: "none", through: null }, {}, { sendable: false, perWeek: 0 }).button).toBe("Set a rhythm");
    expect(say({ code: "none", through: null }).button).toBeNull();
  });
});
