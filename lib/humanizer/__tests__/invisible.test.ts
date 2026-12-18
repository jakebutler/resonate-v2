import { expect, it } from "vitest";
import { parseDraft } from "../../seriesDrafting";
import { detect } from "../patterns";
import { corvoWritingIssue } from "../../corvoWriting";

const hidden = "\u200b\u200c\u200d\u2060\ufeff\u00ad\u180e\u061c\u200e\u200f\u{e0000}\u{e0041}\u{e007f}";
const spaces = "\u00a0\u202f\u2009\u2007\u2003\u2002";

it.each(["corvo", "personal"])("flags each invisible in %s author copy at its original UTF-16 span", brand => {
  const text = "🪶 “We’ll fly”—" + hidden + spaces + "today. https://kite.example/a\u2060b";
  const findings = detect(text, { brand }).filter(f => f.ruleId === "invisible-character");
  expect(findings.map(f => f.excerpt)).toEqual(Array.from(hidden + spaces + "\u2060"));
  for (const f of findings) {
    expect(f).toMatchObject({ severity: "revise", strict: true });
    expect(text.slice(f.start, f.end)).toBe(f.excerpt);
  }
  expect(corvoWritingIssue(brand, text)).toBeNull();
});

it("finds Corvo terms across hidden marks without shifting the editor selection", () => {
  const phrase = "Ｇa\u2060me**‑chan\u{e0060}ger";
  const text = "⛵ e\u0301" + hidden + " " + phrase + " on deck.";
  const start = text.indexOf(phrase);
  expect(detect(text, { brand: "corvo" })).toContainEqual(expect.objectContaining({
    ruleId: "corvo-hype", start, end: start + phrase.length, excerpt: phrase, severity: "block",
  }));
  expect(corvoWritingIssue("corvo", text)?.blocks).toBe(true);
});

it("removes format marks, preserves word breaks and validates the cleaned generated draft", () => {
  const parse = (content: string) => parseDraft({ content, citations: [] }, []);
  expect(parse("“I" + hidden + "’ll" + spaces + "go”—she said.")?.content).toBe("“I’ll      go”—she said.");
  expect(parse(hidden)).toBeNull();
  expect(parse("Ask {\u200e{pilot}} before takeoff.")).toBeNull();
});
