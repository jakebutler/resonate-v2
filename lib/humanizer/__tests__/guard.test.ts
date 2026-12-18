import { expect, it } from "vitest";
import { reviewRevision } from "../guard";

const content = "Our revolutionary kit cut 2 kg to 1 kg (50%). See https://kit.example/a #Light.";
const draft = { content, citations: [] };
const text = content.replace("revolutionary", "new canvas");
const changes = [{ ruleId: "promotion", before: "revolutionary", after: "new canvas" }];
const check = (value: string) => reviewRevision(draft, { text: value, changes }, "corvo", []);

it("accepts a targeted revision preserving measurements and references", () => {
  expect(check(text)).toMatchObject({
    content: text, citations: [], humanizer: {
      applied: true, before: { bySeverity: { revise: 1 } }, after: { score: 0 }, changes,
    },
  });
});

it.each([
  text.replace("2 kg", "kg"), text.replace("50%", "55%"), text.replace("50%", "50"),
  text.replace("1 kg", "1 lb"), text.replace("1 kg", "2 kg"), text.replace("1 kg", "-1 kg"),
  text.replace("#Light", "#Lift"), text.replace("/a", "/b"), text + " We sold out on Thursday.",
  text.replace("new canvas", "game-changing"), text.replace("new canvas", "seamless world-class"),
  text.replace("See", "{{note}}"), text.replace("See", "[TODO: fix]"),
])("retains the original and a safe reason for %s", candidate => {
  expect(check(candidate)).toMatchObject({
    ...draft, humanizer: { applied: false, rejectedReason: expect.any(String), changes: [] },
  });
});

it("never persists arbitrary provider change text or unoffered citations", () => {
  const bad = { text, changes: [{ ...changes[0], before: "invented provider residue" }] };
  expect(JSON.stringify(reviewRevision(draft, bad, "corvo", []))).not.toContain("residue");
  expect(reviewRevision({ ...draft, citations: ["unknown"] }, { text, changes }, "corvo", []).humanizer.applied).toBe(false);
});

it.each([["3 °C", "3 °F"], ["7 meters", "7 yards"], ["8 kWh", "8 Wh"], ["5%", "5 %"],
  ["-4.5", "4.5"], ["7 GB", "7 MB"], ["9 kg", "9 kg 9 kg"]])("rejects a unit or count change from %s to %s", (a, b) => {
  const original = content.replace("2 kg", a);
  const candidate = text.replace("2 kg", b);
  expect(reviewRevision({ ...draft, content: original }, { text: candidate, changes }, "corvo", []).humanizer.applied).toBe(false);
});

it.each([["250 µs", "250 ns"], ["6 requests/s", "6 requests/min"], ["1.2e5", "1.2e6"],
  ["15 pints", "15 quarts"], ["9 km²", "9 km³"], ["300–500 ms", "300–500 s"]])(
  "protects less familiar and compound measurements like %s", (source, changed) => {
    const original = content.replace("2 kg", source);
    const candidate = text.replace("2 kg", changed);
    const result = reviewRevision({ ...draft, content: original }, { text: candidate, changes }, "corvo", []);
    expect(result.humanizer.rejectedReason).toMatch(/measurement/);
  });

it("allows a different order for the same multiset without merging repeated measurements", () => {
  const original = content.replace("2 kg to 1 kg", "2 kg to 1 kg in 2 days");
  const candidate = text.replace("2 kg to 1 kg", "in 2 days from 2 kg to 1 kg");
  expect(reviewRevision({ ...draft, content: original }, { text: candidate, changes }, "corvo", []).humanizer.applied).toBe(true);
});

it("rejects a newly introduced block even if the edit removes a revise finding", () => {
  const candidate = content.replace("revolutionary", "game-changing");
  const result = reviewRevision(draft, { text: candidate, changes: [{ ...changes[0], after: "game-changing" }] }, "corvo", []);
  expect(result.humanizer.rejectedReason).toMatch(/blocked/);
});
