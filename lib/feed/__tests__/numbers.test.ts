import { describe, expect, it } from "vitest";
import { amountsIn, claimsIn, isAmong, numbersIn } from "../numbers";

const digits = (text: string) => [...numbersIn(text)];
const amounts = (text: string) => [...amountsIn(text)];

describe("numbers in digits", () => {
  it("read the same however they are written", () => {
    expect(digits("1,204 and 10.50 and 3.0, at 9:30, on 2025-03-04")).toEqual(["1204", "10.5", "3", "9:30", "2025", "4"]);
    expect(digits("9:00 or 09:00, 12k, 12K, 12,000 and 12 thousand")).toEqual(["9", "12000"]);
    expect(digits("$1.5M, 1.5 million, 1,500,000 and 2bn")).toEqual(["1500000", "2000000000"]);
    expect(digits("the 1st, the 2nd, 10x, 17% and v2")).toEqual(["1", "2", "10", "17"]);
    expect(digits("from 10-12 weeks to 10–12")).toEqual(["10", "12"]);
    expect(digits("0.1 + 0.2, and 1.2.3")).toEqual(["0.1", "0.2", "1.2.3"]);
  });
  it("keep a value apart from the same digits with another size", () => {
    expect(numbersIn("12k").has("12")).toBe(false);
    expect(digits("5 meters, 5 kilos, 5 b")).toEqual(["5"]);
  });
  it("know short amounts of money", () => {
    expect(digits("$12m, $12 m, €12M, £12 million, USD 12m and 12mn")).toEqual(["12000000", "12"]);
    expect(digits("€3.5b and 3,500,000,000")).toEqual(["3500000000"]);
    expect(digits("$12")).toEqual(["12"]);
    // Without money it may be a length or a time. In the material it counts as both.
    expect(digits("12m deep")).toEqual(["12"]);
    expect(amounts("12m users")).toEqual(["12", "12000000"]);
    expect(isAmong("12", amountsIn("a round of $12m"))).toBe(false);
  });
  it("are no facts in a saying", () => expect(digits("open 24/7, and 1:1")).toEqual([]));
});

describe("numbers in words", () => {
  it.each([
    ["twelve weeks", "12"], ["the first try", "1"], ["Twenty-five people", "25"], ["the twenty-first day", "21"], ["a hundred boats", "100"],
    ["two hundred and fourteen entries", "214"], ["two thousand twenty-five", "2025"], ["one thousand two hundred", "1200"], ["ninety percent", "90"],
    ["two dozen", "24"], ["a dozen", "12"], ["three million", "3000000"], ["the fortieth", "40"], ["the hundredth", "100"], ["zero", "0"],
  ])("%s", (text, amount) => expect(amounts(text)).toEqual([amount]));
  it("are no second number behind digits", () => {
    expect(amounts("$12 million, 3 thousand and 2 dozen")).toEqual(["12000000", "3000", "24"]);
    expect(amounts("a 12-million budget")).toEqual(["12000000"]);
    expect(amounts("12 of one hundred")).toEqual(["12", "100"]);
  });
  it("stay two numbers when they are two", () => {
    expect(amounts("two and three weeks")).toEqual(["2", "3"]);
    expect(amounts("one, two")).toEqual(["1", "2"]);
    expect(amounts("tension, someone, often, stone")).toEqual([]);
  });
  it("are a claim only when they are large and exact", () => {
    expect([...claimsIn("Three things, the first of twelve, a thousand cuts, a hundred times, dozens")]).toEqual([]);
    expect([...claimsIn("seventy-five weeks, two hundred boats, thirteen, and 3")]).toEqual(["3", "75", "200", "13"]);
  });
});

it("may be rounded, but not made more exact or changed", () => {
  const known = amountsIn("from 58.33% to 83.67%, in 12 weeks and 2.5 hours");
  for (const [number, is] of [["58", true], ["58.3", true], ["84", true], ["83", false], ["59", false], ["58.34", false], ["12.1", false], ["3", true], ["12", true]] as const)
    expect([number, isAmong(number, known)]).toEqual([number, is]);
  expect(isAmong("1", amountsIn("version 1.2.3"))).toBe(false);
});
