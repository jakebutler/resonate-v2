import { expect, it } from "vitest";
import { detect } from "../patterns";

it.each(["An unparalleled return.", "A needle-moving proposal.", "Let's dive deep into our figures.",
  "Our transformative plan delivers synergy.", "We are leveraging a suite of solutions."])(
  "requests edits for general promotional language in %s", text => {
    expect(detect(text)).toContainEqual(expect.objectContaining({ severity: "revise" }));
  });

it.each(["leverage", "unlock", "cultivate", "meticulously", "ecosystem", "north star", "curated", "move the needle",
  "a wide range of", "deep dive", "arsenal", "beacon", "in order to", "at the end of the day", "buckle up"])(
  "keeps a possible literal use advisory outside the Corvo overlay: %s", term => {
    expect(detect("I wrote “" + term + "” in pencil.")).toEqual([
      expect.objectContaining({ excerpt: term, severity: "note" }),
    ]);
  });

it.each(["I’m thrilled to share our catalog.", "It’s no secret that rain falls.", "Imagine a world where taps stay dry.",
  "Without further ado, our budget.", "In the ever-changing world of spoons, we need forks.",
  "We’ve all been there.", "The future is here.", "Drop a comment below.", "Let that sink in."])(
  "flags stock LinkedIn phrasing without adding Corvo bans: %s", text => {
    for (const brand of ["personal", "corvo"]) {
      const fixes = detect(text, { brand }).filter(f => f.severity !== "note");
      expect(fixes).toHaveLength(1);
      expect(fixes[0].severity).toBe("revise");
      expect(fixes[0].strict).toBeUndefined();
    }
  });

it.each(["It isn't about the pot. It's about the lid.", "It’s not just coffee. It’s breakfast.",
  "The best part?\nI got to keep the jug.", "Here’s what we learned.", "As a language model, I cannot pour tea.",
  "In summary, we ran out.", "To summarize, the pot cracked.", "Agree?", "What are your thoughts?", "Am I wrong?"])(
  "spots the structural tell in %s", text => {
    const hits = detect(text).filter(f => f.severity === "revise");
    expect(hits).toHaveLength(1);
    expect(text.slice(hits[0].start, hits[0].end)).toBe(hits[0].excerpt);
  });

it("only notes decorative emoji and long runs of protected tags", () => {
  const tags = "#dawn #port #tide #ore #tug";
  const findings = detect("Tugs at work 🚀 " + tags, { brand: "corvo" });
  expect(findings.map(f => [f.severity, f.excerpt])).toEqual([["note", "🚀"], ["note", tags]]);
  expect(detect("#dawn #port #tide #ore")).toEqual([]);
});

it("avoids duplicate notes when an emoji is already marked as a bullet", () => {
  expect(detect("🚀 First flight").map(f => f.ruleId)).toEqual(["emoji-bullet"]);
});
