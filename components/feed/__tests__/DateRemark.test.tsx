import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DateRemark } from "../DateRemark";

type Queries = Record<string, { args: { scheduledDate: string } }>;
const fx = vi.hoisted(() => ({ asked: [] as unknown[], answer: (() => null) as (day: string) => unknown }));
vi.mock("convex/react", () => ({
  useQueries: (queries: Queries) => Object.fromEntries(Object.entries(queries).map(([key, { args }]) => {
    if (JSON.stringify(fx.asked.at(-1)) !== JSON.stringify(args)) fx.asked.push(args);
    return [key, fx.answer(args.scheduledDate)];
  })),
}));
beforeEach(() => { vi.useFakeTimers(); fx.asked = []; fx.answer = () => null; });
afterEach(() => vi.useRealTimers());
const props = { postId: "one" as never, date: "2035-02-06", time: "09:00", timezone: "UTC", text: "No link yet." };
const pause = () => act(async () => { await vi.advanceTimersByTimeAsync(400); });

it("asks once the typing stops, and shows the answer for that day only", async () => {
  fx.answer = (day) => (day === "2035-02-06" ? "Another post is close. You can keep this date." : undefined);
  const ui = render(<DateRemark {...props} date="2035-02-0" />);
  ui.rerender(<DateRemark {...props} />);
  await pause();
  expect(fx.asked).toEqual([{ postId: "one", scheduledDate: "2035-02-06", scheduledTime: "09:00", timezone: "UTC", links: [] }]);
  expect(screen.getByRole("status")).toHaveTextContent("Another post is close. You can keep this date.");
  ui.rerender(<DateRemark {...props} date="2035-03-20" time="" />);
  // Before the next question is asked, the old answer is gone already.
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  await pause();
  expect(fx.asked.at(-1)).toEqual({ postId: "one", scheduledDate: "2035-03-20", timezone: "UTC", links: [] });
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it("follows what happens to the other posts while the editor is open", async () => {
  const ui = render(<DateRemark {...props} />);
  await pause();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  fx.answer = () => "Another post is close.";
  ui.rerender(<DateRemark {...props} />);
  expect(screen.getByRole("status")).toHaveTextContent("Another post is close.");
  expect(fx.asked).toHaveLength(1);
});

it("stays silent without a date, and when an older server does not know the question", async () => {
  fx.answer = () => new Error("Could not find public function");
  const ui = render(<DateRemark {...props} date="" />);
  await pause();
  expect(fx.asked).toEqual([]);
  ui.rerender(<DateRemark {...props} />);
  await pause();
  expect(fx.asked).toHaveLength(1);
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it("goes by the links that are in the editor now, and does not ask again for other words", async () => {
  fx.answer = () => "Another post is close.";
  const ui = render(<DateRemark {...props} />);
  await pause();
  ui.rerender(<DateRemark {...props} text="Now with a link: https://example.com/tides." />);
  // The answer was about a post without that link.
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  await pause();
  expect(fx.asked.at(-1)).toMatchObject({ links: ["https://example.com/tides"] });
  expect(screen.getByRole("status")).toHaveTextContent("Another post is close.");
  ui.rerender(<DateRemark {...props} text="Other words, same link: https://example.com/tides." />);
  expect(screen.getByRole("status")).toHaveTextContent("Another post is close.");
  await pause();
  expect(fx.asked).toHaveLength(2);
});
