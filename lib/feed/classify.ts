import type { dispatchClass } from "../postDispatchState";

export type FeedStatus =
  | "live"
  | "in-buffer"
  | "not-confirmed"
  | "draft"
  | "missed"
  | "needs-check"
  | "failed"
  | "cancelled"
  | "hidden";
/** The one thing the owner can do next about a post, or null when nothing is needed. */
export type FeedNeed = "check" | "retry" | "answer" | "new-date" | "approve" | "send" | "date";

export type FeedFacts = {
  now: number;
  /** Archived, waiting for variant review, or a series part that is not on the calendar yet. */
  hidden: boolean;
  approved: boolean;
  postStatus: string;
  dispatch: ReturnType<typeof dispatchClass>;
  provider: { status: string; dueAt?: string; publishedAt?: string } | null;
  /** The saved date as a moment, or null without a usable one. */
  dueAt: number | null;
  /** When it was published by hand, or found on LinkedIn and joined to this post. */
  publishedAt: number | null;
  /** It resembles a post found on LinkedIn, and the owner has not answered yet. */
  asked: boolean;
};
export type FeedPlace = { status: FeedStatus; at: number | null; need: FeedNeed | null };

/** Buffer can be a little late. After this, a post it still holds needs a look. */
const LATE_MS = 60 * 60_000;
const parse = (value: string | undefined) => {
  const at = value ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? at : null;
};

/** What to show for one post. Display only: it never decides whether a post may be sent. */
export function classifyPost(facts: FeedFacts): FeedPlace {
  const { now, provider, dueAt } = facts;
  if (facts.hidden) return { status: "hidden", at: dueAt, need: null };
  if (facts.publishedAt !== null) return { status: "live", at: facts.publishedAt, need: null };
  const check = (at = dueAt): FeedPlace => ({ status: "needs-check", at, need: "check" });
  const live = (): FeedPlace => ({
    status: "live",
    at: parse(provider?.publishedAt) ?? parse(provider?.dueAt) ?? dueAt,
    need: null,
  });
  switch (facts.dispatch) {
    case "unknown":
      return check();
    case "withdrawn":
      return { status: "cancelled", at: dueAt, need: null };
    case "failed":
      return { status: "failed", at: dueAt, need: "retry" };
    case "sent":
    case "in-flight": {
      if (provider?.status === "published" || (!provider && facts.postStatus === "published")) return live();
      if (provider && ["cancelled", "removed"].includes(provider.status))
        return { status: "cancelled", at: dueAt, need: null };
      const at = parse(provider?.dueAt) ?? dueAt;
      // A Buffer draft, or a cancellation that is not settled, will not go out by itself.
      if (provider && ["provider-draft", "cancel-requested", "cancel-intent-recorded", "failed", "unavailable"].includes(provider.status))
        return check(at);
      if (at === null || at + LATE_MS < now) return check(at);
      return { status: "in-buffer", at, need: null };
    }
    case "inconsistent":
      if (facts.postStatus === "published") return live();
      if (["cancelled", "removed"].includes(facts.postStatus)) return { status: "cancelled", at: dueAt, need: null };
      return check();
    default:
      break;
  }
  const place = (status: FeedStatus, need: FeedNeed): FeedPlace => ({
    status, at: dueAt, need: facts.asked ? "answer" : need,
  });
  if (dueAt === null) return place("draft", "date");
  if (dueAt <= now) return place("missed", "new-date");
  return place("not-confirmed", facts.approved ? "send" : "approve");
}

/** The same post as one mark on its feed day. */
export function feedState(place: FeedPlace): "covered" | "needs-you" | "past" | null {
  if (place.at === null) return null;
  if (place.status === "live" || place.status === "in-buffer") return "covered";
  if (place.status === "not-confirmed") return "needs-you";
  if (place.status === "failed" || place.status === "needs-check") return "needs-you";
  return place.status === "missed" ? "past" : null;
}
