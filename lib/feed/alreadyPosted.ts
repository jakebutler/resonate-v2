import { linkKey, plainLinks, sameLinkedInPost } from "../linkedInLinks";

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
export type TextPrint = { text: string; words: string[]; runs: Set<string>; links: string[] };
/** `links` are the pages it links to, for a text LinkedIn has rewritten to short links. */
export function textPrint(text: string, links: string[] = plainLinks(text).flatMap((url) => linkKey(url) ?? [])): TextPrint {
  const words = comparableWords(text);
  return { text: text.trim(), words, runs: runs(words), links: [...new Set(links)].sort() };
}

export function samePost(a: TextPrint, b: TextPrint): boolean {
  if (a.text && a.text === b.text) return true;
  if (!a.words.length && !b.words.length) return a.links.length > 0 && a.links.join(" ") === b.links.join(" ");
  if (!a.words.length || !b.words.length) return false;
  if (a.words.join(" ") === b.words.join(" ")) return true;
  if (Math.min(a.words.length, b.words.length) < SHORT) {
    // Too short for runs of words: allow one changed word.
    if (a.words.length !== b.words.length || a.words.length < 4) return false;
    return a.words.filter((word, i) => word !== b.words[i]).length <= 1;
  }
  const [small, large] = [a.runs, b.runs].sort((x, y) => x.size - y.size);
  let shared = 0;
  for (const run of small) if (large.has(run)) shared++;
  return shared / small.size >= 0.6;
}

/** How far the day the owner typed can be from the real one. */
export const TYPED_DAY_MS = 7 * 86_400_000;
type Marked = { id: string; print: TextPrint; at: number; url?: string };
/**
 * Which imported post a marked one probably is, so the page does not list both.
 * Only for display, and worked out again on every read. Two candidates on
 * either side match nothing.
 */
export function probablePairs<Row extends Marked>(
  marked: readonly Marked[], rows: readonly Row[], toldApart: (markedId: string, rowId: string) => boolean,
): Map<string, Row> {
  const pairs = marked.flatMap((mark) => rows
    .filter((row) => Math.abs(mark.at - row.at) < TYPED_DAY_MS && sameLinkedInPost(row.url, mark.url) !== false &&
      samePost(mark.print, row.print) && !toldApart(mark.id, row.id))
    .map((row) => ({ mark, row })));
  return new Map(pairs
    .filter(({ mark, row }) => pairs.filter((p) => p.mark === mark).length === 1 && pairs.filter((p) => p.row === row).length === 1)
    .map(({ mark, row }) => [mark.id, row]));
}

export const looksAlreadyPosted = (unsent: string, published: string) =>
  samePost(textPrint(unsent), textPrint(published));
