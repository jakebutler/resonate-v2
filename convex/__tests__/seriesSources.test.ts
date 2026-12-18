import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { eligiblePassagesForCampaign, sourceInputDigest } from "../seriesSources";
import { expectGrantEnforced } from "./helpers/grantContract";

const modules = import.meta.glob("../**/*.ts");
const subject = "user_granted";
const capability = "source:github-import";
const scope = "paper-sparrow/kites";
const setting = "RESONATE_ACCESS_GRANTS";
const grant = JSON.stringify([{ subject, capability, scope }]);
const denied = "You don't have access to one of the sources of this series.";
const times = { createdAt: 1, updatedAt: 1 };
const brandId = "corvo";
const network = vi.fn();
const cut = { by: "size", commentsLeftOut: 2 };

beforeEach(() => {
  vi.stubEnv(setting, grant);
  vi.stubGlobal("fetch", network.mockReset());
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  expect(network).not.toHaveBeenCalled();
});

async function fixture(userId = subject) {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: userId });
  const ids = await t.run(async ctx => {
    for (const actor of [subject, "user_ungranted"]) {
      await ctx.db.insert("v2BrandMemberships", { userId: actor, role: "owner", brandId, ...times });
    }
    const common = { brandId, status: "active", version: 1, createdAt: 1 } as const;
    const issue = await ctx.db.insert("corpora", {
      ...common, origin: "github-issue", sourceRepo: scope, sourceIssueNumber: 7,
    });
    const paste = await ctx.db.insert("corpora", { ...common, origin: "paste" });
    const file = await ctx.db.insert("corpora", { ...common, origin: "upload" });
    const other = await ctx.db.insert("corpora", { ...common, origin: "paste", brandId: "personal" });
    const campaignId = await ctx.db.insert("campaigns", {
      userId, brandId, title: "Series", status: "active", corpusIds: [paste, issue], ...times,
    });
    const row = { seq: 1, provenance: "By Finch", sensitivity: "public-safe", reviewState: "accepted" } as const;
    const documentId = await ctx.db.insert("corpusDocuments", {
      corpusId: issue, name: "Issue", kind: "md",
      meta: { title: "Private title", commentCount: 3, commentsKept: 1, cut },
    });
    const excerpt = await ctx.db.insert("corpusExcerpts", {
      ...row, corpusId: issue, documentId, text: "Private passage",
    });
    const notes = await ctx.db.insert("corpusDocuments", { corpusId: paste, name: "Notes", kind: "md" });
    await ctx.db.insert("corpusExcerpts", { ...row, corpusId: paste, documentId: notes, text: "Notes" });
    return { campaignId, issue, paste, file, other, documentId, excerpt };
  });
  const { campaignId, issue } = ids;
  const attach = (sourceId: Id<"corpora">) => user.mutation(api.seriesSources.attachSource, { campaignId, sourceId });
  const detach = (sourceId: Id<"corpora">) => user.mutation(api.seriesSources.detachSource, { campaignId, sourceId });
  const list = () => user.query(api.seriesSources.listSources, { campaignId });
  const page = (sourceId = issue, cursor?: string) =>
    user.query(api.seriesSources.listSourcePassages, { campaignId, sourceId, cursor });
  const digest = () => user.run(ctx => sourceInputDigest(ctx, userId, campaignId));
  const eligible = () => user.run(ctx => eligiblePassagesForCampaign(ctx, userId, campaignId));
  const state = () => t.run(ctx => ctx.db.get(campaignId));
  return { ...ids, t, user, attach, detach, list, page, digest, eligible, state };
}

it.each(["attach", "attach-new", "detach", "list", "page", "digest", "eligible"])(
  "enforces the live grant on %s and refuses without disclosure or writes", async name => {
    const success = vi.fn();
    async function check(actor: string) {
      const f = await fixture(actor);
      if (name === "attach-new") await f.t.run(ctx => ctx.db.patch(f.campaignId, { corpusIds: [f.paste] }));
      const before = await f.state();
      const operations: Record<string, () => Promise<unknown>> = {
        attach: () => f.attach(f.file), "attach-new": () => f.attach(f.issue),
        detach: () => f.detach(f.paste), list: f.list, page: () => f.page(f.paste),
        digest: f.digest, eligible: f.eligible,
      };
      try {
        await operations[name]();
        success();
      } catch (error) {
        expect(String(error)).toContain(denied);
        expect(String(error)).not.toMatch(/paper-sparrow|Private|Finch/);
        expect(await f.state()).toEqual(before);
        throw new Error("GRANT_REQUIRED");
      }
    }
    await expectGrantEnforced({ run: check, capability, scope, spies: [success] });
    vi.stubEnv(setting, JSON.stringify([{ subject, capability, scope: "other/kites" }]));
    await expect(check(subject)).rejects.toThrow("GRANT_REQUIRED");
  },
);

it("keeps attachment order, checks owner and brand, and applies the limit only to new sources", async () => {
  const f = await fixture();
  await expect(f.t.withIdentity({ subject: "user_ungranted" }).mutation(api.seriesSources.attachSource,
    { campaignId: f.campaignId, sourceId: f.file })).rejects.toThrow("Campaign not found");
  await expect(f.attach(f.other)).rejects.toThrow(denied);
  await expect(f.page(f.file)).rejects.toThrow();
  const extra = await f.t.run(ctx => Promise.all(Array.from({ length: 8 }, (_, i) =>
    ctx.db.insert("corpora", { origin: "upload", version: i + 2, brandId, createdAt: 1, status: "active" }))));
  for (const id of extra) await f.attach(id);
  const before = await f.state();
  expect(before?.corpusIds).toEqual([f.paste, f.issue, ...extra]);
  await f.attach(f.issue);
  await expect(f.attach(f.file)).rejects.toThrow("A series can draw on up to ten sources.");
  expect(await f.state()).toEqual(before);
});

it.each(["missing", "cross-brand"])("refuses a %s attached source before reading or writing", async shape => {
  const f = await fixture();
  await f.t.run(ctx => shape === "missing" ? ctx.db.delete(f.issue) : ctx.db.patch(f.issue, { brandId: "personal" }));
  for (const operation of [f.list, f.digest, f.eligible, () => f.attach(f.file), () => f.detach(f.paste), () => f.page(f.paste)]) {
    await expect(operation()).rejects.toThrow(denied);
  }
});

it("lists live counts and import facts and hashes excluded changes without offering them to drafting", async () => {
  const f = await fixture();
  await f.attach(f.file);
  const first = await f.eligible();
  expect(first.map(row => row.text)).toEqual(["Notes", "Private passage"]);
  expect(await f.eligible()).toEqual(first);
  expect(await f.list()).toMatchObject([
    { sourceId: f.paste, kind: "Pasted text" },
    { sourceId: f.issue, kind: "GitHub issue", label: expect.stringContaining(scope + " #7"),
      commentCount: 3, commentsKept: 1, cut, passageCount: 1, eligiblePassageCount: 1 },
    { sourceId: f.file, kind: "File" },
  ]);
  expect((await f.list())[1].label).toContain("Private title");
  let digest = await f.digest();
  expect(digest).toMatch(/^[a-f0-9]{64}$/);
  expect(await f.digest()).toBe(digest);
  for (const change of [
    { text: "/Users/finch/private.txt" }, { text: "/Users/finch/changed.txt" },
    { provenance: "New author" }, { sensitivity: "internal-only" }, { reviewState: "flagged" },
  ] as const) {
    await f.t.run(ctx => ctx.db.patch(f.excerpt, change));
    const next = await f.digest();
    expect(next).not.toBe(digest);
    digest = next;
    expect((await f.eligible()).map(row => row.text)).toEqual(["Notes"]);
    expect((await f.list())[1]).toMatchObject({
      eligiblePassageCount: 0, localPathExcludedCount: "sensitivity" in change || "reviewState" in change ? 0 : 1,
    });
  }
});

it("detaches before drafting without deleting and holds after a draft exists", async () => {
  const f = await fixture();
  const before = await f.digest();
  await f.detach(f.issue);
  expect(await f.digest()).not.toBe(before);
  expect((await f.eligible()).map(row => row.text)).toEqual(["Notes"]);
  expect(await f.t.run(ctx => ctx.db.get(f.excerpt))).toBeTruthy();
  await f.t.run(ctx => ctx.db.insert("v2Posts", {
    userId: subject, brandId, channelId: "corvo-blog", platformId: "corvo-blog",
    title: "Draft", content: "Draft content", status: "draft", approvalState: "unapproved",
    timezone: "UTC", sourceCampaignId: f.campaignId, contentFingerprint: "fixture", ...times,
  }));
  const state = await f.state();
  await expect(f.detach(f.paste)).rejects.toThrow("This series already has drafts. Removing a source comes later.");
  expect(await f.state()).toEqual(state);
});

it("pages every passage in order, checks revocation between pages and includes the tail in counts and digest", async () => {
  const f = await fixture();
  const tail = await f.t.run(async ctx => {
    const ids = [];
    for (let seq = 1003; seq >= 2; seq--) ids.push(await ctx.db.insert("corpusExcerpts", {
      corpusId: f.issue, documentId: f.documentId, seq, text: "Line " + seq, provenance: "Finch",
      sensitivity: "public-safe", reviewState: "accepted",
    }));
    return ids[0];
  });
  const first = await f.page();
  expect(first.passages).toHaveLength(50);
  expect(await f.page()).toEqual(first);
  vi.stubEnv(setting, "[]");
  await expect(f.page(f.issue, first.nextCursor!)).rejects.toThrow(denied);
  vi.stubEnv(setting, grant);
  const digest = await f.digest();
  expect(await f.eligible()).toHaveLength(1004);
  await f.t.run(ctx => ctx.db.patch(tail, { reviewState: "excluded" }));
  expect(await f.digest()).not.toBe(digest);
  expect((await f.list())[1]).toMatchObject({ passageCount: 1003, eligiblePassageCount: 1002 });
  let page = first;
  const rows = [...first.passages];
  while (page.hasMore) {
    page = await f.page(f.issue, page.nextCursor!);
    expect(page.passages.length).toBeLessThanOrEqual(50);
    rows.push(...page.passages);
    expect(rows.length).toBeLessThanOrEqual(1003);
  }
  expect(page.nextCursor).toBeNull();
  expect(rows.map(row => row.seq)).toEqual(Array.from({ length: 1003 }, (_, i) => i + 1));
  expect(rows.at(-1)?.eligibility).toEqual({ eligible: false, reason: "not-accepted" });
}, 30000);

it("reviews documents in import order with stable id ties and rejects a cursor from a different source", async () => {
  const f = await fixture();
  const ids = await f.t.run(async ctx => {
    await ctx.db.patch(f.excerpt, { seq: 3 });
    const documentId = await ctx.db.insert("corpusDocuments", { corpusId: f.issue, name: "Comment", kind: "md" });
    return Promise.all(["One", "Two"].map(text => ctx.db.insert("corpusExcerpts", {
      corpusId: f.issue, documentId, seq: 1, text, provenance: "Author",
      sensitivity: "public-safe", reviewState: "accepted",
    })));
  });
  expect((await f.page()).passages.map(row => row._id)).toEqual([f.excerpt, ...ids.sort()]);
  await expect(f.page(f.paste, f.excerpt)).rejects.toThrow("Reload the passages to continue.");
});
