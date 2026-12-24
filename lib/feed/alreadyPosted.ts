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
export type TextPrint = { words: string[]; runs: Set<string> };
export function textPrint(text: string): TextPrint {
  const words = comparableWords(text);
  return { words, runs: runs(words) };
}

export function samePost(a: TextPrint, b: TextPrint): boolean {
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

export const looksAlreadyPosted = (unsent: string, published: string) =>
  samePost(textPrint(unsent), textPrint(published));
