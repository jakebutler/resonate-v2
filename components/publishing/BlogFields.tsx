import { isClientE2eAuthBypassRequested } from "@/lib/e2eAuthBypass";
import { BlogExportPreview } from "../BlogExportPreview";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { localFixtureTokenUrl } from "@/lib/localFixtureAuth";
import { approvalArticleSignature, publicationMetadataSignature } from "@/lib/publicationReview";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { Dispatch, SetStateAction } from "react";
import type { PersistedCalendarItem } from "./calendarItem";

export type BlogApprovalReview = FunctionReturnType<typeof api.publishing.getApprovalReview>;

export function visualPanelsEnabled() {
  return process.env.NEXT_PUBLIC_EDITORIAL_VISUALS_ENABLED === "1" || Boolean(localFixtureTokenUrl({
    runtime: process.env.NODE_ENV, bypass: isClientE2eAuthBypassRequested(),
    convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL, tokenUrl: process.env.NEXT_PUBLIC_VISUAL_FIXTURE_TOKEN_URL,
    vercel: Boolean(process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL),
  }));
}

const BLOG_CATEGORIES = [
  "strategy",
  "product",
  "engineering",
  "culture",
  "research",
] as const;

export const DEFAULT_BLOG_AUTHOR = "Jake Butler";

export const DEFAULT_BLOG_CATEGORY = "strategy";

export function slugifyTitle(title: string) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export type BlogPublishSnapshot = {
  articleChanged?: boolean;
  title?: string; content?: string; publicationIntent?: "draft" | "published"; coverImageAlt?: string;
  excerpt?: string;
  author?: string;
  category?: string;
  tags: string[];
  slug?: string;
  heroImageUrl?: string;
};

export function parseTagsInput(value: string) {
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

export function blogPrBlockedReason(
  post: PersistedCalendarItem["post"],
  snapshot?: BlogPublishSnapshot | null,
  approvedVisualHero = false
): string | null {
  if (!post.title.trim() || !post.content.trim()) {
    return "Title and content are required before opening a PR.";
  }
  const excerpt = snapshot?.excerpt?.trim() || post.blogExcerpt?.trim();
  if (!excerpt) return "Add an excerpt before opening a PR.";
  const author = snapshot?.author?.trim() || post.blogAuthor?.trim();
  if (!author) return "Add an author before opening a PR.";
  const category = snapshot?.category?.trim() || post.blogCategory?.trim();
  if (!category) return "Add a category before opening a PR.";
  const tags = snapshot?.tags?.length ? snapshot.tags : post.blogTags;
  if (!(tags?.length ?? 0)) {
    return "Add at least one tag in the Tags field before opening a PR.";
  }
  const hero =
    snapshot?.heroImageUrl?.trim() ||
    post.heroImageUrl?.trim() ||
    post.heroImageStorageId;
  if (!hero && !approvedVisualHero) return "Add a hero image before opening a PR.";
  if (!post.blogPublicationIntent || (!approvedVisualHero && !post.coverImageAlt?.trim())) return "Save and review publication intent and manual cover alt text.";
  if (!approvedVisualHero && !post.preparedHero) return "Prepare and review the exported hero crop before approval.";
  return null;
}

export function blogPrReady(
  post: PersistedCalendarItem["post"],
  snapshot?: BlogPublishSnapshot | null,
  approvedVisualHero = false
) {
  return blogPrBlockedReason(post, snapshot, approvedVisualHero) === null;
}

export function approvalReviewMatchesPost(post: PersistedCalendarItem["post"], review: BlogApprovalReview | undefined) {
  return Boolean(review && review.articleSignature === approvalArticleSignature(post) && review.metadataSignature === publicationMetadataSignature(post));
}

export function visualPublicationReviewReason(post: PersistedCalendarItem["post"], review: BlogApprovalReview | undefined, enabled: boolean): string | null {
  if (!enabled || (post.contentFingerprint === undefined && !review?.hasVisuals)) return null;
  if (!approvalReviewMatchesPost(post, review)) return "Wait for the target's current saved article and visual review.";
  if (review?.blockedReason) return review.blockedReason;
  return review?.hasVisuals && !review.publicationQualified ? "Live visual provider qualification is required before opening a publication PR." : null;
}

type BlogFieldsProps = {
  post: PersistedCalendarItem["post"];
  blogExcerpt: string; blogAuthor: string; blogCategory: string; blogTagsInput: string; blogSlug: string;
  blogPublicationIntent: "draft" | "published"; coverImageAlt: string;
  heroCrop: "centre" | "north" | "south"; heroUploading: boolean; heroUploadError: string | null;
  exportedHeroUrl: string | null | undefined; heroImageUrl: string;
  resolvedHeroUrl: string | null | undefined; heroPreviewUrl: string; blogMetadataChanged: boolean;
  setBlogExcerpt: Dispatch<SetStateAction<string>>; setBlogAuthor: Dispatch<SetStateAction<string>>;
  setBlogCategory: Dispatch<SetStateAction<string>>; setBlogTagsInput: Dispatch<SetStateAction<string>>;
  setSlugTouched: Dispatch<SetStateAction<boolean>>; setBlogSlug: Dispatch<SetStateAction<string>>;
  setBlogPublicationIntent: Dispatch<SetStateAction<"draft" | "published">>;
  setCoverImageAlt: Dispatch<SetStateAction<string>>;
  setHeroCrop: Dispatch<SetStateAction<"centre" | "north" | "south">>;
  setHeroUploading: Dispatch<SetStateAction<boolean>>; setHeroUploadError: Dispatch<SetStateAction<string | null>>;
  setHeroImageUrl: Dispatch<SetStateAction<string>>;
  setHeroImageStorageId: Dispatch<SetStateAction<Id<"_storage"> | undefined>>;
  prepareHero: (args: FunctionArgs<typeof api.blogHero.prepare>) => Promise<FunctionReturnType<typeof api.blogHero.prepare>>;
  handleHeroUpload: (file: File) => Promise<void>;
};

export function BlogFields(props: BlogFieldsProps) {
  const {
    post,
    blogExcerpt,
    blogAuthor,
    blogCategory,
    blogTagsInput,
    blogSlug,
    blogPublicationIntent,
    coverImageAlt,
    heroCrop,
    heroUploading,
    heroUploadError,
    exportedHeroUrl,
    heroImageUrl,
    resolvedHeroUrl,
    heroPreviewUrl,
    blogMetadataChanged,
    setBlogExcerpt,
    setBlogAuthor,
    setBlogCategory,
    setBlogTagsInput,
    setSlugTouched,
    setBlogSlug,
    setBlogPublicationIntent,
    setCoverImageAlt,
    setHeroCrop,
    setHeroUploading,
    setHeroUploadError,
    setHeroImageUrl,
    setHeroImageStorageId,
    prepareHero,
    handleHeroUpload,
  } = props;
  return (
            <div className="space-y-2 rounded-md border border-black/10 bg-black/[0.02] p-3">
              <p className="text-xs font-semibold text-gray-700">Blog metadata</p>
              <label className="block text-xs font-semibold text-gray-600">
                Excerpt
                <textarea
                  className="mt-1 min-h-16 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => setBlogExcerpt(event.target.value)}
                  value={blogExcerpt}
                />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Author
                <input
                  className="mt-1 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => setBlogAuthor(event.target.value)}
                  value={blogAuthor}
                />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Category
                <select
                  className="mt-1 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => setBlogCategory(event.target.value)}
                  value={blogCategory}
                >
                  {BLOG_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Tags
                <input
                  className="mt-1 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => setBlogTagsInput(event.target.value)}
                  placeholder="Corvo Labs, strategy"
                  value={blogTagsInput}
                />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Slug
                <input
                  className="mt-1 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => {
                    setSlugTouched(true);
                    setBlogSlug(event.target.value);
                  }}
                  value={blogSlug}
                />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Publication intent
                <select aria-label="Publication intent" className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={blogPublicationIntent} onChange={e => setBlogPublicationIntent(e.target.value as "draft" | "published")}>
                  <option value="draft">Draft — keep hidden</option>
                  <option value="published">Published — visible when merged</option>
                </select>
              </label>
              <p className="text-xs text-amber-800">Published articles become visible when merged, even with a future date. Resonate never merges automatically.</p>
              <label className="block text-xs font-semibold text-gray-600">
                Cover image alt text
                <textarea aria-label="Cover image alt text" className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={coverImageAlt} onChange={e => setCoverImageAlt(e.target.value)} />
              </label>
              <label className="block text-xs font-semibold text-gray-600">Exported crop
                <select value={heroCrop} onChange={e => setHeroCrop(e.target.value as typeof heroCrop)} aria-label="Exported crop">
                  <option value="centre">Centre</option><option value="north">Top</option><option value="south">Bottom</option>
                </select>
              </label>
              <button type="button" disabled={!post.heroImageStorageId || heroUploading || blogMetadataChanged} className="rounded bg-[#15616d] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" onClick={async () => {
                setHeroUploading(true); setHeroUploadError(null);
                try { await prepareHero({postId: post._id, crop: heroCrop}); }
                catch (error) { setHeroUploadError(error instanceof Error ? error.message : "Hero preparation failed"); }
                finally { setHeroUploading(false); }
              }}>Prepare exported hero</button>
              <p className="text-xs text-gray-600">Save the original upload first, prepare the crop, then review it before approval. External URLs remain readable; new exports require an upload.</p>
              {exportedHeroUrl && <img alt={post.coverImageAlt ?? "Export crop preview"} src={exportedHeroUrl} className="aspect-video w-full rounded object-cover" />}
              {post.preparedHero && <p className="text-xs text-gray-600">1600×900 WebP · {post.preparedHero.byteLength.toLocaleString()} bytes · {post.preparedHero.crop}</p>}
              <BlogExportPreview post={post} />
              <label className="block text-xs font-semibold text-gray-600">
                Hero image URL
                <input
                  className="mt-1 w-full rounded-md border border-black/15 px-2 py-1.5 text-sm"
                  onChange={(event) => {
                    setHeroImageUrl(event.target.value);
                    if (event.target.value.trim()) {
                      setHeroImageStorageId(undefined);
                    }
                  }}
                  placeholder="https://..."
                  value={heroImageUrl}
                />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Upload hero image
                <input
                  accept="image/png,image/jpeg,image/webp"
                  className="mt-1 block w-full text-xs"
                  disabled={heroUploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void handleHeroUpload(file);
                    event.target.value = "";
                  }}
                  type="file"
                />
              </label>
              {heroUploadError ? (
                <p role="alert" className="mt-1 text-xs font-semibold text-red-700">
                  {heroUploadError}
                </p>
              ) : null}
              {(heroImageUrl || resolvedHeroUrl) && (
                <div className="mt-2 space-y-1">
                  <img
                    alt="Hero preview"
                    className="h-auto max-w-full rounded"
                    referrerPolicy="no-referrer"
                    src={heroPreviewUrl}
                  />
                  <p className="line-clamp-2 break-all text-[11px] text-gray-500">
                    {heroPreviewUrl}
                  </p>
                </div>
              )}
            </div>
  );
}

export function blogPrRecordingMessage(error: string, receipt: { prUrl: string; branchName: string }) {
  return <>{error} <a href={receipt.prUrl} target="_blank" rel="noopener noreferrer" className="underline">Inspect created pull request</a>. Branch: <code>{receipt.branchName}</code>. Inspect this receipt before retrying.</>;
}
