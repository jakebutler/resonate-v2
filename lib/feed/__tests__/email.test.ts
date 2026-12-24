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
  return { now, accountName: "Page", sendable, cadence, weeks, items, suggestions: [] as { candidateId: string; at: number }[], answer: feedAnswer({ now, items, weeks, sendable }) };
};
const account = { name: "Page", brandId: "corvo" };

it("gives each problem a key that changes when it goes wrong again", () => {
  const keys = (rows: Row[]) => problemsOf(page(rows)).map(({ key }) => key);
  const [first] = keys([["A", "missed", "2026-02-24", "new-date"]]);
  expect(keys([["A", "missed", "2026-02-25", "new-date"]])).not.toContain(first);
  expect(keys([["A", "failed", "2026-02-24", "retry"]])).not.toContain(first);
  expect(keys([["A", "live", "2026-02-24"], ["B", "not-confirmed", "2026-03-04", "send"], ["C", "draft", "2026-02-24", "date"]])).toEqual([]);
});

it("names one problem in the subject and counts several", () => {
  const one = problemsOf(page([["A", "failed", "2026-03-04", "retry"]]));
  expect(problemsMail(one, account)).toMatchObject({ subject: "“A” could not be sent", path: "/queue?brandId=corvo" });
  const two = problemsOf(page([["A", "missed", "2026-02-24", "answer"], ["B", "needs-check", "2026-02-25", "check"]]));
  const mail = problemsMail(two, account);
  expect(mail.subject).toBe("2 posts need you");
  expect(mail.parts[0].lists[0].lines).toEqual([
    "“A”: Tuesday, Feb 24 at 9:00 AM. This looks like a post that is already out or on its way.",
    "“B”: Wednesday, Feb 25 at 9:00 AM. We could not confirm this went out. Check it before doing anything else.",
  ]);
});

it("tells the week: what went out, what is coming and which days are open", () => {
  const view = page([
    ["Older", "live", "2026-02-20", undefined, 5], ["Out", "live", "2026-02-26", undefined, 1], ["Waiting", "missed", "2026-02-10", "new-date"],
    ["Planned", "in-buffer", "2026-03-03"], ["Unsure", "not-confirmed", "2026-03-04", "send"],
  ]);
  const thursday = view.weeks[0].days.find((day) => day.state === "open")!.at!;
  expect(weekPart({ ...view, suggestions: [{ candidateId: "Waiting", at: thursday }] }, "Page")).toEqual({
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
  expect(weekPart(view, "Page")!.text).toEqual(["6 days in the next two weeks are open.", "1 post missed its date and can fill them."]);
  const [missed, repeat] = problemsOf(page([["A", "missed", "2026-02-24", "new-date"], ["B", "missed", "2026-02-25", "answer"]], { sendable: false }));
  expect(missed.line).toContain("It is yours to publish.");
  expect(repeat.line).toContain("This looks like a post that is already out");
});

it("leaves out an account without posts, plans or a rhythm", () => {
  expect(weekPart(page([], { sendable: false, perWeek: 0 }), "Me")).toBeNull();
  expect(weekPart(page([["Out", "live", "2026-02-26"]], { sendable: false, perWeek: 0 }), "Me")).not.toBeNull();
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
  const { html, text } = renderMail(problemsMail(problems, account), "https://app.example.com");
  expect(html).not.toContain("<img");
  expect(html).toContain("&#60;img src=x&#62; &#38; “Q”");
  expect(html).toContain('href="https://app.example.com/queue?brandId=corvo"');
  expect(text).toContain("- “<img src=x> & “Q””");
  const week = renderMail(weekMail([weekPart(page([["Planned", "in-buffer", "2026-03-03"]]), "Page")!]), "https://app.example.com");
  expect(week.subject).toBe("Your week: 5 days in the next two weeks are open");
  expect(weekPart(page([["Out", "live", "2026-02-26"]], { sendable: false, perWeek: 0 }), "Me")!.text).toEqual(["Nothing is planned for the next two weeks."]);
  expect(renderMail(helloMail(), "https://app.example.com").text).toContain("Every Monday at 7 AM");
});
