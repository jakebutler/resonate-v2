import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { expectGrantEnforced } from "./helpers/grantContract";
import { rowDisplay } from "../seriesReview";
import { corpusOriginLabel } from "../../lib/campaignLabels";

const modules = import.meta.glob("../**/*.ts");
const subject = "user_granted";
const capability = "source:github-import";
const scope = "cloud-puff/paper-toys";
const setting = "RESONATE_ACCESS_GRANTS";
const brandId = "corvo" as const;
const denied = "You don't have access to one of the sources of this series.";
const fakeFetch = vi.fn();
beforeEach(() => {
  vi.stubGlobal("fetch", fakeFetch.mockReset());
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function fixture(userId: string, missing = false, ordinary = false) {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: userId });
  const ids = await t.run(async ctx => {
    const times = { createdAt: 1, updatedAt: 1 };
    for (const actor of [subject, "user_ungranted"]) {
      await ctx.db.insert("v2BrandMemberships", { userId: actor, brandId, role: "owner", ...times });
    }
    const corpusId = await ctx.db.insert("corpora", {
      brandId, version: 1, origin: ordinary ? "paste" : "github-issue",
      sourceRepo: missing ? undefined : scope, status: "active", createdAt: 1,
    });
    const documentId = await ctx.db.insert("corpusDocuments", {
      corpusId, name: "Private title", kind: "md", meta: { sourceRepo: "other/place", origin: "paste" },
    });
    const excerptId = await ctx.db.insert("corpusExcerpts", {
      corpusId, documentId, seq: 1, text: "Private passage", provenance: "Private author",
      sensitivity: "public-safe", reviewState: "accepted",
    });
    const campaignId = await ctx.db.insert("campaigns", {
      brandId, userId, title: "Series", status: "active", corpusIds: [corpusId], ...times,
    });
    const otherId = await ctx.db.insert("campaigns", {
      brandId, userId, title: "Other", status: "active", corpusIds: [], ...times,
    });
    const citation = `corpus://corvo/${corpusId}#excerpt-1`;
    const ideaId = await ctx.db.insert("ideas", {
      userId, status: "idea", title: "Private idea", text: "Private passage", excerptCitations: [citation], ...times,
    });
    await ctx.db.insert("campaignIdeas", { campaignId: otherId, ideaId, state: "member", addedAt: 1 });
    await ctx.db.insert("mockAcknowledgments", {
      campaignId, token: "mock", userId, createdAt: 1, expiresAt: Date.now() + 60000,
    });
    const shapeId = await ctx.db.insert("campaignShapes", {
      campaignId, preset: "standard", status: "accepted", ...times,
    });
    const sourceSlotId = await ctx.db.insert("campaignSlots", {
      shapeId, seq: 1, channel: "corvo-blog", role: "pillar", mediaType: "article", ideaId,
    });
    const postId = await ctx.db.insert("v2Posts", {
      userId, brandId, channelId: "corvo-blog", platformId: "corvo-blog",
      title: "Draft", content: "Draft content", status: "draft", approvalState: "unapproved",
      timezone: "UTC", sourceCampaignId: campaignId, sourceSlotId, sourceExcerptIds: [citation],
      contentFingerprint: "fixture", ...times,
    });
    const sourceId = await ctx.db.insert("v2FigureSources", {
      postId, userId, brandId, name: "Linked research.md", content: "Private passage",
      key: "linked-research", revision: 1, purpose: "claim-trace", format: "markdown",
      sha256: "fixture", parseErrors: [], createdAt: 1,
    });
    return { corpusId, excerptId, campaignId, otherId, postId, ideaId, citation, sourceId };
  });
  const { corpusId, excerptId, campaignId, otherId, postId, ideaId, citation } = ids;
  const state = () => t.run(async ctx => Promise.all(
    (["corpora", "corpusDocuments", "corpusExcerpts", "ideas", "campaignIdeas", "campaigns",
      "v2AuditEvents", "v2Posts", "mockAcknowledgments", "materializations"] as const)
      .map(table => ctx.db.query(table).collect())
  ));
  const operations = {
    listCorpora: () => user.query(api.corpora.listCorpora, { brandId }),
    getCorpus: () => user.query(api.corpora.getCorpus, { corpusId }),
    preview: () => user.query(api.corpora.listCorpusExcerptPreview, { corpusId }),
    review: () => user.mutation(api.corpora.updateExcerptReview, { excerptId, reviewState: "flagged" }),
    correction: () => user.mutation(api.corpora.recordExcerptCorrection, {
      brandId, corpusId, documentName: "Private title", excerptPreview: "Private passage", correction: "Check",
    }),
    attach: () => user.mutation(api.campaigns.attachCorpus, { campaignId: otherId, corpusId }),
    suggestions: () => user.mutation(api.campaigns.suggestIdeas, { campaignId, mockAckToken: "mock" }),
    context: () => user.query(internal.draftGeneration.loadLiveDraftContext, { userId, campaignId }),
    campaign: () => user.query(api.campaigns.getCampaign, { campaignId }),
    session: () => user.query(api.campaigns.getCampaignSession, { campaignId }),
    unrelatedCitation: () => user.query(api.campaigns.getCampaignSession, { campaignId: otherId }),
    shape: () => user.query(api.shapes.getCampaignShape, { campaignId: otherId }),
    idea: () => user.query(api.workflow.getIdea, { id: ideaId }),
    queue: () => user.query(api.queue.getCampaignQueue, { campaignId }),
    cohesion: () => user.query(api.cohesion.getReviewPasses, { campaignId }),
    evidence: () => user.query(api.visualLinkedEvidence.getSnapshot, { postId }),
    archive: () => user.query(api.visualFigures.getSource, { sourceId: ids.sourceId }),
    series: () => user.query(async ctx => rowDisplay(ctx, { brandId, userId } as never,
      { post: await ctx.db.get(postId), citations: [citation] } as never)),
  };
  return { user, operations, state, campaignId, corpusId, t, otherId };
}

const operations = ["listCorpora", "getCorpus", "preview", "review", "correction", "attach", "suggestions",
  "context", "campaign", "session", "unrelatedCitation", "shape", "idea", "queue", "cohesion", "evidence", "archive", "series"] as const;
it.each(operations)("enforces the grant before %s, independent of document metadata", async name => {
  const success = vi.fn();
  const check = async (actor: string, allowed: boolean, missing = false) => {
    const f = await fixture(actor, missing);
    const before = await f.state();
    const operation = f.operations[name];
    if (allowed) {
      const value = await operation();
      expect(value).toBeTruthy();
      if (name === "listCorpora") expect(value).toHaveLength(1);
      if (name === "series" || name === "context" || name === "unrelatedCitation" || name === "evidence")
        expect(JSON.stringify(value)).toContain("Private passage");
      if (name === "correction") expect(JSON.stringify(await f.state().then(rows => rows[6]))).not.toContain("Private");
      success();
      return;
    }
    if (name === "listCorpora") expect(await operation()).toEqual([]);
    else {
      const failure = await operation().then(() => null, error => String(error));
      expect(failure).toContain(denied);
      expect(failure).not.toMatch(/Private|cloud-puff|paper-toys/);
    }
    expect(await f.state()).toEqual(before);
    expect(fakeFetch).not.toHaveBeenCalled();
  };
  let first = true;
  await expectGrantEnforced({ capability, scope, spies: [success], run: async actor => {
    const allowed = first;
    first = false;
    await check(actor, allowed);
    // The public access contract deliberately hides the underlying grant error.
    if (!allowed) throw new Error("GRANT_REQUIRED");
  } });
  vi.stubEnv(setting, JSON.stringify([{ subject, capability, scope: "other/place" }]));
  await check(subject, false);
  vi.stubEnv(setting, JSON.stringify([{ subject, capability, scope }]));
  await check(subject, false, true);
});

it("filters private sources, derived ideas and campaigns on list surfaces and blocks the live action before dispatch", async () => {
  vi.stubEnv(setting, "[]");
  const { user, campaignId, otherId } = await fixture(subject);
  expect(await user.query(api.campaigns.listCampaigns, {})).toHaveLength(1);
  expect(JSON.stringify(await user.query(api.workflow.getBoard, {}))).not.toContain("Private");
  expect(await user.query(api.campaigns.searchSessionIdeas, { campaignId: otherId, search: "" })).toEqual([]);
  await expect(user.action(api.draftGeneration.generateLiveDraftSet, { campaignId })).rejects.toThrow(denied);
  expect(fakeFetch).not.toHaveBeenCalled();
});

it("retains brand access for ordinary sources and refuses lost membership even with a repository grant", async () => {
  vi.stubEnv(setting, "[]");
  const ordinary = await fixture(subject, false, true);
  expect(await ordinary.operations.listCorpora()).toHaveLength(1);
  expect(await ordinary.operations.getCorpus()).toBeTruthy();
  expect(await ordinary.operations.context()).toBeTruthy();
  expect(corpusOriginLabel("github-issue")).toBe("GitHub issue");
  vi.stubEnv(setting, JSON.stringify([{ subject, capability, scope }]));
  const f = await fixture(subject);
  await f.t.run(async ctx => {
    for (const row of await ctx.db.query("v2BrandMemberships").collect()) await ctx.db.delete(row._id);
  });
  await expect(f.operations.review()).rejects.toThrow();
});
