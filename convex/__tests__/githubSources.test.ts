import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { expectGrantEnforced } from "./helpers/grantContract";

const modules = import.meta.glob("../**/*.ts");
const subject = "user_granted";
const capability = "source:github-import";
const scope = "cloud-puff/paper-toys";
const setting = "RESONATE_ACCESS_GRANTS";
const token = "invented-bearer-marker";
const grant = { subject, capability, scope };
const brandId = "corvo" as const;
const args = { brandId, url: "https://github.com/Cloud-Puff/Paper-Toys/issues/42#anything" };
const issue = {
  title: "PRIVATE_TITLE", body: "PRIVATE_BODY", created_at: "2026-04-20T12:00:00Z",
  user: { login: "invented-author" }, comments: 1,
};
const comment = { body: "PRIVATE_COMMENT", created_at: "2026-04-21T12:00:00Z", user: { login: "invented-reader" } };
const leakage = /PRIVATE_TITLE|PRIVATE_BODY|PRIVATE_COMMENT|invented-bearer-marker|PRIVATE_RESPONSE/;
const secret = "ghp_" + "inventedtestvalue12345";
const network = vi.fn<typeof fetch>();
const logs = vi.fn();
const noAccess = { ok: false, reason: "no-access", message: "You don't have access to import from cloud-puff/paper-toys." };
const cannotRead = { ok: false, reason: "cannot-read", message: "Resonate could not read cloud-puff/paper-toys. Check that the source token can read that repository and that the issue exists." };
const limited = { ok: false, reason: "rate-limited", message: "GitHub is limiting requests right now. Try again in a few minutes." };
const moved = { ok: false, reason: "moved", message: "GitHub answered with a redirect for cloud-puff/paper-toys. Paste the issue's current link." };

beforeEach(() => {
  logs.mockReset();
  for (const method of ["debug", "info", "log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(logs);
  vi.stubEnv(setting, JSON.stringify([grant]));
  vi.stubEnv("GITHUB_SOURCE_REPOSITORIES", undefined);
  vi.stubEnv("GITHUB_SOURCE_TOKEN", token);
  vi.stubEnv("GITHUB_TOKEN", "unrelated-fixture");
  network.mockReset().mockImplementation(async input => Response.json(String(input).includes("/comments?") ? [comment] : issue));
  vi.stubGlobal("fetch", network);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  expect(JSON.stringify(logs.mock.calls)).not.toMatch(leakage);
  for (const [url, init] of network.mock.calls) {
    expect(String(url)).toMatch(/^https:\/\/api\.github\.com\/repos\/Cloud-Puff\/Paper-Toys\/issues\/42(?:$|\/comments\?per_page=25&page=[1-4]$)/);
    expect(init?.redirect).toBe("manual");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer " + token);
    expect(headers.get("accept")).toBe("application/vnd.github+json");
    expect(headers.get("user-agent")).toBeTruthy();
  }
});

async function fixture() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject });
  const memberships = await t.run(async ctx => Promise.all([subject, "user_ungranted"].map(userId =>
    ctx.db.insert("v2BrandMemberships", { userId, brandId, role: "owner", createdAt: 1, updatedAt: 1 }))));
  const rows = () => t.run(async ctx => ({
    sources: await ctx.db.query("corpora").collect(), documents: await ctx.db.query("corpusDocuments").collect(),
    excerpts: await ctx.db.query("corpusExcerpts").collect(), audit: await ctx.db.query("v2AuditEvents").collect(),
  }));
  const run = (actor = subject, input = args) => t.withIdentity({ subject: actor }).action(api.githubSources.importIssue, input);
  const empty = async () => expect(await rows()).toEqual({ sources: [], documents: [], excerpts: [], audit: [] });
  return { user, rows, run, t, empty, membership: memberships[0] };
}

it("checks identity, membership, syntax, repository grant and dedicated token in order", async () => {
  const f = await fixture();
  vi.stubEnv(setting, "[]");
  vi.stubEnv("GITHUB_SOURCE_TOKEN", undefined);
  const invalid = { ...args, url: "https://other.invalid" };
  await expect(f.t.action(api.githubSources.importIssue, invalid)).rejects.toThrow("Unauthorized");
  await expect(f.run("stranger", invalid)).rejects.toThrow("Brand access denied");
  expect(await f.run(subject, invalid)).toEqual({ ok: false, reason: "not-an-issue-link", message: "That is not a GitHub issue link. It should look like https://github.com/owner/repo/issues/42." });
  expect(await f.run()).toEqual(noAccess);
  vi.stubEnv(setting, JSON.stringify([grant]));
  for (const value of [undefined, "  "]) {
    vi.stubEnv("GITHUB_SOURCE_TOKEN", value);
    expect(await f.run()).toEqual({ ok: false, reason: "not-set-up", message: "GitHub sources are not set up on this server." });
  }
  expect(network).not.toHaveBeenCalled();
  await f.empty();
});

it("requires a current exact grant, even for a brand owner", async () => {
  const stored = vi.fn();
  await expectGrantEnforced({ capability, scope, spies: [network, stored], run: async actor => {
    const f = await fixture();
    const result = await f.run(actor);
    const rows = await f.rows();
    if (rows.sources.length) stored();
    if (!result.ok) {
      expect(result).toEqual(noAccess);
      await f.empty();
      throw new Error("GRANT_REQUIRED");
    }
  } });
  const f = await fixture();
  vi.stubEnv(setting, JSON.stringify([{ ...grant, scope: "cloud-puff/wrong" }]));
  expect(await f.run()).toEqual(noAccess);
  expect(network).not.toHaveBeenCalled();
  await f.empty();
});

it.each(["grant", "membership"])("rechecks %s in the write transaction", async kind => {
  const f = await fixture();
  network.mockImplementationOnce(async () => {
    if (kind === "grant") vi.stubEnv(setting, "[]");
    else await f.t.run(ctx => ctx.db.delete(f.membership));
    return Response.json({ ...issue, comments: 0 });
  });
  if (kind === "grant") expect(await f.run()).toEqual(noAccess);
  else await expect(f.run()).rejects.toThrow("Brand access denied");
  expect(network).toHaveBeenCalledTimes(1);
  await f.empty();
});

it.each([
  [301, moved], [302, moved], [307, moved], [399, moved], [401, cannotRead], [403, cannotRead],
  [404, cannotRead], [429, limited], [403, limited], [500, cannotRead],
] as const)("refuses HTTP %i without reading details or following Location", async (status, refusal) => {
  const f = await fixture();
  network.mockResolvedValueOnce(new Response("PRIVATE_RESPONSE", { status, headers: {
    Location: "https://other.invalid", "X-RateLimit-Remaining": refusal === limited ? "0" : "5",
  } }));
  expect(await f.run()).toEqual(refusal);
  expect(network).toHaveBeenCalledTimes(1);
  await f.empty();
});

it("refuses a pull_request field by presence", async () => {
  const f = await fixture();
  network.mockResolvedValueOnce(Response.json({ ...issue, pull_request: null }));
  expect(await f.run()).toEqual({ ok: false, reason: "pull-request", message: "That number is a pull request. Paste an issue link." });
  expect(network).toHaveBeenCalledTimes(1);
  await f.empty();
});

it("contains malformed responses, network errors and redirects on comment pages", async () => {
  const f = await fixture();
  network.mockRejectedValueOnce(new Error("PRIVATE_RESPONSE " + token))
    .mockResolvedValueOnce(new Response("PRIVATE_RESPONSE"))
    .mockResolvedValueOnce(Response.json({ ...issue, comments: -1 }))
    .mockResolvedValueOnce(Response.json(issue)).mockResolvedValueOnce(Response.json([{ body: "PRIVATE_RESPONSE" }]))
    .mockResolvedValueOnce(Response.json(issue)).mockResolvedValueOnce(new Response(null, { status: 303 }));
  for (const expected of [cannotRead, cannotRead, cannotRead, cannotRead, moved]) expect(await f.run()).toEqual(expected);
  await f.empty();
});

it("stores an immutable source and honest cut with at most four ordered pages, ignoring Link", async () => {
  const f = await fixture();
  let n = 0;
  network.mockResolvedValueOnce(Response.json({ ...issue, comments: 101 })).mockImplementation(async () =>
    Response.json(Array.from({ length: 25 }, () => ({ ...comment, body: comment.body + ++n })), {
      headers: { Link: '<https://other.invalid>; rel="next"' },
    }));
  const result = await f.run();
  const rows = await f.rows();
  const cut = { by: "comments", commentsLeftOut: 1 };
  expect(result).toEqual({ ok: true, sourceId: rows.sources[0]._id, repo: scope, issueNumber: 42,
    title: issue.title, commentCount: 101, commentsKept: 100, passageCount: 101, cut });
  expect(network).toHaveBeenCalledTimes(5);
  expect(rows.sources[0]).toMatchObject({ origin: "github-issue", sourceRepo: scope, sourceIssueNumber: 42, importedBy: subject });
  expect(rows.documents[0].meta).toMatchObject({ title: issue.title, link: args.url.split("#")[0], commentCount: 101, cut });
  expect(rows.excerpts).toHaveLength(101);
  for (const [index, row] of rows.excerpts.entries()) {
    expect(row.text).toBe(index ? comment.body + index : issue.body);
    expect(row.provenance).toBe(index ? `Comment ${index} by invented-reader on 2026-04-21` : "Issue body by invented-author on 2026-04-20");
  }
  expect(JSON.stringify(rows.audit)).not.toMatch(leakage);
});

it("omits the first comment that does not fit and all later comments", async () => {
  const f = await fixture();
  network.mockResolvedValueOnce(Response.json({ ...issue, comments: 3 }))
    .mockResolvedValueOnce(Response.json([comment, { ...comment, body: "é".repeat(204800) }, comment]));
  expect(await f.run()).toMatchObject({ ok: true, commentsKept: 1, cut: { by: "size", commentsLeftOut: 2 } });
  expect((await f.rows()).documents).toHaveLength(2);
});

it("aborts a response at the stream ceiling without reading its tail", async () => {
  const f = await fixture();
  let pulls = 0;
  network.mockResolvedValueOnce(Response.json(issue)).mockImplementationOnce(async () =>
    new Response(new ReadableStream({ pull(controller) {
      if (++pulls > 8) controller.close();
      else controller.enqueue(new Uint8Array(1024 * 1024));
    } }, { highWaterMark: 0 })));
  expect(await f.run()).toMatchObject({ ok: true, commentsKept: 0, cut: { by: "size", commentsLeftOut: 1 } });
  expect(network.mock.calls[1][1]?.signal?.aborted).toBe(true);
  expect(pulls).toBeLessThan(8);
});

it.each([false, true])("shares a single 20-second deadline across requests, issue read = %s", async read => {
  const f = await fixture();
  vi.useFakeTimers();
  if (read) network.mockImplementationOnce(async () => {
    vi.advanceTimersByTime(15000);
    return Response.json(issue);
  });
  network.mockImplementationOnce(async (_, init) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("PRIVATE_RESPONSE")));
    vi.advanceTimersByTime(read ? 5000 : 20000);
  }));
  const result = await f.run();
  expect(network.mock.calls.at(-1)?.[1]?.signal?.aborted).toBe(true);
  if (read) expect(result).toMatchObject({ ok: true, cut: { by: "time", commentsLeftOut: 1 } });
  else {
    expect(result).toEqual({ ok: false, reason: "timed-out", message: "GitHub took too long to answer. Try again." });
    await f.empty();
  }
});

it("returns the shared scan refusal without leaking text, titles or credentials", async () => {
  const f = await fixture();
  network.mockResolvedValueOnce(Response.json(issue)).mockResolvedValueOnce(Response.json([{ ...comment, body: comment.body + " " + secret }]));
  const result = await f.run();
  expect(result).toEqual({ ok: false, reason: "secret-found",
    message: 'This source was not added. "Comment 1", passage 1 appears to contain a GitHub token. "Comment 1" appears to contain a GitHub token.' });
  await f.empty();
});

it.each(["document", "passage", "provenance"])("scans direct storage inputs including %s", async where => {
  const f = await fixture();
  const result = await f.user.mutation(internal.githubSources.storeIssue, {
    brandId, repo: scope, issueNumber: 42, documents: [{
      name: "Issue body", kind: "md", text: where === "document" ? secret : issue.body,
      excerpts: [{ text: where === "passage" ? secret : issue.body, provenance: where === "provenance" ? secret : "Issue body" }],
    }],
  });
  expect(result).toMatchObject({ ok: false, reason: "secret-found" });
  expect(JSON.stringify(result)).not.toContain(secret);
  await f.empty();
});

it.each([{ origin: "github-issue" }, { sourceRepo: scope }, { sourceIssueNumber: 42 }, { importedBy: subject }])("public uploads cannot forge %o", async fields => {
  const f = await fixture();
  await expect(f.user.mutation(api.corpora.createCorpusVersion, {
    brandId, origin: "paste", documents: [{ name: "Notes", kind: "md", excerpts: [{ text: "Example", provenance: "Notes" }] }],
    ...fields,
  } as never)).rejects.toThrow(/validator|unexpected|union|argument/i);
  await f.empty();
});

it("scans the title and never echoes it in a refusal", async () => {
  const f = await fixture();
  network.mockResolvedValueOnce(Response.json({ ...issue, title: issue.title + " " + secret }));
  const result = await f.run();
  expect(result).toMatchObject({ ok: false, reason: "secret-found" });
  expect(JSON.stringify(result)).not.toMatch(leakage);
  expect(JSON.stringify(result)).not.toContain(secret);
  await f.empty();
});

it("returns a safe refusal for a thread with no passage text", async () => {
  const f = await fixture();
  network.mockResolvedValueOnce(Response.json({ ...issue, body: null, comments: 0 }));
  expect(await f.run()).toEqual(cannotRead);
  await f.empty();
});

it("only fetches pages needed for the text budget and makes distinct versions on repeated import", async () => {
  const f = await fixture();
  network.mockImplementation(async () => Response.json({ ...issue, comments: 5, body: "a".repeat(409600) }));
  for (const version of [1, 2]) {
    expect(await f.run()).toMatchObject({ ok: true, cut: { by: "size", commentsLeftOut: 5 } });
    expect((await f.rows()).sources.at(-1)?.version).toBe(version);
  }
  expect(network).toHaveBeenCalledTimes(2);
});

it("cancels a held comment stream as soon as the deadline expires", async () => {
  const f = await fixture();
  vi.useFakeTimers();
  const cancel = vi.fn();
  network.mockResolvedValueOnce(Response.json(issue)).mockImplementationOnce(async () =>
    new Response(new ReadableStream({
      pull(controller) {
        vi.advanceTimersByTime(20000);
        if (!cancel.mock.calls.length) controller.close();
      },
      cancel,
    }, { highWaterMark: 0 })));
  expect(await f.run()).toMatchObject({ ok: true, cut: { by: "time", commentsLeftOut: 1 } });
  expect(cancel).toHaveBeenCalledTimes(1);
});
