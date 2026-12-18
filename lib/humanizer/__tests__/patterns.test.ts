import { expect, it } from "vitest";
import { detect } from "../patterns";

it("maps Corvo variants back to exact author offsets and leaves other brands advisory", () => {
  const text = "🪵 This Ｇame**‑changer** fits.";
  expect(detect(text, { brand: "corvo" })).toContainEqual(expect.objectContaining({
    ruleId: "corvo-hype", start: 8, end: 22, excerpt: "Ｇame**‑changer", severity: "block",
  }));
  expect(detect("game-changing", { brand: "personal" }).map(f => f.severity)).toEqual(["revise"]);
});

it.each([
  ["vocabulary", "We delve into a robust tapestry.", "We cut the lining."],
  ["ambiguous-word", "A robust hinge.", "A steel hinge."],
  ["significance", "It marks a turning point.", "It marks a bench."],
  ["promotion", "A world-class spool.", "A spool of cotton."],
  ["hype", "A game changer!", "The game changed hands."],
  ["ing-tail", "It broke, highlighting a gap.", "I spent May highlighting notes."],
  ["negative-parallel", "It's not just thread, it's art.", "It’s not ready."],
  ["triads", "Red, gold, and blue. Soft, warm and light.", "Red, gold and blue."],
  ["copula", "It serves as a reminder.", "She serves tea."],
  ["signpost", "Here’s the thing.", "Here’s the invoice."],
  ["attribution", "Studies show silk lasts.", "Studies show silk lasts [4]."],
  ["chat", "Great question!", "She asked a question."],
  ["closing", "Only time will tell.", "Time to close."],
  ["dash-density", "Silk—cotton—wool.", "Silk—my favorite."],
  ["emoji-bullet", "🥇 Silk", "Silk 🥇"],
  ["bold-list", "- **Silk:** seven rolls", "I kept **seven** rolls."],
  ["heading", "## The Silk Road", "## The silk road"],
  ["sentence-rhythm", "We sew. They mend. I stitch. We hem.", "We sew. They mend."],
  ["paragraph-rhythm", "Lean in.\n\nLook up.\n\nWalk out.\n\nGo home.", "Lean in.\n\nLook up."],
  ["hedge", "It can be argued that silk lasts.", "Silk may shrink."],
  ["corvo-jargon", "We built a robust loom.", "We built a strong loom."],
  ["corvo-hype", "A game changer.", "A game of chess."],
])("%s stays specific and highlights exact spans", (id, positive, negative) => {
  const options = { brand: id.startsWith("corvo") ? "corvo" : "personal" };
  const hits = detect(positive, options).filter(f => f.ruleId === id);
  expect(hits.length).toBeGreaterThan(0);
  for (const f of hits) expect(positive.slice(f.start, f.end)).toEqual(f.excerpt);
  expect(detect(negative, options).some(f => f.ruleId === id)).toBe(false);
});

it.each([
  "This isn't just a speed problem, it's a trust problem.",
  "Faster builds aren't about hardware — they're about waiting less.",
  "The point is not only speed but trust.",
  "It wasn’t merely slow; it was unpredictable.",
])("flags contrastive reframes: %s", text => {
  expect(detect(text)).toContainEqual(expect.objectContaining({ ruleId: "negative-parallel", severity: "revise" }));
});

it.each([
  "I'm not sure the cache helped, but the builds got faster.",
  "We did not ship it on Friday, but we shipped it Monday.",
  "It wasn't the runner. It was the cache key.",
])("keeps honest hedges and plain contrasts out of the rewrite pass: %s", text => {
  expect(detect(text).some(f => f.ruleId === "negative-parallel")).toBe(false);
});

it("treats repeated lists as a pacing note until the voice decides otherwise", () => {
  const text = "The suite ran lint, unit tests and the build. Then it ran browser tests, screenshots and a deploy check.";
  expect(detect(text, { brand: "corvo" }).filter(f => f.ruleId === "triads").map(f => f.severity)).toEqual(["note", "note"]);
});

it("allows editors to tune the dash allowance per hundred words", () => {
  expect(detect("Gold—leaf.", { dashesPerHundred: 0 })).toHaveLength(1);
});

it.each([
  "Aunt Mo sent me a tapestry. I hung it in the hall, where the light hits the landscape at noon.",
  "We navigate by the stars. The compass broke on Tuesday.",
  "Please bring flour, sugar and a tin. I’ll use the small oven.",
  "The harness weighs a pound. It’s crucial to check the buckle before you climb.",
  "My last order went to https://shop.example/robust. It arrived at six.",
])("leaves plain writing alone", text => {
  expect(detect(text).filter(f => f.severity !== "note")).toEqual([]);
});

it("counts families and severity independently and caps the editing rank", async () => {
  const { summarize } = await import("../score");
  expect(summarize(detect("Game-changer. Revolutionary landscape.", { brand: "corvo" }))).toMatchObject({
    bySeverity: { block: 1, revise: 2, note: 0 }, byFamily: { promotion: 2, vocabulary: 1 },
  });
  expect(summarize(detect("Delve ".repeat(50))).score).toBe(100);
  expect(summarize([]).score).toBe(0);
});

it("does not trigger revisions for URL paths or hashtags that happen to contain jargon", () => {
  expect(detect("See https://boats.example/world-class and #revolutionary.", { brand: "corvo" })).toEqual([]);
  expect(detect("Our game-changing boat.", { brand: "corvo" })[0].severity).toBe("block");
});

it("checks attribution in the sentence containing the claim", () => {
  const text = "We used the kit [4]. Experts say it floats. Read https://boat.example for directions.";
  expect(detect(text)).toContainEqual(expect.objectContaining({ ruleId: "attribution", excerpt: "Experts say" }));
  expect(detect("Experts say it floats (Harbor, 2026).")).toEqual([]);
});

it("recognizes a chatbot sign-off even after other text", () => {
  expect(detect("Try the blue spool. I hope this helps!")).toContainEqual(expect.objectContaining({ ruleId: "chat" }));
});
