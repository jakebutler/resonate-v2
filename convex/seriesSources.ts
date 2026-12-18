import { v } from "convex/values";
import { buildCorpusCitation } from "../lib/campaignGrounding";
import type { Cut } from "../lib/githubIssueSource";
import { findSecrets, passageEligibility } from "../lib/sourceSafety";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireBrandAccess, requireUserId } from "./campaignAccess";
import { sha256 } from "./queueDispatch";
import { requireSourceAccess, sourceDenied } from "./sourceAccess";
import { eligiblePassages, type EligiblePassage, SourceReadBudget, sourceRows } from "./sourceEligibility";
export { SourceReadLimitError } from "./sourceEligibility";

const campaignArgs = { campaignId: v.id("campaigns") };
const sourceArgs = { ...campaignArgs, sourceId: v.id("corpora") };

async function attachedSources(ctx: QueryCtx, userId: string, campaignId: Id<"campaigns">) {
  // getOwnedCampaign checks grants but discards the rows and tolerates missing
  // references. Keep the checked rows here for this transaction only.
  const campaign = await ctx.db.get(campaignId);
  if (!campaign || campaign.userId !== userId) throw new Error("Campaign not found");
  await requireBrandAccess(ctx, userId, campaign.brandId);
  const budget = new SourceReadBudget();
  const sources = [];
  for (const id of campaign.corpusIds) {
    const source = await budget.source(ctx, id);
    if (!source || source.brandId !== campaign.brandId) throw new Error(sourceDenied);
    await requireSourceAccess(ctx, userId, source);
    sources.push(source);
  }
  return { campaign, sources, budget };
}

export const attachSource = mutation({
  args: sourceArgs,
  handler: async (ctx, { campaignId, sourceId }) => {
    const userId = await requireUserId(ctx);
    const { campaign, sources, budget } = await attachedSources(ctx, userId, campaignId);
    if (campaign.corpusIds.includes(sourceId)) return;
    const source = await budget.source(ctx, sourceId);
    if (!source || source.brandId !== campaign.brandId) throw new Error(sourceDenied);
    await requireSourceAccess(ctx, userId, source);
    if (campaign.corpusIds.length >= 10) throw new Error("A series can draw on up to ten sources.");
    // A new attachment must leave the full Sources screen readable. Use the
    // same bounded scan as listSources before committing the new membership.
    await sourceSummaries(ctx, [...sources, source], budget);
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

function reviewText(text: string) {
  return findSecrets(text).length ? "[redacted]" : text;
}

function display(source: Doc<"corpora">, document: Doc<"corpusDocuments"> | null) {
  if (source.origin !== "github-issue") {
    const kind = source.origin === "paste" ? "Pasted text" : "File";
    return { kind, label: reviewText(document?.name || kind) } as const;
  }
  // Older documents predate the import scan. Only project the display facts,
  // never arbitrary nested metadata from the untyped meta field.
  const meta = document?.meta as {
    title?: string; commentCount?: number; commentsKept?: number; cut?: Cut | null;
  } | undefined;
  const title = reviewText(typeof meta?.title === "string" ? meta.title : document?.name ?? "");
  const repo = reviewText(source.sourceRepo ?? "");
  const cut = meta?.cut;
  return {
    kind: "GitHub issue" as const,
    label: `${repo} #${source.sourceIssueNumber} · ${title}`,
    title, repo, issueNumber: source.sourceIssueNumber,
    commentCount: typeof meta?.commentCount === "number" ? meta.commentCount : undefined,
    commentsKept: typeof meta?.commentsKept === "number" ? meta.commentsKept : undefined,
    cut: cut && ["comments", "time", "size"].includes(cut.by) && typeof cut.commentsLeftOut === "number"
      ? { by: cut.by, commentsLeftOut: cut.commentsLeftOut } : null,
  };
}

export const listSources = query({
  args: campaignArgs,
  handler: async (ctx, { campaignId }) => {
    const { sources, budget } = await attachedSources(ctx, await requireUserId(ctx), campaignId);
    return sourceSummaries(ctx, sources, budget);
  },
});

async function sourceSummaries(ctx: QueryCtx, sources: Doc<"corpora">[], budget: SourceReadBudget) {
  const result = [];
  for (const source of sources) {
    const sourceId = source._id;
    const document = await ctx.db.query("corpusDocuments")
      .withIndex("by_corpus", q => q.eq("corpusId", sourceId)).first();
    if (document) budget.count(document);
    let passageCount = 0;
    let eligiblePassageCount = 0;
    let localPathExcludedCount = 0;
    for await (const row of sourceRows(ctx, sourceId, budget)) {
      passageCount++;
      const eligibility = passageEligibility(row);
      if (eligibility.eligible) eligiblePassageCount++;
      else if (eligibility.reason === "local-path") localPathExcludedCount++;
    }
    result.push({ sourceId, ...display(source, document), passageCount, eligiblePassageCount, localPathExcludedCount });
  }
  return result;
}

function compareIds(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export const listSourcePassages = query({
  args: { ...sourceArgs, cursor: v.optional(v.string()) },
  handler: async (ctx, { campaignId, sourceId, cursor }) => {
    const { sources, budget } = await attachedSources(ctx, await requireUserId(ctx), campaignId);
    const source = sources.find(row => row._id === sourceId);
    if (!source) throw new Error(sourceDenied);
    const prefix = sourceId + ":";
    if (cursor !== undefined && (!cursor.startsWith(prefix) || cursor.length === prefix.length)) {
      throw new Error("Reload the passages to continue.");
    }
    // insertCorpusVersion assigns seq across all documents in import order.
    // The database cursor includes the index tie-breaker, so even equal seq
    // values across a page boundary cannot cause a skip or duplicate.
    const { page, isDone, continueCursor } = await ctx.db.query("corpusExcerpts")
      .withIndex("by_corpus_and_seq", q => q.eq("corpusId", sourceId))
      .paginate({ numItems: 50, cursor: cursor?.slice(prefix.length) ?? null, maximumBytesRead: 2 * 1024 * 1024 });
    for (const row of page) budget.count(row);
    const ids = new Set(page.map(row => row.documentId));
    const order = new Map<Id<"corpusDocuments">, number>();
    if (ids.size > 1) {
      // Legacy rows may have document-local numbering. Resolve only the
      // documents on this page and keep orphaned rows visible at the end.
      for (const id of ids) {
        const doc = await ctx.db.get(id);
        if (doc) budget.count(doc);
        if (doc?.corpusId === sourceId) order.set(id, doc._creationTime);
      }
    }
    page.sort((a, b) =>
      (order.get(a.documentId) ?? Infinity) - (order.get(b.documentId) ?? Infinity)
      || compareIds(a.documentId, b.documentId) || a.seq - b.seq || compareIds(a._id, b._id));
    return {
      passages: page.map(row => ({
        _id: row._id, corpusId: row.corpusId, documentId: row.documentId, seq: row.seq,
        sensitivity: row.sensitivity, reviewState: row.reviewState,
        citation: buildCorpusCitation({ brandId: source.brandId, corpusId: sourceId, seq: row.seq }),
        // Eligibility may short-circuit on review state, sensitivity or a path.
        // Screen both fields independently and never copy free-form labels.
        text: reviewText(row.text), provenance: reviewText(row.provenance), eligibility: passageEligibility(row),
      })),
      nextCursor: isDone ? null : prefix + continueCursor,
      hasMore: !isDone,
    };
  },
});

// Hash bounded groups rather than constructing a second copy of all passages.
// Group boundaries depend only on the ordered input, never on query pagination.
function digestBuilder(sources: Doc<"corpora">[]) {
  const hashes: string[] = [];
  let chunk: string[] = [];
  let length = 0;
  async function flush() {
    if (!chunk.length) return;
    hashes.push(await sha256(chunk.join("\n")));
    chunk = [];
    length = 0;
  }
  return {
    async visit(row: Doc<"corpusExcerpts">, citation: string, eligibility: ReturnType<typeof passageEligibility>) {
      const line = JSON.stringify([
        row._id, row.documentId, citation, row.text, row.provenance, row.sensitivity, row.reviewState, eligibility,
      ]);
      chunk.push(line);
      length += line.length;
      if (length >= 256 * 1024 || chunk.length >= 256) await flush();
    },
    async finish() {
      await flush();
      return sha256(JSON.stringify(["sources-v2", sources.map(source => [
        source._id, source.brandId, source.origin, source.sourceRepo, source.sourceIssueNumber, source.version,
      ]), hashes]));
    },
  };
}

export async function sourceInputDigest(ctx: QueryCtx, userId: string, campaignId: Id<"campaigns">) {
  return (await eligiblePassagesForCampaign(ctx, userId, campaignId, { includeDigest: true })).digest;
}

export function eligiblePassagesForCampaign(
  ctx: QueryCtx, userId: string, campaignId: Id<"campaigns">,
): Promise<EligiblePassage[]>;
export function eligiblePassagesForCampaign(
  ctx: QueryCtx, userId: string, campaignId: Id<"campaigns">, options: { includeDigest: true },
): Promise<{ passages: EligiblePassage[]; digest: string }>;
export async function eligiblePassagesForCampaign(
  ctx: QueryCtx, userId: string, campaignId: Id<"campaigns">, options?: { includeDigest: true },
) {
  const { campaign, sources, budget } = await attachedSources(ctx, userId, campaignId);
  const builder = options && digestBuilder(sources);
  const passages = await eligiblePassages(ctx, campaign.corpusIds, undefined, { budget, visit: builder?.visit });
  return builder ? { passages, digest: await builder.finish() } : passages;
}
