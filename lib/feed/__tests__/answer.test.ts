import { describe, expect, it } from "vitest";
import { dayAt, dueAt } from "../../schedules";
import { feedAnswer, HELD_MS, nextTurn, WAITING_MS } from "../answer";
import { classifyPost, feedState, LEAST_LEAD_MS } from "../classify";
import { addDays, feedWeeks } from "../schedule";

const HOUR = 3_600_000;
const STEP = 3 * HOUR;
const zones = ["America/Los_Angeles", "UTC", "Europe/London", "Asia/Tokyo", "Pacific/Kiritimati", "America/Havana", "Australia/Lord_Howe"];
/** The same numbers every time, so a failure can be repeated. */
function random(seed: number) {
  return (below: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((seed / 2_147_483_648) * below);
  };
}

describe("when time alone changes how many posts wait", () => {
  it("knows that moment for any calendar, in any time zone", () => {
    let changes = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const pick = random(seed);
      const timezone = zones[pick(zones.length)];
      const cadence = { perWeek: 3, weekdays: [2, 3, 4], time: "09:00", timezone };
      const sendable = pick(4) > 0;
      const posts = Array.from({ length: 6 }, (_, index) => {
        // Around the days on which something can change. The clocks change in this month too.
        const scheduledDate = addDays("2026-03-07", [-8, -7, -6, 0, 1, 12, 13, 14, 15][pick(9)]);
        const post = { scheduledDate, timezone: zones[pick(zones.length)], ...(pick(3) ? { scheduledTime: `${String(pick(24)).padStart(2, "0")}:30` } : {}) };
        return { id: `p${index}`, due: dueAt(post), noon: dayAt(post), queued: pick(4) === 0, confirmed: pick(4) === 0 };
      });
      const read = (now: number) => {
        const items = posts.map(({ id, due, noon, queued, confirmed }) => {
          const sent = queued && due !== null;
          return { id, title: id, ...classifyPost({
            now, hidden: false, approved: true, postStatus: "approved", dispatch: sent ? "sent" : "unsent",
            provider: sent ? { status: "queued", dueAt: new Date(due).toISOString() } : null,
            dueAt: due, dayAt: noon, publishedAt: null, asked: false, held: false, sendingSince: null,
            confirmed: confirmed && due !== null ? (due - now <= LEAST_LEAD_MS ? "stuck" : "waiting") : null,
          }) };
        });
        const weeks = feedWeeks({ cadence, now, weeks: 3, items: items.flatMap((item) => {
          const state = feedState(item);
          return state ? [{ id: item.id, at: item.at!, state }] : [];
        }) });
        return { waiting: feedAnswer({ now, items, weeks, sendable }).counts.waiting, turn: nextTurn({ now, items, timezone }) ?? Infinity };
      };
      let now = Date.parse("2026-03-06T00:10:00Z") + pick(24) * HOUR;
      let before = read(now);
      for (let step = 0; step < 16; step++) {
        const then = now + STEP;
        const after = read(then);
        const missed = posts.some(({ due, noon }) => {
          const over = due ?? (noon === null ? null : noon + 12 * HOUR);
          return over !== null && over > now && over <= then;
        });
        if (after.waiting !== before.waiting) {
          changes++;
          expect(missed || before.turn <= then, `seed ${seed}, ${new Date(now).toISOString()}, ${timezone}`).toBe(true);
        }
        [now, before] = [then, after];
      }
    }
    // Enough happened for this to mean something.
    expect(changes).toBeGreaterThan(100);
  }, 20_000);
  it("calls a post in Buffer late at the very moment it announced", () => {
    const due = Date.parse("2026-03-06T17:00:00Z");
    const place = (now: number) => classifyPost({
      now, hidden: false, approved: true, postStatus: "approved", dispatch: "sent", provider: { status: "queued", dueAt: new Date(due).toISOString() },
      dueAt: due, dayAt: due, publishedAt: null, asked: false, held: false, sendingSince: null, confirmed: null,
    });
    const turn = nextTurn({ now: due, items: [place(due)], timezone: "UTC" })!;
    expect([place(turn - 1).status, place(turn).status]).toEqual(["in-buffer", "needs-check"]);
  });
  it("announces each moment at which the owner has to hear about a confirmed post", () => {
    const at = Date.parse("2026-03-10T17:00:00Z");
    const next = (now: number) => nextTurn({ now, items: [{ status: "confirmed", at }], timezone: "UTC" });
    const moments = [at - HELD_MS, at - WAITING_MS, at - LEAST_LEAD_MS];
    expect([at - 100 * HOUR, moments[0], moments[1], moments[2]].map(next)).toEqual([...moments, null]);
  });
});
