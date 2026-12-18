// @vitest-environment node
import { expect, it, vi } from "vitest";
import { watchUpstream } from "../../../scripts/humanizer-upstream.mjs";

const repo = "invented/reviewer";
const sha = "a".repeat(40), head = "b".repeat(40);
const config = { upstream: [{ repo, sha }], ignored: ["other/ignored"] };
const title = "Humanizer upstream: " + repo;
const label = "humanizer-upstream";

async function run({ changed = false, existing = false, candidates = false } = {}) {
  const writes: { method: string; url: string; body: Record<string, unknown> }[] = [];
  const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    if (init.method !== "GET") {
      writes.push({ method: init.method!, url: pathname, body: JSON.parse(String(init.body)) });
      return Response.json({});
    }
    if (pathname === "/repos/" + repo) return Response.json({ default_branch: "trunk" });
    if (pathname.endsWith("/commits/trunk")) return Response.json({ sha: changed ? head : sha });
    if (pathname.endsWith("/compare/" + sha + "..." + head)) return Response.json({ files: [{ filename: "new-rule.md" }] });
    if (pathname.endsWith("/issues")) {
      expect(searchParams.get("labels")).toBe(label);
      expect(searchParams.get("state")).toBe("open");
      return Response.json(existing ? [{ number: 7, title }, { number: 8, title: "Humanizer upstream: new candidates" }] :
        [{ number: 1, title, pull_request: {} }]);
    }
    if (pathname.endsWith("/labels/" + label)) return Response.json({ name: label });
    if (pathname === "/search/repositories") {
      expect(searchParams.get("q")).toBe("topic:ai-humanizer stars:>1000");
      return Response.json({ items: [repo, "Other/Ignored", ...(candidates ? ["invented/new"] : [])].map(full_name => ({ full_name })) });
    }
    throw new Error(url);
  });
  await watchUpstream({ config, repository: "test/project", token: "mock", fetchImpl });
  return writes;
}

it("leaves unchanged pins and ignored candidates alone", async () => {
  expect(await run()).toEqual([]);
});

it.each([true, false])("maintains one issue for changed files, existing=%s", async existing => {
  const writes = await run({ changed: true, existing });
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    url: "/repos/test/project/issues" + (existing ? "/7" : ""), method: existing ? "PATCH" : "POST",
    body: { body: expect.stringContaining("https://github.com/" + repo + "/compare/" + sha + "..." + head) },
  });
  expect(writes[0].body.body).toContain("new-rule.md");
  if (!existing) expect(writes[0].body).toMatchObject({ title, labels: [label] });
});

it.each([true, false])("consolidates unreviewed candidates only, existing=%s", async existing => {
  const writes = await run({ candidates: true, existing });
  expect(writes).toHaveLength(1);
  expect(writes[0].url).toBe("/repos/test/project/issues" + (existing ? "/8" : ""));
  expect(writes[0].body.body).toContain("invented/new");
  expect(writes[0].body.body).not.toMatch(/other\/ignored|invented\/reviewer/i);
});

it("creates a missing label once and finds an existing issue beyond the first page", async () => {
  const writes: string[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    if (init.method !== "GET") {
      writes.push(init.method + " " + pathname);
      return Response.json({});
    }
    if (pathname.endsWith("/issues")) return Response.json(searchParams.get("page") === "1"
      ? Array.from({ length: 100 }, (_, index) => ({ number: index + 1, title: "Other " + index }))
      : [{ number: 101, title }]);
    if (pathname.endsWith("/labels/" + label)) return new Response(null, { status: 404 });
    if (pathname === "/repos/" + repo) return Response.json({ default_branch: "next/trunk" });
    if (pathname.endsWith("/commits/next%2Ftrunk")) return Response.json({ sha: head });
    if (pathname.includes("/compare/")) return Response.json({ files: [] });
    if (pathname === "/search/repositories") return Response.json({ items: [{ full_name: "new/candidate" }] });
    throw new Error(url);
  };
  await watchUpstream({ config, repository: "test/project", token: "mock", fetchImpl });
  expect(writes).toEqual(["PATCH /repos/test/project/issues/101", "POST /repos/test/project/labels", "POST /repos/test/project/issues"]);
});
