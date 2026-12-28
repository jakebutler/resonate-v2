import { mediaDigest, mediaRows } from "./bufferMedia";
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { earlierSend } from "./bufferAttempts";
import { readPublishRoute } from "./bufferDestinations";
import { latestIntent } from "./intentPlacement";
import { releasePin, sha256 } from "./queueDispatch";
import { queueCapacity } from "./queuePlanning";

const fields = [
  "post",
  "text",
  "media",
  "hashtags",
  "firstComment",
  "time",
  "timezone",
  "account",
  "evidence",
  "attempt",
  "approval",
] as const;
export type ReviewField = (typeof fields)[number];

export function changedReviewFields(reviewed: string, current: string): ReviewField[] {
  if (reviewed === current) return [];
  try {
    const before = JSON.parse(reviewed);
    const after = JSON.parse(current);
    const changes = fields.filter((field) => before[field] !== after[field]);
    if (changes.length) return changes;
  } catch {
    // A malformed or non-canonical review cannot authorize a claim.
  }
  return ["post"];
}

export function reviewAgainWords(changed: readonly ReviewField[]) {
  const labels = changed.map((field) => (field === "firstComment" ? "first comment" : field));
  return `Review the post again because the ${new Intl.ListFormat("en").format(labels)} changed.`;
}

/**
 * What a review says about the post itself. The rest is about the moment of
 * sending, and is new at every check. A confirmation approves the post, and ends
 * with that approval in another way. `also` leaves out one part more.
 */
export function lastingParts(reviewed: string, also?: ReviewField) {
  const parts = Object.entries(JSON.parse(reviewed)).filter(([key]) => !["evidence", "version", "approval", also].includes(key));
  return JSON.stringify(Object.fromEntries(parts));
}

/** `shared` is the capacity of the account this post goes to, when several posts are read in one request. */
export async function reviewInputs(ctx: QueryCtx, post: Doc<"v2Posts">, shared?: Awaited<ReturnType<typeof queueCapacity>>) {
  const intent = await latestIntent(ctx, post._id);
  const { route, row } = await readPublishRoute(ctx, post);
  const capacity = shared ?? (await queueCapacity(ctx, post));
  const { attempt } = await earlierSend(ctx, post._id, intent);
  return { intent, route, row, capacity, attempt };
}

// Rebuild even for a now-blocked post. Keep each part separate so a change
// to one input doesn't get reported as a change to every derived value.
export async function buildReviewed(
  ctx: QueryCtx,
  post: Doc<"v2Posts">,
  inputs?: Awaited<ReturnType<typeof reviewInputs>>,
): Promise<string> {
  const { intent, route, row, capacity, attempt } = inputs ?? (await reviewInputs(ctx, post));
  const { facts, version, payloadHash } = await releasePin(ctx, post, capacity);
  const confirmation = await ctx.db.query("sendConfirmations").withIndex("by_post", (q) => q.eq("postId", post._id)).unique();
  const { hashtags, ...settings } = (post.platformSettings ?? {}) as { hashtags?: string[] };
  const parts: Record<ReviewField, unknown> = {
    post: [
      post._id,
      post.brandId,
      post.channelId,
      post.title,
      post.companionLink,
      settings,
      intent?._id,
    ],
    text: post.content,
    media: await mediaDigest(post, await mediaRows(ctx, post)),
    hashtags: hashtags ?? null,
    firstComment: post.linkedinFirstComment ?? null,
    time: [post.scheduledDate, post.scheduledTime, intent?.scheduledDate, intent?.scheduledTime],
    timezone: [post.timezone, intent?.timezone],
    account: [
      route.kind,
      route.kind === "brand-route" ? route.channelName : null,
      route.kind === "brand-route" ? route.destinationIdentity : null,
    ],
    evidence: [
      facts.destination,
      facts.snapshotId,
      facts.constraint,
      facts.articleReceipt,
      facts.reservation,
      Boolean(row?.error),
      // Taking a confirmation back also stops a send that was started before that and has no place yet.
      confirmation?.takenBackAt,
    ],
    attempt: [attempt, facts.priorFailure],
    // Only that it was withdrawn. Being approved, or not yet, is no reason to ask again: sending approves the post.
    // Always there, so that a review from before this was kept has to be read again too.
    approval: post.approvalWithdrawnAt ?? null,
  };
  const digests = await Promise.all(
    fields
      .filter((field) => field !== "media" || parts.media !== undefined)
      .map(async (field) => [
        field,
        field === "media" ? parts.media : await sha256(JSON.stringify(parts[field])),
      ] as const),
  );
  // Bind the exact assembled send as well as the independently comparable inputs.
  return JSON.stringify({ ...Object.fromEntries(digests), version, payloadHash });
}
