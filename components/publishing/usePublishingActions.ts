import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CHANNEL_LABELS } from "@/lib/domain";
import { ConvexError } from "convex/values";
import type { FunctionArgs } from "convex/server";
import { useAction, useMutation } from "convex/react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import {
  type BlogApprovalReview,
  type BlogPublishSnapshot,
  approvalReviewMatchesPost,
  blogPrReady,
  blogPrRecordingMessage,
  visualPublicationReviewReason,
} from "./BlogFields";
import { hasSubmissionRoute, type PersistedCalendarItem } from "./calendarItem";
import type { CalendarState } from "./useCalendarState";

export type ComposerValues = {
  title: string;
  content: string;
  linkedinFirstComment?: string;
  expectedArticleSignature?: string;
  scheduledDate: string;
  scheduledTime: string;
  timezone: string;
  blogMetadata?: FunctionArgs<typeof api.publishing.updateBlogMetadata>["metadata"];
  platformSettings?: FunctionArgs<typeof api.publishing.updatePlatformSettings>["platformSettings"];
  expectedSaveVersion: string;
  advanceVersion: (version: string) => void;
  confirmApprovalReset: () => Promise<boolean>;
};

export function saveErrorCode(error: unknown) {
  return error instanceof ConvexError ? error.data?.code : undefined;
}

export function usePublishingActions(calendar: CalendarState) {
  const {
    brands,
    loading,
    newPostBrand,
    defaults,
    selectedPostId,
    setManualSelectedPostId,
    selectedItem,
    visibleItems,
    visualUiEnabled,
    approvalReviewMatches,
    approvalReview,
    bufferLiveEnabled,
  } = calendar;
  const [message, setMessage] = useState<ReactNode>(null);
  const [openingPrPostIds, setOpeningPrPostIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const openingPrPostIdsRef = useRef<Set<string>>(new Set());
  const [bufferLiveBusyPostId, setBufferLiveBusyPostId] = useState<Id<"v2Posts"> | null>(
    null
  );

  const seedWorkspace = useMutation(api.publishing.seedMvpWorkspace);
  const createPostWithIntent = useMutation(api.publishing.createPostWithIntent);
  const setApproval = useMutation(api.publishing.setApproval);
  const reschedule = useMutation(api.publishing.reschedule);
  const updateContent = useMutation(api.publishing.updateContent);
  const updateSettings = useMutation(api.publishing.updatePlatformSettings);
  const submitMockProvider = useMutation(api.publishing.submitMockProvider);
  const recordProviderIntent = useMutation(api.publishing.recordProviderIntent);
  const submitBufferLive = useAction(api.bufferLive.submit);
  const cancelBufferLive = useAction(api.bufferLive.cancelOrUnpublish);
  const recordGithubPr = useMutation(api.publishing.recordGithubPr);
  const updateBlogMetadata = useMutation(api.publishing.updateBlogMetadata);
  const checkArticlePublication = useAction(api.articlePublication.refresh);
  const deletePost = useMutation(api.publishing.deletePost);
  const [creating, setCreating] = useState<string | null>(null);
  const createInFlight = useRef(false);
  const [focusPostId, setFocusPostId] = useState<Id<"v2Posts"> | null>(null);
  const createDisabled = loading || !newPostBrand || creating !== null;

  useEffect(() => {
    if (brands === undefined || brands.length > 0) return;
    void seedWorkspace({}).catch((error: unknown) => {
      const message =
        error instanceof Error ? error.message : "Workspace setup requires sign-in.";
      setMessage(message);
    });
  }, [brands, seedWorkspace]);
  async function handleSeed() {
    await seedWorkspace({});
    setMessage("Repaired workspace brands and channels.");
  }

  async function handleCreateBlankPost(channelId: "linkedin" | "reddit" | "corvo-blog", scheduledDate?: string) {
    const brandId = channelId === "linkedin" ? newPostBrand : channelId === "reddit" ? "freshproof" : "corvo";
    if (createInFlight.current || createDisabled || !brandId || !defaults?.editableBrandIds.includes(brandId)) return;
    createInFlight.current = true;
    setCreating(scheduledDate ?? channelId);
    setMessage(null);
    try {
      const { postId } = await createPostWithIntent({
        brandId,
        channelId,
        title: channelId === "corvo-blog" ? "Untitled blog post" : `Untitled ${CHANNEL_LABELS[channelId]} post`,
        content: "",
        ...(scheduledDate ? { scheduledDate } : {}),
      });
      setFocusPostId(postId);
      setManualSelectedPostId(postId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the draft. Try again.");
    } finally {
      createInFlight.current = false;
      setCreating(null);
    }
  }

  async function handleDelete(postId: Id<"v2Posts">, title: string) {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    try {
      await deletePost({ postId });
      if (selectedPostId === postId) {
        setManualSelectedPostId(null);
      }
      setMessage(`Deleted "${title}".`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Failed to delete draft.";
      setMessage(`Could not delete draft: ${detail}`);
    }
  }

  async function handleApprove(postId: Id<"v2Posts">) {
    const item = selectedItem?.post._id === postId ? selectedItem : visibleItems.find(item => item.post._id === postId);
    if (visualUiEnabled && item?.post.channelId === "corvo-blog") {
      if (selectedItem?.post._id !== postId) { setManualSelectedPostId(postId); setMessage("Review the saved article and visuals in the composer before approving."); return; }
      if (!approvalReviewMatches || !approvalReview || approvalReview.blockedReason) { setMessage(approvalReview?.blockedReason ?? "Wait for the current saved article and visual review before approving."); return; }
      try { await setApproval({ postId, approvalState: "approved", expectedArticleSignature: approvalReview.articleSignature, expectedVisualSignature: approvalReview.visualSignature ?? undefined }); }
      catch (error) { setMessage(error instanceof Error ? error.message : "Approval changed; reload and review."); return; }
    } else await setApproval({ postId, approvalState: "approved" });
    setMessage("Approved item. Date-only reschedules now preserve approval.");
  }

  async function handleSaveComposer(
    item: PersistedCalendarItem,
    values: ComposerValues
  ) {
    let expectedSaveVersion = values.expectedSaveVersion;
    let acknowledged = false;
    let editorialChanged = false;
    let dateChanged = false;
    type Result = { changed: boolean; saveVersion: string };
    type SaveArgs = { expectedSaveVersion: string; acknowledgeApprovalReset?: boolean };
    async function edit(write: (args: SaveArgs) => Promise<Result>) {
      const sent = expectedSaveVersion;
      let result: Result;
      try {
        result = await write({ expectedSaveVersion: sent });
      } catch (error) {
        if (saveErrorCode(error) !== "SAVE_NEEDS_ACKNOWLEDGEMENT") throw error;
        if (!acknowledged && !await values.confirmApprovalReset()) return false;
        acknowledged = true;
        result = await write({ expectedSaveVersion: sent, acknowledgeApprovalReset: true });
      }
      // A quiet no-op may report another tab's newer version. It cannot
      // authorize this chain's next write, even on a later retry.
      if (result.changed) {
        editorialChanged = true;
        expectedSaveVersion = result.saveVersion;
        values.advanceVersion(expectedSaveVersion);
      }
      return true;
    }
    const titleChanged = values.title.trim() !== item.post.title;
    const contentChanged = values.content !== item.post.content;
    const firstCommentChanged =
      item.post.channelId === "linkedin" &&
      values.linkedinFirstComment !== undefined &&
      values.linkedinFirstComment.trim() !== (item.post.linkedinFirstComment ?? "").trim();
    const scheduleChanged =
      values.scheduledDate !== (item.intent?.scheduledDate ?? item.post.scheduledDate ?? "") ||
      values.scheduledTime !== (item.intent?.scheduledTime ?? item.post.scheduledTime ?? "") ||
      values.timezone !== (item.intent?.timezone ?? item.post.timezone ?? "America/Los_Angeles");
    const blogMetadata = values.blogMetadata;
    const postId = item.post._id;
    if (titleChanged || contentChanged || firstCommentChanged) {
      const proceed = await edit(args => updateContent({
        ...args, postId,
        title: values.title.trim(),
        content: values.content,
        ...(values.expectedArticleSignature !== undefined ? { expectedArticleSignature: values.expectedArticleSignature } : {}),
        ...(item.post.channelId === "linkedin" && values.linkedinFirstComment !== undefined
          ? { linkedinFirstComment: values.linkedinFirstComment.trim() }
          : {}),
      }));
      if (!proceed) return false;
    }
    const platformSettings = values.platformSettings;
    if (platformSettings && !await edit(args => updateSettings({ ...args, postId, platformSettings }))) return false;
    if (blogMetadata && !await edit(args => updateBlogMetadata({ ...args, postId, metadata: blogMetadata }))) return false;
    if (scheduleChanged) {
      const result = await reschedule({
        postId, expectedSaveVersion,
        scheduledDate: values.scheduledDate,
        scheduledTime: values.scheduledTime,
        timezone: values.timezone,
      });
      dateChanged = result.changed;
      if (result.changed) values.advanceVersion(result.saveVersion);
    }

    if (editorialChanged) {
      setMessage(
        blogMetadata && !titleChanged && !contentChanged
          ? "Saved metadata changes and cleared approval for re-review."
          : "Saved composer changes and cleared approval for re-review."
      );
    } else if (dateChanged) {
      setMessage("Saved date/time changes without changing approval.");
    } else {
      setMessage("No composer changes to save.");
    }
    return true;
  }

  async function handleSubmit(item: PersistedCalendarItem) {
    if (!hasSubmissionRoute(item)) return;
    const postId = item.post._id;
    if (bufferLiveBusyPostId) return;
    if (item.post.channelId === "linkedin" && bufferLiveEnabled) {
      setBufferLiveBusyPostId(postId);
      try {
        const result = await submitBufferLive({ postId });
        if (result.liveGateOff) {
          const simulated = await submitMockProvider({ postId, mode: "success" });
          setMessage(
            simulated.submitted
              ? "Buffer live gate is off — simulated submission recorded. No post was sent to LinkedIn."
              : (simulated.reason ?? "Simulated submission was skipped.")
          );
          return;
        }
        setMessage(
          result.submitted
            ? "Queued in Buffer for LinkedIn; publication is still pending."
            : (result.reason ?? "Buffer submission was skipped.")
        );
      } catch (error) {
        setMessage(
          error instanceof Error
            ? `Buffer submission failed: ${error.message}`
            : "Buffer submission failed."
        );
      } finally {
        setBufferLiveBusyPostId(null);
      }
      return;
    }

    try {
      const result = await submitMockProvider({ postId, mode: "success" });
      setMessage(
        result.submitted
          ? "Simulated submission recorded. No post was sent to the platform."
          : (result.reason ?? "Simulated submission was skipped.")
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Submission failed: ${error.message}`
          : "Submission failed."
      );
    }
  }

  async function handleRetry(item: PersistedCalendarItem) {
    if (!hasSubmissionRoute(item)) return;
    const postId = item.post._id;
    if (bufferLiveBusyPostId) return;
    if (item.post.channelId === "linkedin" && bufferLiveEnabled) {
      setBufferLiveBusyPostId(postId);
      try {
        const result = await submitBufferLive({ postId, retry: true });
        if (result.liveGateOff) {
          const simulated = await submitMockProvider({
            postId,
            mode: "success",
            retry: true,
          });
          setMessage(
            simulated.submitted
              ? "Buffer live gate is off — simulated retry recorded."
              : (simulated.reason ?? "Simulated submission retry was skipped.")
          );
          return;
        }
        setMessage(
          result.submitted
            ? "Buffer submission retry recorded."
            : (result.reason ?? "Buffer submission retry was skipped.")
        );
      } catch (error) {
        setMessage(
          error instanceof Error
            ? `Buffer retry failed: ${error.message}`
            : "Buffer retry failed."
        );
      } finally {
        setBufferLiveBusyPostId(null);
      }
      return;
    }

    try {
      const result = await submitMockProvider({ postId, mode: "success", retry: true });
      setMessage(
        result.submitted
          ? "Simulated submission retry recorded."
          : (result.reason ?? "Simulated submission retry was skipped.")
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Retry failed: ${error.message}`
          : "Retry failed."
      );
    }
  }

  async function handleProviderIntent(
    item: PersistedCalendarItem,
    intentType: "cancel" | "unpublish"
  ) {
    const postId = item.post._id;
    if (bufferLiveBusyPostId) return;
    if (item.post.channelId === "linkedin" && bufferLiveEnabled) {
      setBufferLiveBusyPostId(postId);
      try {
        const result = await cancelBufferLive({ postId, intentType });
        if (result.liveGateOff) {
          const recorded = await recordProviderIntent({ postId, intentType });
          setMessage(
            recorded.recorded
              ? intentType === "unpublish"
                ? "Buffer live gate is off — recorded an unpublish intent for operator follow-up."
                : "Buffer live gate is off — recorded a cancel intent for operator follow-up."
              : "Provider intent was not recorded."
          );
          return;
        }
        setMessage(
          result.ok
            ? intentType === "unpublish"
              ? "Buffer unpublish/delete completed."
              : "Buffer cancel/delete completed."
            : (result.reason ?? "Buffer cancel did not complete.")
        );
      } catch (error) {
        setMessage(
          error instanceof Error
            ? `Provider action failed: ${error.message}`
            : "Provider action failed."
        );
      } finally {
        setBufferLiveBusyPostId(null);
      }
      return;
    }

    try {
      const result = await recordProviderIntent({ postId, intentType });
      setMessage(
        result.recorded
          ? intentType === "unpublish"
            ? "Recorded an unpublish intent for operator follow-up."
            : "Recorded a cancel intent for operator follow-up."
          : "Provider intent was not recorded."
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Recording the provider intent failed: ${error.message}`
          : "Recording the provider intent failed."
      );
    }
  }
  async function handleCreatePr(
    item: PersistedCalendarItem,
    snapshot?: BlogPublishSnapshot | null,
    targetReview?: BlogApprovalReview
  ) {
    if (item.post.channelId !== "corvo-blog") {
      setMessage("Open PR is only available for Corvo Blog posts.");
      return;
    }
    if (item.post.approvalState !== "approved") {
      setMessage("Approve the post before opening a pull request.");
      return;
    }
    const review = targetReview ?? (item.post._id === selectedItem?.post._id ? approvalReview : undefined);
    const reviewReason = visualPublicationReviewReason(item.post, review, visualUiEnabled);
    if (reviewReason) { setMessage(reviewReason); return; }
    const targetVisualHero = Boolean(approvalReviewMatchesPost(item.post, review) && review?.hasVisuals && !review.blockedReason);
    if (!blogPrReady(item.post, snapshot, targetVisualHero)) {
      setMessage(
        "Fill in excerpt, author, category, at least one tag, content, and a hero image before opening a PR."
      );
      return;
    }
    const existingPrUrl = item.post.prUrl ?? item.providerState?.prUrl;
    if (existingPrUrl) {
      setMessage(`Pull request already exists: ${existingPrUrl}`);
      return;
    }

    if (openingPrPostIdsRef.current.has(item.post._id)) {
      return;
    }

    const snapshotDiffers =
      Boolean(snapshot) &&
      ((snapshot?.title !== item.post.title) || (snapshot?.content !== item.post.content) ||
        snapshot?.publicationIntent !== item.post.blogPublicationIntent || snapshot?.coverImageAlt !== item.post.coverImageAlt ||
        (snapshot?.excerpt?.trim() || "") !== (item.post.blogExcerpt?.trim() || "") ||
        (snapshot?.author?.trim() || "") !== (item.post.blogAuthor?.trim() || "") ||
        (snapshot?.category?.trim() || "") !== (item.post.blogCategory?.trim() || "") ||
        JSON.stringify(snapshot?.tags ?? []) !== JSON.stringify(item.post.blogTags ?? []) ||
        (snapshot?.slug?.trim() || "") !== (item.post.blogSlug?.trim() || "") ||
        (snapshot?.heroImageUrl?.trim() || "") !== (item.post.heroImageUrl?.trim() || ""));
    if (snapshotDiffers) {
      setMessage(
        "Save blog metadata and re-approve the post before opening a PR. Unsaved composer changes are not sent to publish."
      );
      return;
    }

    openingPrPostIdsRef.current.add(item.post._id);
    setOpeningPrPostIds(new Set(openingPrPostIdsRef.current));
    setMessage("Opening Corvo Blog pull request...");
    try {
      const response = await fetch("/api/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: item.post._id,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        const error = typeof data.error === "string" ? data.error : "GitHub PR creation failed.";
        const receipt = data.reviewReceipt;
        if (receipt && ["BLOG_PR_RECORDING_REQUIRES_REVIEW", "VISUAL_PR_RECORDING_REQUIRES_REVIEW"].includes(receipt.code) &&
          typeof receipt.prUrl === "string" && /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[1-9]\d*$/u.test(receipt.prUrl) &&
          typeof receipt.branchName === "string" && receipt.branchName.length > 0 && receipt.branchName.length <= 255) {
          setMessage(blogPrRecordingMessage(error, receipt));
        } else setMessage(error);
        return;
      }

      const sanitized =
        data.sanitizedResponse &&
        typeof data.sanitizedResponse === "object" &&
        !Array.isArray(data.sanitizedResponse)
          ? (data.sanitizedResponse as Record<string, unknown>)
          : {};
      const prNumber =
        typeof sanitized.number === "number"
          ? sanitized.number
          : typeof data.number === "number"
            ? data.number
            : undefined;
      const prStatusRaw = typeof sanitized.state === "string" ? sanitized.state : "open";
      const prStatus =
        prStatusRaw === "merged" ||
        prStatusRaw === "closed" ||
        prStatusRaw === "draft" ||
        prStatusRaw === "open"
          ? prStatusRaw
          : "open";

      if (!data.recorded) await recordGithubPr({
        postId: item.post._id,
        result: {
          artifact: sanitized.artifact as import("@/lib/github").BlogArtifact | undefined,
          prUrl: data.prUrl,
          branchName: data.branchName,
          prNumber,
          prStatus,
          sanitizedResponse: data.sanitizedResponse ?? {
            prUrl: data.prUrl,
            branchName: data.branchName,
            number: prNumber,
            state: prStatus,
          },
        },
      });
      setMessage(`Opened Corvo Blog PR: ${data.prUrl}`);
    } finally {
      openingPrPostIdsRef.current.delete(item.post._id);
      setOpeningPrPostIds(new Set(openingPrPostIdsRef.current));
    }
  }

  async function handleCheckPrStatus(item: PersistedCalendarItem) {
    const prUrl = item.post.prUrl ?? item.providerState?.prUrl;
    if (!prUrl) {
      setMessage("No pull request URL to check.");
      return;
    }

    setMessage("Checking PR, exact Production deployment and canonical article...");
    try{const result=await checkArticlePublication({postId:item.post._id});setMessage(result.reason??"Article publication evidence checked.");}catch{setMessage("Article publication check failed; companion delivery remains held.");}

  }

  return {
    message,
    creating,
    focusPostId,
    setFocusPostId,
    createDisabled,
    openingPrPostIds,
    bufferLiveBusyPostId,
    handleSeed,
    handleCreateBlankPost,
    handleDelete,
    handleApprove,
    handleSaveComposer,
    handleSubmit,
    handleRetry,
    handleProviderIntent,
    handleCreatePr,
    handleCheckPrStatus
  };
}

export type PublishingActions = ReturnType<typeof usePublishingActions>;
