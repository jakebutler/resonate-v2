import { describe, expect, it } from "vitest";
import { looksAlreadyPosted } from "../alreadyPosted";
import { nearElsewhere, orderCandidates, restHold, suggestForDays, type Candidate } from "../suggest";

const DAY = 86_400_000;
const now = 1000 * DAY;
const candidate = (id: string, over: Partial<Candidate> = {}): Candidate =>
  ({ id, kind: "missed", articleIds: [id], approved: true, at: now - 50 * DAY, ...over });
const days = (...offsets: number[]) => offsets.map((d) => now + d * DAY);
const pick = (openAt: number[], candidates: Candidate[], promotions: { articleId: string; at: number }[] = []) =>
  suggestForDays({ openAt, candidates: orderCandidates(candidates, promotions, now), promotions, now }).map((s) => s.candidateId);

describe("what goes on an open day", () => {
  it("uses finished posts first, then unfinished ones, then articles", () => {
    expect(orderCandidates([
      candidate("article", { kind: "promote" }), candidate("draft", { kind: "undated", approved: false }),
      candidate("undated", { kind: "undated" }), candidate("missed"),
    ], [], now).map((c) => c.id)).toEqual(["missed", "undated", "draft", "article"]);
  });
  it("takes an article nobody has promoted before one that was, then the longest rested", () => {
    const promotions = [{ articleId: "a", at: now - 70 * DAY }, { articleId: "b", at: now - 90 * DAY }];
    const list = ["a", "b", "c"].map((id) => candidate(id, { kind: "promote" }));
    expect(pick(days(1, 2, 3), list, promotions)).toEqual(["c", "b", "a"]);
    expect(suggestForDays({ openAt: days(1, 2), candidates: orderCandidates(list, promotions, now), promotions, now }).map((s) => s.reason)).toEqual([
      { code: "no-known-post" }, { code: "last-promoted", days: 90 },
    ]);
  });
  it("keeps two posts for one article two weeks apart, counting its own earlier suggestions", () => {
    const list = [candidate("one", { articleIds: ["x"] }), candidate("two", { articleIds: ["x"], at: now - 49 * DAY })];
    expect(pick(days(1, 3, 14, 15), list)).toEqual(["one", "two"]);
    expect(suggestForDays({ openAt: days(1, 3, 14, 15), candidates: list, promotions: [], now }).map((s) => s.at)).toEqual(days(1, 15));
  });
  it("rests every article of a post that promotes more than one", () => {
    const list = [candidate("both", { articleIds: ["x", "y"] }), candidate("other", { articleIds: ["y"], at: now - 49 * DAY })];
    expect(suggestForDays({ openAt: days(1, 3, 15), candidates: list, promotions: [], now }).map((s) => s.at)).toEqual(days(1, 15));
  });
  it("rests an article 60 days before a new angle", () => {
    const list = [candidate("a", { kind: "promote" })];
    expect(pick(days(5), list, [{ articleId: "a", at: now - 54 * DAY }])).toEqual([]);
    expect(pick(days(6), list, [{ articleId: "a", at: now - 54 * DAY }])).toEqual(["a"]);
  });
  it("keeps two weeks to the other account, whatever kind of post it is, unless the two belong together", () => {
    const there = [{ articleId: "a", at: now, elsewhere: true, repeat: true, ids: ["post", "copy"] }];
    const about = candidate("a", { kind: "promote" });
    expect(restHold(about, now + 5 * DAY, there)).toBe(now + 14 * DAY);
    expect(restHold(about, now + 14 * DAY, there)).toBeNull();
    // Either of the two can be the one that was written for the other, and it can be known by its copy.
    expect(restHold({ ...about, goesWith: ["copy"] }, now, there)).toBeNull();
    expect(restHold({ ...about, id: "mine" }, now, [{ ...there[0], goesWith: ["mine"] }])).toBeNull();
    // Its copy on LinkedIn is the same post.
    const both = [...there, { articleId: "a", at: now + DAY, elsewhere: true, ids: ["copy", "post"] }, { articleId: "a", at: now + 2 * DAY, elsewhere: true, ids: ["next"] }, { articleId: "a", at: now }];
    expect(nearElsewhere(about, now + 14 * DAY, both).map(({ ids }) => ids![0])).toEqual(["copy", "next"]);
    expect(nearElsewhere(about, now, both).map(({ ids }) => ids![0])).toEqual(["post", "next"]);
    // It says nothing about a third post, or about this account itself.
    expect(restHold({ ...about, id: "mine", goesWith: ["another"] }, now, [{ ...there[0], goesWith: ["another"] }])).toBe(now + 14 * DAY);
    expect(restHold({ ...about, goesWith: ["post"] }, now + 5 * DAY, [{ articleId: "a", at: now, ids: ["post"] }])).toBe(now + 60 * DAY);
  });
  it("does not call a post on the other account the last one about an article", () => {
    const promotions = [{ articleId: "a", at: now - 20 * DAY, elsewhere: true }, { articleId: "b", at: now - 90 * DAY }];
    const list = orderCandidates([candidate("b", { kind: "promote" }), candidate("a", { kind: "promote" })], promotions, now);
    expect(suggestForDays({ openAt: days(1, 2), candidates: list, promotions, now }).map(({ candidateId, reason }) => [candidateId, reason.code]))
      .toEqual([["a", "no-known-post"], ["b", "last-promoted"]]);
  });
  it("also looks ahead: a post dated for next week blocks its article this week", () => {
    const dated = [{ articleId: "a", at: now + 9 * DAY }];
    expect(pick(days(2), [candidate("p", { articleIds: ["a"] })], dated)).toEqual([]);
    expect(restHold(candidate("p", { articleIds: ["a"] }), now + 2 * DAY, dated)).toBe(now + 23 * DAY);
  });
  it("leaves a day open when nothing is rested, and still fills the next one", () => {
    const list = [candidate("one", { articleIds: ["x"] }), candidate("free", { articleIds: [], kind: "undated" })];
    expect(suggestForDays({ openAt: days(1, 20), candidates: list, promotions: [{ articleId: "x", at: now }], now })
      .map((s) => [s.candidateId, s.at])).toEqual([["free", now + DAY], ["one", now + 20 * DAY]]);
  });
  it("uses each post once and gives the same answer twice", () => {
    const list = Array.from({ length: 6 }, (_, i) => candidate(`p${i}`));
    const first = pick(days(1, 2, 3, 4), list);
    expect(new Set(first).size).toBe(4);
    expect(pick(days(1, 2, 3, 4), [...list].reverse())).toEqual(first);
  });
});

describe("already posted?", () => {
  const long = "We cut the weekly digest from four hours to twenty minutes by checking every claim against its source before a person reads it.";
  it("recognizes the same post with a short link, other hashtags, case and quotes", () => {
    expect(looksAlreadyPosted(`${long}\n\nhttps://example.com/a #ai`, `${long.toUpperCase()} https://lnkd.in/x #AI #Evals`)).toBe(true);
    expect(looksAlreadyPosted("It’s done. We're live today.", "It's done. We’re live today.")).toBe(true);
  });
  it("recognizes an edited copy, also when it was extended", () => {
    expect(looksAlreadyPosted(long, long.replace("four hours", "a whole morning"))).toBe(true);
    expect(looksAlreadyPosted(long, `${long} Here is what we learned along the way, and what we would do differently next time.`)).toBe(true);
  });
  it("allows one changed word in a short post and no more", () => {
    expect(looksAlreadyPosted("Our new article is live today", "Our new article is out today")).toBe(true);
    expect(looksAlreadyPosted("Our new article is live today", "Our old article is out today")).toBe(false);
    expect(looksAlreadyPosted("New article", "Old article")).toBe(false);
  });
  it("does not confuse two posts about one subject, or empty posts", () => {
    expect(looksAlreadyPosted(long, "The weekly digest is only as good as its sources. We tested nineteen articles and found that citations alone do not make a claim true.")).toBe(false);
    expect(looksAlreadyPosted("", "")).toBe(false);
    expect(looksAlreadyPosted("https://example.com/a", "https://example.com/b")).toBe(false);
  });
});
