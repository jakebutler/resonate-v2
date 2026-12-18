import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { it, expect } from "vitest";

it("keeps the only application submit behind the eligible claim", () => {
  const calls: string[] = [];
  const paths = ["app", "components", "convex", "lib", "scripts"].flatMap(
    (root) =>
      readdirSync(root, { recursive: true }).map((file) => root + "/" + file),
  );
  for (const path of paths) {
    if (
      !/\.[cm]?[jt]sx?$/.test(path) ||
      /__tests__|\.test\.|_generated/.test(path)
    )
      continue;
    const source = readFileSync(path, "utf8");
    if (/\b(?:bufferProviderAdapter|adapterForProvider)\b/.test(source)) {
      expect([
        "lib/providerAdapters.ts",
        "convex/bufferLive.ts",
        "scripts/buffer-live-validation.mjs",
        "scripts/cutover-smoke.mjs",
        "app/api/providers/validate/route.ts",
      ]).toContain(path);
    }
    for (const match of source.matchAll(
      /(?:\.\s*submit|\[\s*["']submit["']\s*\])\s*\(/g,
    )) {
      if (
        path === "scripts/zernio-live-validation.mjs" &&
        source.slice(0, match.index).endsWith("zernioProviderAdapter")
      )
        continue;
      calls.push(path);
    }
  }
  expect(calls.sort()).toEqual([
    "convex/bufferLive.ts",
    "scripts/buffer-live-validation.mjs",
  ]);
  const live = readFileSync("convex/bufferLive.ts", "utf8");
  expect(live).toMatch(
    /const claimed = await ctx\.runMutation\(\s*internal\.publishing\.claimBufferSubmission,[\s\S]*?if \(!claimed\.eligible\) \{[\s\S]*?return \{\s*submitted: false,[\s\S]*?bufferProviderAdapter\.submit\(claimed\.submission,/,
  );
});
it("keeps the reviewed standalone validation send synthetic", () => {
  const script = readFileSync(
    "scripts/buffer-live-validation.mjs",
    "utf8",
  ).replaceAll("\r\n", "\n");
  expect(script).toContain("content: `[B.4 validation ${stamp}] test`");
  expect(script).toContain("const stamp = formatValidationStamp();");
  // Any change, including a new input or a mutation before submit, needs a fresh review.
  expect(createHash("sha256").update(script).digest("hex")).toBe(
    "5acd97a137dcdca876df81e097688eadb86b70ec67139d2232b528b4ee679560",
  );
});
