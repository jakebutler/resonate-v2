import { expect, it } from "vitest";
import { detect } from "../patterns";
import { revisionBody } from "../revision";

const abstract = "We keep looking for better ways to work together and share what we learn with the people who need it most as our work changes.";

it.each(["personal", "corvo"])("gives %s one specificity note anchored on the first sentence, excluded from edit requests", brand => {
  const text = abstract + " " + abstract;
  const findings = detect(text, { brand });
  expect(findings).toEqual([expect.objectContaining({
    ruleId: "specificity", family: "specificity", severity: "note", start: 0, end: abstract.length, excerpt: abstract,
  })]);
  const request = JSON.parse(revisionBody("model", "voice", text, findings));
  expect(JSON.parse(request.messages[1].content).findings).toEqual([]);
});

it("counts dates, numbers and distinct names from 25 words, with four markers per hundred enough", () => {
  const low = (text: string) => detect(text).some(f => f.ruleId === "specificity");
  expect(low(abstract.slice(3))).toBe(false);
  expect(low(abstract)).toBe(true);
  for (const text of [abstract.replace("We", "Tuesday"), abstract.replace("we", "Mira"),
    abstract.replace("better", "18"), abstract.replace("better", "2026-04-05")]) {
    expect(low(text)).toBe(false);
    expect(low(text + " " + abstract)).toBe(true);
  }
  expect(low(abstract.replaceAll("we", "Mira") + " " + abstract)).toBe(true);
});

it("only notes fewer than one contraction per hundred words from 80 words onward", () => {
  const low = (text: string) => detect(text, { brand: "corvo" }).filter(f => f.ruleId === "contractions");
  const short = (abstract + " ").repeat(3) + "Our work keeps changing";
  expect(low(short)).toEqual([]);
  expect(low(short + " today")).toEqual([expect.objectContaining({ family: "voice", severity: "note" })]);
  for (const contraction of ["won't", "we’re", "I’ve", "it’s"]) {
    const text = (abstract + " ").repeat(4).replace("We", contraction);
    expect(low(text)).toEqual([]);
    expect(low(text + "today")).toHaveLength(1);
  }
});

it("uses population CV below 0.35 for sentences and retains the paragraph cutoff", () => {
  const similar = "We found the crack. Water ran down the kitchen wall. We called the plumber. The upstairs tenant turned off the tap.";
  const varied = "We found it. Cold water poured through the gap under the kitchen door. We called upstairs. Our neighbor turned off the tap for us.";
  const rhythm = (text: string, brand = "personal") => detect(text, { brand }).filter(f => f.family === "rhythm");
  expect(rhythm(similar.replaceAll(". ", ".\n\n"))).toEqual([
    expect.objectContaining({ ruleId: "sentence-rhythm", severity: "note" }),
  ]);
  expect(rhythm(similar, "corvo")).toEqual([expect.objectContaining({ ruleId: "sentence-rhythm", severity: "revise" })]);
  expect(rhythm(varied)).toEqual([]);
});
