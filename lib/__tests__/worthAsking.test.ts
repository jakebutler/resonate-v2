import { describe, expect, it } from "vitest";
import { worthAsking } from "../bufferContracts";

const HOUR = 3_600_000;
const NOW = Date.parse("2035-02-05T16:15:00Z");
const state = (over: Partial<Parameters<typeof worthAsking>[0]> = {}) =>
  ({ status: "queued", dueAt: new Date(NOW + 72 * HOUR).toISOString(), lastCheckedAt: NOW - HOUR, _creationTime: NOW - 100 * HOUR, ...over });

describe("when Buffer is asked about a post", () => {
  it("leaves one that waits for its time alone, except once a day", () => {
    expect(worthAsking(state(), NOW)).toBe(false);
    expect(worthAsking(state({ _creationTime: NOW - HOUR }), NOW)).toBe(false);
    expect(worthAsking(state({ lastCheckedAt: NOW - 23 * HOUR }), NOW)).toBe(true);
    expect(worthAsking(state({ lastCheckedAt: undefined }), NOW)).toBe(true);
  });
  it("asks every hour from its time until six hours later", () => {
    const due = (hoursAgo: number) => new Date(NOW - hoursAgo * HOUR).toISOString();
    expect(worthAsking(state({ dueAt: due(0) }), NOW)).toBe(true);
    expect(worthAsking(state({ dueAt: due(6) }), NOW)).toBe(true);
    expect(worthAsking(state({ dueAt: due(8) }), NOW)).toBe(false);
    // Nobody could ask in those hours, so it still has to be asked once.
    expect(worthAsking(state({ dueAt: due(8), lastCheckedAt: NOW - 9 * HOUR }), NOW)).toBe(true);
  });
  it("asks about one that was just sent without a time, and about one that is taken back", () => {
    expect(worthAsking(state({ status: "submitted", dueAt: undefined, _creationTime: NOW - 2 * HOUR }), NOW)).toBe(true);
    expect(worthAsking(state({ status: "needs-review", dueAt: undefined }), NOW)).toBe(false);
    expect(worthAsking(state({ status: "cancel-requested" }), NOW)).toBe(true);
  });
  it("needs a small part of a month's 3,000 requests for ten places that are always taken", () => {
    let asked = 0;
    // Three posts a week. Each one goes out in the hour of its time, and another takes its place.
    let posts = Array.from({ length: 10 }, (_, i) => state({ dueAt: new Date(NOW + (i + 1) * 56 * HOUR).toISOString(), lastCheckedAt: NOW }));
    for (let now = NOW; now < NOW + 30 * 24 * HOUR; now += HOUR) {
      for (const post of posts) if (worthAsking(post, now)) { asked++; post.lastCheckedAt = now; }
      const last = Math.max(...posts.map((post) => Date.parse(post.dueAt!)));
      posts = posts.map((post) => (Date.parse(post.dueAt!) <= now ? state({ dueAt: new Date(last + 56 * HOUR).toISOString(), lastCheckedAt: now, _creationTime: now }) : post));
    }
    expect(asked).toBeGreaterThan(300);
    expect(asked).toBeLessThan(400);
  });
});
