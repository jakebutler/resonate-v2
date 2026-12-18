import { describe, expect, it } from "vitest";
import { findLocalPaths, hasLocalPath } from "../localPath";
import { checkReturnedCitations, findSecrets, passageEligibility } from "../sourceSafety";

const key = "ghp_inventedFixture000000";

it.each(["github_pat_", "sk_live_", "rk_live_"])("refuses a bare %s credential without an assignment", prefix => {
  const secret = prefix + "fixtureCredential_1234567890";
  const findings = findSecrets("Issue comment: " + secret);
  expect(findings.length).toBeGreaterThan(0);
  expect(JSON.stringify(findings)).not.toContain(secret);
});

describe("local references", () => {
  it.each([
    "/Users/kim", "/Users/kim/notes.md", "/home/jan", "/home/jan/.config",
    "/Volumes/backup", "/private/", "/private/tmp/notes", "~/work", "~/.ssh",
    "D:\\Work\\draft.md", "c:/work/draft.md", "Z:\\", "\\\\server\\share\\file",
    "//server/share/folder", "file:///home/kim", "file://server/share",
    "localhost", "LOCALHOST:3456", "http://localhost:90/posts",
    "/Users/李", "/home/$USER", "~/@work", "file://", "http://name@localhost:80",
    "https://LocalHost/home/jan", "localhost/dev", "http://localhost",
  ])("matches %s by itself and inside Markdown, code and punctuation", (path) => {
    for (const text of [path, "[note](" + path + ")", "`" + path + "`", "📘 “" + path + "”,", "see: '" + path + "'."]) {
      const start = text.indexOf(path);
      expect(hasLocalPath(text)).toBe(true);
      expect(findLocalPaths(text)).toEqual([{
        kind: /localhost/i.test(path) ? "localhost" : expect.any(String),
        start, end: start + path.length,
      }]);
    }
  });

  it.each([
    "notlocalhost.example", "localhost.example", "dev.localhost", "localhostish",
    "foo-localhost", "xlocalhost", "~/", "~/ ", "~/)", "~/.", "/home/", "/Users/", "/Volumes/",
    "https://example.org/home/kim", "https://remote.example/a/home/kim/file",
    "https://example.org/Users/jan", "https://example.org/private/notes",
    "https://example.org/localhost", "https://notlocalhost.example/home/dev",
    "[remote](https://site.example/home/about)", "wordC:/folder", "profile://host/share",
  ])("ignores %s", (text) => {
    expect(hasLocalPath(text)).toBe(false);
    expect(findLocalPaths(text)).toEqual([]);
  });

  it("reports distinct matches in JS index order without trailing punctuation", () => {
    const text = "🔔 (/home/kim), localhost:9000. Next: ~/a!";
    expect(findLocalPaths(text).map(({ start, end }) => text.slice(start, end)))
      .toEqual(["/home/kim", "localhost:9000", "~/a"]);
  });
});

describe("passageEligibility", () => {
  const passage = { text: "Public copy", provenance: "Notes", reviewState: "accepted", sensitivity: "public-safe" };

  it.each([
    [{ reviewState: "flagged" }, "not-accepted"],
    [{ reviewState: "excluded" }, "not-accepted"],
    [{ sensitivity: "internal-only" }, "internal"],
    [{ text: "see /Volumes/work" }, "local-path"],
    [{ provenance: "https://localhost/notes" }, "local-path"],
    [{ text: key }, "secret"],
    [{ provenance: key }, "secret"],
  ] as const)("rejects %j with reason %s", (override, reason) => {
    expect(passageEligibility({ ...passage, ...override })).toEqual({ eligible: false, reason });
  });

  it("never leaks an earlier secret into a later finding's preview", () => {
    const findings = findSecrets("notes\n" + key + " password=anotherFakePassword");
    expect(findings).toHaveLength(2);
    expect(findings[0]).toMatchObject({ kind: "github token", line: 2 });
    for (const { preview } of findings) {
      expect(preview).toContain("[redacted]");
      expect(preview).not.toMatch(/ghp_|invented|anotherFake/);
    }
  });
});

it("retains only returned citations in first-use order, or names the first outside the offer", () => {
  expect(checkReturnedCitations(["b", "b", "a"], ["a", "b", "c"])).toEqual({ ok: true, citations: ["b", "a"] });
  expect(checkReturnedCitations(["a", "missing", "other"], ["a"])).toEqual({
    ok: false, reason: expect.stringMatching(/missing/),
  });
});
