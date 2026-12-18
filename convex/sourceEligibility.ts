import { getDocumentSize } from "convex/values";
import { requireSourceAccess } from "./sourceAccess";
import { requireUserId } from "./campaignAccess";
import { buildCorpusCitation, parseCorpusCitation } from "@/lib/campaignGrounding";
import { passageEligibility } from "@/lib/sourceSafety";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

type Excerpt = Doc<"corpusExcerpts">;
export type EligiblePassage = Pick<Excerpt,
  "_id" | "corpusId" | "documentId" | "seq" | "text" | "provenance" | "sensitivity" | "reviewState"
> & { citation: string; brandId: string };

export class SourceReadLimitError extends Error {
  constructor() {
    super("These sources are too large to read together. Remove a source or use a shorter one, then try again.");
  }
}

// Reserve space below Convex's 16 MiB / 32,000 document transaction limits for
// the crossing row, access checks, plan, voice and run history. This is shared
// across sources, including excluded rows and fields absent from prompts.
export class SourceReadBudget {
  private bytes = 0;
  private documents = 0;
  private ranges = 0;
  private readonly sources = new Map<Id<"corpora">, Doc<"corpora">>();

  // Only reuse the rows loaded by this operation, never grant decisions.
  async source(ctx: QueryCtx, id: Id<"corpora">) {
    const known = this.sources.get(id);
    if (known) return known;
    this.range();
    const source = await ctx.db.get(id);
    if (source) {
      this.count(source);
      this.sources.set(id, source);
    }
    return source;
  }

  range() {
    // Leave room for the rest of the transaction's 4,096 index ranges.
    if (++this.ranges > 3_500) throw new SourceReadLimitError();
  }

  count(row: Excerpt | Doc<"corpusDocuments"> | Doc<"corpora">) {
    this.bytes += getDocumentSize(row);
    if (++this.documents > 28_000 || this.bytes > 12 * 1024 * 1024) throw new SourceReadLimitError();
  }
}

// An indexed iterator lets us stop at the crossing row even for near-1 MiB
// legacy documents. Repeated .paginate() calls cannot share a transaction.
export async function* sourceRows(ctx: QueryCtx, corpusId: Id<"corpora">, budget: SourceReadBudget) {
  budget.range();
  const rows = ctx.db.query("corpusExcerpts")
    .withIndex("by_corpus_and_seq", q => q.eq("corpusId", corpusId));
  for await (const row of rows) {
    budget.count(row);
    yield row;
  }
}

type Visit = (row: Excerpt, citation: string, eligibility: ReturnType<typeof passageEligibility>) => Promise<void>;

/**
 * Read current rows in attachment order, then sequence order. Callers that
 * already authorized the whole series supply those same source rows and may
 * hash every passage, including exclusions, in the same transaction.
 */
export async function eligiblePassages(
  ctx: QueryCtx,
  corpusIds: readonly Id<"corpora">[],
  citations?: readonly string[],
  series?: { budget: SourceReadBudget; visit?: Visit },
): Promise<EligiblePassage[]> {
  const result: EligiblePassage[] = [];
  const budget = series?.budget ?? new SourceReadBudget();
  const requested = citations?.map(parseCorpusCitation);
  const offered = new Set(citations);
  for (const corpusId of new Set(corpusIds)) {
    const selected = requested?.filter(ref => ref?.corpusId === corpusId);
    if (selected && !selected.length) continue;
    const corpus = await budget.source(ctx, corpusId);
    if (!corpus) continue;
    if (corpus.origin === "github-issue") await requireSourceAccess(ctx, await requireUserId(ctx), corpus);
    const { brandId } = corpus;
    const consider = async (row: Excerpt) => {
      const eligibility = passageEligibility(row);
      const citation = buildCorpusCitation({ brandId, corpusId, seq: row.seq });
      await series?.visit?.(row, citation, eligibility);
      if (eligibility.eligible && (!citations || offered.has(citation))) {
        const { _id, documentId, seq, text, provenance, sensitivity, reviewState } = row;
        result.push({ _id, corpusId, documentId, seq, text, provenance, sensitivity, reviewState, brandId, citation });
      }
    };
    if (selected) {
      const seqs = new Set(selected.flatMap(ref => ref?.brandId === brandId ? [ref.seq] : []));
      for (const seq of [...seqs].sort((a, b) => a - b)) {
        budget.range();
        const row = await ctx.db.query("corpusExcerpts")
          .withIndex("by_corpus_and_seq", q => q.eq("corpusId", corpusId).eq("seq", seq))
          .unique();
        if (row) {
          budget.count(row);
          await consider(row);
        }
      }
    } else {
      for await (const row of sourceRows(ctx, corpusId, budget)) await consider(row);
    }
  }
  return result;
}
