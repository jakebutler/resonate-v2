// Adapted from Jakeschincariol/linkedin-agent-skill (MIT, see NOTICE).
import { rule } from "./rule";

// A whole-text signal points at the opening sentence so the editor highlight stays readable.
function firstSentence(text: string): RegExpMatchArray[] {
  const match = text.match(/\S[^\n.!?]*[.!?]?/);
  return match ? [match] : [];
}

const words = /\p{L}+(?:['’]\p{L}+)*|\p{Nd}+(?:[.,/-]\p{Nd}+)*/gu;

const calendar = /^(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|January|February|March|April|May|June|July|August|September|October|November|December)$/;

export const specificity = rule("specificity", "specificity", "note",
  "If the source supports it, name a person, date or measurement that makes this concrete.", text => {
    const count = text.match(words)?.length ?? 0;
    if (count < 25) return [];
    let numbers = 0, previousEnd = 0;
    const names = new Set<string>();
    // A capital at a sentence boundary alone is weak evidence of a name.
    for (const { 0: word, index } of text.matchAll(words)) {
      if (/^\p{Nd}/u.test(word)) numbers++;
      else if (calendar.test(word) || (/^\p{Lu}\p{Ll}{2,}$/u.test(word) &&
        previousEnd > 0 && !/[.!?\n]/.test(text.slice(previousEnd, index)))) names.add(word);
      previousEnd = index + word.length;
    }
    return (numbers + names.size) * 100 < 4 * count ? firstSentence(text) : [];
  });

export const contractions = rule("contractions", "voice", "note",
  "If it fits your voice, try a contraction where you would use one in conversation.", text => {
    const count = text.match(words)?.length ?? 0;
    if (count < 80) return [];
    // Limit ’s to common contractions so a person's possessive doesn't count.
    const hits = text.match(/\b(?:[a-z]+n['’]t|[a-z]+['’](?:re|ve|ll|d|m)|(?:he|she|it|that|there|here|what|who|where|how|let)['’]s)\b/gi);
    return (hits?.length ?? 0) * 100 < count ? firstSentence(text) : [];
  });
