// Adapted from blader/humanizer and harshaneel/humanize (MIT, see NOTICE).
import { brandFindings, hype } from "./brandRules";
import { rule } from "./rule";
export type { Finding } from "./rule";

export const HUMANIZER_RULES_VERSION = "1";
const genericHype = rule("hype", "promotion", "revise", "Describe the result instead of praising it.", hype);

function rhythm(units: RegExp) {
  return (text: string) => {
    const chunks = Array.from(text.matchAll(units));
    if (chunks.length < 4) return [];
    const lengths = chunks.map(m => m[0].trim().split(/\s+/).length);
    const mean = lengths.reduce((sum, n) => sum + n, 0) / lengths.length;
    const variance = lengths.reduce((sum, n) => sum + (n - mean) ** 2, 0) / lengths.length;
    return variance <= (mean * 0.15) ** 2 ? [chunks[0]] : [];
  };
}

export const patterns = [
  rule("vocabulary", "vocabulary", "revise", "Use a specific verb or describe what changed.",
    /\b(?:delv(?:e|es|ing)|seamless(?:ly)?|unleash(?:ing)?|unlock the power|ever-evolving|multifaceted)\b/gi),
  // Literal uses are common enough that these words alone never trigger a model call.
  rule("ambiguous-word", "vocabulary", "note", "Check whether a more precise word would help.",
    /\b(?:tapestry|testament|pivotal|crucial|landscape|realm|robust|foster|underscore|showcase|navigate|elevate|harness)\b/gi),
  rule("significance", "significance", "revise", "Say what changed and for whom.",
    /\b(?:stands? as a testament|plays? a (?:pivotal|crucial|vital) role|marks? a turning point)\b/gi),
  rule("promotion", "promotion", "revise", "Replace praise with an observable result.",
    /\b(?:revolutionary|revolutioni[sz]e|cutting[\s\p{Pd}]edge|world[\s\p{Pd}]class|groundbreaking)\b/giu),
  rule("ing-tail", "commentary", "revise", "Cut the commentary or explain the connection directly.",
    /,[ \t]+(?:highlighting|underscoring|ensuring|reflecting|showcasing|emphasizing)\b/gi),
  rule("negative-parallel", "parallelism", "revise", "State the main point directly.",
    /\bnot (?:just |only )?[^.!?\n,]{1,100}(?:,\s*|\s+)(?:but\b|it(?:['’]s| is)\b|they['’]re\b)/gi),
  rule("triads", "parallelism", "revise", "Keep the most useful examples and vary the list structure.", text => {
    const lists = Array.from(text.matchAll(/\b[\w-]+, (?:[\w-]+ ){0,3}[\w-]+,? (?:and|or) [\w-]+/gi));
    return lists.length > 1 ? lists : [];
  }),
  rule("copula", "copula", "revise", "Try “is” or “has” here.", /\b(?:serves as|stands as|boasts)\b/gi),
  rule("signpost", "signposting", "revise", "Start with the detail that follows.",
    /\b(?:here['’]s the thing|let['’]s dive in|in today['’]s|it(?:['’]s| is) worth (?:noting|mentioning)|the key insight:)/gi),
  rule("hedge", "signposting", "revise", "Keep factual uncertainty and cut the lead-in.",
    /\b(?:it can be argued that|generally speaking|it is important to note that)\b/gi),
  rule("attribution", "attribution", "revise", "Name the source of this claim.", text =>
    Array.from(text.matchAll(/\b(?:experts (?:say|agree)|studies (?:show|suggest)|research shows)\b/gi))
      .filter(m => !/(?:https?:\/\/|\[\d+\]|\([^)\n]*\d{4}\)|corpus:\/\/)/i.test(
        text.slice(text.lastIndexOf("\n", m.index) + 1, text.indexOf("\n", m.index) < 0 ? undefined : text.indexOf("\n", m.index))))),
  rule("chat", "chatbot", "revise", "Remove the conversational preamble or sign-off.",
    /(?:^|\n)[ \t]*(?:great question\b|i hope this helps\b|certainly!|as an ai\b)/gi),
  rule("closing", "conclusion", "revise", "End on a concrete consequence or next step.",
    /\b(?:the future looks bright|only time will tell|in conclusion)\b/gi),
  rule("emoji-bullet", "formatting", "note", "Consider a plain bullet.", /^[ \t]*\p{Extended_Pictographic}\uFE0F?[ \t]+/gmu),
  rule("bold-list", "formatting", "note", "Check whether this list needs a bold label.",
    /^[ \t]*(?:[-*+]|\d+\.)[ \t]+\*\*[^*\n]{1,80}\*\*/gm),
  rule("heading", "formatting", "note", "Consider sentence case for the heading.",
    /^#{1,6} +[A-Z][a-z]+(?: +(?:[A-Z][\w-]+|of|and|the|in|for)){2,}[ \t]*$/gm),
  rule("sentence-rhythm", "rhythm", "note", "Sentence lengths are similar. Try varying the pace.",
    rhythm(/[^\s.!?][^.!?\n]*[.!?]?/g)),
  rule("paragraph-rhythm", "rhythm", "note", "Paragraphs have similar lengths. Check the pacing.",
    rhythm(/\S[^\n]*(?:\n(?!\s*\n)[^\n]+)*/g)),
];

export function detect(text: string, { brand, dashesPerHundred = 1 }: { brand?: string; dashesPerHundred?: number } = {}) {
  const allowance = Math.ceil((text.match(/\S+/g)?.length ?? 0) / 100 * dashesPerHundred);
  const dashes = rule("dash-density", "punctuation", "revise", "Try a sentence break here.",
    s => Array.from(s.matchAll(/—/g)).slice(allowance));
  const overlay = brand === "corvo" ? brandFindings(text, brand) : genericHype.find(text);
  const general = [...patterns, dashes].flatMap(r => r.find(text));
  return [...overlay, ...general.filter(f => !overlay.some(o => o.start === f.start && o.end === f.end))]
    .sort((a, b) => a.start - b.start);
}
