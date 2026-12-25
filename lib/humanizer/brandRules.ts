// Local brand policy, layered over the MIT-inspired catalog (see NOTICE).
import { cleanInvisibles } from "./invisible";
import { rule, strict } from "./rule";

export const hype = /\bgame[\s\p{Pd}]*chang(?:ing|ers?)\b/giu;
const banned = /\b(?:leverag(?:e|es|ed|ing)|delv(?:e|es|ed|ing)|pivotal|landscapes?|ecosystems?)\b|\bin today['’]s fast[\s\p{Pd}]paced world\b/giu;
export const corvoRules = [
  rule("corvo-hype", "promotion", "block",
    "Replace “game-changing” or “game-changer” with the specific result you observed.", hype),
  // Corvo voice v3 humanizer overlay. Generated drafts must drop these; in
  // author text they are a strong warning, never a publishing stop.
  strict(rule("corvo-banned", "vocabulary", "revise",
    "Corvo never uses this word. Prefer “using” to “leveraging” and say what actually happened.",
    banned)),
  rule("corvo-jargon", "jargon", "revise",
    "Check for business jargon and name the concrete change.",
    /\b(?:robust|seamless(?:ly)?|unlock(?:s|ed|ing)?|holistic(?:ally)?|streamlin(?:e|es|ed|ing)|empower(?:s|ed|ing|ment)?|innovation(?:s)?|stakeholders?|deep[\s\p{Pd}]dive|at the end of the day|paradigm shift|move the needle|cutting[\s\p{Pd}]edge|take (?:it|\w+) to the next level)\b/giu),
  strict(rule("corvo-stock", "signposting", "revise",
    "Cut the stock line and start or end with the specific point.",
    /\bhere['’]s the (?:thing|kicker)\b|\blet['’]s dive in\b|\band that['’]s how (?:we|you) [^.!?\n]{1,60}|(?<=^|[.!?]\s+)(?:agree|thoughts)\?(?:[ \t]*\p{Extended_Pictographic})*|\p{Extended_Pictographic}*👇/giu)),
  strict(rule("corvo-broetry", "formatting", "revise",
    "Combine these one-line paragraphs. Keep a standalone line only for real emphasis.",
    text => {
      const run = /(?:^|\n\n)((?:[^\n]{1,90}(?:\n\n|$)){6,})/g;
      return Array.from(text.matchAll(run)).filter(m => m[1].split(/\n\n/).filter(Boolean)
        .every(line => line.trim().split(/\s+/).length <= 12)).map(m => {
          const start = (m.index ?? 0) + m[0].indexOf(m[1]);
          return Object.assign([m[1].replace(/\s+$/, "")], { index: start }) as unknown as RegExpMatchArray;
        });
    })),
];

/** The personal profile keeps the same words out of drafts. What its owner types is never stopped. */
const personalRules = [
  strict(rule("personal-banned", "vocabulary", "revise", "This profile never uses this word. Say what actually happened.", banned)),
  strict(rule("personal-hype", "promotion", "revise", "Describe the result instead of praising it.", hype)),
];
const rulesOf: Record<string, typeof corvoRules> = { corvo: corvoRules, personal: personalRules };

export function brandFindings(text: string, brand = "") {
  const rules = rulesOf[brand];
  if (!rules) return [];
  // Preserve the publishing check's normalization, then restore UTF-16 offsets
  // so the editor never highlights a different word after a hidden character.
  const clean = (s: string) => cleanInvisibles(s.normalize("NFKC")).replace(/[*_]/g, "");
  const normalized = clean(text);
  const findings = rules.flatMap(r => r.find(normalized));
  if (!findings.length || text === normalized) return findings;
  const starts: number[] = [], ends: number[] = [];
  for (const { 0: cluster, index } of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    for (let i = 0, length = clean(cluster).length; i < length; i++) {
      starts.push(index);
      ends.push(index + cluster.length);
    }
  }
  return findings.map(f => {
    const start = starts[f.start] ?? f.start, end = ends[f.end - 1] ?? f.end;
    return { ...f, start, end, excerpt: text.slice(start, end) };
  });
}
