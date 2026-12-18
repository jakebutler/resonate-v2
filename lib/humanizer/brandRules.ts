// Local brand policy, layered over the MIT-inspired catalog (see NOTICE).
import { rule } from "./rule";

export const hype = /\bgame[\s\p{Pd}]*chang(?:ing|ers?)\b/giu;
export const corvoRules = [
  rule("corvo-hype", "promotion", "block",
    "Replace “game-changing” or “game-changer” with the specific result you observed.", hype),
  rule("corvo-jargon", "jargon", "revise",
    "Check for business jargon. Prefer “using” to “leveraging” and name the concrete change.",
    /\b(?:leveraging|paradigm shift|unlock(?:ing)? (?:the |your )?(?:full )?potential|move the needle|cutting[\s\p{Pd}]edge|in today['’]s fast[\s\p{Pd}]paced|take (?:it|\w+) to the next level)\b/giu),
];

export function brandFindings(text: string, brand?: string) {
  if (brand !== "corvo") return [];
  // Preserve the publishing check's normalization, then restore UTF-16 offsets
  // so the editor never highlights a different word after a hidden character.
  const clean = (s: string) => s.normalize("NFKC").replace(/[\u200b-\u200d\u00ad\ufeff*_]/g, "");
  const normalized = clean(text);
  const findings = corvoRules.flatMap(r => r.find(normalized));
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
