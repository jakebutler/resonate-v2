import { destinationIdentity, type BufferDestination } from "../lib/bufferContracts";
import { fingerprintPostContent } from "../lib/domain";
import { findUnpublishable } from "../lib/publishableText";
import { emptyBufferTextReason, postScheduleVersion, socialReleaseVersion } from "../lib/socialPayload";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { requireBrandAccess } from "./campaignAccess";

export async function bufferAccess(ctx: QueryCtx, userId: string, postId: Id<"v2Posts">) {
  const post = await ctx.db.get(postId);
  if (!post || post.userId !== userId) return { post: null, reason: "Post not found" };
  try {
    const access = await requireBrandAccess(ctx, userId, post.brandId);
    return {
      post,
      reason: access.role === "viewer" ? "Editor access required for Buffer dispatch." : null,
    };
  } catch {
    return { post: null, reason: "Brand access denied" };
  }
}

export function bufferChannelHold(post: Doc<"v2Posts">) {
  return post.channelId === "linkedin"
    ? null
    : "Buffer live submission is only available for LinkedIn posts.";
}

export function bufferSubmissionFacts(
  post: Doc<"v2Posts">,
  intent: Doc<"v2PublishingIntents">,
  routable: boolean,
) {
  return {
    routable,
    approvalState: intent.approvalState,
    scheduledDate: intent.scheduledDate,
    contentFingerprint: intent.contentFingerprint,
    currentFingerprint: fingerprintPostContent(post),
  };
}

export function savedScheduleHold(post: Doc<"v2Posts">, intent: Doc<"v2PublishingIntents"> | null) {
  if (!intent) return "Publishing intent not found";
  return postScheduleVersion(post) === postScheduleVersion(intent)
    ? null
    : "Saved post and publishing intent schedules differ; review the exact date again.";
}

export function accountReviewCurrent(post: Doc<"v2Posts">, account: BufferDestination) {
  const review = post.destinationReview;
  return (
    review?.identity === destinationIdentity(account) &&
    review.fingerprint === socialReleaseVersion(post) &&
    review.schedule === postScheduleVersion(post)
  );
}

export function bufferTextReason(content: string, firstComment?: string) {
  const empty = emptyBufferTextReason(content);
  if (empty) return empty;
  const findings = [...findUnpublishable(content), ...findUnpublishable(firstComment ?? "")];
  if (!findings.length) return null;

  type Kind = (typeof findings)[number]["kind"];
  const labels: Record<Kind, string> = {
    "source-marker": "source note",
    "unfilled-placeholder": "unfinished article link",
    "local-path": "local path",
    "private-address": "private address",
    "internal-link": "internal link",
  };
  const counts = new Map<Kind, number>();
  for (const { kind } of findings) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const parts = Array.from(counts, ([kind, count]) => {
    const suffix = count === 1 ? "" : kind === "private-address" ? "es" : "s";
    return `${count} ${labels[kind]}${suffix}`;
  });
  const list = new Intl.ListFormat("en").format(parts);
  return `This text still has ${list}. Remove ${findings.length === 1 ? "it" : "them"}, then schedule again.`;
}
