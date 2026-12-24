"use node";
import { articleArtifactVersion, articlePublicationSourceVersion } from "../lib/articleContracts";
import { v } from "convex/values";
import { action, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireUserId } from "./campaignAccess";
import {
  readArticlePublication,
  articleEvidenceKey,
} from "../lib/articlePublication";
import { blogEditorialFingerprint } from "../lib/blogContract";
import type { Doc, Id } from "./_generated/dataModel";
/** Reads the article’s pull request and its page. Buffer is not asked anything. */
export async function refreshArticle(
  ctx: ActionCtx, userId: string, args: { postId: Id<"v2Posts"> },
): Promise<{ recorded: boolean; reason?: string }> {
  const post: Doc<"v2Posts"> = await ctx.runQuery(
    internal.articleDependencies.context,
    { ...args, userId },
  );
  if (!post.prUrl)
    return {
      recorded: false,
      reason: "Open or adopt the bound article PR first.",
    };
  const artifact = post.blogArtifact;
  if (artifact?.editorialFingerprint !== undefined && artifact.editorialFingerprint !== blogEditorialFingerprint(post)) {
    return { recorded: false, reason: "The exported editorial version changed; review before verifying publication." };
  }
  if (artifact?.heroSha256 !== undefined && !/^[a-f0-9]{64}$/u.test(artifact.heroSha256)) {
    return { recorded: false, reason: "The bound hero hash is unverified; review the prepared publication artifact." };
  }
  const boundVisualHero = artifact?.editorialFingerprint !== undefined && artifact.heroSha256 !== undefined && artifact.coverImageAlt !== undefined;
  if (
    !boundVisualHero && post.heroImageStorageId &&
    (!post.preparedHero ||
      post.preparedHero.sourceStorageId !== post.heroImageStorageId)
  )
    return {
      recorded: false,
      reason:
        "Prepare and review the current uploaded hero before checking publication.",
    };
  const result = await readArticlePublication({
    prUrl: post.prUrl,
    branchName: post.branchName,
    title: post.title,
    content: post.content,
    slug: post.blogSlug,
    artifact: post.blogArtifact,
    publicationIntent: post.blogPublicationIntent,
    excerpt: post.blogExcerpt,
    author: post.blogAuthor,
    category: post.blogCategory,
    tags: post.blogTags,
    coverImageAlt: boundVisualHero ? artifact!.coverImageAlt : post.coverImageAlt,
    heroSha256: boundVisualHero ? artifact!.heroSha256 :
      post.preparedHero?.sourceStorageId === post.heroImageStorageId
        ? post.preparedHero?.sha256
        : undefined,
    editorialVersion: blogEditorialFingerprint(post),
  });
  const recorded = await ctx.runMutation(
    internal.articleDependencies.record,
    {
      ...args,
      userId,
      expectedArtifactVersion: articleArtifactVersion(post.blogArtifact),
      expectedSourceVersion: articlePublicationSourceVersion(post),
      ...result,
      key: articleEvidenceKey(result.evidence),
    },
  );
  return {
    recorded,
    reason: recorded
      ? result.evidence.reason
      : "Article changed during verification; check the current version again.",
  };
}
export const refresh = action({
  args: { postId: v.id("v2Posts") },
  returns: v.object({ recorded: v.boolean(), reason: v.optional(v.string()) }),
  handler: async (ctx, args): Promise<{ recorded: boolean; reason?: string }> => refreshArticle(ctx, await requireUserId(ctx), args),
});
