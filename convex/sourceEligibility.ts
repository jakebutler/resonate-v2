import { requireSourceAccess } from "./sourceAccess";
import { requireUserId } from "./campaignAccess";
import { buildCorpusCitation, parseCorpusCitation } from "@/lib/campaignGrounding";
import { passageEligibility } from "@/lib/sourceSafety";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

type EligiblePassage = Doc<"corpusExcerpts"> & { citation: string; brandId: string };

/**
 * Callers authorize the sources. Read current rows in attachment order, then
 * sequence order. A part can request just its cited rows without loading every
 * passage of a large source again before each model call.
 */
export async function eligiblePassages(
  ctx: QueryCtx,
  corpusIds: readonly Id<"corpora">[],
  citations?: readonly string[],
): Promise<EligiblePassage[]> {
  const result: EligiblePassage[] = [];
  const requested = citations?.map(parseCorpusCitation);
  for (const corpusId of new Set(corpusIds)) {
    const selected = requested?.filter((ref) => ref?.corpusId === corpusId);
    if (selected && !selected.length) continue;
    const corpus = await ctx.db.get(corpusId);
    if (!corpus) continue;
    if (corpus.origin === "github-issue") {
      await requireSourceAccess(ctx, await requireUserId(ctx), corpus);
    }
    const { brandId } = corpus;
    let rows: Doc<"corpusExcerpts">[] = [];
    if (selected) {
      const seqs = new Set(selected.flatMap((ref) => ref?.brandId === brandId ? [ref.seq] : []));
      for (const seq of [...seqs].sort((a, b) => a - b)) {
        const row = await ctx.db.query("corpusExcerpts")
          .withIndex("by_corpus_and_seq", (q) => q.eq("corpusId", corpusId).eq("seq", seq))
          .unique();
        if (row) rows.push(row);
      }
    } else {
      rows = await ctx.db.query("corpusExcerpts")
        .withIndex("by_corpus_and_seq", (q) => q.eq("corpusId", corpusId))
        .collect();
    }
    for (const row of rows) {
      if (!passageEligibility(row).eligible) continue;
      const citation = buildCorpusCitation({ brandId, corpusId, seq: row.seq });
      if (!citations || citations.includes(citation)) result.push({ ...row, brandId, citation });
    }
  }
  return result;
}
