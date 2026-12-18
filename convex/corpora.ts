import { canAccessSource, requireSourceAccess, sourceDenied } from "./sourceAccess";
import { v } from "convex/values";
import { sourceRefusal } from "@/lib/sourceSafety";
import { hasLocalPath } from "@/lib/localPath";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import {
  audit,
  brandIdValidator,
  requireBrandAccess,
  requireUserId,
  type BrandId,
} from "./campaignAccess";
import {
  buildLabDocument,
  summarizeLabBundle,
} from "@/lib/labImport";

const excerptSensitivityValidator = v.union(
  v.literal("unreviewed"),
  v.literal("internal-only"),
  v.literal("public-safe")
);

const excerptReviewStateValidator = v.union(
  v.literal("accepted"),
  v.literal("flagged"),
  v.literal("excluded")
);

const corpusDocumentKindValidator = v.union(
  v.literal("md"),
  v.literal("txt"),
  v.literal("json"),
  v.literal("csv"),
  v.literal("pdf")
);

const corpusOriginValidator = v.union(
  v.literal("upload"),
  v.literal("cli"),
  v.literal("paste")
);

const excerptInputValidator = v.object({
  text: v.string(),
  provenance: v.string(),
  sensitivity: v.optional(excerptSensitivityValidator),
  labels: v.optional(v.array(v.string())),
});

export const documentInputValidator = v.object({
  name: v.string(),
  kind: corpusDocumentKindValidator,
  text: v.optional(v.string()),
  meta: v.optional(v.any()),
  excerpts: v.array(excerptInputValidator),
});

export const createCorpusVersion = mutation({
  args: {
    brandId: brandIdValidator,
    origin: corpusOriginValidator,
    documents: v.array(documentInputValidator),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    await requireBrandAccess(ctx, userId, args.brandId);

    return await insertCorpusVersion(ctx, {
      userId,
      brandId: args.brandId,
      origin: args.origin,
      documents: args.documents,
      auditAction: "corpus.version_created",
    });
  },
});

type CorpusDocumentInput = {
  name: string;
  kind: "md" | "txt" | "json" | "csv" | "pdf";
  /** Original source when available, scanned but never stored. */
  text?: string;
  meta?: unknown;
  excerpts: {
    text: string;
    provenance: string;
    sensitivity?: "unreviewed" | "internal-only" | "public-safe";
    labels?: string[];
  }[];
};

export class SourceRefusal extends Error {}
export class NoPassages extends Error {}

/** All origins pass through this check before the first write. */
export async function insertCorpusVersion(
  ctx: MutationCtx,
  input: {
    userId: string;
    brandId: BrandId;
    documents: CorpusDocumentInput[];
    auditAction: string;
  } & (
    | { origin: "upload" | "cli" | "paste" }
    | { origin: "github-issue"; sourceRepo: string; sourceIssueNumber: number }
  )
) {
  const { userId, brandId, origin, documents } = input;
  const refusal = sourceRefusal(documents);
  if (refusal) throw new SourceRefusal(refusal);
  const excerptCount = documents.reduce(
    (total, document) => total + document.excerpts.length,
    0
  );
  if (documents.length === 0) {
    throw new Error("Choose at least one source.");
  }
  if (excerptCount === 0) {
    throw new NoPassages("Choose at least one accepted passage.");
  }

  const latest = await ctx.db
    .query("corpora")
    .withIndex("by_brand_and_version", (q) => q.eq("brandId", brandId))
    .order("desc")
    .first();
  const version = (latest?.version ?? 0) + 1;
  const now = Date.now();

  const corpusId = await ctx.db.insert("corpora", {
    brandId,
    origin,
    ...(input.origin === "github-issue" ? {
      sourceRepo: input.sourceRepo,
      sourceIssueNumber: input.sourceIssueNumber,
      importedBy: userId,
    } : {}),
    version,
    status: "active",
    createdAt: now,
  });

  let seq = 0;
  for (const document of documents) {
    const documentId = await ctx.db.insert("corpusDocuments", {
      corpusId,
      name: document.name,
      kind: document.kind,
      meta: document.meta,
    });
    for (const excerpt of document.excerpts) {
      seq += 1;
      await ctx.db.insert("corpusExcerpts", {
        corpusId,
        documentId,
        seq,
        text: excerpt.text,
        provenance: excerpt.provenance,
        sensitivity: excerpt.sensitivity ?? "unreviewed",
        labels: excerpt.labels,
        reviewState: "accepted",
        exclusion: hasLocalPath(excerpt.text) || hasLocalPath(excerpt.provenance)
          ? "local-path" : undefined,
      });
    }
  }

  await audit(ctx, {
    userId,
    brandId,
    action: input.auditAction,
    summary: `Created corpus v${version} — ${documents.length} document(s), ${excerptCount} excerpt(s), origin ${origin}.`,
    metadata: { corpusId: String(corpusId), version, origin },
  });

  return { corpusId: String(corpusId), version, excerptCount };
}

/**
 * Lab-folder import (C8, D-18): the CLI posts to /api/ops/lab-import, which
 * authenticates the ops bearer secret (timing-safe compare + rate limit +
 * failure audit) and invokes this internal mutation. No user identity exists
 * on the CLI path, so the function is internal-only: it is unreachable from
 * the internet except through the guarded route. It re-runs the secret scan
 * server-side (hard fail) and reuses the shared immutable-version insert
 * helper.
 */
export const importLabBundle = internalMutation({
  args: {
    brandId: brandIdValidator,
    files: v.array(
      v.object({
        name: v.string(),
        text: v.string(),
      })
    ),
  },
  handler: async (ctx, args) => {
    if (args.files.length === 0) {
      throw new Error("The lab bundle contains no files.");
    }

    // Authoritative server-side classification + secret scan (hard fail, D-18).
    const built = args.files.map((file) => buildLabDocument(file.name, file.text));
    const summary = summarizeLabBundle(built);

    const documents = built
      .map((document) => ({
        name: document.name,
        kind: document.kind,
        text: document.text,
        meta: { source: "cli", bytes: document.text.length },
        excerpts: document.excerpts
          .filter((excerpt) => !excerpt.unusable)
          .map((excerpt) => ({
            text: excerpt.text,
            provenance: excerpt.provenance,
          })),
      }))
      .filter((document) => document.excerpts.length > 0);

    const result = await insertCorpusVersion(ctx, {
      userId: "cli:lab-import",
      brandId: args.brandId,
      origin: "cli",
      documents,
      auditAction: "corpus.lab_import",
    });

    await audit(ctx, {
      userId: "cli:lab-import",
      brandId: args.brandId,
      action: "corpus.lab_import_report",
      summary: `Lab import scan: ${summary.documentCount} document(s), ${summary.excerptCount} excerpt candidate(s), ${summary.usableCount} usable.`,
    });

    return result;
  },
});

export const recordExcerptCorrection = mutation({
  args: {
    brandId: brandIdValidator,
    // Unsaved upload previews have no source yet.
    corpusId: v.optional(v.id("corpora")),
    documentName: v.string(),
    excerptPreview: v.string(),
    correction: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    await requireBrandAccess(ctx, userId, args.brandId);

    const source = args.corpusId ? await ctx.db.get(args.corpusId) : null;
    if (args.corpusId && (!source || source.brandId !== args.brandId)) throw new Error(sourceDenied);
    if (source) await requireSourceAccess(ctx, userId, source);
    const correction = args.correction.trim();
    if (!correction) {
      throw new Error("A correction note is required.");
    }

    if (source?.origin === "github-issue") {
      await audit(ctx, {
        userId, brandId: args.brandId, action: "corpus.excerpt_correction",
        summary: "Captured a correction for a private source.",
        metadata: { corpusId: source._id },
      });
      return { recorded: true };
    }
    await audit(ctx, {
      userId,
      brandId: args.brandId,
      action: "corpus.excerpt_correction",
      summary: `Captured parser correction for an unusable extract from "${args.documentName}". The extract stays blocked from the corpus.`,
      metadata: {
        documentName: args.documentName,
        excerptPreview: args.excerptPreview.slice(0, 280),
        correction,
      },
    });

    return { recorded: true };
  },
});

export const updateExcerptReview = mutation({
  args: {
    excerptId: v.id("corpusExcerpts"),
    sensitivity: v.optional(excerptSensitivityValidator),
    reviewState: v.optional(excerptReviewStateValidator),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const excerpt = await ctx.db.get(args.excerptId);
    if (!excerpt) throw new Error("Excerpt not found");
    const corpus = await ctx.db.get(excerpt.corpusId);
    if (!corpus) throw new Error("Corpus not found");
    await requireSourceAccess(ctx, userId, corpus);

    await ctx.db.patch(args.excerptId, {
      ...(args.sensitivity !== undefined ? { sensitivity: args.sensitivity } : {}),
      ...(args.reviewState !== undefined ? { reviewState: args.reviewState } : {}),
    });

    // D-17 governs exactly this flip: sensitivity (e.g. internal-only →
    // public-safe) decides whether an excerpt is ever quotable, so the
    // old → new values land in the audit trail.
    const changed: string[] = [];
    if (args.sensitivity !== undefined && args.sensitivity !== excerpt.sensitivity) {
      changed.push(`sensitivity ${excerpt.sensitivity} → ${args.sensitivity}`);
    }
    if (args.reviewState !== undefined && args.reviewState !== excerpt.reviewState) {
      changed.push(`review state ${excerpt.reviewState} → ${args.reviewState}`);
    }
    await audit(ctx, {
      userId,
      brandId: corpus.brandId,
      action: "corpus.excerpt_review",
      summary:
        changed.length > 0
          ? `Excerpt #${excerpt.seq} review updated — ${changed.join(", ")}.`
          : `Excerpt #${excerpt.seq} review re-saved with unchanged values (sensitivity ${excerpt.sensitivity}, review state ${excerpt.reviewState}).`,
      metadata: {
        excerptId: String(excerpt._id),
        corpusId: String(corpus._id),
        previousSensitivity: excerpt.sensitivity,
        sensitivity: args.sensitivity ?? excerpt.sensitivity,
        previousReviewState: excerpt.reviewState,
        reviewState: args.reviewState ?? excerpt.reviewState,
      },
    });

    return { updated: true };
  },
});

export const listCorpora = query({
  args: { brandId: brandIdValidator },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    await requireBrandAccess(ctx, userId, args.brandId);
    const rows = await ctx.db
      .query("corpora")
      .withIndex("by_brand_and_version", (q) =>
        q.eq("brandId", args.brandId)
      )
      .order("desc")
      .collect();
    const visible = [];
    for (const source of rows) {
      if (await canAccessSource(ctx, userId, source)) visible.push(source);
    }
    return visible;
  },
});

export const getCorpus = query({
  args: { corpusId: v.id("corpora"), excerptLimit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const corpusId = ctx.db.normalizeId("corpora", args.corpusId);
    if (!corpusId) return null;
    const corpus = await ctx.db.get(corpusId);
    if (!corpus) return null;
    try {
      await requireSourceAccess(ctx, userId, corpus);
    } catch (error) {
      if (corpus.origin === "github-issue") throw error;
      return null;
    }

    const documents = await ctx.db
      .query("corpusDocuments")
      .withIndex("by_corpus", (q) => q.eq("corpusId", corpusId))
      .collect();
    // Immutable versions are never deleted, so a full collect ships every
    // excerpt `text` on every read. Take a bounded page and let the client
    // request more.
    const excerptLimit = Math.min(Math.max(args.excerptLimit ?? 200, 1), 1000);
    const excerpts = await ctx.db
      .query("corpusExcerpts")
      .withIndex("by_corpus_and_seq", (q) => q.eq("corpusId", corpusId))
      .order("asc")
      .take(excerptLimit + 1);
    const hasMoreExcerpts = excerpts.length > excerptLimit;

    return {
      corpus,
      documents: documents.sort((a, b) => a._creationTime - b._creationTime),
      excerpts: excerpts
        .slice(0, excerptLimit)
        .sort((a, b) => a.seq - b.seq),
      hasMoreExcerpts,
    };
  },
});

export const listCorpusExcerptPreview = query({
  args: {
    corpusId: v.id("corpora"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const corpusId = ctx.db.normalizeId("corpora", args.corpusId);
    if (!corpusId) return null;
    const corpus = await ctx.db.get(corpusId);
    if (!corpus) return null;
    try {
      await requireSourceAccess(ctx, userId, corpus);
    } catch (error) {
      if (corpus.origin === "github-issue") throw error;
      return null;
    }
    const limit = Math.min(Math.max(args.limit ?? 12, 1), 100);
    const excerpts = await ctx.db
      .query("corpusExcerpts")
      .withIndex("by_corpus_and_seq", (q) => q.eq("corpusId", corpusId))
      .order("asc")
      .take(limit + 1);
    const hasMore = excerpts.length > limit;
    return { excerpts: excerpts.slice(0, limit), hasMore };
  },
});
