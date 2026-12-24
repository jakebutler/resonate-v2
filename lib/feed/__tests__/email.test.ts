import { expect, it } from "vitest";
import { feedAnswer } from "../answer";
import type { FeedNeed, FeedStatus } from "../classify";
import { helloMail, problemsMail, problemsOf, renderMail, weekMail, weekPart } from "../email";
import { feedWeeks, type FeedItem } from "../schedule";

const timezone = "America/Los_Angeles";
const now = Date.parse("2026-03-02T15:25:00Z"); // Monday, 7:25 AM
const at = (day: string) => Date.parse(`${day}T09:00:00-08:00`);
type Row = [title: string, status: FeedStatus, day: string, need?: FeedNeed, impressions?: number];
const page = (rows: Row[], over: { sendable?: boolean; perWeek?: number } = {}) => {
  const { sendable = true, perWeek = 3 } = over;
  const items = rows.map(([title, status, day, need = null, impressions = null]) => ({ id: title, title, status, need, at: at(day), impressions }));
  const cadence = { perWeek, weekdays: [2, 3, 4], time: "09:00", timezone };
  const marks = items.map((item): FeedItem => ({
    id: item.id, at: item.at,
    state: ["live", "in-buffer"].includes(item.status) ? "covered" : item.status === "missed" ? "past" : "needs-you",
  }));
  const weeks = feedWeeks({ cadence, now, weeks: 3, items: marks });
  return { now, accountName: "Page", sendable, complete: true, cadence, weeks, items, suggestions: [] as { candidateId: string; at: number }[], answer: feedAnswer({ now, items, weeks, sendable }) };
};
const monday = "2026-03-02";
const account = { name: "Page", brandId: "corvo" };
const told = (problems: ReturnType<typeof problemsOf>) => problemsMail([{ ...account, problems }]);

it("gives each problem a key that changes when it goes wrong again", () => {
  const keys = (rows: Row[]) => problemsOf(page(rows)).map(({ key }) => key);
  const [first] = keys([["A", "missed", "2026-02-24", "new-date"]]);
  expect(keys([["A", "missed", "2026-02-25", "new-date"]])).not.toContain(first);
  expect(keys([["A", "failed", "2026-02-24", "retry"]])).not.toContain(first);
  // Another try is another problem, but another date for a post that missed one is all that counts there.
  const failed = page([["A", "failed", "2026-02-24", "retry"], ["B", "missed", "2026-02-24", "new-date"]]);
  const tried = (id: string) => problemsOf(failed, new Map([["A", { id }], ["B", { id }]])).map(({ key }) => key);
  expect(tried("one")[0]).not.toBe(tried("two")[0]);
  expect(tried("one")[1]).toBe(tried("two")[1]);
  expect(keys([["A", "live", "2026-02-24"], ["B", "not-confirmed", "2026-03-04", "send"], ["C", "draft", "2026-02-24", "date"]])).toEqual([]);
});

it("tells about a confirmed post while there is time to do something, once for each reason", () => {
  const due = at("2026-03-06");
  const told = (hours: number, need: FeedNeed | null, hold: string | null = null) => problemsOf({
    ...page([]), now: due - hours * 3_600_000, items: [{ id: "A", title: "A", status: "confirmed", need, at: due, impressions: null, hold }],
  });
  expect([72, 48, 24.1].flatMap((hours) => told(hours, null))).toEqual([]);
  expect([72, 48.1].flatMap((hours) => told(hours, "held", "The day is taken."))).toEqual([]);
  expect(told(0.2, "held", "Its time was too close.")).toEqual([]);
  const [waiting] = told(24, null);
  const [held] = told(48, "held", "The day is taken.");
  expect(waiting.line).toBe("“A”: Friday, Mar 6 at 9:00 AM. You confirmed it, and it is not in Buffer yet. Open it to see what you can do.");
  expect(held.line).toBe("“A”: Friday, Mar 6 at 9:00 AM. You confirmed it, and it is not in Buffer yet. The day is taken. Open it to see what you can do.");
  // One that cannot go is told again on the last day. Apart from that only another reason is another problem.
  expect([told(3, null)[0].key, told(24.1, "held", "The day is taken.")[0].key]).toEqual([waiting.key, held.key]);
  const last = told(24, "held", "The day is taken.")[0].key;
  expect(told(3, "held", "The day is taken.")[0].key).toBe(last);
  expect(new Set([waiting.key, held.key, last, told(3, "held", "It looks like another one.")[0].key, told(3, "answer")[0].key]).size).toBe(5);
  expect(problemsMail([{ name: "Page", brandId: "corvo", problems: [waiting] }]).subject).toBe("“A” is not in Buffer yet");
});

it("says it again when Buffer gives up on a post that was only late", () => {
  const late = page([["A", "needs-check", "2026-03-04", "check"], ["B", "failed", "2026-03-04", "retry"]]);
  const [first, second, draft] = [undefined, "failed" as const, "provider-draft" as const]
    .map((ended) => problemsOf(late, new Map([["A", { id: "one", ended }], ["B", { id: "one", ended }]])));
  expect(new Set([first, second, draft].map(([post]) => post.key)).size).toBe(3);
  expect([first, second, draft].map(([post]) => post.line.split(" AM. ")[1])).toEqual([
    "We could not confirm this went out. Check it before doing anything else.",
    "Buffer could not send it. Check it before doing anything else.",
    "Buffer keeps it as a draft, so it does not go out by itself. Check it before doing anything else.",
  ]);
  // That sending failed already says so.
  expect(second[1]).toEqual(first[1]);
});

it("names one problem in the subject and counts several", () => {
  const one = problemsOf(page([["A", "failed", "2026-03-04", "retry"]]));
  expect(told(one)).toMatchObject({ subject: "“A” could not be sent", path: "/queue?brandId=corvo" });
  const two = problemsOf(page([["A", "missed", "2026-02-24", "answer"], ["B", "needs-check", "2026-02-25", "check"]]));
  const mail = told(two);
  expect(mail.subject).toBe("2 posts need you");
  expect(mail.parts[0].lists[0].lines).toEqual([
    "“A”: Tuesday, Feb 24 at 9:00 AM. This looks like a post that is already out or on its way.",
    "“B”: Wednesday, Feb 25 at 9:00 AM. We could not confirm this went out. Check it before doing anything else.",
  ]);
  const both = problemsMail([{ ...account, problems: one }, { name: "Me", brandId: "personal", problems: one }]);
  expect(both).toMatchObject({ subject: "2 posts need you", path: "/queue", parts: [{ title: "Page" }, { title: "Me" }] });
});

it("tells the week: what went out, what is coming and which days are open", () => {
  const view = page([
    ["Older", "live", "2026-02-20", undefined, 5], ["Out", "live", "2026-02-26", undefined, 1], ["Waiting", "missed", "2026-02-10", "new-date"],
    ["Planned", "in-buffer", "2026-03-03"], ["Unsure", "not-confirmed", "2026-03-04", "send"],
  ]);
  const thursday = view.weeks[0].days.find((day) => day.state === "open")!.at!;
  expect(weekPart({ ...view, suggestions: [{ candidateId: "Waiting", at: thursday }] }, "Page", monday)).toEqual({
    title: "Page",
    text: ["1 post will not go out until you confirm it.", "4 days in the next two weeks are still open.", "1 post missed its date and can still fill open days."],
    lists: [
      { title: "Last week", lines: ["“Out”, Thu, Feb 26, 1 view"] },
      { title: "This week", lines: ["Tuesday, Mar 3, 9:00 AM: “Planned”. In Buffer.", "Wednesday, Mar 4, 9:00 AM: “Unsure”. Not confirmed."] },
      { title: "Open days", lines: ["Thursday, Mar 5. You could use “Waiting”."] },
    ],
  });
});

it("mentions missed posts once, and calls only those theirs to publish on an account without sending", () => {
  const view = page([["Waiting", "missed", "2026-02-10", "new-date"]]);
  expect(weekPart(view, "Page", monday)!.text).toEqual(["6 days in the next two weeks are open.", "1 post missed its date and can fill them."]);
  const [missed, repeat] = problemsOf(page([["A", "missed", "2026-02-24", "new-date"], ["B", "missed", "2026-02-25", "answer"]], { sendable: false }));
  expect(missed.line).toContain("It is yours to publish.");
  expect(repeat.line).toContain("This looks like a post that is already out");
});

it("leaves out an account without posts, plans or a rhythm", () => {
  expect(weekPart(page([], { sendable: false, perWeek: 0 }), "Me", monday)).toBeNull();
  expect(weekPart(page([["Out", "live", "2026-02-26"]], { sendable: false, perWeek: 0 }), "Me", monday)).not.toBeNull();
});

it("counts what waits for the owner, but not old misses or posts for later that are theirs to publish", () => {
  const rows: Row[] = [
    ["A", "failed", "2026-02-10", "retry"], ["B", "missed", "2026-02-27", "new-date"], ["C", "missed", "2026-02-10", "new-date"],
    ["D", "not-confirmed", "2026-03-04", "send"], ["E", "live", "2026-02-27"],
  ];
  expect(page(rows).answer.counts.waiting).toBe(3);
  expect(page(rows, { sendable: false }).answer.counts.waiting).toBe(2);
});

it("shows a title as text, never as markup, and links to the right page", () => {
  const problems = problemsOf(page([["<img src=x> & “Q”", "failed", "2026-03-04", "retry"]]));
  const { html, text } = renderMail(told(problems), "https://app.example.com");
  expect(html).not.toContain("<img");
  expect(html).toContain("&#60;img src=x&#62; &#38; “Q”");
  expect(html).toContain('href="https://app.example.com/queue?brandId=corvo"');
  expect(text).toContain("- “<img src=x> & “Q””");
  const week = renderMail(weekMail([weekPart(page([["Planned", "in-buffer", "2026-03-03"]]), "Page", monday)!]), "https://app.example.com");
  expect(week.subject).toBe("Your week: 5 days in the next two weeks are open");
  expect(weekPart(page([["Out", "live", "2026-02-26"]], { sendable: false, perWeek: 0 }), "Me", monday)!.text).toEqual(["Nothing is planned for the next two weeks."]);
  expect(renderMail(helloMail(false), "https://app.example.com").text).toContain("Every Monday morning");
  // It only promises what is switched on.
  expect([false, true].map((topUps) => helloMail(topUps).parts[0].text.some((line) => line.includes("a post you confirmed")))).toEqual([false, true]);
});

it("never says more than is true of every post", () => {
  const text = (rows: Row[], over = {}) => weekPart(page(rows, over), "Page", monday)!.text;
  const [failed, unsure]: Row[] = [["A", "failed", "2026-03-03", "retry"], ["B", "needs-check", "2026-03-04", "check"]];
  expect(text([failed, unsure])[0]).toBe("2 posts may not have gone out.");
  expect(text([failed])[0]).toBe("1 post could not be sent.");
  const none = { sendable: true, perWeek: 0 };
  expect(text([["C", "sending", "2026-03-03"]], none)[0]).toBe("Your next post is on its way to Buffer.");
  // The page asks for a rhythm here. An email does not, also when all there is today was missed.
  expect(text([["D", "missed", monday, "new-date"]], { sendable: false, perWeek: 0 })).toEqual([
    "Nothing is planned for the next two weeks.", "1 post missed its date.",
  ]);
  expect(weekPart({ ...page([failed]), complete: false }, "Page", monday)!.text.join(" ")).toMatch(/some may be missing here/);
});

it("keeps a subject on one line and short", () => {
  const problems = problemsOf(page([["First line\r\nBcc: someone@example.com", "failed", "2026-03-04", "retry"]]));
  const mail = renderMail(told(problems), "https://app.example.com");
  expect(mail.subject).toBe("“First line Bcc: someone@example.com” could not be sent");
  expect(mail.text).toContain("- “First line Bcc: someone@example.com”: Wednesday");
  expect(renderMail({ ...helloMail(true), subject: "word ".repeat(100) }, "https://app.example.com").subject).toMatch(/^.{100,149}…$/);
});
