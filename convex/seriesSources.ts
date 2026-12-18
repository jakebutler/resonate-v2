import { v } from "convex/values";
import { buildCorpusCitation } from "../lib/campaignGrounding";
import type { Cut } from "../lib/githubIssueSource";
import { passageEligibility } from "../lib/sourceSafety";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { getOwnedCampaign, requireUserId } from "./campaignAccess";
import { sha256 } from "./queueDispatch";
import { requireSourceAccess, sourceDenied } from "./sourceAccess";
import { eligiblePassages } from "./sourceEligibility";

const campaignArgs = { campaignId: v.id("campaigns") };
const sourceArgs = { ...campaignArgs, sourceId: v.id("corpora") };

async function attachedSources(ctx: QueryCtx, userId: string, campaignId: Id<"campaigns">) {
  // getOwnedCampaign checks requireSourceAccess for every existing attachment.
  // Also reject broken references and cross-brand links before reading any passages.
  const campaign = await getOwnedCampaign(ctx, userId, campaignId);
  const sources = await Promise.all(campaign.corpusIds.map(async id => {
    const source = await ctx.db.get(id);
    if (!source || source.brandId !== campaign.brandId) throw new Error(sourceDenied);
    return source;
  }));
  return { campaign, sources };
}

export const attachSource = mutation({
  args: sourceArgs,
  handler: async (ctx, { campaignId, sourceId }) => {
    const userId = await requireUserId(ctx);
    const { campaign } = await attachedSources(ctx, userId, campaignId);
    if (campaign.corpusIds.includes(sourceId)) return;
    const source = await ctx.db.get(sourceId);
    if (!source || source.brandId !== campaign.brandId) throw new Error(sourceDenied);
    await requireSourceAccess(ctx, userId, source);
    if (campaign.corpusIds.length >= 10) throw new Error("A series can draw on up to ten sources.");
    await ctx.db.patch(campaignId, { corpusIds: [...campaign.corpusIds, sourceId], updatedAt: Date.now() });
  },
});

export const detachSource = mutation({
  args: sourceArgs,
  handler: async (ctx, { campaignId, sourceId }) => {
    const userId = await requireUserId(ctx);
    const { campaign } = await attachedSources(ctx, userId, campaignId);
    if (!campaign.corpusIds.includes(sourceId)) throw new Error(sourceDenied);
    const post = await ctx.db.query("v2Posts").withIndex("by_user_and_campaign", q =>
      q.eq("userId", userId).eq("sourceCampaignId", campaignId)).first();
    const { seriesId } = campaign;
    const linked = seriesId && await ctx.db.query("seriesPostLinks")
      .withIndex("by_series", q => q.eq("seriesId", seriesId)).first();
    if (post || linked) throw new Error("This series already has drafts. Removing a source comes later.");
    await ctx.db.patch(campaignId, {
      corpusIds: campaign.corpusIds.filter(id => id !== sourceId), updatedAt: Date.now(),
    });
  },
});

function passages(ctx: QueryCtx, corpusId: Id<"corpora">) {
  return ctx.db.query("corpusExcerpts")
    .withIndex("by_corpus_and_seq", q => q.eq("corpusId", corpusId)).collect();
}

function citation(source: Doc<"corpora">, seq: number) {
  return buildCorpusCitation({ brandId: source.brandId, corpusId: source._id, seq });
}

function display(source: Doc<"corpora">, document: Doc<"corpusDocuments"> | null) {
  if (source.origin !== "github-issue") {
    const kind = source.origin === "paste" ? "Pasted text" : "File";
    return { kind, label: document?.name || kind } as const;
  }
  // Only the importer's first document carries display facts.
  const meta = document?.meta as {
    title?: string; commentCount?: number; commentsKept?: number; cut?: Cut | null;
  } | undefined;
  const title = meta?.title ?? document?.name ?? "";
  return {
    kind: "GitHub issue" as const,
    label: `${source.sourceRepo} #${source.sourceIssueNumber} · ${title}`,
    title, repo: source.sourceRepo, issueNumber: source.sourceIssueNumber,
    commentCount: meta?.commentCount, commentsKept: meta?.commentsKept, cut: meta?.cut ?? null,
  };
}

export const listSources = query({
  args: campaignArgs,
  handler: async (ctx, { campaignId }) => {
    const { sources } = await attachedSources(ctx, await requireUserId(ctx), campaignId);
    return Promise.all(sources.map(async source => {
      const sourceId = source._id;
      const document = await ctx.db.query("corpusDocuments")
        .withIndex("by_corpus", q => q.eq("corpusId", sourceId)).first();
      const rows = await passages(ctx, sourceId);
      let eligiblePassageCount = 0;
      let localPathExcludedCount = 0;
      for (const row of rows) {
        const eligibility = passageEligibility(row);
        if (eligibility.eligible) eligiblePassageCount++;
        else if (eligibility.reason === "local-path") localPathExcludedCount++;
      }
      return { sourceId, ...display(source, document), passageCount: rows.length,
        eligiblePassageCount, localPathExcludedCount };
    }));
  },
});

function compareIds(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export const listSourcePassages = query({
  args: { ...sourceArgs, cursor: v.optional(v.string()) },
  handler: async (ctx, { campaignId, sourceId, cursor }) => {
    const { sources } = await attachedSources(ctx, await requireUserId(ctx), campaignId);
    const source = sources.find(row => row._id === sourceId);
    if (!source) throw new Error(sourceDenied);
    // Import order keeps the issue before its comments. Preserve orphaned rows
    // at the end so preview and counts always cover the same passages.
    const documents = await ctx.db.query("corpusDocuments")
      .withIndex("by_corpus", q => q.eq("corpusId", sourceId)).collect();
    const order = new Map(documents.map((doc, index) => [doc._id, index]));
    const rows = await passages(ctx, sourceId);
    rows.sort((a, b) =>
      (order.get(a.documentId) ?? documents.length) - (order.get(b.documentId) ?? documents.length)
      || compareIds(a.documentId, b.documentId) || a.seq - b.seq || compareIds(a._id, b._id));

    const start = cursor === undefined ? 0 : rows.findIndex(row => row._id === cursor) + 1;
    if (cursor !== undefined && !start) throw new Error("Reload the passages to continue.");
    const page = rows.slice(start, start + 50);
    const hasMore = start + page.length < rows.length;
    return {
      passages: page.map(row => ({ ...row, citation: citation(source, row.seq), eligibility: passageEligibility(row) })),
      nextCursor: hasMore ? page[page.length - 1]._id : null,
      hasMore,
    };
  },
});

export async function sourceInputDigest(ctx: QueryCtx, userId: string, campaignId: Id<"campaigns">) {
  const { sources } = await attachedSources(ctx, userId, campaignId);
  const input = await Promise.all(sources.map(async source => {
    const rows = await passages(ctx, source._id);
    return [
      source._id, source.brandId, source.origin, source.sourceRepo, source.sourceIssueNumber, source.version,
      rows.map(row => [
        row._id, row.documentId, citation(source, row.seq), row.text, row.provenance,
        row.sensitivity, row.reviewState, passageEligibility(row),
      ]),
    ];
  }));
  return sha256(JSON.stringify(input));
}

export async function eligiblePassagesForCampaign(ctx: QueryCtx, userId: string, campaignId: Id<"campaigns">) {
  const { campaign } = await attachedSources(ctx, userId, campaignId);
  return eligiblePassages(ctx, campaign.corpusIds);
}
