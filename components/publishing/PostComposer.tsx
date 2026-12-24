import { PostMediaEditor } from "./PostMediaEditor";
import { WritingFindings } from "@/components/WritingFindings";
import type { ScheduleEditorState } from "./ScheduleReview";
import { type ComposerValues, type MediaEdit, saveErrorCode } from "./usePublishingActions";
import { EditorialFigurePanel } from "@/components/EditorialFigurePanel";
import { EditorialVisualPanel } from "@/components/EditorialVisualPanel";
import { LinkedFigureEvidencePanel } from "@/components/LinkedFigureEvidencePanel";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { normalizeScheduledDate } from "@/lib/calendarDates";
import { useAction, useQuery } from "convex/react";
import { corvoWritingIssue } from "@/lib/corvoWriting";
import { Save } from "lucide-react";
import { FormField } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import { type PersistedCalendarItem, channelLabel, statusLabel, hasLiveBufferProviderPost } from "./calendarItem";
import { Badge } from "./PostDetail";

// Adopt remote metadata only while this input still matches its previous saved value.
function useSavedField<T>(saved: T) {
  const [value, setValue] = useState(saved);
  const [previous, setPrevious] = useState(saved);
  if (previous !== saved) {
    setPrevious(saved);
    if (value === previous) setValue(saved);
  }
  return [value, setValue] as const;
}

function CopyArticle({ title, body, brand }: { title: string; body: string; brand: string }) {
  const [message, setMessage] = useState("");
  const issue = corvoWritingIssue(brand, title, body);
  async function copy() {
    try {
      await navigator.clipboard.writeText([title, body].join("\n\n"));
      setMessage("Article copied.");
    } catch {
      setMessage("Clipboard unavailable. Select the text and copy it manually.");
    }
  }
  return <div className="space-y-2 text-rs-sm">
    <p>Publish manually in LinkedIn’s article editor. The calendar date is a reminder.</p>
    {issue && <p className="text-rs-attention">{issue.message}</p>}
    <button type="button" disabled={!title.trim() || !body.trim() || issue?.blocks} onClick={copy}
      className="min-h-11 rounded-control border border-rs-line px-3 font-medium text-rs-action disabled:opacity-50">
      Copy article
    </button>
    <p role="status">{message}</p>
  </div>;
}

export function PersistedPostComposer(props: {
  focusContent: boolean;
  onContentFocused: () => void;
  embedded?: boolean;
  seriesReview?: { saved: boolean; readOnly: boolean };
  item: PersistedCalendarItem;
  onPublishSnapshotChange?: (snapshot: BlogPublishSnapshot) => void;
  onSave: (values: ComposerValues) => Promise<boolean>;
  onScheduleEditorChange?: (state: ScheduleEditorState | null) => void;
}) {
  const { item, seriesReview } = props;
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
  const ownArticleSaves = useRef(new Set<string>());
  const [editorBaseSignature, setEditorBaseSignature] = useState(JSON.stringify({ title: post.title, content: post.content, linkedinFirstComment: post.linkedinFirstComment ?? "" }));
  const [externalConflict, setExternalConflict] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [mediaDirty, setMediaDirty] = useState(false);
  const [pendingWrites, setPendingWrites] = useState(0);
  const mediaFlush = useRef<(() => Promise<void>) | null>(null);
  const writeQueue = useRef(Promise.resolve());
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const defaults = useQuery(api.publishing.getNewPostDefaults, post.channelId === "linkedin" ? {} : "skip");
  const canEditMedia = Boolean(defaults?.editableBrandIds.includes(post.brandId));
  const deliveryReadOnly = post.channelId === "linkedin" && (hasLiveBufferProviderPost(item.providerState) ||
    ["submitted", "queued", "publishing", "published", "cancel-requested", "cancelled", "removed"].includes(item.providerState?.status ?? "") ||
    ["pending", "sending", "unknown", "ambiguous"].includes(item.lastAttempt?.status ?? ""));

  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const [refusal, setRefusal] = useState<"stale" | "sent" | null>(null);
  const readOnly = refusal === "sent" || Boolean(seriesReview?.readOnly) || deliveryReadOnly;
  const editVersion = useRef<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const answer = useRef<((accepted: boolean) => void) | null>(null);
  useEffect(() => () => { answer.current?.(false); }, []);
  function confirmApprovalReset() {
    return new Promise<boolean>(resolve => {
      answer.current = resolve;
      setConfirming(true);
    });
  }
  function decide(accepted: boolean) {
    answer.current?.(accepted);
    answer.current = null;
    setConfirming(false);
  }
  function beginEdit() {
    editVersion.current ??= item.saveVersion;
  }
  if (savedArticle.title !== post.title || savedArticle.content !== post.content || savedArticle.firstComment !== (post.linkedinFirstComment ?? "")) {
    const clean = title === savedArticle.title && content === savedArticle.content && linkedinFirstComment === savedArticle.firstComment;
    const acknowledged = title.trim() === post.title && content === post.content && linkedinFirstComment.trim() === (post.linkedinFirstComment ?? "");
    setSavedArticle({ title: post.title, content: post.content, firstComment: post.linkedinFirstComment ?? "" });
    const incomingSignature = JSON.stringify({ title: post.title, content: post.content, linkedinFirstComment: post.linkedinFirstComment ?? "" });
    const ownSave = ownArticleSaves.current.delete(incomingSignature);
    if (ownSave && !clean && !acknowledged) {
      // A queued media action can save text while the author keeps typing.
      // Advance the saved base without replacing the newer local input.
      setEditorBaseSignature(incomingSignature);
      setExternalConflict(false);
    } else if (clean || acknowledged) {
      setTitle(post.title);
      setContent(post.content);
      setLinkedinFirstComment(post.linkedinFirstComment ?? "");
      setEditorBaseSignature(JSON.stringify({ title: post.title, content: post.content, linkedinFirstComment: post.linkedinFirstComment ?? "" }));
      setExternalConflict(false);
    } else {
      setExternalConflict(true);
    }
  }
  const [blogExcerpt, setBlogExcerpt] = useSavedField(post.blogExcerpt ?? "");
  const [blogAuthor, setBlogAuthor] = useSavedField(post.blogAuthor ?? DEFAULT_BLOG_AUTHOR);
  const [blogCategory, setBlogCategory] = useSavedField(
    post.blogCategory ?? DEFAULT_BLOG_CATEGORY
  );
  const [blogTagsInput, setBlogTagsInput] = useSavedField((post.blogTags ?? []).join(", "));
  const [blogSlug, setBlogSlug] = useSavedField(post.blogSlug ?? slugifyTitle(post.title));
  const [blogPublicationIntent, setBlogPublicationIntent] = useSavedField<"draft" | "published">(post.blogPublicationIntent ?? "draft");
  const [coverImageAlt, setCoverImageAlt] = useSavedField(post.coverImageAlt ?? "");
  const [slugTouched, setSlugTouched] = useSavedField(Boolean(post.blogSlug));
  const [heroImageUrl, setHeroImageUrl] = useSavedField(post.heroImageUrl ?? "");
  const [heroImageStorageId, setHeroImageStorageId] = useSavedField<Id<"_storage"> | undefined>(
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

  function reload() {
    editVersion.current = null;
    setTitle(post.title);
    setContent(post.content);
    setLinkedinFirstComment(post.linkedinFirstComment ?? "");
    setEditorBaseSignature(JSON.stringify({ title: post.title, content: post.content, linkedinFirstComment: post.linkedinFirstComment ?? "" }));
    setScheduledDate(normalizeScheduledDate(intent?.scheduledDate ?? post.scheduledDate) ?? "");
    setScheduledTime(intent?.scheduledTime ?? post.scheduledTime ?? "");
    setTimezone(intent?.timezone ?? post.timezone ?? "America/Los_Angeles");
    setBlogExcerpt(post.blogExcerpt ?? "");
    setBlogAuthor(post.blogAuthor ?? DEFAULT_BLOG_AUTHOR);
    setBlogCategory(post.blogCategory ?? DEFAULT_BLOG_CATEGORY);
    setBlogTagsInput((post.blogTags ?? []).join(", "));
    setBlogSlug(post.blogSlug ?? slugifyTitle(post.title));
    setSlugTouched(Boolean(post.blogSlug));
    setBlogPublicationIntent(post.blogPublicationIntent ?? "draft");
    setCoverImageAlt(post.coverImageAlt ?? "");
    setHeroImageUrl(post.heroImageUrl ?? "");
    setHeroImageStorageId(post.heroImageStorageId);
    setExternalConflict(false);
    setRefusal(null);
    setSaveError(null);
  }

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
      blogAuthor !== (post.blogAuthor ?? DEFAULT_BLOG_AUTHOR) ||
      blogCategory !== (post.blogCategory ?? DEFAULT_BLOG_CATEGORY) ||
      JSON.stringify(blogTags) !== JSON.stringify(post.blogTags ?? []) ||
      blogSlug !== (post.blogSlug ?? slugifyTitle(post.title)) ||
      heroImageUrl !== (post.heroImageUrl ?? "") ||
      heroImageStorageId !== post.heroImageStorageId ||
      blogPublicationIntent !== (post.blogPublicationIntent ?? "draft") || coverImageAlt !== (post.coverImageAlt ?? ""));
  const heroPreviewUrl = heroImageUrl.trim() || resolvedHeroUrl || "";
  const canSave =
    (contentChanged || scheduleChanged || blogMetadataChanged) && title.trim().length > 0;

  const notifyScheduleEditor = props.onScheduleEditorChange;
  const reportedScheduleEdit = useRef(false);
  const scheduleSaveAllowed = (canSave || mediaDirty) && !saving && !externalConflict && refusal === null && !readOnly;
  const scheduleUnsaved = contentChanged || scheduleChanged || blogMetadataChanged || saving || mediaDirty || pendingWrites > 0 || externalConflict || Boolean(refusal);
  useEffect(() => {
    if (!scheduleUnsaved && !reportedScheduleEdit.current) return;
    reportedScheduleEdit.current = scheduleUnsaved;
    notifyScheduleEditor?.({ postId: post._id, unsavedChanges: scheduleUnsaved, canSave: scheduleSaveAllowed, save: () => saveButton.current?.click() });
  }, [notifyScheduleEditor, post._id, scheduleUnsaved, scheduleSaveAllowed]);
  useEffect(() => () => { notifyScheduleEditor?.(null); }, [notifyScheduleEditor]);

  useEffect(() => {
    if (!saving && !refusal && !externalConflict && !contentChanged && !scheduleChanged && !blogMetadataChanged && !heroUploading && pendingWrites === 0 && !mediaDirty)
      editVersion.current = null;
  }, [saving, refusal, externalConflict, contentChanged, scheduleChanged, blogMetadataChanged, heroUploading, pendingWrites, mediaDirty]);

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

  const latestSave = useRef<(mediaEdits?: MediaEdit[]) => Promise<boolean>>(async () => false);
  latestSave.current = async (mediaEdits) => {
    if (readOnly || refusal || externalConflict) return false;
    setSaveError(null);
    const ownSignature = JSON.stringify({ title: title.trim(), content, linkedinFirstComment: linkedinFirstComment.trim() });
    if (contentChanged) ownArticleSaves.current.add(ownSignature);
    try {
      const complete = await props.onSave({
        mediaEdits,
        confirmApprovalReset,
        expectedSaveVersion: editVersion.current ?? item.saveVersion,
        advanceVersion: version => { editVersion.current = version; },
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
      });
      if (!complete) ownArticleSaves.current.delete(ownSignature);
      return complete;
    } catch (error) {
      ownArticleSaves.current.delete(ownSignature);
      const code = saveErrorCode(error);
      if (code === "SAVE_REFUSED_STALE") setRefusal("stale");
      else if (code === "SAVE_REFUSED_SENT") setRefusal("sent");
      else setSaveError(error instanceof Error ? error.message : "Composer changes could not be saved.");
    }
    return false;
  };
  function queueSave(mediaEdits?: MediaEdit[]): Promise<boolean> {
    beginEdit();
    setPendingWrites(count => count + 1);
    const result = writeQueue.current.then(async () => {
      if (!mounted.current) return false;
      return latestSave.current(mediaEdits);
    });
    writeQueue.current = result.then(() => {}, () => {});
    return result.finally(() => { if (mounted.current) setPendingWrites(count => count - 1); });
  }
  async function saveAll() {
    setSaving(true);
    try {
      await mediaFlush.current?.();
      if (mounted.current) await queueSave();
    } catch { setSaveError("Save the image descriptions before scheduling."); }
    finally { if (mounted.current) setSaving(false); }
  }

  return (
    <section
      className={
        props.embedded
          ? undefined
          : "mt-5 rounded-lg border border-black/10 p-4"
      }
    >
      {!seriesReview && <div className="flex flex-wrap items-start justify-between gap-3">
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
      </div>}

      <fieldset disabled={saving || readOnly} onChangeCapture={beginEdit} className="contents">
      {seriesReview ? (
        <div className="space-y-4">
          <FormField label="Post text">
            <Textarea ref={bodyRef} className="min-h-56 max-h-[50dvh] resize-y px-3 py-3 leading-relaxed"
              value={content} onChange={event => setContent(event.target.value)} />
          </FormField>
          <WritingFindings field={bodyRef} brand={post.brandId} text={content} />
          <div className="grid min-w-0 gap-3 sm:grid-cols-[1fr_0.8fr_1.35fr]">
            <FormField label="Date">
              <Input className="min-h-11" type="date" value={scheduledDate}
                onChange={event => setScheduledDate(event.target.value)} />
            </FormField>
            <FormField label="Time">
              <Input className="min-h-11" type="time" value={scheduledTime}
                onChange={event => setScheduledTime(event.target.value)} />
            </FormField>
            <FormField label="Timezone">
              <Input className="min-h-11" data-schedule-fix="timezone" value={timezone}
                onChange={event => setTimezone(event.target.value)} />
            </FormField>
          </div>
          <details className="space-y-3 text-rs-md" open={Boolean(post.linkedinFirstComment?.trim())}>
            <summary className="cursor-pointer font-medium text-rs-action">
              {post.linkedinFirstComment?.trim() ? "First comment and title" : "Edit title or add a first comment"}
            </summary>
            <FormField label="Title" hint="The title helps you find this part in Resonate." error={!title.trim() ? "Enter a title to save this post." : undefined}>
              <Input ref={titleRef} className="min-h-11" data-schedule-fix="title" value={title} onChange={event => setTitle(event.target.value)} />
            </FormField>
            <WritingFindings field={titleRef} brand={post.brandId} text={title} />
            <FormField label="First comment" hint="Leave this blank unless your Buffer plan supports first comments.">
              <Textarea ref={commentRef} aria-label="First comment" value={linkedinFirstComment}
                onChange={event => setLinkedinFirstComment(event.target.value)} />
            </FormField>
            <WritingFindings field={commentRef} brand={post.brandId} text={linkedinFirstComment} />
          </details>
        </div>
      ) : <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-gray-600">
            Title
            <input ref={titleRef}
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
          <WritingFindings field={titleRef} brand={post.brandId} text={title} />
          <label className="block text-xs font-semibold text-gray-600">
            Content
            <textarea ref={bodyRef}
              autoFocus={props.focusContent}
              onFocus={props.focusContent ? props.onContentFocused : undefined}
              className="mt-1 min-h-40 w-full rounded-md border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#15616d] focus:ring-2 focus:ring-[#15616d]/15"
              onChange={(event) => setContent(event.target.value)}
              value={content}
            />
          </label>
          <WritingFindings field={bodyRef} brand={post.brandId} text={content} />
          {post.channelId === "linkedin-article" && <CopyArticle title={title} body={content} brand={post.brandId} />}
          {post.channelId === "linkedin" && (
            <label className="block text-xs font-semibold text-gray-600">
              First comment
              <textarea ref={commentRef}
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
          {post.channelId === "linkedin" && <WritingFindings field={commentRef} brand={post.brandId} text={linkedinFirstComment} />}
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
      </div>}

      </fieldset>
      {post.channelId === "linkedin" && <PostMediaEditor postId={post._id} readOnly={readOnly || externalConflict || refusal === "stale"} canEdit={canEditMedia}
        onBeginEdit={beginEdit} run={queueSave} onDirty={setMediaDirty} registerFlush={flush => { mediaFlush.current = flush; }} />}

      {visualPanelsEnabled() && post.channelId === "corvo-blog" && <div className="mt-4">
        <EditorialVisualPanel key={`hero-${post._id}`} postId={post._id} brandId={post.brandId} savedContentChanged={contentChanged || externalConflict || saving} savedPostContext={{ title: post.title, blogSlug: post.blogSlug, channelId: post.channelId }} />
        {(post.sourceResearchBriefId || (post.sourceCampaignId && post.sourceExcerptIds?.length)) && <LinkedFigureEvidencePanel key={`linked-evidence-${post._id}`} postId={post._id} savedContentChanged={contentChanged || externalConflict || saving} />}
        <EditorialFigurePanel key={`figures-${post._id}`} postId={post._id} brandId={post.brandId} savedContentChanged={contentChanged || externalConflict || saving} />
      </div>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {confirming && (
          <div role="alertdialog" aria-label="Confirm edit" className="w-full rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
            onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); decide(false); } }}>
            <p className="font-medium">Editing returns this post to draft. Edit anyway?</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" autoFocus className="rounded-md border border-black/20 bg-white px-3 py-2" onClick={() => decide(false)}>Cancel</button>
              <button type="button" className="rounded-md bg-[#15616d] px-3 py-2 text-white" onClick={() => decide(true)}>Edit anyway</button>
            </div>
          </div>
        )}
        {refusal === "sent" && <p role="alert" className="w-full text-sm text-red-700">
          This post can no longer be edited. {statusLabel(post.status)}
        </p>}
        {(refusal === "stale" || externalConflict) && <div role="alert" className="w-full text-sm text-amber-800">
          <span>This post changed somewhere else.</span>
          <button type="button" className="ml-2 underline" onClick={reload}>
            {refusal === "stale" ? "Reload" : "Reload saved article"}
          </button>
        </div>}
        {saveError && <p role="alert" className="w-full text-sm text-red-700">{saveError}</p>}
        {seriesReview ? <p role="status" className="text-rs-sm text-rs-ink-muted">
          {saving ? "Saving…" : scheduleUnsaved
            ? contentChanged && post.approvalState === "approved" ? "Saving the new text will clear approval." : "Unsaved changes"
            : seriesReview.saved ? "Changes saved" : ""}
        </p> : <p className="text-xs text-gray-500">
          {contentChanged || blogMetadataChanged
            ? "Content or metadata changed: saving will clear approval."
            : scheduleChanged
              ? "Schedule-only change: approval is preserved."
              : "No unsaved composer changes."}
        </p>}
        <button
          className={seriesReview
            ? "inline-flex min-h-11 items-center gap-2 rounded-control border border-rs-line-strong px-3 py-2 text-rs-md font-medium text-rs-ink enabled:hover:bg-rs-sunken disabled:opacity-50"
            : "inline-flex items-center gap-1 rounded-md bg-[#15616d] px-3 py-2 text-sm font-semibold text-white hover:bg-[#104d56] disabled:opacity-50"}
          ref={saveButton}
          disabled={!scheduleSaveAllowed}
          onClick={async () => {
            await saveAll();
          }}
          type="button"
        >
          <Save size={15} />
          {seriesReview ? "Save changes" : "Save Composer Changes"}
        </button>
      </div>
    </section>
  );
}
