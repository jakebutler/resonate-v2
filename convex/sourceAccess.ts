import { parseCorpusCitation } from "../lib/campaignGrounding";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { hasGrant, requireGrant } from "./accessGrants";
import { requireBrandAccess } from "./campaignAccess";

type Source = Pick<Doc<"corpora">, "origin" | "brandId" | "sourceRepo">;
export const sourceDenied = "You don't have access to one of the sources of this series.";

// Only the immutable source row establishes repository identity. In particular,
// neither client-writable document metadata nor the brand in a citation does.
export async function requireSourceAccess(ctx: QueryCtx, userId: string, source: Source) {
  if (source.origin !== "github-issue") {
    await requireBrandAccess(ctx, userId, source.brandId);
    return;
  }
  if (!source.sourceRepo) throw new Error(sourceDenied);
  try {
    await requireBrandAccess(ctx, userId, source.brandId);
    await requireGrant(ctx, userId, "source:github-import", source.sourceRepo);
  } catch {
    throw new Error(sourceDenied);
  }
}

export async function canAccessSource(ctx: QueryCtx, userId: string, source: Source) {
  try {
    await requireBrandAccess(ctx, userId, source.brandId);
  } catch {
    return false;
  }
  return source.origin !== "github-issue" || (!!source.sourceRepo &&
    await hasGrant(ctx, userId, "source:github-import", source.sourceRepo));
}

export async function requireSources(ctx: QueryCtx, userId: string, ids: readonly Id<"corpora">[]) {
  for (const id of new Set(ids)) {
    const source = await ctx.db.get(id);
    if (source) await requireSourceAccess(ctx, userId, source);
  }
}

function citedIds(ctx: QueryCtx, citations: readonly string[]) {
  const ids = new Set<Id<"corpora">>();
  for (const citation of citations) {
    const parsed = parseCorpusCitation(citation);
    const id = parsed && ctx.db.normalizeId("corpora", parsed.corpusId);
    if (id) ids.add(id);
  }
  return ids;
}

export async function requireCitations(ctx: QueryCtx, userId: string, citations: readonly string[] = []) {
  await requireSources(ctx, userId, [...citedIds(ctx, citations)]);
}

export async function visibleSources(ctx: QueryCtx, userId: string, ids: Iterable<Id<"corpora">>) {
  for (const id of ids) {
    const source = await ctx.db.get(id);
    if (source && !(await canAccessSource(ctx, userId, source))) return false;
  }
  return true;
}

export async function visibleIdeas(ctx: QueryCtx, userId: string, ideas: Doc<"ideas">[]) {
  const visible = [];
  for (const idea of ideas) {
    if (await visibleSources(ctx, userId, citedIds(ctx, idea.excerptCitations ?? []))) visible.push(idea);
  }
  return visible;
}
