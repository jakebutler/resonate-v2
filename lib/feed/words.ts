import type { FeedAnswer } from "./answer";
import type { FeedNeed, FeedStatus } from "./classify";
import { addDays, type FeedCadence, type FeedWeek } from "./schedule";
import type { Suggestion } from "./suggest";

/** Every word the Queue page uses for a state, in one place. */
export const statusWords: Record<Exclude<FeedStatus, "hidden" | "cancelled">, {
  word: string;
  tone: "neutral" | "action" | "success" | "attention" | "danger";
}> = {
  live: { word: "Live", tone: "success" },
  "in-buffer": { word: "In Buffer", tone: "action" },
  sending: { word: "Sending", tone: "neutral" },
  "not-confirmed": { word: "Not confirmed", tone: "attention" },
  draft: { word: "Draft", tone: "neutral" },
  missed: { word: "Missed", tone: "attention" },
  "needs-check": { word: "Needs a check", tone: "danger" },
  failed: { word: "Failed", tone: "danger" },
};

/** What the next step does for the owner, or null when nothing is needed. */
export function needWords(need: FeedNeed | null): string | null {
  switch (need) {
    case "check": return "We could not confirm this went out. Check it before doing anything else.";
    case "retry": return "Sending failed. Nothing was published.";
    case "answer": return "This looks like a post that is already out or on its way.";
    case "new-date": return "Its date passed and it was never sent.";
    case "approve":
    case "send": return "It has a date, but it will not go out until you confirm it.";
    case "date": return "It has no date yet.";
    case "time": return "It has a day but no time, so it cannot go out yet.";
    default: return null;
  }
}

const noon = (day: string) => new Date(`${day}T12:00:00Z`);
export const dayWords = (day: string, style: "short" | "long" = "short") =>
  new Intl.DateTimeFormat("en-US", { weekday: style, month: "short", day: "numeric", timeZone: "UTC" }).format(noon(day));
export const dateWords = (at: number, timezone: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: timezone }).format(at);
export const timeWords = (at: number, timezone: string) =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: timezone }).format(at);
export const posts = (count: number) => `${count} ${count === 1 ? "post" : "posts"}`;
const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

export function agoWords(at: number, now: number) {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} ${hours === 1 ? "hour" : "hours"} ago` : `${Math.round(hours / 24)} days ago`;
}

export function weekWords(week: FeedWeek, index: number) {
  if (index === 0) return "This week";
  if (index === 1) return "Next week";
  return `${dayWords(week.start).split(", ")[1]} to ${dayWords(addDays(week.start, 6)).split(", ")[1]}`;
}

export function reasonWords(reason: Suggestion["reason"], timezone: string) {
  switch (reason.code) {
    case "missed": return `Missed its date, ${dateWords(reason.at, timezone)}`;
    case "undated": return "Approved, but never got a date";
    case "never-promoted": return "This article was never promoted";
    case "last-promoted": return `Its article was last promoted ${reason.days} days ago`;
  }
}

const weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const weekdayName = (weekday: number) => weekdayNames[weekday - 1];
export function cadenceWords({ perWeek, weekdays, time, timezone }: FeedCadence) {
  if (!perWeek) return "No posting rhythm is set.";
  const list = new Intl.ListFormat("en").format([...weekdays].sort().map((day) => weekdayName(day)));
  const at = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })
    .format(new Date(`2020-01-01T${time}:00Z`));
  return `${posts(perWeek)} a week, on ${list} at ${at} (${timezone.split("/").at(-1)!.replaceAll("_", " ")} time).`;
}

/** The one sentence at the top of the page, and what its button does. */
export function answerWords(answer: FeedAnswer, title: (id: string) => string | undefined): {
  sentence: string;
  detail: string | null;
  button: string | null;
} {
  const { action, counts } = answer;
  const sending = counts.sending
    ? `${posts(counts.sending)} ${counts.sending === 1 ? "is" : "are"} still being sent to Buffer.` : null;
  const named = (id: string) => (title(id) ? `“${title(id)}”` : null);
  switch (action.code) {
    case "check":
      return { sentence: `${posts(counts.problems)} may not have gone out`, detail: named(action.id), button: "See what happened" };
    case "retry":
      return { sentence: `${posts(counts.problems)} could not be sent`, detail: named(action.id), button: "See what happened" };
    case "answer":
      return { sentence: "Does this repeat another post?", detail: named(action.id), button: "Compare the two" };
    case "confirm":
      return {
        sentence: `${posts(counts.notConfirmed)} will not go out until you confirm ${counts.notConfirmed === 1 ? "it" : "them"}`,
        detail: counts.open ? `${days(counts.open)} in the next two weeks ${counts.open === 1 ? "is" : "are"} still open.` : null,
        button: counts.notConfirmed === 1 ? "Review it" : "Review the first one",
      };
    case "review-missed":
      return {
        sentence: `${days(counts.open)} in the next two weeks ${counts.open === 1 ? "is" : "are"} open`,
        detail: `${posts(action.count)} missed ${action.count === 1 ? "its" : "their"} date and can fill ${counts.open === 1 ? "it" : "them"}.`,
        button: "Plan new dates",
      };
    case "fill":
      return counts.open === 1
        ? { sentence: `${dayWords(action.day, "long")} is open`, detail: sending ?? "Everything else in the next two weeks is covered.", button: "Fill it" }
        : { sentence: `${days(counts.open)} in the next two weeks are open`, detail: `The first one is ${dayWords(action.day, "long")}.`, button: "Fill open days" };
    case "none":
      return action.through
        ? { sentence: `Your feed is covered through ${dayWords(action.through, "long")}`, detail: sending, button: null }
        : sending
          ? { sentence: "Your next post is on its way to Buffer", detail: "It counts as covered once Buffer accepts it.", button: null }
          : { sentence: "Nothing is planned for the next two weeks", detail: null, button: null };
  }
}
