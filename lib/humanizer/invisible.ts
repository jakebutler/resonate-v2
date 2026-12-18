// Adapted from Jakeschincariol/linkedin-agent-skill (MIT, see NOTICE).
import { rule, strict } from "./rule";

// Stray format marks. A zero-width joiner between emoji and the tag characters
// of a subdivision flag build a single glyph, so they are not stray.
const markClass = "[\\u200b-\\u200f\\u2060\\ufeff\\u00ad\\u180e\\u061c\\u{e0000}-\\u{e007f}]";
const emojiJoiner = "(?<=\\p{Extended_Pictographic}\\uFE0F?)\\u200d(?=\\p{Extended_Pictographic})";
const flagTag = "(?<=\\u{1F3F4}[\\u{e0020}-\\u{e007e}]*)[\\u{e0020}-\\u{e007f}]";
const marks = new RegExp("(?!" + emojiJoiner + ")(?!" + flagTag + ")" + markClass, "gu");
const spaces = /[\u00a0\u202f\u2009\u2007\u2003\u2002]/gu;

export const invisible = strict(rule("invisible-character", "formatting", "revise",
  "Check this hidden character. Remove a stray mark.", marks));

// Non-breaking and thin spaces are legitimate typography, so authors only see a note.
export const unusualSpace = rule("unusual-space", "formatting", "note",
  "This is a non-breaking or narrow space. Keep it if you meant it.", spaces);

// Only persist this transformation for model-generated series drafts.
export function cleanInvisibles(text: string) {
  return text.replace(marks, "").replace(spaces, " ");
}
