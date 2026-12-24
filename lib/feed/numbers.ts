const ONES = "one two three four five six seven eight nine".split(" ");
const NTH = "first second third fourth fifth sixth seventh eighth ninth".split(" ");
const TEENS = "ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TEENTH = "tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const TENTH = TENS.map((word) => word.replace(/y$/, "ieth"));
const SIZES: Record<string, number> = { dozen: 12, hundred: 100, thousand: 1_000, million: 1_000_000, billion: 1_000_000_000 };
const SHORT: Record<string, number> = { k: 1_000, m: 1_000_000, b: 1_000_000_000, bn: 1_000_000_000 };
const VALUES = new Map<string, number>([["zero", 0],
  ...[ONES, NTH].flatMap((list) => list.map((word, index) => [word, index + 1] as const)),
  ...[TEENS, TEENTH].flatMap((list) => list.map((word, index) => [word, index + 10] as const)),
  ...[TENS, TENTH].flatMap((list) => list.map((word, index) => [word, (index + 2) * 10] as const)),
]);
const any = (...lists: string[][]) => `(?:${lists.flat().sort((a, b) => b.length - a.length).join("|")})`;
/** Up to ninety-nine, then with hundreds and thousands in front of it. */
const SMALL = `(?:${any(TENS)}(?:[\\s-]${any(ONES, NTH)})?|${any(["zero"], ONES, NTH, TEENS, TEENTH, TENTH)})`;
const LARGE = `(?:${SMALL}[\\s-]+)?${any(Object.keys(SIZES))}`;
const SPELLED = new RegExp(`\\b(?:${LARGE}(?:\\s+and\\s+|[\\s-]+))*(?:${LARGE}(?:th)?|${SMALL})\\b`, "gi");
const DIGITS = /\d+(?:[.,:]\d+)*(?:(?:[kKMB]|bn)\b|\s?(?:hundred|thousand|million|billion|bn)\b)?/g;
/** Ways of speaking, not facts. */
const SAYINGS = /\b(?:24\/7|1:1)\b/g;

function spelled(words: string) {
  let [total, part] = [0, 0];
  for (const word of words.toLowerCase().split(/[\s-]+/)) {
    const size = SIZES[word.replace(/th$/, "")];
    if (size < 1_000) part = (part || 1) * size;
    else if (size) [total, part] = [total + (part || 1) * size, 0];
    else part += VALUES.get(word) ?? 0;
  }
  return total + part;
}
/** The same amount always reads the same: 1,204 and 1204, 10.50 and 10.5, 04 and 4, 9:00 and 9, 12k and 12 thousand. */
function plain(token: string) {
  const [, digits, unit] = /^([\d.,:]+)\s?(.*)$/.exec(token)!;
  if (/^\d+(?::\d+)+$/.test(digits)) return digits.replace(/^0(?=\d)/, "").replace(/:00$/, "");
  const amount = Number(digits.replace(/,(?=\d{3}(?:\D|$))/g, ""));
  // Something like a version number. It only equals itself.
  if (Number.isNaN(amount)) return digits;
  const size = unit ? SIZES[unit.toLowerCase()] ?? SHORT[unit.toLowerCase()] : 1;
  return String(Number((amount * size).toPrecision(12)));
}

/** Every number written in digits, in one way of writing each. */
export const numbersIn = (text: string) => new Set((text.replace(SAYINGS, " ").match(DIGITS) ?? []).map(plain));
/** The ones in words too: twelve weeks, the first try, two hundred and fourteen. */
export const amountsIn = (text: string) => new Set([...numbersIn(text), ...(text.match(SPELLED) ?? []).map((words) => String(spelled(words)))]);

const decimals = (number: string) => /^\d+\.(\d+)$/.exec(number)?.[1].length ?? 0;
/** Whether a number is one of these, or one of them rounded: 58 for 58.33. */
export const isAmong = (number: string, known: ReadonlySet<string>) => known.has(number) ||
  [...known].some((exact) => Number(exact).toFixed(decimals(number)) === number);
