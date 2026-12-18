import type { dispatchClass } from "./postDispatchState";
import { postScheduleVersion } from "./socialPayload";

type Schedule = Parameters<typeof postScheduleVersion>[0] & {
  approvalState: string;
};

/** First match wins. A dated intent is authoritative even when the post is a draft. */
export function decideCalendarTransition(
  post: Schedule & { status: string },
  intent:
    | (Schedule & { placement?: "unplaced"; contentFingerprint: string })
    | null,
  state: ReturnType<typeof dispatchClass>,
  currentFingerprint: string,
) {
  if (intent?.placement === "unplaced")
    return { action: "refuse", reason: "unplaced" } as const;
  if (state === "unknown" || state === "inconsistent")
    return { action: "refuse", reason: state } as const;
  if (
    post.scheduledDate &&
    (!intent?.scheduledDate ||
      postScheduleVersion(post) !== postScheduleVersion(intent))
  )
    return { action: "refuse", reason: "dates-disagree" } as const;
  if (state !== "unsent")
    return { action: "keep", reason: "protected" } as const;
  if (post.approvalState === "approved" || intent?.approvalState === "approved")
    return { action: "keep", reason: "approved" } as const;
  if (post.status !== "draft" && post.status !== "scheduled")
    return { action: "keep", reason: "status" } as const;
  if (!intent) return { action: "schedule", reason: "no-record" } as const;
  if (!intent.scheduledDate)
    return { action: "schedule", reason: "no-date" } as const;
  if (post.status === "draft")
    return { action: "refresh", reason: "draft" } as const;
  if (!post.scheduledDate)
    return { action: "refresh", reason: "missing-date" } as const;
  if (intent.contentFingerprint !== currentFingerprint)
    return { action: "refresh", reason: "stale" } as const;
  return { action: "keep", reason: "already-on-calendar" } as const;
}
