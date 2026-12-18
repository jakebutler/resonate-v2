import { EditorialFigurePanel } from "@/components/EditorialFigurePanel";
import { EditorialVisualPanel } from "@/components/EditorialVisualPanel";
import { LinkedFigureEvidencePanel } from "@/components/LinkedFigureEvidencePanel";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { normalizeScheduledDate } from "@/lib/calendarDates";
import { useAction, useQuery } from "convex/react";
import { Save } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  BlogFields,
  type BlogPublishSnapshot,
  DEFAULT_BLOG_AUTHOR,
  DEFAULT_BLOG_CATEGORY,
  parseTagsInput,
  slugifyTitle,
  visualPanelsEnabled,
} from "./BlogFields";
import { type PersistedCalendarItem, channelLabel } from "./calendarItem";
import { Badge } from "./PostDetail";

export function PersistedPostComposer(props: {
  focusContent: boolean;
  onContentFocused: () => void;
  embedded?: boolean;
  item: PersistedCalendarItem;
  onPublishSnapshotChange?: (snapshot: BlogPublishSnapshot) => void;
  onSave: (values: {
    title: string;
    content: string;
    linkedinFirstComment?: string;
    expectedArticleSignature?: string;
    scheduledDate: string;
    scheduledTime: string;
    timezone: string;
    blogMetadata?: {
      blogExcerpt?: string;
      blogAuthor?: string;
      blogCategory?: string;
      blogTags?: string[];
      blogSlug?: string;
    blogPublicationIntent?: "draft" | "published";
    coverImageAlt?: string;
      heroImageUrl?: string;
      heroImageStorageId?: Id<"_storage">;
    preparedHero?: import("@/convex/_generated/dataModel").Doc<"v2Posts">["preparedHero"];
    };
  }) => void;
}) {
  const { item } = props;
  const post = item.post;
  const intent = item.intent;
  // v2-owned storage module — the legacy posts.generateUploadUrl retires at
  // the ADR 0004 cutover.
  const uploadImage = useAction(api.v2Storage.uploadImage);
  const prepareHero = useAction(api.blogHero.prepare);
  const [heroCrop, setHeroCrop] = useState<"centre" | "north" | "south">("centre");
  const exportedHeroUrl = useQuery(api.v2Storage.getFileUrl, post.preparedHero ? {fileId: post.preparedHero.storageId} : "skip");
  const [title, setTitle] = useState(post.title);
  const [content, setContent] = useState(post.content);
  const [linkedinFirstComment, setLinkedinFirstComment] = useState(post.linkedinFirstComment ?? "");
  const [savedArticle, setSavedArticle] = useState({ title: post.title, content: post.content, firstComment: post.linkedinFirstComment ?? "" });
  const [editorBaseSignature, setEditorBaseSignature] = useState(JSON.stringify({ title: post.title, content: post.content, linkedinFirstComment: post.linkedinFirstComment ?? "" }));
  const [externalConflict, setExternalConflict] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (savedArticle.title !== post.title || savedArticle.content !== post.content || savedArticle.firstComment !== (post.linkedinFirstComment ?? "")) {
    const clean = title === savedArticle.title && content === savedArticle.content && linkedinFirstComment === savedArticle.firstComment;
    const acknowledged = title.trim() === post.title && content === post.content && linkedinFirstComment.trim() === (post.linkedinFirstComment ?? "");
    setSavedArticle({ title: post.title, content: post.content, firstComment: post.linkedinFirstComment ?? "" });
    if (clean || acknowledged) {
      setTitle(post.title);
      setContent(post.content);
      setLinkedinFirstComment(post.linkedinFirstComment ?? "");
      setEditorBaseSignature(JSON.stringify({ title: post.title, content: post.content, linkedinFirstComment: post.linkedinFirstComment ?? "" }));
      setExternalConflict(false);
    } else {
      setExternalConflict(true);
    }
  }
  const [blogExcerpt, setBlogExcerpt] = useState(post.blogExcerpt ?? "");
  const [blogAuthor, setBlogAuthor] = useState(post.blogAuthor ?? DEFAULT_BLOG_AUTHOR);
  const [blogCategory, setBlogCategory] = useState(
    post.blogCategory ?? DEFAULT_BLOG_CATEGORY
  );
  const [blogTagsInput, setBlogTagsInput] = useState((post.blogTags ?? []).join(", "));
  const [blogSlug, setBlogSlug] = useState(post.blogSlug ?? slugifyTitle(post.title));
  const [blogPublicationIntent, setBlogPublicationIntent] = useState<"draft" | "published">(post.blogPublicationIntent ?? "draft");
  const [coverImageAlt, setCoverImageAlt] = useState(post.coverImageAlt ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(post.blogSlug));
  const [heroImageUrl, setHeroImageUrl] = useState(post.heroImageUrl ?? "");
  const [heroImageStorageId, setHeroImageStorageId] = useState<Id<"_storage"> | undefined>(
    post.heroImageStorageId
  );
  const [heroUploading, setHeroUploading] = useState(false);
  const [heroUploadError, setHeroUploadError] = useState<string | null>(null);
  const resolvedHeroUrl = useQuery(
    api.v2Storage.getFileUrl,
    heroImageStorageId ? { fileId: heroImageStorageId, postId: post._id } : "skip"
  );
  const [scheduledDate, setScheduledDate] = useState(
    normalizeScheduledDate(intent?.scheduledDate ?? post.scheduledDate) ?? ""
  );
  const [scheduledTime, setScheduledTime] = useState(
    intent?.scheduledTime ?? post.scheduledTime ?? ""
  );
  const [timezone, setTimezone] = useState(
    intent?.timezone ?? post.timezone ?? "America/Los_Angeles"
  );

  // Server-side link/fallback edits update an untouched composer field. Preserve
  // local typing when it already differs from the last saved value.
  const previousSaved = useRef({title:post.title, content:post.content, comment:post.linkedinFirstComment ?? "", date:normalizeScheduledDate(intent?.scheduledDate ?? post.scheduledDate) ?? "", time:intent?.scheduledTime ?? post.scheduledTime ?? "", timezone:intent?.timezone ?? post.timezone ?? "America/Los_Angeles"});
  useEffect(() => {
    const old=previousSaved.current;
    const next={title:post.title, content:post.content, comment:post.linkedinFirstComment ?? "", date:normalizeScheduledDate(intent?.scheduledDate ?? post.scheduledDate) ?? "", time:intent?.scheduledTime ?? post.scheduledTime ?? "", timezone:intent?.timezone ?? post.timezone ?? "America/Los_Angeles"};
    setTitle(current=>current===old.title?next.title:current);
    setContent(current=>current===old.content?next.content:current);
    setLinkedinFirstComment(current=>current===old.comment?next.comment:current);
    setScheduledDate(current=>current===old.date?next.date:current);
    setScheduledTime(current=>current===old.time?next.time:current);
    setTimezone(current=>current===old.timezone?next.timezone:current);
    previousSaved.current=next;
  },[post.title,post.content,post.linkedinFirstComment,post.scheduledDate,post.scheduledTime,post.timezone,intent?.scheduledDate,intent?.scheduledTime,intent?.timezone]);

  const contentChanged =
    title.trim() !== post.title ||
    content !== post.content ||
    (post.channelId === "linkedin" &&
      linkedinFirstComment.trim() !== (post.linkedinFirstComment ?? "").trim());
  const persistedScheduleDate =
    normalizeScheduledDate(intent?.scheduledDate ?? post.scheduledDate) ?? "";
  const scheduleChanged =
    scheduledDate !== persistedScheduleDate ||
    scheduledTime !== (intent?.scheduledTime ?? post.scheduledTime ?? "") ||
    timezone !== (intent?.timezone ?? post.timezone ?? "America/Los_Angeles");
  const blogTags = useMemo(() => parseTagsInput(blogTagsInput), [blogTagsInput]);
  const blogMetadataChanged =
    post.channelId === "corvo-blog" &&
    (blogExcerpt !== (post.blogExcerpt ?? "") ||
      blogAuthor !== (post.blogAuthor ?? "") ||
      blogCategory !== (post.blogCategory ?? "") ||
      JSON.stringify(blogTags) !== JSON.stringify(post.blogTags ?? []) ||
      blogSlug !== (post.blogSlug ?? "") ||
      heroImageUrl !== (post.heroImageUrl ?? "") ||
      heroImageStorageId !== post.heroImageStorageId ||
      blogPublicationIntent !== post.blogPublicationIntent || coverImageAlt !== (post.coverImageAlt ?? ""));
  const heroPreviewUrl = heroImageUrl.trim() || resolvedHeroUrl || "";
  const canSave =
    (contentChanged || scheduleChanged || blogMetadataChanged) && title.trim().length > 0;

  const notifyPublishSnapshot = props.onPublishSnapshotChange;
  useEffect(() => {
    if (post.channelId !== "corvo-blog" || !notifyPublishSnapshot) return;
    notifyPublishSnapshot({
      articleChanged: contentChanged || externalConflict || saving,
      title, content, publicationIntent: blogPublicationIntent, coverImageAlt,
      excerpt: blogExcerpt,
      author: blogAuthor,
      category: blogCategory,
      tags: blogTags,
      slug: blogSlug,
      heroImageUrl: heroPreviewUrl || undefined,
    });
  }, [
    title, content, blogPublicationIntent, coverImageAlt,
    blogAuthor,
    blogCategory,
    blogExcerpt,
    blogSlug,
    blogTags,
    contentChanged,
    externalConflict,
    saving,
    heroPreviewUrl,
    post.channelId,
    notifyPublishSnapshot,
  ]);

  async function handleHeroUpload(file: File) {
    setHeroUploadError("");
    setHeroUploading(true);
    try {
      const extension = file.name.match(/\.(png|jpe?g|webp)$/i)?.[1].toLowerCase();
      const extensionType = extension === "png" ? "image/png" : extension === "jpg" || extension === "jpeg" ? "image/jpeg" : extension === "webp" ? "image/webp" : "";
      const contentType = file.type || extensionType;
      if (!["image/png", "image/jpeg", "image/webp"].includes(contentType) || (file.type && extensionType && file.type !== extensionType)) throw new Error("Choose a PNG, JPEG or WebP image.");
      const { storageId } = await uploadImage({ brandId: post.brandId, fileName: file.name, contentType, bytes: await file.arrayBuffer() });
      setHeroImageStorageId(storageId);
      setHeroImageUrl("");
    } catch (error) {
      setHeroUploadError(
        error instanceof Error
          ? `Hero image upload failed: ${error.message}`
          : "Hero image upload failed — the image was not attached. Try again before saving."
      );
    } finally {
      setHeroUploading(false);
    }
  }

  return (
    <section
      className={
        props.embedded
          ? undefined
          : "mt-5 rounded-lg border border-black/10 p-4"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold">Composer</h4>
          <p className="mt-1 text-xs text-gray-500">
            Edit post content and metadata. Content changes require re-approval; date-only schedule
            edits keep the current approval state.
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          <Badge>{post.brandId}</Badge>
          <Badge>{channelLabel(post.channelId)}</Badge>
        </div>
      </div>

      <fieldset disabled={saving} className="contents">
      <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-gray-600">
            Title
            <input
              className="mt-1 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
              onChange={(event) => {
                const nextTitle = event.target.value;
                setTitle(nextTitle);
                if (!slugTouched) {
                  setBlogSlug(slugifyTitle(nextTitle));
                }
              }}
              value={title}
            />
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            Content
            <textarea
              autoFocus={props.focusContent}
              onFocus={props.focusContent ? props.onContentFocused : undefined}
              className="mt-1 min-h-40 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
              onChange={(event) => setContent(event.target.value)}
              value={content}
            />
          </label>
          {post.channelId === "linkedin" && (
            <label className="block text-xs font-semibold text-gray-600">
              First comment
              <textarea
                aria-label="First comment"
                className="mt-1 min-h-20 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
                onChange={(event) => setLinkedinFirstComment(event.target.value)}
                value={linkedinFirstComment}
              />
              <span className="mt-1 block font-normal text-gray-500">
                Published with the LinkedIn post. Changes require re-approval.
              </span>
            </label>
          )}
        </div>

        <div className="space-y-3">
          <label className="block text-xs font-semibold text-gray-600">
            Date
            <input
              className="mt-1 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
              onChange={(event) => setScheduledDate(event.target.value)}
              type="date"
              value={scheduledDate}
            />
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            Time
            <input
              className="mt-1 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
              onChange={(event) => setScheduledTime(event.target.value)}
              type="time"
              value={scheduledTime}
            />
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            Timezone
            <input
              className="mt-1 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
              onChange={(event) => setTimezone(event.target.value)}
              value={timezone}
            />
          </label>
          {post.channelId === "corvo-blog" && (
            <BlogFields
              {...{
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
              }}
            />
          )}
        </div>
      </div>

      </fieldset>
      {visualPanelsEnabled() && post.channelId === "corvo-blog" && <div className="mt-4">
        <EditorialVisualPanel key={`hero-${post._id}`} postId={post._id} brandId={post.brandId} savedContentChanged={contentChanged || externalConflict || saving} savedPostContext={{ title: post.title, blogSlug: post.blogSlug, channelId: post.channelId }} />
        {(post.sourceResearchBriefId || (post.sourceCampaignId && post.sourceExcerptIds?.length)) && <LinkedFigureEvidencePanel key={`linked-evidence-${post._id}`} postId={post._id} savedContentChanged={contentChanged || externalConflict || saving} />}
        <EditorialFigurePanel key={`figures-${post._id}`} postId={post._id} brandId={post.brandId} savedContentChanged={contentChanged || externalConflict || saving} />
      </div>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {externalConflict && <div role="alert" className="w-full text-sm text-amber-800">
          The saved article changed while you were editing. Your unsaved text is preserved. Reload the saved article before saving.
          <button type="button" className="ml-2 underline" onClick={() => {
            setTitle(post.title); setContent(post.content); setLinkedinFirstComment(post.linkedinFirstComment ?? "");
            setEditorBaseSignature(JSON.stringify({ title: post.title, content: post.content, linkedinFirstComment: post.linkedinFirstComment ?? "" })); setExternalConflict(false); setSaveError(null);
          }}>Reload saved article</button>
        </div>}
        {saveError && <p role="alert" className="w-full text-sm text-red-700">{saveError}</p>}
        <p className="text-xs text-gray-500">
          {contentChanged || blogMetadataChanged
            ? "Content or metadata changed: saving will clear approval."
            : scheduleChanged
              ? "Schedule-only change: approval is preserved."
              : "No unsaved composer changes."}
        </p>
        <button
          className="inline-flex items-center gap-1 rounded-md bg-[#15616d] px-3 py-2 text-sm font-semibold text-white hover:bg-[#104d56] disabled:opacity-50"
          disabled={!canSave || saving || externalConflict}
          onClick={async () => {
            setSaving(true); setSaveError(null);
            try { await props.onSave({
              title,
              content,
              expectedArticleSignature: post.contentFingerprint === undefined ? undefined : editorBaseSignature,
              linkedinFirstComment: post.channelId === "linkedin" ? linkedinFirstComment : undefined,
              scheduledDate,
              scheduledTime,
              timezone,
              blogMetadata: blogMetadataChanged
                ? {
                    blogExcerpt: blogExcerpt.trim(),
                    blogAuthor: blogAuthor.trim(),
                    blogCategory: blogCategory.trim(),
                    blogTags: blogTags,
                    blogSlug: blogSlug.trim(),
                    heroImageUrl:
                      heroImageUrl.trim() || resolvedHeroUrl || undefined,
                    heroImageStorageId,
                    blogPublicationIntent, coverImageAlt,
                  }
                : undefined,
            }); } catch (error) {
              setSaveError(error instanceof Error ? error.message : "Composer changes could not be saved.");
            } finally { setSaving(false); }
          }}
          type="button"
        >
          <Save size={15} />
          Save Composer Changes
        </button>
      </div>
    </section>
  );
}
