import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const subject = "user_reader";
const brandId = "corvo";
const routes = [
  { repo: "Cloud-Puff/Paper-Toys", slot: "TOYS" },
  { repo: "kite-club/paper-toys", slot: "KITES" },
];
const grants = routes.map(({ repo }) => ({ subject, capability: "source:github-import", scope: repo }));
const network = vi.fn<typeof fetch>();
const issue = { body: "A measured improvement.", title: "Results", comments: 1, user: null, created_at: "2026-01-10T12:00:00Z" };
const setting = "GITHUB_SOURCE_REPOSITORIES";

beforeEach(() => {
  vi.stubEnv("RESONATE_ACCESS_GRANTS", JSON.stringify(grants));
  vi.stubEnv(setting, JSON.stringify(routes));
  vi.stubEnv("GITHUB_SOURCE_TOKEN_TOYS", "example-toys-token");
  vi.stubEnv("GITHUB_SOURCE_TOKEN_KITES", "example-kites-token");
  vi.stubEnv("GITHUB_SOURCE_TOKEN", "example-legacy-token");
  vi.stubEnv("GITHUB_TOKEN", "example-write-token");
  network.mockReset().mockImplementation(async url =>
    Response.json(String(url).includes("/comments?") ? [issue] : issue));
  vi.stubGlobal("fetch", network);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function fixture() {
  const t = convexTest(schema, modules);
  await t.run(ctx => ctx.db.insert("v2BrandMemberships", {
    brandId, userId: subject, role: "owner", createdAt: 1, updatedAt: 1,
  }));
  const read = (repo = "cloud-puff/paper-toys") => t.withIdentity({ subject })
    .action(api.githubSources.importIssue, { brandId, url: `https://github.com/${repo}/issues/42` });
  const stored = () => t.run(async ctx => Promise.all([
    ctx.db.query("corpora").collect(), ctx.db.query("corpusDocuments").collect(),
    ctx.db.query("corpusExcerpts").collect(), ctx.db.query("v2AuditEvents").collect(),
  ]));
  return { read, stored };
}

it("uses the exact repository's token on the issue and every comment request, including after rotation", async () => {
  const f = await fixture();
  const a = await f.read();
  const b = await f.read("KITE-Club/Paper-Toys");
  vi.stubEnv("GITHUB_SOURCE_TOKEN_TOYS", "example-rotated-token");
  const c = await f.read();
  expect([a.ok, b.ok, c.ok]).toEqual([true, true, true]);
  expect(network.mock.calls.map(([, init]) => new Headers(init?.headers).get("authorization"))).toEqual(
    ["toys", "kites", "rotated"].flatMap(slot => Array(2).fill(`Bearer example-${slot}-token`)),
  );
  expect(JSON.stringify([a, b, c, await f.stored()])).not.toMatch(/example-\w+-token/);
});

it.each([
  ["blank", " "],
  ["malformed JSON", "{"],
  ["wrong shape", "{}"],
  ["empty", "[]"],
  ["a sibling repository", JSON.stringify([{ repo: "cloud-puff/other", slot: "TOYS" }])],
  ["duplicate regardless of case", JSON.stringify([...routes, { repo: "cloud-puff/PAPER-TOYS", slot: "KITES" }])],
  ["a wildcard", JSON.stringify([...routes, { repo: "cloud-puff/*", slot: "TOYS" }])],
  ["a malformed slot", JSON.stringify([{ ...routes[0], slot: "../GITHUB_TOKEN" }])],
  ["extra fields", JSON.stringify([{ ...routes[0], token: "example-inline-token" }])],
])("fails closed for %s without trying the legacy or publishing token", async (_, value) => {
  const f = await fixture();
  vi.stubEnv(setting, value);
  expect(await f.read()).toMatchObject({ ok: false, reason: "not-set-up" });
  expect(network).not.toHaveBeenCalled();
  expect(await f.stored()).toEqual([[], [], [], []]);
});

it("keeps access grants independent of token selection and refuses a missing or blank slot", async () => {
  const f = await fixture();
  vi.stubEnv("RESONATE_ACCESS_GRANTS", JSON.stringify([grants[1]]));
  expect(await f.read()).toMatchObject({ ok: false, reason: "no-access" });
  vi.stubEnv("RESONATE_ACCESS_GRANTS", JSON.stringify(grants));
  for (const value of [undefined, "   "]) {
    vi.stubEnv("GITHUB_SOURCE_TOKEN_TOYS", value);
    expect(await f.read()).toMatchObject({ ok: false, reason: "not-set-up" });
  }
  expect(network).not.toHaveBeenCalled();
  expect(await f.stored()).toEqual([[], [], [], []]);
});

it("never retries a rejected credential with another repository's token", async () => {
  const f = await fixture();
  network.mockResolvedValueOnce(new Response("example-toys-token", { status: 403 }));
  const result = await f.read();
  expect(result).toMatchObject({ ok: false, reason: "cannot-read" });
  expect(JSON.stringify(result)).not.toContain("example-toys-token");
  expect(network).toHaveBeenCalledTimes(1);
  expect(new Headers(network.mock.calls[0][1]?.headers).get("authorization")).toBe("Bearer example-toys-token");
  expect(await f.stored()).toEqual([[], [], [], []]);
});
