import { expect, it } from "vitest";
import { corvoWritingIssue } from "../corvoWriting";
import { checkSequence } from "../sequenceChecks";

const part = { partId: "one", seq: 1, title: "A test", content: "We tried the change.", citations: [] };
const context = { sourced: false, brandId: "corvo" };

it.each(["Game-Changing", "game changer", "game‑changers", "GAME—CHANGING", "game**changer**", "game\u200bchanger"])("blocks %s in Corvo copy only", content => {
  expect(corvoWritingIssue("lower-db", content)).toBeNull();
  expect(corvoWritingIssue("personal", content)).toMatchObject({ blocks: false });
  for (const field of ["title", "content", "firstComment"]) {
    expect(checkSequence([{ ...part, [field]: content }], context)).toMatchObject({
      blocked: true, notes: [{ code: "brand-language", blocks: true }],
    });
  }
});

it("offers an edit for jargon and leaves plain prose alone", () => {
  expect(corvoWritingIssue("corvo", "We are leveraging this.")).toMatchObject({ blocks: false, message: expect.stringContaining("using") });
  expect(corvoWritingIssue("corvo", "Using a different tool cut the wait by half.")).toBeNull();
});
