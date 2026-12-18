import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkSequence, type SequencePart } from "../sequenceChecks";

const part = (seq = 1, overrides: Partial<SequencePart> = {}): SequencePart => ({
  partId: `part-${seq}`, seq, title: `Part ${seq}`,
  content: `Opening number ${seq} differs. More text.`, citations: [], ...overrides,
});
const note = (code: string, blocks: boolean, message: string, partId = "part-1") =>
  ({ partId, code, blocks, message });

const examples = [
  { name: "empty content", content: "", notes: [note("empty-text", true, "Part 1 has no text yet.")] },
  { name: "white space", content: " \n\t ", notes: [note("empty-text", true, "Part 1 has no text yet.")] },
  { name: "source marker", content: "Text corpus://source/passage", notes: [note("source-marker", true, "Part 1 still contains a source marker. Remove it before this goes on the calendar.")] },
  { name: "source marker in comment", content: "Clean prose.", firstComment: "corpus://source/passage", notes: [note("source-marker", true, "Part 1 still contains a source marker. Remove it before this goes on the calendar.")] },
  { name: "capital token", content: "Text [ANGLE: fill this]", notes: [note("placeholder-text", true, "Part 1 still contains placeholder text.")] },
  { name: "unfilled placeholder in comment", content: "Clean prose.", firstComment: "{{ask}}", notes: [note("placeholder-text", true, "Part 1 still contains placeholder text.")] },
  { name: "distinct marker and placeholder", content: "[SOURCE: corpus://source/passage] [ANGLE: fill this]", notes: [note("source-marker", true, "Part 1 still contains a source marker. Remove it before this goes on the calendar."), note("placeholder-text", true, "Part 1 still contains placeholder text.")] },
  { name: "source wrapper is one note", content: "[SOURCE: corpus://source/passage]", notes: [note("source-marker", true, "Part 1 still contains a source marker. Remove it before this goes on the calendar.")] },
  { name: "evidence wrapper is one note", content: "[EVIDENCE: corpus://source/passage]", notes: [note("source-marker", true, "Part 1 still contains a source marker. Remove it before this goes on the calendar.")] },
  { name: "separate comment token still counts", content: "corpus://source/passage", firstComment: "[ASK: fill this]", notes: [note("source-marker", true, "Part 1 still contains a source marker. Remove it before this goes on the calendar."), note("placeholder-text", true, "Part 1 still contains placeholder text.")] },
  { name: "local path", content: "Read /Users/writer/private.txt", notes: [note("cannot-be-sent", false, "Part 1 contains something that cannot be sent as it is: local path.")] },
  { name: "private address in comment", content: "Clean prose.", firstComment: "https://192.168.1.2/private", notes: [note("cannot-be-sent", false, "Part 1 contains something that cannot be sent as it is: private address.")] },
  { name: "internal link", content: "t3-thread://private", notes: [note("cannot-be-sent", false, "Part 1 contains something that cannot be sent as it is: internal link.")] },
  { name: "lowercase bracket prose", content: "Clean [note: prose] text.", notes: [] },
  { name: "public address", content: "Read https://example.com/article", notes: [] },
];

describe("checkSequence", () => {
  it.each(examples)("checks $name", ({ content, firstComment, notes }) => {
    expect(checkSequence([part(1, { content, firstComment })], { sourced: false }))
      .toEqual({ notes, blocked: notes.some(n => n.blocks) });
  });

  it.each([
    { sourced: true, content: "Some prose.", citations: [], code: "no-passage-cited" },
    { sourced: false, content: "Some prose.", citations: [], code: undefined },
    { sourced: false, content: "Some prose.", citations: ["stored"], code: undefined },
    { sourced: true, content: "Some prose.", citations: ["stored"], code: undefined },
    { sourced: true, content: " \n\t", citations: [], code: "empty-text" },
  ])("uses stored citations for $sourced / $code", ({ sourced, content, citations, code }) => {
    const result = checkSequence([part(1, { content, citations })], { sourced });
    expect(result.notes.map(n => n.code)).toEqual(code ? [code] : []);
    expect(result.blocked).toBe(code === "empty-text");
    if (code === "no-passage-cited") expect(result.notes[0]).toEqual(note(code, false, "Part 1 does not draw on any passage from the sources."));
  });

  it("uses framingOpener normalization and refers repeated openings to the earliest part", () => {
    const parts = [
      part(1, { content: "# Heading\n[ANGLE: draft] One TWO three four five" }),
      part(2, { content: "one two   three four six" }),
      part(3, { content: "ONE two three four seven" }),
      part(4, { content: "one two three different" }),
    ];
    expect(checkSequence(parts, { sourced: false }).notes.filter(n => n.code === "repeated-opening"))
      .toEqual([note("repeated-opening", false, "Part 2 opens the same way as part 1.", "part-2"), note("repeated-opening", false, "Part 3 opens the same way as part 1.", "part-3")]);
  });

  it("does not repeat empty openings", () => {
    expect(checkSequence([part(1, { content: "" }), part(2, { content: " \n" })], { sourced: false }).notes.map(n => n.code))
      .toEqual(["empty-text", "empty-text"]);
  });

  it("returns no notes for five clean parts or no parts", () => {
    expect(checkSequence(Array.from({ length: 5 }, (_, i) => part(i + 1, { citations: ["stored"] })), { sourced: true })).toEqual({ notes: [], blocked: false });
    expect(checkSequence([], { sourced: true })).toEqual({ notes: [], blocked: false });
  });

  it("sorts by sequence then code, is deterministic under permutations and restricts blocking codes", () => {
    const parts = [part(2, { content: "same four opening words corpus://a [ASK: fill] /Users/writer/a" }), part(1, { content: "same four opening words corpus://a [ASK: fill] /Users/writer/a" }), part(3, { content: "" })];
    const result = checkSequence(parts, { sourced: true });
    expect(result).toEqual(checkSequence([...parts].reverse(), { sourced: true }));
    expect(result.notes.map(n => [n.partId, n.code])).toEqual([
      ["part-1", "source-marker"], ["part-1", "placeholder-text"], ["part-1", "no-passage-cited"], ["part-1", "cannot-be-sent"],
      ["part-2", "source-marker"], ["part-2", "placeholder-text"], ["part-2", "repeated-opening"], ["part-2", "no-passage-cited"], ["part-2", "cannot-be-sent"], ["part-3", "empty-text"],
    ]);
    for (const n of result.notes) expect(n.blocks).toBe(["empty-text", "source-marker", "placeholder-text"].includes(n.code));
    expect(result.blocked).toBe(true);
  });

  it("deduplicates findings per kind without losing distinct advisory kinds", () => {
    const result = checkSequence([part(1, { content: "/Users/writer/a /Users/writer/b https://10.0.0.1 t3-thread://private", firstComment: "/Users/writer/a" })], { sourced: false });
    expect(result.notes.map(n => n.message)).toEqual(["local path", "private address", "internal link"].map(kind => `Part 1 contains something that cannot be sent as it is: ${kind}.`));
    expect(result.blocked).toBe(false);
  });

  it("orders equal sequence numbers by stable part id", () => {
    const parts = [part(1, { partId: "b", content: "Same opening in both parts." }), part(1, { partId: "a", content: "Same opening in both parts." })];
    const result = checkSequence(parts, { sourced: false });
    expect(result).toEqual(checkSequence([...parts].reverse(), { sourced: false }));
    expect(result).toEqual({ notes: [note("repeated-opening", false, "Part 1 opens the same way as part 1.", "b")], blocked: false });
  });

  it("checks post text and first comment, without treating the title as sent text", () => {
    expect(checkSequence([part(1, { title: "[SOURCE: corpus://source/passage] {{title}}" })], { sourced: false })).toEqual({ notes: [], blocked: false });
    expect(checkSequence([part(1, { content: "[SOURCE: corpus://source/passage] {{ask}}" })], { sourced: false }).notes.map(n => n.code)).toEqual(["source-marker", "placeholder-text"]);
  });

  it("accepts deeply frozen input without mutation", () => {
    const parts = Object.freeze([Object.freeze({ ...part(2), citations: Object.freeze(["stored"]) }), Object.freeze({ ...part(1), citations: Object.freeze([]) })]);
    const context = Object.freeze({ sourced: true });
    const before = JSON.stringify({ parts, context });
    expect(() => checkSequence(parts, context)).not.toThrow();
    expect(JSON.stringify({ parts, context })).toBe(before);
  });

  it("has no Convex imports, clock, network or environment reads", () => {
    const source = readFileSync("lib/sequenceChecks.ts", "utf8");
    expect(source).not.toMatch(/(?:from\s*|import\s*\()["'][^"']*convex\//);
    expect(source).not.toMatch(/\b(?:Date|fetch|process|window|globalThis)\b/);
  });

  it("uses the plan vocabulary in every emitted message", () => {
    const messages = [
      ...examples.flatMap(example => checkSequence([part(1, example)], { sourced: true }).notes),
      ...checkSequence([part(1), part(2, { content: part(1).content })], { sourced: true }).notes,
    ].map(n => n.message).join("\n");
    const barred = ["item", "companion", "variant", "campaign", "entry", "slot", "installment", "corpus", "corpus version", "document", "excerpt", "shape", "working set", "destination", "channel mapping", "manual delivery", "voice pack", "gate", "hold", "ingest", "materialize", "provider", "intent", "receipt", "packet", "canonical", "payload", "fingerprint", "SHA", "idempotency", "Convex", "Clerk", "legacy", "simulated", "dry-run", "commit", "spawn", "MVP", "operator", "pillar", "satellite", "cohesion"];
    for (const word of barred) expect(messages).not.toMatch(new RegExp(`\\b${word}\\b`, "i"));
  });
});
