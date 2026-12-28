import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DateRemark } from "../DateRemark";

const client = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("convex/react", () => ({ useConvex: () => client }));
beforeEach(() => { vi.useFakeTimers(); client.query.mockReset(); });
afterEach(() => vi.useRealTimers());
const props = { postId: "one" as never, date: "2035-02-06", time: "09:00", timezone: "UTC", version: "v1" };
const pause = () => act(async () => { await vi.advanceTimersByTimeAsync(400); });

it("asks once the typing stops, and shows the answer for that day only", async () => {
  client.query.mockResolvedValue("Another post is close. You can keep this date.");
  const ui = render(<DateRemark {...props} date="2035-02-0" />);
  ui.rerender(<DateRemark {...props} />);
  await pause();
  expect(client.query).toHaveBeenCalledExactlyOnceWith(expect.anything(), { postId: "one", scheduledDate: "2035-02-06", scheduledTime: "09:00", timezone: "UTC" });
  expect(screen.getByRole("status")).toHaveTextContent("Another post is close. You can keep this date.");
  let late!: (words: string) => void;
  client.query.mockReturnValueOnce(new Promise((resolve) => { late = resolve; })).mockResolvedValueOnce(null);
  ui.rerender(<DateRemark {...props} date="2035-02-07" />);
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  await pause();
  ui.rerender(<DateRemark {...props} date="2035-03-20" time="" />);
  await pause();
  expect(client.query).toHaveBeenLastCalledWith(expect.anything(), { postId: "one", scheduledDate: "2035-03-20", timezone: "UTC" });
  await act(async () => late("About a day that is no longer chosen."));
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it("asks again after a save, because the text can name another article by then", async () => {
  client.query.mockResolvedValueOnce(null).mockResolvedValueOnce("Another post is close.");
  const ui = render(<DateRemark {...props} />);
  await pause();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  ui.rerender(<DateRemark {...props} version="v2" />);
  await pause();
  expect(screen.getByRole("status")).toHaveTextContent("Another post is close.");
});

it("stays silent without a date, and when an older server does not know the question", async () => {
  client.query.mockRejectedValue(new Error("Could not find public function"));
  const ui = render(<DateRemark {...props} date="" />);
  await pause();
  expect(client.query).not.toHaveBeenCalled();
  ui.rerender(<DateRemark {...props} />);
  await pause();
  expect(client.query).toHaveBeenCalledOnce();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});
