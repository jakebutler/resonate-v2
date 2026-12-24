// Adapted from blader/humanizer, harshaneel/humanize and
// Jakeschincariol/linkedin-agent-skill (MIT, see NOTICE).
import { invisible, unusualSpace } from "./invisible";
import { linkedin } from "./linkedin";
import { contractions, specificity } from "./signals";
import { brandFindings, hype } from "./brandRules";
import { linkOrTag } from "./protected";
import { rule, type Finding } from "./rule";
export type { Finding } from "./rule";

export const HUMANIZER_RULES_VERSION = "4";
const genericHype = rule("hype", "promotion", "revise", "Describe the result instead of praising it.", hype);

function rhythm(units: RegExp, uniform: (cv: number) => boolean) {
  return (text: string) => {
    const chunks = Array.from(text.matchAll(units));
    if (chunks.length < 4) return [];
    const lengths = chunks.map(m => m[0].trim().split(/\s+/).length);
    const mean = lengths.reduce((sum, n) => sum + n, 0) / lengths.length;
    const variance = lengths.reduce((sum, n) => sum + (n - mean) ** 2, 0) / lengths.length;
    const cv = Math.sqrt(variance) / mean;
    return uniform(cv) ? [chunks[0]] : [];
  };
}

export const patterns = [
  specificity, contractions, invisible, unusualSpace, ...linkedin,
  rule("vocabulary", "vocabulary", "revise", "Use a specific verb or describe what changed.",
    /\b(?:delv(?:e|es|ing)|seamless(?:ly)?|unleash(?:ing)?|unlock the power|ever-evolving|multifaceted|dive\s+deep\s+into|leveraging|transformative|unparalleled|synergy|needle-moving)\b/gi),
  // Literal uses are common enough that these words alone never trigger a model call.
  rule("ambiguous-word", "vocabulary", "note", "Check whether a more precise word would help.",
    /\b(?:tapestry|testament|pivotal|crucial|landscape|realm|robust|foster|underscore|showcase|navigate|elevate|harness)\b/gi),
  rule("significance", "significance", "revise", "Say what changed and for whom.",
    /\b(?:stands? as a testament|plays? a (?:pivotal|crucial|vital) role|marks? a turning point)\b/gi),
  rule("promotion", "promotion", "revise", "Replace praise with an observable result.",
    /\b(?:revolutionary|revolutioni[sz]e|cutting[\s\p{Pd}]edge|world[\s\p{Pd}]class|groundbreaking)\b/giu),
  rule("ing-tail", "commentary", "revise", "Cut the commentary or explain the connection directly.",
    /,[ \t]+(?:highlighting|underscoring|ensuring|reflecting|showcasing|emphasizing)\b/gi),
  // Only the reframing move ("not just X, it's Y"). A plain "not sure, but"
  // is honest hedging the voice asks for and must never cost a rewrite.
  rule("negative-parallel", "parallelism", "revise", "State the main point directly.",
    new RegExp([
      /\b(?:not|(?:is|are|was|were)(?: not|n['’]t))\s+(?:just|only|merely|simply|about)\b[^.!?\n]{1,100}?(?:[,;:]|\s[—–]|\s-{1,2})?\s*(?:but|it['’]s|it (?:is|was)|they['’]re|they (?:are|were)|this is)\b/.source,
      /\b(?:it|this)(?:['’]s not| is(?: not|n['’]t)) (?:about [^.!?\n]{2,60}[.!]\s+it['’]s about|(?:just|only) [^.!?\n]{2,60}\.\s+it['’]s)\b/.source,
    ].join("|"), "gi")),
  // A note until the Corvo voice interview decides how lists of three should be treated.
  rule("triads", "parallelism", "note", "Keep the most useful examples and vary the list structure.", text => {
    const lists = Array.from(text.matchAll(/\b[\w-]+, (?:[\w-]+ ){0,3}[\w-]+,? (?:and|or) [\w-]+/gi));
    return lists.length > 1 ? lists : [];
  }),
  rule("copula", "copula", "revise", "Try “is” or “has” here.", /\b(?:serves as|stands as|boasts)\b/gi),
  rule("signpost", "signposting", "revise", "Start with the detail that follows.",
    /\b(?:here['’]s the thing|let['’]s dive in|in today['’]s|it(?:['’]s| is) worth (?:noting|mentioning)|the key insight:)/gi),
  rule("hedge", "signposting", "revise", "Keep factual uncertainty and cut the lead-in.",
    /\b(?:it can be argued that|generally speaking|it is important to note that)\b/gi),
  rule("attribution", "attribution", "revise", "Name the source of this claim.", text => {
    const hits: RegExpMatchArray[] = [];
    for (const sentence of text.matchAll(/[^\n]+?(?:[.!?](?=\s|$)|$)/gm)) {
      if (/(?:https?:\/\/|\[\d+\]|\([^)\n]*\d{4}\)|corpus:\/\/)/i.test(sentence[0])) continue;
      for (const match of sentence[0].matchAll(/\b(?:experts (?:say|agree)|studies (?:show|suggest)|research shows)\b/gi)) {
        match.index += sentence.index;
        hits.push(match);
      }
    }
    return hits;
  }),
  rule("chat", "chatbot", "revise", "Remove the conversational preamble or sign-off.",
    /(?:(?<=^|[.!?]\s|\n)[ \t]*(?:great question\b|certainly!|as an ai\b)|\bi hope this helps\b)/gi),
  rule("closing", "conclusion", "revise", "End on a concrete consequence or next step.",
    /\b(?:the future looks bright|only time will tell|in conclusion)\b/gi),
  rule("emoji-bullet", "formatting", "note", "Consider a plain bullet.", /^[ \t]*\p{Extended_Pictographic}\uFE0F?[ \t]+/gmu),
  rule("bold-list", "formatting", "note", "Check whether this list needs a bold label.",
    /^[ \t]*(?:[-*+]|\d+\.)[ \t]+\*\*[^*\n]{1,80}\*\*/gm),
  rule("heading", "formatting", "note", "Consider sentence case for the heading.",
    /^#{1,6} +[A-Z][a-z]+(?: +(?:[A-Z][\w-]+|of|and|the|in|for)){2,}[ \t]*$/gm),
  rule("sentence-rhythm", "rhythm", "note", "Sentence lengths are similar. Try varying the pace.",
    rhythm(/[^\s.!?][^.!?\n]*[.!?]?/g, cv => cv < 0.35)),
  rule("paragraph-rhythm", "rhythm", "note", "Paragraphs have similar lengths. Check the pacing.",
    rhythm(/\S[^\n]*(?:\n(?!\s*\n)[^\n]+)*/g, cv => cv <= 0.15)),
];

// Corvo voice v3 overlay for the general catalog.
const corvoStrict = new Set(["significance", "promotion", "chat", "signpost", "closing"]);
const corvoRevise = new Set(["sentence-rhythm", "paragraph-rhythm"]);
function corvoOverlay(text: string, f: Finding): Finding {
  if (corvoStrict.has(f.ruleId)) return { ...f, strict: true };
  if (corvoRevise.has(f.ruleId)) return { ...f, severity: "revise" };
  if (f.ruleId === "negative-parallel") {
    const opener = !/[.!?]\s/.test(text.slice(0, f.start).trim() + " ");
    return opener ? { ...f, strict: true } : { ...f, severity: "note" };
  }
  return f;
}

export function detect(text: string, { brand, dashesPerHundred = brand === "corvo" ? 0.5 : 1 }: { brand?: string; dashesPerHundred?: number } = {}) {
  // Corvo treats a dash as a last resort, so a short post gets no free one.
  const round = brand === "corvo" ? Math.floor : Math.ceil;
  const allowance = round((text.match(/\S+/g)?.length ?? 0) / 100 * dashesPerHundred);
  const dashes = rule("dash-density", "punctuation", "revise", "Try a sentence break here.",
    s => Array.from(s.matchAll(/—/g)).slice(allowance));
  // Keep existing brand policy even inside links. General rules should never
  // ask the editor to change a URL or a hashtag the guard must preserve.
  const overlay = brandFindings(text, brand);
  const occupied = new Set(overlay.map(f => f.start + ":" + f.end));
  const links = Array.from(text.matchAll(new RegExp(linkOrTag.source, "giu")));
  const rules = brand === "corvo" ? patterns : [...patterns, genericHype];
  const general = [...rules, dashes].flatMap(r => r.find(text)).sort((a, b) => a.start - b.start);
  let i = 0;
  const editable = general.filter(f => {
    while (links[i] && links[i].index + links[i][0].length <= f.start) i++;
    const link = links[i];
    const protectedSpan = link && link.index <= f.start && f.end <= link.index + link[0].length;
    // Hidden characters are flagged even inside protected tokens. Generated
    // copy is cleaned before the guard establishes its token baseline.
    if (f.ruleId === invisible.id) return true;
    return !protectedSpan && !occupied.has(f.start + ":" + f.end);
  });
  const adjusted = brand === "corvo" ? editable.map(f => corvoOverlay(text, f)) : editable;
  return [...overlay, ...adjusted].sort((a, b) => a.start - b.start);
}
