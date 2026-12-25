import { detect } from "../humanizer/patterns";
import { PERSON_WORDS, withoutLinks, wordsOff } from "./newPost";

/**
 * What the owner has to look at in a draft that was written for their own
 * profile. The writer is told all of this, but nobody can prove that it listened.
 */
export function draftChecks(text: string) {
  const never = [...new Set(detect(withoutLinks(text), { brand: "personal" }).flatMap(({ strict, excerpt }) => (strict ? [`“${excerpt.toLowerCase()}”`] : [])))];
  const words = wordsOff(text);
  return [
    "Check that everything it says about you really happened.",
    ...(never.length ? [`It still says ${never.join(" and ")}, which you never use.`] : []),
    ...(words === null ? [] : [`It has ${words} words. You want ${PERSON_WORDS.join(" to ")}.`]),
  ];
}
