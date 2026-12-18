import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { assertPublishable, extractSourceMarkers, findUnpublishable } from "../publishableText";

const a = "corpus://ink/notes#excerpt-1";
const b = "corpus://ink/notes#excerpt-2";

describe("extractSourceMarkers", () => {
  it.each([
    ["[" + a + "] Ink dries.", "Ink dries.", [a]],
    ["Ink  [" + a + "]  dries.", "Ink dries.", [a]],
    ["Ink dries. [" + a + "]", "Ink dries.", [a]],
    ["Ink dries [" + a + "], then sets [" + b + "]!", "Ink dries, then sets!", [a, b]],
    ["Ink\n [" + a + "] \ndries", "Ink\ndries", [a]],
    ["Ink\r\n[" + a + "]\r\ndries", "Ink\r\ndries", [a]],
    ["Ink\n[" + b + "]", "Ink", [b]],
    ["[" + b + "]", "", [b]],
    ["Ink [" + b + ", " + a + "][" + b + "].", "Ink.", [b, a]],
    ["Ink [" + b + ";" + a + "].", "Ink.", [b, a]],
    ["Ink [" + a + " " + b + "].", "Ink.", [a, b]],
    ["    code  block\n\nInk [" + a + "].", "    code  block\n\nInk.", [a]],
  ] as const)("cleans %s once", (input, cleanText, citations) => {
    expect(extractSourceMarkers(input)).toEqual({ cleanText, citations });
    expect(extractSourceMarkers(cleanText)).toEqual({ cleanText, citations: [] });
  });

  it.each([
    a, "[EVIDENCE: " + a + "]", "[SOURCE: [" + a + "]]", "[[" + a + "]]",
    "[corpus://ink/notes#excerpt-0]", "[" + a + ", missing]", "[" + a + ",]",
    "[corpus://ink/two words#excerpt-1]", "[" + b + " extra]",
  ])("preserves and reports %s", (cleanText) => {
    expect(extractSourceMarkers(cleanText)).toEqual({ cleanText, citations: [] });
    expect(findUnpublishable(cleanText)).toMatchObject([{ kind: "source-marker" }]);
  });
});

describe("findUnpublishable", () => {
  it.each([
    ["source-marker", "CORPUS://hidden"],
    ["unfilled-placeholder", "{{hidden value}}"],
    ["local-path", "/Users/hidden/notes.md"],
    ["local-path", "file:///home/hidden/file"],
    ["local-path", "//hidden/share/file"],
    ["private-address", "localhost"],
    ["private-address", "http://localhost:8000/hidden"],
    ["private-address", "//192.168.1.1/hidden"],
    ["private-address", "[link](https://127.0.0.4:8080/hidden)"],
    ["private-address", "http://10.1.2.3"],
    ["private-address", "https://127.1!"],
    ["private-address", "https://127.0.0.1:8000."],
    ["private-address", "https://[::1]."],
    ["private-address", "https://guest:secret@172.16.0.1:9000/hidden"],
    ["private-address", "https://172.31.255.254"],
    ["private-address", "https://[::1]/hidden"],
    ["private-address", "http://[fd01::2]"],
    ["private-address", "http://[::ffff:192.168.1.1]"],
    ["internal-link", "t3-thread://hidden"],
  ])("reports %s once for %s", (kind, text) => {
    const findings = findUnpublishable(text);
    expect(findings).toMatchObject([{ kind }]);
    expect(findings[0]!.preview.length).toBeLessThanOrEqual(40);
    expect(findings[0]!.preview).not.toContain("hidden");
  });

  it.each([
    "https://example.org/Users/jan", "https://example.org/localhost", "localhost.example",
    "docs/guide.md", "~$40", "https://172.32.0.1", "https://8.8.8.8",
    "https://10.example.org", "https://127.notes.example", "https://[::ffff:8.8.8.8]",
    "10.2.3.4", "{example}", "corpus of notes", "t3-thread notes", "[SOURCE: count]",
  ])("allows %s", (text) => expect(findUnpublishable(text)).toEqual([]));

  it("keeps separate matches in reading order and redacts the entire error", () => {
    expect(findUnpublishable("localhost /home/hidden localhost").map(f => f.kind))
      .toEqual(["private-address", "local-path", "private-address"]);
    let error: unknown;
    try {
      assertPublishable({
        title: "{{hidden}}", content: "t3-thread://hidden " + a, comment: undefined,
      });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConvexError);
    expect(error).toMatchObject({ data: {
      code: "UNPUBLISHABLE_TEXT",
      findings: [
        { field: "title", kind: "unfilled-placeholder" },
        { field: "content", kind: "internal-link" },
        { field: "content", kind: "source-marker" },
      ],
    } });
    expect(JSON.stringify(error)).not.toMatch(/hidden|ink\/notes/);
    expect(() => assertPublishable({ title: "Ink", content: "Dry." })).not.toThrow();
  });
});

it("does not let an unfinished bracket swallow a later standalone marker", () => {
  expect(extractSourceMarkers("Part [1 of 3\nInk [" + a + "].")).toEqual({
    cleanText: "Part [1 of 3\nInk.", citations: [a],
  });
});
