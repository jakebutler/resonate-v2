// General terms and structures adapted from Jakeschincariol/linkedin-agent-skill
// (MIT, see NOTICE). These are suggestions, never automatic replacements.
import { rule } from "./rule";

export const linkedin = [
  rule("literal-word", "vocabulary", "note", "Keep the literal meaning. Otherwise, try a simpler word.",
    /\b(?:leverage|utiliz(?:e|ing)|facilitate|unlock|streamline|spearhead|underscores|cultivate|amplify|curated?|empower|vital|comprehensive|invaluable|meticulous(?:ly)?|myriad(?: of)?|holistic|bespoke|innovative|profound|remarkable|compelling|journey|cornerstone|beacon|paradigm|ecosystem|plethora(?: of)?|arsenal)\b/gi),
  rule("stock-phrase", "vocabulary", "note", "Check whether the phrase adds a detail the reader needs.",
    /\b(?:deep dive|embark on|treasure trove|north star|a wide range of|at the end of the day|move the needle|had the opportunity to|buckle up|spoiler alert|you['’]re welcome|read that again|save this for later)\b/gi),
  rule("connective", "signposting", "note", "Check whether the connection is clear without this lead-in.",
    /\b(?:moreover|furthermore|additionally|nevertheless|consequently|thus|hence|notably|importantly|ultimately|in essence|when it comes to|in order to)\b/gi),
  rule("stock-opener", "signposting", "revise", "Start with the news or detail that follows.",
    /\b(?:in the ever-changing world of|let['’]s face it|picture this(?=\s*[:,.!]|$)|imagine a world where|it['’]s no secret that|we['’]ve all been there|i(?: am|['’]m) (?:excited to announce|thrilled to share|humbled to)|without further ado|the harsh truth is)\b/gi),
  rule("stock-closer", "conclusion", "revise", "End with a concrete consequence or a specific question.",
    /\b(?:let that sink in|the choice is yours|food for thought|the future is here|drop a comment below|who['’]s with me)\b/gi),
  rule("staged-question", "signposting", "revise", "Put the answer in the sentence that introduces it.",
    /(?<=^[ \t]*)the (?:result|best part|kicker|catch)\?(?=[ \t]*$)/gim),
  rule("lesson-opener", "signposting", "revise", "State the lesson directly.",
    /\bhere['’]s what (?:i|we) learned\b/gi),
  rule("model-reference", "chatbot", "revise", "Remove the model's preamble.",
    /\bas a language model\b/gi),
  rule("summary-opener", "conclusion", "revise", "Try ending with the point itself.",
    /(?<=^[ \t]*)(?:in summary|to summarize)\b/gim),
  rule("engagement-bait", "conclusion", "revise", "Ask a question specific to this post.",
    /(?<=^|[.!?]\s+)(?:(?:agree|(?:what are your )?thoughts|am i wrong)\?|who else\??)(?=[ \t]*$)/gim),
  rule("decorative-emoji", "formatting", "note", "Keep the emoji if it adds meaning.",
    text => Array.from(text.matchAll(/[🚀🔥💡✨🎯]\uFE0F?/gu)).filter(m => {
      const bullet = /(?:^|\n)[ \t]*$/.test(text.slice(0, m.index)) && /[ \t]/.test(text.charAt(m.index + m[0].length));
      return !bullet;
    })),
  // The guard preserves hashtags. Only the author can decide which to keep.
  rule("hashtag-wall", "formatting", "note", "Consider keeping only the most relevant tags.",
    /#[\p{L}\p{M}\p{N}_]+(?:[ \t]*#[\p{L}\p{M}\p{N}_]+){4,}/gu),
];
