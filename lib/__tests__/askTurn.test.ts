import { describe, expect, it } from "vitest";
import { askTurn } from "../bufferContracts";

const HOUR = 3_600_000;
const NOW = Date.parse("2035-02-05T16:15:00Z");
const at = (hours: number) => new Date(NOW + hours * HOUR).toISOString();
const state = (over: Partial<Parameters<typeof askTurn>[0]> = {}) => ({ status: "queued", dueAt: at(72), lastCheckedAt: NOW - HOUR, ...over });
const sent = (hoursAgo: number, due: number | null = null) => ({ at: NOW - hoursAgo * HOUR, dueAt: due === null ? null : NOW + due * HOUR });

describe("when Buffer is asked about a post", () => {
  it("leaves one that waits for its time alone, except once a day", () => {
    expect(askTurn(state(), sent(2), NOW)).toBeNull();
    expect(askTurn(state({ lastCheckedAt: NOW - 23 * HOUR }), sent(100), NOW)).toBe("later");
    expect(askTurn(state({ lastCheckedAt: undefined }), null, NOW)).toBe("later");
  });
  it("asks every hour from its time until six hours later", () => {
    expect(askTurn(state({ dueAt: at(0) }), null, NOW)).toBe("first");
    expect(askTurn(state({ dueAt: at(-6) }), null, NOW)).toBe("first");
    expect(askTurn(state({ dueAt: at(-8) }), null, NOW)).toBeNull();
    // Nobody could ask in those hours, so it still has to be asked once.
    expect(askTurn(state({ dueAt: at(-8), lastCheckedAt: NOW - 9 * HOUR }), null, NOW)).toBe("first");
    // Buffer did not say when. The send did.
    expect(askTurn(state({ dueAt: undefined }), sent(100, -1), NOW)).toBe("first");
    expect(askTurn(state({ dueAt: undefined }), sent(100, 1), NOW)).toBeNull();
    expect(askTurn(state({ dueAt: at(1) }), sent(100, -1), NOW)).toBeNull();
  });
  it("goes by the send when Buffer's own time cannot be read", () => {
    expect(askTurn(state({ dueAt: "soon" }), sent(100, -1), NOW)).toBe("first");
    expect(askTurn(state({ dueAt: "soon" }), sent(100, 1), NOW)).toBeNull();
    expect(askTurn(state({ dueAt: "soon", lastCheckedAt: NOW - 23 * HOUR }), null, NOW)).toBe("later");
  });
  it("does not take a read that failed for an answer", () => {
    const failed = { lastReadError: "No answer" };
    // The last of the six hours went wrong, so the result is still not known.
    expect(askTurn(state({ dueAt: at(-7), ...failed }), null, NOW)).toBe("first");
    expect(askTurn(state({ dueAt: at(-7) }), null, NOW)).toBeNull();
    expect(askTurn(state({ status: "needs-review", ...failed }), sent(8), NOW)).toBe("first");
    // Not for ever, and not before its time.
    expect(askTurn(state({ dueAt: at(-14), ...failed }), null, NOW)).toBeNull();
    expect(askTurn(state({ dueAt: at(-40), lastCheckedAt: NOW - 23 * HOUR, ...failed }), null, NOW)).toBe("later");
    expect(askTurn(state({ ...failed }), sent(100), NOW)).toBeNull();
  });
  it("asks about one that is taken back every hour for a day, and then once a day", () => {
    const taken = (hoursAgo?: number, over = {}) => state({ status: "cancel-requested", ...(hoursAgo === undefined ? {} : { cancelRequestedAt: NOW - hoursAgo * HOUR }), ...over });
    expect(askTurn(taken(1), sent(200), NOW)).toBe("first");
    expect(askTurn(taken(23), sent(200), NOW)).toBe("first");
    expect(askTurn(taken(24), sent(200), NOW)).toBeNull();
    expect(askTurn(taken(30, { lastCheckedAt: NOW - 23 * HOUR }), sent(200), NOW)).toBe("later");
    // From before this was written down. That look writes it down.
    expect(askTurn(taken(), sent(200), NOW)).toBe("first");
    // Whether it went out all the same shows at its time.
    expect(askTurn(taken(90, { dueAt: at(-1), lastCheckedAt: NOW - 2 * HOUR }), sent(200), NOW)).toBe("first");
    // This one is settled from what is saved, without asking Buffer.
    expect(askTurn(state({ status: "cancel-intent-recorded" }), sent(200), NOW)).toBe("first");
  });
  it("asks for six hours about one that is not simply waiting after it was sent", () => {
    for (const status of ["submitted", "needs-review", "provider-draft"]) {
      expect(askTurn(state({ status }), sent(2), NOW)).toBe("first");
      expect(askTurn(state({ status }), sent(8), NOW)).toBeNull();
      expect(askTurn(state({ status }), null, NOW)).toBeNull();
    }
  });
  it("needs a small part of a month's 3,000 requests for ten places that are always taken", () => {
    let asked = 0;
    // Three posts a week. Each one goes out in the hour of its time, and another takes its place.
    let posts = Array.from({ length: 10 }, (_, i) => state({ dueAt: at((i + 1) * 56), lastCheckedAt: NOW }));
    for (let now = NOW; now < NOW + 30 * 24 * HOUR; now += HOUR) {
      for (const post of posts) if (askTurn(post, null, now)) { asked++; post.lastCheckedAt = now; }
      const last = Math.max(...posts.map((post) => Date.parse(post.dueAt!)));
      posts = posts.map((post) => (Date.parse(post.dueAt!) <= now ? state({ dueAt: new Date(last + 56 * HOUR).toISOString(), lastCheckedAt: now }) : post));
    }
    // The same as before #406, which only adds requests for posts that did not simply go out.
    expect(asked).toBe(314);
  });
});
