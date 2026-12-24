import { comparableWords } from "./alreadyPosted";

/** One part of an article, under its own heading. */
export type Section = { key: string; heading: string; text: string };

const NOT_CONTENT = /^(sources?|references?|further reading|notes?|links?|footnotes?|about .{0,40}|disclosures?|appendix.*)$/i;
/** Shorter than this, a part has nothing to build a post on. */
const LEAST_WORDS = 40;
const COMMON = new Set(("about above after again against also although always among another anything because been before being below between both came cannot could "
  + "does doing done down during each either else enough even ever every everything first from further gets getting give given goes going good have having here "
  + "into itself just keep kept know last later least less like made make makes making many maybe more most much must need needs never next none nothing often once "
  + "only other others ours over part parts people post posts rather really right same says second should since some something still such take takes tell than that "
  + "their them then there these they thing things think this those though three through time times together took toward twice under until upon used uses using very want "
  + "wants well went were what when where whether which while whole will with within without work works would year your yours").split(" "));

/** Reads as a sentence: no Markdown marks, pictures, code or addresses. */
export function plainText(markdown: string) {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/<!--[\s\S]*?-->|<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/(\*\*|__|`|~~)/g, "")
    .replace(/(^|\s)[*_](\S[^*_\n]*\S)[*_](?=\W|$)/g, "$1$2")
    .replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim();
}

/** The parts of an article under its main headings, in order. What comes before them only counts when there is nothing else, and an article of short parts is one part. */
export function articleSections(markdown: string): Section[] {
  const body = markdown.replace(/^---\n[\s\S]*?\n---\n/, "");
  const parts: { heading: string; lines: string[] }[] = [{ heading: "The article", lines: [] }];
  let code = false;
  for (const line of body.split("\n")) {
    if (/^\s*```/.test(line)) code = !code;
    const heading = code ? null : /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) parts.push({ heading: plainText(heading[1]), lines: [] });
    else if (code || !/^#\s/.test(line)) parts.at(-1)!.lines.push(line);
  }
  const sections = parts.flatMap(({ heading, lines }, index) => {
    const text = plainText(lines.join("\n"));
    return !heading || NOT_CONTENT.test(heading) || text.split(/\s+/).length < LEAST_WORDS ? [] : [{ key: `${index}:${heading}`, heading, text }];
  });
  const named = sections.filter(({ key }) => !key.startsWith("0:"));
  if (sections.length) return named.length ? named : sections;
  // Many short parts can still be a whole article.
  const text = plainText(parts.filter(({ heading }) => !NOT_CONTENT.test(heading)).map(({ lines }) => lines.join("\n")).join("\n"));
  return text.split(/\s+/).length < LEAST_WORDS ? [] : [{ key: "0:The article", heading: "The article", text }];
}

/** The words that say what a text is about. */
export const topicWords = (text: string) =>
  new Set(comparableWords(text).filter((word) => (/\d/.test(word) ? word.length > 1 : word.length > 3) && !COMMON.has(word)));

/**
 * How much of what only this part of the article says is already in posts about
 * it, from 0 to 1. Words that the whole article shares say nothing about a part.
 */
export function usedShares(sections: readonly Section[], posts: readonly string[]): number[] {
  const words = sections.map(({ text }) => topicWords(text));
  const said = topicWords(posts.join("\n"));
  return words.map((own) => {
    const special = [...own].filter((word) => words.filter((other) => other.has(word)).length === 1);
    return special.length ? special.filter((word) => said.has(word)).length / special.length : 0;
  });
}
