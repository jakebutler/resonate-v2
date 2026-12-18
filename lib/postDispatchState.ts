type Intent = {
  _id?: string;
  activeBufferClaimKey?: string;
  placement?: "unplaced";
};
type RecordState = { status: string; providerPostId?: string };
type Provider = RecordState & {
  providerId?: string;
  intentId?: string;
  prUrl?: string;
  publishedUrl?: string;
  lastAttemptId?: string;
  simulated?: boolean;
};
type Attempt = RecordState & {
  _id?: string;
  providerId: string;
  intentId?: string;
  idempotencyKey?: string;
};
export interface DispatchEvidence {
  post: {
    status: string;
    channelId: string;
    prUrl?: string;
    branchName?: string;
    blogPrStatus?: string;
    blogExportClaimKey?: string;
    blogSyncPending?: string;
  };
  intents: readonly Intent[];
  latestIntent: Intent | null;
  /** Newest first, matching providerScheduleHold. */
  providerStates: readonly Provider[];
  attempts: readonly Attempt[];
  reservations: readonly RecordState[];
  claims: readonly RecordState[];
  manualReceipt?: unknown;
}

const liveStates = new Set([
  "submitted",
  "queued",
  "publishing",
  "published",
  "provider-draft",
  "cancel-requested",
  "cancel-intent-recorded",
  "cancelled",
  "removed",
]);
const failures = new Set([
  "retryable-failure",
  "permanent-failure",
  "unavailable",
]);
const accepted = (a: Attempt) =>
  a.providerId !== "mock" && (a.status === "success" || !!a.providerPostId);
const live = (s: Provider) =>
  !s.simulated &&
  !!(s.providerPostId || s.prUrl || s.publishedUrl || liveStates.has(s.status));

function withdrawn(e: DispatchEvidence) {
  const newest = e.providerStates[0];
  if (
    !newest ||
    newest.providerId !== "buffer" ||
    newest.simulated ||
    !newest.providerPostId ||
    !["removed", "cancelled"].includes(newest.status) ||
    e.post.prUrl ||
    e.manualReceipt
  )
    return false;
  const matches = (row: { providerId?: string; providerPostId?: string }) =>
    row.providerId === "buffer" && row.providerPostId === newest.providerPostId;
  return (
    e.attempts.every((a) => !accepted(a) || matches(a)) &&
    e.providerStates.every(
      (s) => !live(s) || (matches(s) && !s.prUrl && !s.publishedUrl),
    ) &&
    e.reservations.every(
      (r) =>
        r.status !== "consumed" || r.providerPostId === newest.providerPostId,
    ) &&
    e.claims.every(
      (c) =>
        c.status !== "confirmed" || c.providerPostId === newest.providerPostId,
    )
  );
}

export function dispatchClass(e: DispatchEvidence) {
  const { post, intents, providerStates, attempts, reservations, claims } = e;
  const active =
    intents.some((i) => i.activeBufferClaimKey) ||
    claims.some((c) => c.status === "active");
  if (
    attempts.some(
      (a) => a.status === "ambiguous" || (a.status === "pending" && !active),
    ) ||
    claims.some((c) => c.status === "uncertain") ||
    providerStates.some((s) => s.status === "needs-review")
  )
    return "unknown";
  if (active || post.blogExportClaimKey || post.blogSyncPending)
    return "in-flight";
  if (withdrawn(e)) return "withdrawn";
  if (
    post.prUrl ||
    e.manualReceipt ||
    attempts.some(accepted) ||
    providerStates.some(live) ||
    reservations.some((r) => r.status === "consumed") ||
    claims.some((c) => c.status === "confirmed")
  )
    return "sent";
  if (reservations.some((r) => r.status === "reserved")) return "reserved";
  const submitted = providerStates.filter((s) => s.status !== "not-submitted");
  if (
    (attempts.every((a) => a.providerId === "mock") &&
      attempts.some((a) => a.status === "success")) ||
    (submitted.length > 0 && submitted.every((s) => s.simulated))
  )
    return "simulated";
  if (
    attempts.length &&
    attempts.every((a) => (a.providerId === "mock" && a.status === "success") ||
      (failures.has(a.status) && !a.providerPostId))
  )
    return "failed";
  if (!["draft", "approved", "scheduled"].includes(post.status))
    return "inconsistent";
  return "unsent";
}
export function isUnsent(e: DispatchEvidence) {
  return dispatchClass(e) === "unsent";
}

function canSyncArticle(e: DispatchEvidence) {
  const { post, latestIntent, attempts, providerStates } = e;
  if (
    post.channelId !== "corvo-blog" ||
    !post.prUrl ||
    !post.branchName ||
    post.blogPrStatus === "closed" ||
    post.blogPrStatus === "merged" ||
    !latestIntent?._id ||
    e.manualReceipt ||
    e.claims.some((c) => c.status === "confirmed") ||
    e.reservations.some((r) => r.status === "consumed")
  )
    return false;
  const articleStates = providerStates.filter(live);
  return (
    articleStates.length > 0 &&
    articleStates.every(
      (s) =>
        s.providerId === "github-pr" &&
        s.intentId === latestIntent._id &&
        s.prUrl === post.prUrl &&
        !s.publishedUrl &&
        !s.providerPostId &&
        s.status === "submitted",
    ) &&
    attempts
      .filter(accepted)
      .every(
        (a) =>
          a.providerId === "github-pr" &&
          a.intentId === latestIntent._id &&
          !a.providerPostId &&
          a.idempotencyKey ===
            "github-pr:" + latestIntent._id + ":" + post.branchName,
      )
  );
}

const editable = ["unsent", "failed", "simulated", "reserved", "withdrawn"];
const allowedClasses: Record<
  | "edit-text"
  | "change-date"
  | "unapprove"
  | "change-account"
  | "add-to-calendar"
  | "place"
  | "clean-text",
  string[]
> = {
  "edit-text": editable,
  "change-date": editable,
  unapprove: ["unsent", "failed", "simulated", "reserved"],
  "change-account": ["unsent", "failed", "simulated"],
  "add-to-calendar": ["unsent"],
  place: ["unsent"],
  "clean-text": ["unsent"],
};
export function allowedTransition(
  change: keyof typeof allowedClasses | "change-article-pr-date",
  e: DispatchEvidence,
) {
  const unplaced = e.latestIntent?.placement === "unplaced";
  if (unplaced && change !== "edit-text" && change !== "place")
    return { allowed: false, reason: "unplaced" } as const;
  if (!unplaced && change === "place")
    return { allowed: false, reason: "not-unplaced" } as const;
  const state = dispatchClass(e);
  const allowed =
    change === "change-article-pr-date"
      ? state === "sent" && canSyncArticle(e)
      : allowedClasses[change].includes(state);
  return allowed
    ? ({ allowed: true } as const)
    : ({ allowed: false, reason: state } as const);
}
