import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { holdsGrant, parseGrants } from "../accessGrants";

const entry = {
  subject: "user_fixture",
  capability: "source:github-import",
  scope: "Example-Org/Notes",
} as const;
describe("deployment grants", () => {
  it("matches an exact subject and repository, ignoring case only for the repository", () => {
    const parsed = parseGrants(JSON.stringify([entry]));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error("valid grant rejected");
    for (const scope of ["example-org/notes", "EXAMPLE-ORG/Notes"]) {
      expect(
        holdsGrant(parsed.grants, entry.subject, entry.capability, scope),
      ).toBe(true);
    }
    for (const scope of [
      "example-org/other",
      "example-org",
      "*",
      "example-org/notes/",
    ]) {
      expect(
        holdsGrant(parsed.grants, entry.subject, entry.capability, scope),
      ).toBe(false);
    }
    expect(
      holdsGrant(parsed.grants, "USER_FIXTURE", entry.capability, entry.scope),
    ).toBe(false);
  });
});

it.each([
  undefined,
  "",
  " ",
  "garbage",
  "{}",
  ...[
    null,
    { scope: "corvo" },
    { ...entry, capability: "owner" },
    { ...entry, extra: true },
    ...[
      "repo",
      "*",
      "owner/*",
      "owner/..",
      "a/b/c",
      "owner/a%2fb",
      "owner /a",
    ].map((scope) => ({ ...entry, scope })),
    { ...entry, subject: "*" },
    { ...entry, scope: "missing", capability: "voice:edit" },
  ].map((bad) => JSON.stringify([entry, bad])),
])("rejects the entire malformed setting %s", (raw) => {
  expect(parseGrants(raw)).toEqual({ ok: false });
});

it("does not delegate other brands or capabilities", () => {
  const input = [
    { subject: entry.subject, capability: "voice:edit", scope: "corvo" },
  ] as const;
  expect(holdsGrant(input, entry.subject, "voice:edit", "corvo")).toBe(true);
  expect(holdsGrant(input, entry.subject, "voice:edit", "personal")).toBe(
    false,
  );
  expect(holdsGrant(input, entry.subject, "accounts:manage", "corvo")).toBe(
    false,
  );
});

it("reads deployment configuration only in the server-side grant module", () => {
  const readers = [
    "app",
    "components",
    "lib",
    "convex",
    "scripts",
    "test-support",
    ".",
  ].flatMap((root) =>
    readdirSync(root, {
      recursive: root !== ".",
      encoding: "utf8",
      withFileTypes: true,
    })
      .filter(
        (f) =>
          f.isFile() &&
          /\.[cm]?[jt]sx?$/.test(f.name) &&
          !f.name.includes(".test.") &&
          !f.parentPath.includes("__tests__"),
      )
      .map((f) => f.parentPath + "/" + f.name)
      .filter((file) =>
        readFileSync(file, "utf8").includes("RESONATE_ACCESS_GRANTS"),
      ),
  );
  expect(readers).toEqual(["convex/accessGrants.ts"]);
});
