import { localDay } from "../cadence";
import { HELD_MS, WAITING_MS, type FeedAnswer } from "./answer";
import { LEAST_LEAD_MS, type FeedNeed, type FeedStatus } from "./classify";
import { addDays, type FeedCadence, type FeedWeek } from "./schedule";
import { answerWords, clockWords, dayWords, needWords, posts, statusFor, viewsWords, whenWords } from "./words";

/** One account in an email: a title, a few sentences and some lists. */
export type MailPart = { title: string; text: string[]; lists: { title: string; lines: string[] }[] };
export type Mail = { subject: string; parts: MailPart[]; button: string; path: string };

type Item = {
  id: string; title: string; status: FeedStatus; need: FeedNeed | null; at: number | null;
  noTime?: boolean; impressions: number | null;
  /** Why a confirmed post cannot go out. */
  hold?: string | null;
};
type Page = {
  now: number; accountName: string | null; sendable: boolean; complete: boolean; cadence: FeedCadence; answer: FeedAnswer; weeks: readonly FeedWeek[];
  items: readonly Item[]; suggestions: readonly { candidateId: string; at: number }[];
};
/** Buffer says it will not send this post any more. */
export type Ended = "failed" | "provider-draft";
const endedWords: Record<Ended, string> = {
  failed: "Buffer could not send it.", "provider-draft": "Buffer keeps it as a draft, so it does not go out by itself.",
};
export type Problem = { id: string; key: string; title: string; status: "failed" | "needs-check" | "missed" | "confirmed"; line: string };

/** One line, whatever was typed. A line break must not start a new line of the email, or of its headers. */
const plain = (text: string) => text.replace(/[\s\p{Cc}]+/gu, " ").trim();
const quoted = (title: string) => `“${plain(title)}”`;
const ended = (words: string) => (/[.?!…”]$/.test(words) ? words : `${words}.`);

/**
 * Everything that went wrong with a post, each with a key that changes when it
 * goes wrong again: at another time, or in another try. `sends` holds the last
 * try of each post, and whether Buffer gave up on it. That can be long after it
 * took the post, and says more than that it is late. A confirmed post that is
 * not in Buffer is told while there is time to do something: two days before,
 * when it cannot go, and on the last day. Another reason is told as well.
 */
export function problemsOf(
  { now, items, cadence, sendable }: Pick<Page, "now" | "items" | "cadence" | "sendable">, sends: ReadonlyMap<string, { id?: string; ended?: Ended }> = new Map(),
): Problem[] {
  return items.flatMap(({ id, title, status, need, at, noTime, hold }): Problem[] => {
    if (status === "confirmed") {
      const left = at! - now;
      // In its last minutes it can only miss its date, and that is told then.
      if (left <= LEAST_LEAD_MS || left > (need ? HELD_MS : WAITING_MS)) return [];
      return [{ id, key: [id, status, at, left > WAITING_MS ? "early" : "late", need ?? "waiting", ...(need === "held" ? [hold] : [])].join(":"), title: plain(title), status,
        line: `${quoted(title)}: ${whenWords({ at: at! }, cadence.timezone)}. You confirmed it, and it is not in Buffer yet.${
          need === "held" && hold ? ` ${hold}` : need ? ` ${needWords(need)}` : ""} Open it to see what you can do.` }];
    }
    if (status !== "failed" && status !== "needs-check" && status !== "missed") return [];
    const { id: lastTry, ended } = sends.get(id) ?? {};
    const why = need === "new-date" && !sendable
      ? "It is yours to publish. Copy the text and post it, or mark it as posted if it is out."
      : status === "needs-check" && ended ? `${endedWords[ended]} Check it before doing anything else.` : needWords(need);
    const when = at === null ? "" : ` ${whenWords({ at, noTime }, cadence.timezone)}.`;
    const which = (status !== "missed" && lastTry) || at;
    return [{ id, key: [id, status, which, ...(status === "needs-check" && ended ? [ended] : [])].join(":"), title: plain(title), status, line: `${quoted(title)}:${when} ${why}` }];
  });
}

const happened = { failed: "could not be sent", "needs-check": "needs a check", missed: "missed its date", confirmed: "is not in Buffer yet" };
/** One email about everything that went wrong, account by account. */
export function problemsMail(accounts: readonly { name: string; brandId: string; problems: readonly Omit<Problem, "id" | "key">[] }[]): Mail {
  const all = accounts.flatMap(({ problems }) => problems);
  return {
    subject: all.length === 1 ? `${quoted(all[0].title)} ${happened[all[0].status]}` : `${posts(all.length)} need you`,
    parts: accounts.map(({ name, problems }) => ({ title: name, text: [], lists: [{ title: "What happened", lines: problems.map(({ line }) => line) }] })),
    button: "Open the queue", path: accounts.length === 1 ? `/queue?brandId=${accounts[0].brandId}` : "/queue",
  };
}

/**
 * What Monday's email says about one account, or null when there is nothing to
 * tell. Where this account posts, that Monday may not have begun yet.
 */
export function weekPart(page: Page, name: string, monday: string): MailPart | null {
  const { answer, cadence, items, sendable, suggestions, weeks } = page;
  const week = weeks.find(({ start }) => start === monday) ?? weeks[0];
  const { timezone } = cadence;
  const byId = new Map(items.map((item) => [item.id, item]));
  const title = (id: string) => byId.get(id)?.title;
  const { sentence, detail } = answerWords(answer, title, { sendable, perWeek: cadence.perWeek });
  const onDay = (day: string) => dayWords(day, "long");
  const last = items.filter(({ status, at }) => {
    const day = status === "live" && at !== null ? localDay(at, timezone) : "";
    return day >= addDays(week.start, -7) && day < week.start;
  });
  const days = week.days.filter((day) => !day.past);
  const coming = days.flatMap((day) => day.itemIds.map((id) => byId.get(id)).flatMap((item) => (!item || item.at === null ? [] : [
    `${onDay(day.day)}, ${clockWords({ at: item.at, noTime: item.noTime }, timezone)}: ${quoted(item.title)}. ${
      statusFor(item.status as Parameters<typeof statusFor>[0], sendable, true, item.need).word}.`,
  ])));
  const open = days.filter((day) => day.state === "open").map((day) => {
    const idea = title(suggestions.find(({ at }) => at === day.at)?.candidateId ?? "");
    return `${onDay(day.day)}${idea ? `. You could use ${quoted(idea)}.` : ""}`;
  });
  const { missed } = answer.counts;
  // The page asks for a rhythm here. Asking again every Monday would only be in the way.
  const asks = !cadence.perWeek && answer.action.code === "none" && !answer.action.through && !answer.counts.sending;
  const lists = [
    { title: "Last week", lines: last.map((item) =>
      [`${quoted(item.title)}, ${dayWords(localDay(item.at!, timezone))}`, viewsWords(item.impressions)].filter(Boolean).join(", ")) },
    { title: "This week", lines: coming },
    { title: "Open days", lines: open },
  ].filter(({ lines }) => lines.length);
  if (!lists.length && !missed && !cadence.perWeek) return null;
  return {
    title: name,
    text: [...(!asks ? [ended(sentence), ...(detail ? [detail] : [])] : ["Nothing is planned for the next two weeks."]),
      ...(page.complete ? [] : ["This account has more posts than Resonate can check at once, so some may be missing here."]),
      ...(missed && answer.action.code !== "review-missed" ? [`${posts(missed)} missed ${missed === 1 ? "its" : "their"} date${answer.counts.open ? " and can still fill open days" : ""}.`] : [])],
    lists,
  };
}

export const unreadPart = (title: string): MailPart =>
  ({ title, text: ["Resonate could not read this account’s queue just now. Open the queue to see your week."], lists: [] });
export const weekMail = (parts: MailPart[]): Mail => ({
  subject: `Your week: ${parts[0].text[0].replace(/\.$/, "")}`, parts, button: "Open the queue", path: "/queue",
});
export const helloMail = (topUps: boolean): Mail => ({
  subject: "Emails from your queue are on",
  parts: [{ title: "You will hear from Resonate", text: [
    "Every Monday morning: what went out, what is coming, and which days are open.",
    "Within about an hour when a post fails, may not have gone out, or misses its date.",
    ...(topUps ? ["The day before, when a post you confirmed is still not in Buffer."] : []),
  ], lists: [] }],
  button: "Open the queue", path: "/queue",
});

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const MOST_SUBJECT = 150;
const footer = "You turned these emails on in the queue. You can turn them off there.";

/** The same words as plain text and as a simple page. */
export function renderMail({ subject, parts, button, path }: Mail, site: string) {
  const url = new URL(path, site).toString();
  const text = [
    ...parts.flatMap((part) => [part.title, ...part.text, ...part.lists.flatMap((list) => ["", list.title, ...list.lines.map((line) => `- ${line}`)]), ""]),
    `${button}: ${url}`, "", footer,
  ].join("\n");
  const p = (words: string, style = "") => `<p style="margin:0 0 8px;${style}">${escape(words)}</p>`;
  const html = `<div style="max-width:560px;margin:0 auto;padding:24px;font:15px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#1a1f2b">${parts.map((part) =>
    `<h1 style="margin:0 0 8px;font-size:20px;line-height:1.3">${escape(part.title)}</h1>${part.text.map((words) => p(words)).join("")}${part.lists.map((list) =>
      `<h2 style="margin:20px 0 4px;font-size:15px">${escape(list.title)}</h2><ul style="margin:0;padding-left:20px">${
        list.lines.map((line) => `<li style="margin:0 0 6px">${escape(line)}</li>`).join("")}</ul>`).join("")}`)
    .join(`<hr style="margin:24px 0;border:0;border-top:1px solid #dfe3e6">`)}<p style="margin:24px 0"><a href="${escape(url)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#15616d;color:#fff;text-decoration:none">${
    escape(button)}</a></p>${p(footer, "color:#5d6673;font-size:13px")}</div>`;
  const line = plain(subject);
  return { subject: line.length > MOST_SUBJECT ? `${line.slice(0, MOST_SUBJECT - 1).trimEnd()}…` : line, text, html };
}
