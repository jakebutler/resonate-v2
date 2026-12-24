import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FeedPage } from "../FeedPage";
import { feedAnswer } from "@/lib/feed/answer";
import { feedWeeks } from "@/lib/feed/schedule";

type Ref = Parameters<typeof getFunctionName>[0];
type Query = { query: Ref; args: Record<string, unknown> };
const fx = vi.hoisted(() => ({
  brands: undefined as unknown, answer: undefined as unknown, detail: undefined as unknown,
  asked: [] as Record<string, unknown>[], accept: vi.fn(), other: vi.fn(),
}));
vi.mock("convex/react", () => ({
  useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
  useQuery: (ref: Ref) => (getFunctionName(ref) === "publishing:listBrands" ? fx.brands : null),
  useQueries: (queries: Record<string, Query>) => Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => {
    if (getFunctionName(query) === "feed:detail") return [key, fx.detail];
    fx.asked.push(args);
    return [key, typeof fx.answer === "function" ? fx.answer(args) : fx.answer];
  })),
  useMutation: (ref: Ref) => (getFunctionName(ref) === "feed:acceptDates" ? fx.accept : fx.other),
  useAction: () => fx.other,
}));

const now = Date.parse("2035-02-05T17:00:00Z");
const cadence = { perWeek: 3, weekdays: [2, 3, 4], time: "09:00", timezone: "UTC", saved: true };
const missed = {
  kind: "post", id: "one", title: "Three questions", excerpt: "Three questions. The rest of it.", status: "missed", need: "new-date",
  at: now - 9 * 86_400_000, approved: true, article: null, series: [], url: null, impressions: null, question: null, canMove: true, version: "v1",
};
const page = (over: Record<string, unknown> = {}, items: Record<string, unknown>[] = [missed]) => {
  const weeks = feedWeeks({ cadence, now, weeks: 3, items: [] });
  return {
    now, accountName: "Harbor team", linked: true, linkAgain: false, complete: true, sendable: true, canEdit: true, cadence, weeks, items,
    candidates: items.map((item) => ({ id: item.id, kind: "missed", articleId: null, approved: true, at: item.at, hold: null })),
    suggestions: items.map((item) => ({ candidateId: item.id, at: weeks[0].days.find((day) => day.state === "open")!.at!, reason: { code: "missed", at: item.at } })),
    answer: feedAnswer({ now, items: items as never, weeks }), buffer: null, ...over,
  };
};
beforeEach(() => {
  vi.clearAllMocks();
  fx.asked.length = 0;
  fx.brands = [{ brandId: "corvo" }, { brandId: "personal" }];
  fx.answer = page();
  fx.detail = undefined;
});
afterEach(() => vi.useRealTimers());

it("says the queue could not be loaded, and tries again when asked", async () => {
  fx.answer = new Error("Uncaught TypeError at handler");
  render(<FeedPage />);
  expect(screen.getByText("The queue could not be loaded")).toBeVisible();
  expect(screen.queryByText(/TypeError/)).toBeNull();
  const before = fx.asked.at(-1)!.refreshKey as number;
  fx.answer = page();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("region", { name: "Is my feed covered?" })).toBeVisible();
  expect(fx.asked.at(-1)!.refreshKey).toBe(before + 1);
});

it("keeps the page while it refreshes, but never shows one account’s posts under another", async () => {
  vi.useFakeTimers();
  render(<FeedPage />);
  expect(screen.getByRole("button", { name: "Plan new dates" })).toBeVisible();
  fx.answer = undefined;
  act(() => { vi.advanceTimersByTime(5 * 60_000); });
  expect(fx.asked.at(-1)).toMatchObject({ refreshKey: 1, brandId: "corvo" });
  expect(screen.getByRole("button", { name: "Plan new dates" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "My profile" }));
  expect(screen.getByText("Reading your feed…")).toBeVisible();
  expect(screen.queryByText("Three questions")).toBeNull();
});

it("opens the account in the address only when it is one of the person’s own", () => {
  fx.brands = [{ brandId: "corvo" }];
  const ui = render(<FeedPage initialBrandId="lower-db" />);
  expect(fx.asked.at(-1)).toMatchObject({ brandId: "corvo" });
  expect(screen.queryByRole("group", { name: "Account" })).toBeNull();
  ui.unmount();
  fx.brands = [];
  render(<FeedPage />);
  expect(screen.getByText("No account to show")).toBeVisible();
});

it("warns when nothing can be sent, or not everything could be read", () => {
  fx.answer = page({ linkAgain: true, complete: false });
  render(<FeedPage />);
  expect(screen.getByText("This LinkedIn account has to be linked again")).toBeVisible();
  expect(screen.getByText(/more posts than this page can check at once/)).toBeVisible();
});

it("sends exactly the dates that were shown, once, and keeps the plan open when they are refused", async () => {
  render(<FeedPage />);
  fireEvent.click(screen.getByRole("button", { name: "Plan new dates" }));
  const panel = await screen.findByRole("dialog");
  let refuse!: (error: unknown) => void;
  fx.accept.mockReturnValueOnce(new Promise((_, reject) => { refuse = reject; }));
  const set = within(panel).getByRole("button", { name: "Set 1 date" });
  fireEvent.click(set);
  fireEvent.click(set);
  expect(fx.accept).toHaveBeenCalledExactlyOnceWith({ brandId: "corvo", timezone: "UTC", moves: [
    { postId: "one", expectedVersion: "v1", scheduledDate: "2035-02-06", scheduledTime: "09:00" },
  ] });
  await act(async () => refuse({ data: { code: "FEED_REFUSED", message: "Another post already goes out on that day.", postId: "one" } }));
  expect(within(panel).getByRole("alert")).toHaveTextContent("Another post already goes out on that day.");
  fx.accept.mockResolvedValueOnce({ moved: 1 });
  fireEvent.click(set);
  expect(await screen.findByText("1 post now has a new date, starting Tuesday, Feb 6. Nothing goes out until you confirm it.")).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("says when a post is gone or cannot be loaded, and still closes", async () => {
  fx.detail = null;
  const ui = render(<FeedPage />);
  const open = () => fireEvent.click(within(screen.getByRole("region", { name: "Is my feed covered?" })).getByRole("button", { name: "See what happened" }));
  fx.answer = page({}, [{ ...missed, status: "failed", need: "retry" }]);
  ui.rerender(<FeedPage />);
  open();
  expect(await screen.findByText("This post is not there any more.")).toBeVisible();
  fx.detail = new Error("secret detail");
  ui.rerender(<FeedPage />);
  expect(await screen.findByText("This post could not be loaded. Close it and try again.")).toBeVisible();
  expect(screen.queryByText(/secret detail/)).toBeNull();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("keeps the day of a post without a time, asks for the time, and does not offer to confirm it yet", async () => {
  const row = { ...missed, status: "not-confirmed", need: "time", at: Date.parse("2035-02-08T12:00:00Z"), noTime: true };
  const weeks = feedWeeks({ cadence, now, weeks: 3, items: [{ id: "one", at: row.at, state: "needs-you" }] });
  fx.answer = page({ weeks, answer: feedAnswer({ now, items: [row] as never, weeks }), suggestions: [], candidates: [] }, [row]);
  fx.detail = { ...row, text: "Three questions.", seen: "s", timezone: "UTC", canEdit: true, firstComment: null, receipt: null, articleUrl: null, others: [] };
  fx.accept.mockResolvedValueOnce({ moved: 1 });
  render(<FeedPage />);
  expect(screen.getByText("No time yet")).toBeVisible();
  expect(screen.queryByText(/12:00/)).toBeNull();
  fireEvent.click(within(screen.getByRole("region", { name: "Is my feed covered?" })).getByRole("button", { name: "Review it" }));
  const panel = await screen.findByRole("dialog");
  expect(within(panel).getByText("Thursday, Feb 8, no time yet")).toBeVisible();
  expect(within(panel).queryByRole("button", { name: "Review and confirm" })).toBeNull();
  expect(within(panel).getByLabelText("Date")).toHaveValue("2035-02-08");
  fireEvent.click(within(panel).getByRole("button", { name: "Set the time" }));
  expect(fx.accept).toHaveBeenCalledExactlyOnceWith({ brandId: "corvo", timezone: "UTC", moves: [
    { postId: "one", expectedVersion: "v1", scheduledDate: "2035-02-08", scheduledTime: "09:00" },
  ] });
  expect(await within(panel).findByText("Set for Thursday, Feb 8. It will not go out until you confirm it.")).toBeVisible();
});

it("reads again every few minutes, but not in a tab nobody looks at", () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  render(<FeedPage />);
  const key = () => fx.asked.at(-1)!.refreshKey as number;
  const first = key();
  act(() => { vi.advanceTimersByTime(5 * 60_000); });
  expect(key()).toBe(first + 1);
  hidden.mockReturnValue(true);
  act(() => { vi.advanceTimersByTime(60 * 60_000); });
  expect(key()).toBe(first + 1);
  hidden.mockReturnValue(false);
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(key()).toBe(first + 2);
  // Looking away and back does not read again at once.
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(key()).toBe(first + 2);
  hidden.mockRestore();
});
