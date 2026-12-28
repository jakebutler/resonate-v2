import { localDay } from "../cadence";
import type { MailProblem } from "../sendEmail";
import type { FeedAnswer } from "./answer";
import { feedState, type FeedNeed, type FeedStatus } from "./classify";
import { addDays, type FeedCadence, type FeedDay, type FeedWeek } from "./schedule";
import type { Suggestion } from "./suggest";

/** Every word the Queue page uses for a state, in one place. */
export const statusWords: Record<Exclude<FeedStatus, "hidden" | "cancelled">, {
  word: string;
  tone: "neutral" | "action" | "success" | "attention" | "danger";
}> = {
  live: { word: "Live", tone: "success" },
  "in-buffer": { word: "In Buffer", tone: "action" },
  sending: { word: "Sending", tone: "neutral" },
  confirmed: { word: "Confirmed", tone: "action" },
  "not-confirmed": { word: "Not confirmed", tone: "attention" },
  draft: { word: "Draft", tone: "neutral" },
  missed: { word: "Missed", tone: "attention" },
  "needs-check": { word: "Needs a check", tone: "danger" },
  failed: { word: "Failed", tone: "danger" },
};

/**
 * An account Resonate cannot send to has nothing to confirm: its posts are the
 * owner's to publish. And a confirmed post that is held will not go by itself.
 */
export const statusFor = (status: keyof typeof statusWords, sendable: boolean, canEdit = true, need: FeedNeed | null = null) =>
  need === "held" ? { word: "Cannot go out", tone: "attention" as const }
    : sendable || status !== "not-confirmed" ? statusWords[status] : { word: canEdit ? "You post this" : "An editor posts this", tone: "yours" as const };

/** Who reads the words: can Resonate send to this account, and may this person change anything. */
export type Reader = { sendable: boolean; canEdit?: boolean };

/** What the next step does for the owner, or null when nothing is needed. */
export function needWords(need: FeedNeed | null, sendable = true, canEdit = true): string | null {
  switch (need) {
    case "check": return `We could not confirm this went out. ${canEdit ? "Check it before doing anything else." : "An editor has to check it."}`;
    case "retry": return "Sending failed. Nothing was published.";
    case "answer": return "This looks like a post that is already out or on its way.";
    case "new-date": return "Its date passed and it was never sent.";
    case "approve":
    case "send":
    case "time":
      return !sendable ? `Resonate cannot send to this account. ${canEdit ? "Copy the text, publish it on LinkedIn, then mark it as posted." : "An editor publishes it by hand."}`
        : need === "time" ? "It has a day but no time, so it cannot go out yet."
          : `It has a date, but it will not go out until ${canEdit ? "you confirm" : "an editor confirms"} it.`;
    case "date": return "It has no date yet.";
    case "held": return "It is confirmed, but it cannot go to Buffer as it is.";
    default: return null;
  }
}
const changeNames: Record<string, string> = {
  text: "text", media: "images", hashtags: "hashtags", firstComment: "first comment", time: "date or time", timezone: "time zone", account: "account",
};
/** Why something that was confirmed waits for the owner again. */
export function changedWords(changed: readonly string[], canEdit = true) {
  const names = changed.flatMap((part) => changeNames[part] ?? []);
  return `It was confirmed, and then ${names.length ? `its ${new Intl.ListFormat("en").format(names)}` : "something about it"} changed. It will not go out until ${canEdit ? "you confirm" : "an editor confirms"} it again.`;
}
/** What still has to happen after posts got a date. */
export const afterDateWords = (count: number, sendable: boolean) =>
  sendable ? `Nothing goes out until you confirm ${count === 1 ? "it" : "each one"}.`
    : `On ${count === 1 ? "that day" : "each day"}, copy the text, post it on LinkedIn and mark it as posted.`;

/** Another post about the same article is too close to a day. The same sentence wherever a post gets its date. */
export const closeWords = ({ at, within, account }: { at: number; within: string; account?: string }, timezone: string) =>
  `${account ? `There is a post about the same article on ${account}` : "Another post promotes the same article"} within ${within} of that day, on ${dayWords(localDay(at, timezone), "long")}.`;
/** Said where the owner chose the day by hand. */
export const keepWords = "You can keep this date.";

const noon = (day: string) => new Date(`${day}T12:00:00Z`);
export const dayWords = (day: string, style: "short" | "long" = "short") =>
  new Intl.DateTimeFormat("en-US", { weekday: style, month: "short", day: "numeric", timeZone: "UTC" }).format(noon(day));
export const dateWords = (at: number, timezone: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: timezone }).format(at);
export const timeWords = (at: number, timezone: string) =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: timezone }).format(at);
/** Some posts only have a day. Their moment is never shown as a time. */
type When = { at: number; noTime?: boolean };
/** The last post about an article, or the one that is planned. Something posted by hand can be unknown. */
export const lastWords = ({ lastAt, outSince }: { lastAt: number | null; outSince?: number | null }, now: number, timezone: string) =>
  lastAt === null ? (outSince ? `No known post since ${new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: timezone }).format(outSince)}` : "No known post yet") : `${lastAt > now ? "Last post planned for" : "Last known post"} ${dateWords(lastAt, timezone)}`;
/** About a draft that was just written. Its day can be gone by then. */
const takenWords = (wanted?: string, dated?: boolean) =>
  wanted && !dated ? `It could not get ${dayWords(wanted, "long")} any more.` : null;
export const writtenWords = ({ wanted, dated }: { wanted?: string; dated: boolean }) =>
  [takenWords(wanted, dated), "Read it first. You can change it in the editor."].filter(Boolean).join(" ");
/** The same, for someone who is looking at something else by now. The post can have another day since, so this only says what happened. */
export const writtenLaterWords = ({ title, wanted, dated }: { title: string; wanted?: string; dated: boolean }) =>
  [`The draft about “${title}” is written.`, takenWords(wanted, dated) ?? (wanted && `It was put on ${dayWords(wanted, "long")}.`)].filter(Boolean).join(" ");
export const dollarWords = (cents: number) => `$${(cents / 100).toFixed(2)}`;
export const clockWords = ({ at, noTime }: When, timezone: string) => (noTime ? "No time yet" : timeWords(at, timezone));
export const whenWords = ({ at, noTime }: When, timezone: string) =>
  `${dayWords(localDay(at, timezone), "long")}${noTime ? ", no time yet" : ` at ${timeWords(at, timezone)}`}`;
export const posts = (count: number) => `${count} ${count === 1 ? "post" : "posts"}`;
export const viewsWords = (impressions: number | null) =>
  impressions === null ? null : `${impressions.toLocaleString("en-US")} ${impressions === 1 ? "view" : "views"}`;
/** The start of a post, without repeating the title that is shown above it. */
export function excerptWords(title: string, excerpt: string) {
  const name = title.replace(/[….\s]+$/, "");
  const rest = name && excerpt.toLowerCase().startsWith(name.toLowerCase()) ? excerpt.slice(name.length).replace(/^[\s.:;,!?…–—-]+/, "") : excerpt;
  return rest || null;
}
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
    case "no-known-post": return "No known post about this article yet";
    case "last-promoted": return `The last known post about this article was ${reason.days} days ago`;
  }
}

const weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const weekdayName = (weekday: number) => weekdayNames[weekday - 1];
export const placeWords = (timezone: string) => `${timezone.split("/").at(-1)!.replaceAll("_", " ")} time`;
/** The time of day new dates get, with the place it counts for. */
export function usualTime({ time, timezone }: Pick<FeedCadence, "time" | "timezone">) {
  const at = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(new Date(`2020-01-01T${time}:00Z`));
  return `${at} (${placeWords(timezone)})`;
}
export function cadenceWords({ perWeek, weekdays, time, timezone }: FeedCadence) {
  if (!perWeek) return "No posting rhythm is set.";
  // With more days than posts, any one of them will do.
  const list = new Intl.ListFormat("en", { type: perWeek < weekdays.length ? "disjunction" : "conjunction" }).format([...weekdays].sort().map((day) => weekdayName(day)));
  return `${posts(perWeek)} a week, on ${list} at ${usualTime({ time, timezone })}.`;
}

/** Why the last email did not arrive, without the words of the service that sends it. */
export const mailProblemWords: Record<MailProblem, string> = {
  setup: "Emails cannot be sent now, because email is not set up correctly.",
  refused: "The last email was refused. Check the address.",
  limit: "The last email has to wait, because too many went out. Resonate tries again every hour.",
  unavailable: "The last email could not be sent just now. Resonate tries again every hour.",
};

/** The rows the days are about. Only a post of our own can need something. */
type Rows = { items: readonly { id: string; at: number | null; status: FeedStatus; need?: FeedNeed | null }[] };
/**
 * What keeps days with a post on them from being covered, as the posts
 * themselves say it: "not confirmed" is only true when that is all that is missing.
 */
export function waitingWords(days: readonly Pick<FeedDay, "state" | "itemIds">[], { sendable, canEdit = true, items }: Reader & Rows, counted?: number) {
  const here = new Set(days.flatMap((day) => (day.state === "needs-you" ? day.itemIds : [])));
  const said = new Set(items.flatMap(({ id, at, status, need = null }) =>
    here.has(id) && status !== "hidden" && status !== "cancelled" && feedState({ at, status, need }) === "needs-you"
      ? [statusFor(status, sendable, canEdit, need).word.toLowerCase()] : []));
  const usual = statusFor("not-confirmed", sendable, canEdit).word.toLowerCase();
  const word = said.size > 1 ? "needs a look" : [...said][0] ?? usual;
  if (counted === undefined) return word;
  return word === usual && !sendable ? `for ${canEdit ? "you" : "an editor"} to post` : counted === 1 ? word : word.replace(/^needs /, "need ");
}

/** One week in a line. It never leaves out what the week can no longer reach. */
export function weekLine({ days, covered, needsYou, open, short }: Pick<FeedWeek, "covered" | "needsYou" | "open" | "short"> & { days: Parameters<typeof waitingWords>[0] }, perWeek: number, page: Reader & Rows) {
  const { sendable } = page;
  return [
    sendable ? `${perWeek ? `${covered} of ${posts(perWeek)}` : posts(covered)} going out` : `${covered}${perWeek ? ` of ${perWeek}` : ""} posted`,
    needsYou && `${needsYou} ${waitingWords(days, page, needsYou)}`,
    open && `${open} open`,
    short && `no good day left for ${short}`,
  ].filter(Boolean).join(" · ");
}

/** The one sentence at the top of the page, and what its button does. */
export function answerWords(answer: FeedAnswer, title: (id: string) => string | undefined, account: Reader & { perWeek: number } = { sendable: true, perWeek: 3 }): {
  sentence: string;
  detail: string | null;
  button: string | null;
} {
  const { action, counts } = answer;
  const { sendable, perWeek, canEdit = true } = account;
  const sending = counts.sending
    ? `${posts(counts.sending)} ${counts.sending === 1 ? "is" : "are"} still being sent to Buffer.` : null;
  const ahead = counts.confirmed
    ? `${posts(counts.confirmed)} ${counts.confirmed === 1 ? "waits" : "wait"} for a free place in Buffer. You have nothing to do for ${counts.confirmed === 1 ? "it" : "them"}.` : null;
  const short = counts.short
    ? `${posts(counts.short)} short of your rhythm, with no good days left for ${counts.short === 1 ? "it" : "them"}.` : null;
  const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(" ") || null;
  const named = (id: string) => (title(id) ? `“${title(id)}”` : null);
  /** The post in question. What the feed falls short of is said beside it, whatever comes first. */
  const about = (id: string) => (short && named(id) ? `${named(id)}. ${short}` : named(id) ?? short);
  switch (action.code) {
    case "check":
      return { sentence: `${posts(counts.problems)} may not have gone out`, detail: about(action.id), button: "See what happened" };
    case "retry":
      // Of a mixed lot, only the weaker thing is true of every one.
      return { sentence: `${posts(counts.problems)} ${counts.failed < counts.problems ? "may not have gone out" : "could not be sent"}`, detail: about(action.id), button: "See what happened" };
    case "answer":
      return { sentence: "Does this repeat another post?", detail: about(action.id), button: "Compare the two" };
    case "held":
      return { sentence: `${posts(counts.held)} cannot go out as ${counts.held === 1 ? "it is" : "they are"}`, detail: about(action.id), button: "See why" };
    case "confirm": {
      const one = counts.notConfirmed === 1;
      const open = counts.open ? `${days(counts.open)} in the next two weeks ${counts.open === 1 ? "is" : "are"} still open.` : null;
      if (!sendable)
        return {
          sentence: `${posts(counts.notConfirmed)} for ${canEdit ? "you" : "an editor"} to publish in the next two weeks`,
          detail: join(named(action.ids[0]) && `First: ${named(action.ids[0])}.`, open, short), button: one ? "Open it" : "Open the first one",
        };
      return {
        sentence: `${posts(counts.notConfirmed)} will not go out until ${canEdit ? "you confirm" : "an editor confirms"} ${one ? "it" : "them"}`,
        detail: join(open, short),
        button: canEdit ? (one ? "Review it" : "Review the first one") : one ? "Open it" : "Open the first one",
      };
    }
    case "review-missed":
      return {
        sentence: `${days(counts.open)} in the next two weeks ${counts.open === 1 ? "is" : "are"} open`,
        detail: join(`${posts(action.count)} missed ${action.count === 1 ? "its" : "their"} date and can fill ${counts.open === 1 ? "it" : "them"}.`, short),
        button: canEdit ? "Plan new dates" : "See the posts",
      };
    case "fill":
      return counts.open === 1
        ? { sentence: `${dayWords(action.day, "long")} is open`, detail: join(sending, short) ?? "Everything else in the next two weeks is covered.", button: canEdit ? "Fill it" : null }
        : { sentence: `${days(counts.open)} in the next two weeks are open`, detail: join(`The first one is ${dayWords(action.day, "long")}.`, short), button: canEdit ? "Fill open days" : null };
    case "none":
      return action.through
        ? { sentence: `Your feed is covered through ${dayWords(action.through, "long")}`, detail: join(sending, ahead, short), button: null }
        : sending
          ? { sentence: "Your next post is on its way to Buffer", detail: join("It counts as covered once Buffer accepts it.", short), button: null }
          : !perWeek ? { sentence: "How often should this account post?", detail: "Set a rhythm to see which days are open.", button: canEdit ? "Set a rhythm" : null }
            : { sentence: "Nothing is planned for the next two weeks", detail: short, button: null };
  }
}
