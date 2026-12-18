// Adapted from Jakeschincariol/linkedin-agent-skill (MIT, see NOTICE).
import { rule, strict } from "./rule";

const marks = /[\u200b-\u200f\u2060\ufeff\u00ad\u180e\u061c\u{e0000}-\u{e007f}]/gu;
const spaces = /[\u00a0\u202f\u2009\u2007\u2003\u2002]/gu;

export const invisible = strict(rule("invisible-character", "formatting", "revise",
  "Check this hidden character. Remove a stray mark or use a regular space.",
  new RegExp(marks.source + "|" + spaces.source, "gu")));

// Only persist this transformation for model-generated series drafts.
export function cleanInvisibles(text: string) {
  return text.replace(marks, "").replace(spaces, " ");
}
