import { linkKey, plainLinks, sameLinkedInPost, shortLinks } from "../linkedInLinks";

/**
 * Asks whether an unsent post was already published by hand. This only raises
 * a question for the owner. It never joins two records.
 */
export function comparableWords(text: string): string[] {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const RUN = 4;
const SHORT = 12;
function runs(words: string[]) {
  const set = new Set<string>();
  for (let i = 0; i + RUN <= words.length; i++) set.add(words.slice(i, i + RUN).join(" "));
  return set;
}

/** Prepared once per text, so many posts can be compared in one request. */
export type TextPrint = {
  text: string; words: string[]; runs: Set<string>; links: string[];
  /** It has a short link, and where that leads is not known. */
  unknownLink: boolean;
};
/** `known` says where the short links lead, which LinkedIn puts in place of every address. */
export function textPrint(text: string, known: readonly { url: string; target?: string }[] = []): TextPrint {
  const words = comparableWords(text);
  const targets = new Map(known.map(({ url, target }) => [url, target]));
  const links = [...plainLinks(text), ...targets.values()].flatMap((url) => linkKey(url) ?? []);
  return {
    text: text.trim(), words, runs: runs(words), links: [...new Set(links)].sort(),
    unknownLink: shortLinks(text).some((url) => !targets.get(url)),
  };
}

/** Same words, but for one that was changed, added or left out. */
function oneWordApart(a: string[], b: string[]) {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length - short.length > 1) return false;
  let same = 0;
  while (same < short.length && short[same] === long[same]) same++;
  return short.slice(long.length === short.length ? same + 1 : same).join(" ") === long.slice(same + 1).join(" ");
}

/** The same text to the letter. Only spaces and line breaks can differ. */
export const sameWriting = (a?: string, b?: string) => a?.replace(/\s+/g, " ").trim() === b?.replace(/\s+/g, " ").trim();

export function samePost(a: TextPrint, b: TextPrint): boolean {
  if (a.text && a.text === b.text) return true;
  if (!a.words.length && !b.words.length) {
    const linked = [a, b].every((print) => print.links.length || print.unknownLink);
    return linked && (a.unknownLink || b.unknownLink || a.links.join(" ") === b.links.join(" "));
  }
  if (!a.words.length || !b.words.length) return false;
  if (a.words.join(" ") === b.words.join(" ")) return true;
  if (Math.min(a.words.length, b.words.length) < SHORT) {
    // Too short for runs of words.
    return Math.min(a.words.length, b.words.length) >= 4 && oneWordApart(a.words, b.words);
  }
  const [small, large] = [a.runs, b.runs].sort((x, y) => x.size - y.size);
  let shared = 0;
  for (const run of small) if (large.has(run)) shared++;
  return shared / small.size >= 0.6;
}

type Marked = { id: string; print: TextPrint; day: string; url?: string };
/**
 * Which imported post a marked one probably is, so the page does not list both.
 * Only for display, and worked out again on every read. Both have to be on the
 * same day, so a guess never changes which days have a post. Two candidates on
 * either side match nothing.
 */
export function probablePairs<Row extends Marked>(
  marked: readonly Marked[], rows: readonly Row[], apart: (mark: Marked, row: Marked) => boolean,
): Map<string, Row> {
  const pairs = marked.flatMap((mark) => rows
    .filter((row) => mark.day === row.day && sameLinkedInPost(row.url, mark.url) !== false &&
      samePost(mark.print, row.print) && !apart(mark, row))
    .map((row) => ({ mark, row })));
  return new Map(pairs
    .filter(({ mark, row }) => pairs.filter((p) => p.mark === mark).length === 1 && pairs.filter((p) => p.row === row).length === 1)
    .map(({ mark, row }) => [mark.id, row]));
}

export const looksAlreadyPosted = (unsent: string, published: string) =>
  samePost(textPrint(unsent), textPrint(published));
