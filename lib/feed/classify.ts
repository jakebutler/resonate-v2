import type { dispatchClass } from "../postDispatchState";

export type FeedStatus =
  | "live"
  | "in-buffer"
  | "sending"
  /** The owner confirmed it, and Resonate sends it as soon as Buffer has a place. */
  | "confirmed"
  | "not-confirmed"
  | "draft"
  | "missed"
  | "needs-check"
  | "failed"
  | "cancelled"
  | "hidden";
/** The one thing the owner can do next about a post, or null when nothing is needed. */
export type FeedNeed = "check" | "retry" | "answer" | "new-date" | "approve" | "send" | "date" | "time" | "held";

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
  /** The middle of the saved day, also when it has no time. */
  dayAt: number | null;
  /** When it was published by hand, or found on LinkedIn and joined to this post. */
  publishedAt: number | null;
  /** It resembles a post found on LinkedIn, and the owner has not answered yet. */
  asked: boolean;
  /** An earlier send was never settled, so this post must not be sent or moved. */
  held: boolean;
  /** When the send that is still running began. */
  sendingSince: number | null;
  /**
   * Confirmed exactly as it is now, and waiting for a place in Buffer. "stuck"
   * when it cannot go even then. "missed" when its time passed before anything
   * was tried again.
   */
  confirmed: "waiting" | "stuck" | "missed" | null;
};
export type FeedPlace = {
  status: FeedStatus; at: number | null; need: FeedNeed | null;
  /** Only the day of `at` is known. */
  noTime?: true;
};

/** Buffer can be a little late. After this, a post it still holds needs a look. */
export const LATE_MS = 60 * 60_000;
/** Room for the send itself. Closer to its time than this, a confirmed post does not go out by itself any more. */
export const LEAST_LEAD_MS = 15 * 60_000;
/** A send takes seconds. After this, nobody is waiting for its answer any more. */
export const SENDING_MS = 10 * 60_000;
const parse = (value: string | undefined) => {
  const at = value ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? at : null;
};

/** One without a time keeps its day until that is over. Its moment is the middle of it. */
export const hasPassed = (at: number, now: number, noTime?: boolean) => at + (noTime ? 12 * 60 * 60_000 : 0) <= now;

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
  // One that failed before and was confirmed again waits like any other.
  const confirmed = (): FeedPlace | null => (!facts.confirmed || facts.held || dueAt === null ? null
    // What failed before that was told already. That it did not go this time either is new.
    : dueAt <= now ? facts.confirmed === "missed" ? { status: "missed", at: dueAt, need: facts.asked ? "answer" : "new-date" } : null
    : { status: "confirmed", at: dueAt, need: facts.asked ? "answer" : facts.confirmed === "stuck" ? "held" : null });
  switch (facts.dispatch) {
    case "unknown":
      return check();
    case "withdrawn":
      return { status: "cancelled", at: dueAt, need: null };
    case "failed":
      return facts.held ? check() : confirmed() ?? { status: "failed", at: dueAt, need: facts.asked ? "answer" : "retry" };
    case "sent":
    case "in-flight": {
      if (provider?.status === "published" || (!provider && facts.postStatus === "published")) return live();
      if (provider && ["cancelled", "removed"].includes(provider.status))
        return { status: "cancelled", at: dueAt, need: null };
      const at = parse(provider?.dueAt) ?? dueAt;
      // Only Buffer's own answer covers a day. A send without one yet does not.
      if (provider && ["queued", "publishing"].includes(provider.status))
        return at === null || at + LATE_MS <= now ? check(at) : { status: "in-buffer", at, need: null };
      const running = facts.sendingSince !== null && now - facts.sendingSince < SENDING_MS;
      if (facts.dispatch === "in-flight" && running && (!provider || provider.status === "failed"))
        return { status: "sending", at, need: null };
      return check(at);
    }
    case "inconsistent":
      if (facts.postStatus === "published") return live();
      if (["cancelled", "removed"].includes(facts.postStatus)) return { status: "cancelled", at: dueAt, need: null };
      return check();
    default:
      break;
  }
  if (facts.held) return check();
  const place = (status: FeedStatus, need: FeedNeed): FeedPlace => ({
    status, at: dueAt, need: facts.asked ? "answer" : need,
  });
  if (dueAt === null && facts.dayAt !== null)
    // It keeps its day, but nothing can go out before it has a time.
    return { ...(hasPassed(facts.dayAt, now, true) ? place("missed", "new-date") : place("not-confirmed", "time")), at: facts.dayAt, noTime: true };
  if (dueAt === null) return place("draft", "date");
  if (dueAt <= now) return place("missed", "new-date");
  return confirmed() ?? place("not-confirmed", facts.approved ? "send" : "approve");
}

/** The same post as one mark on its feed day. */
export function feedState(place: FeedPlace): "covered" | "needs-you" | "past" | null {
  if (place.at === null) return null;
  if (place.status === "live" || place.status === "in-buffer" || (place.status === "confirmed" && !place.need)) return "covered";
  if (["confirmed", "not-confirmed", "sending", "failed", "needs-check"].includes(place.status)) return "needs-you";
  return place.status === "missed" ? "past" : null;
}
