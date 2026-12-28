import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeedPage } from "../FeedPage";
import { feedAnswer } from "@/lib/feed/answer";
import { feedWeeks } from "@/lib/feed/schedule";

type Ref = Parameters<typeof getFunctionName>[0];
type Query = { query: Ref; args: Record<string, unknown> };
const fx = vi.hoisted(() => ({
  brands: undefined as unknown, answer: undefined as unknown, detail: undefined as unknown,
  asked: [] as Record<string, unknown>[], accept: vi.fn(), mark: vi.fn(), undo: vi.fn(), other: vi.fn(),
  waiting: undefined as unknown, settings: null as unknown, count: vi.fn(), settle: vi.fn(), archive: vi.fn(), restore: vi.fn(),
  readiness: undefined as unknown, limit: vi.fn(), keep: vi.fn(), options: undefined as unknown, write: vi.fn(), orders: undefined as unknown, close: vi.fn(), back: vi.fn(), ahead: vi.fn(), choose: vi.fn(),
}));
vi.mock("convex/react", () => ({
  useConvex: () => ({ query: async () => fx.readiness }),
  useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
  useQuery: (ref: Ref) => ({ "publishing:listBrands": fx.brands, "feed:detail": fx.detail, "feedWatch:settings": fx.settings })[getFunctionName(ref) as string] ?? null,
  useQueries: (queries: Record<string, Query>) => Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => {
    if (getFunctionName(query) === "feed:detail") return [key, fx.detail];
    if (getFunctionName(query) === "feedWatch:waiting") return [key, fx.waiting];
    if (getFunctionName(query) === "articlePosts:options") return [key, typeof fx.options === "function" ? fx.options(args) : fx.options];
    if (getFunctionName(query) === "articlePosts:orders") return [key, fx.orders];
    if (getFunctionName(query) === "publishReadiness:getPublishReadiness") return [key, fx.readiness];
    fx.asked.push(args);
    return [key, typeof fx.answer === "function" ? fx.answer(args) : fx.answer];
  })),
  useMutation: (ref: Ref) => ({ "feed:acceptDates": fx.accept, "feed:markPosted": fx.mark, "feed:markArticle": fx.choose, "feed:undoPosted": fx.undo, "feedWatch:count": fx.count, "feedWatch:saveSettings": fx.settle,
    "postArchive:archive": fx.archive, "postArchive:restore": fx.restore,
    "queuePlanning:confirmConstraint": fx.limit, "feed:keepSeparate": fx.keep, "articlePosts:close": fx.close,
    "sendConfirmations:takeBack": fx.back, "sendConfirmations:confirm": fx.ahead })[getFunctionName(ref) as string] ?? fx.other,
  useAction: (ref: Ref) => (getFunctionName(ref) === "prepareForPublish:prepareForPublish" ? async () => fx.readiness : getFunctionName(ref) === "articlePosts:write" ? fx.write : fx.other),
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
    candidates: items.map((item) => ({ id: item.id, kind: "missed", articleIds: [], approved: true, at: item.at, hold: null })),
    suggestions: items.map((item) => ({ candidateId: item.id, at: weeks[0].days.find((day) => day.state === "open")!.at!, reason: { code: "missed", at: item.at } })),
    answer: feedAnswer({ now, items: items as never, weeks }), buffer: null, archived: [], articles: [], writing: [], ...over,
  };
};
beforeEach(() => {
  vi.clearAllMocks();
  fx.asked.length = 0;
  fx.brands = [{ brandId: "corvo" }, { brandId: "personal" }];
  fx.answer = page();
  fx.detail = undefined;
  Object.assign(fx, { waiting: undefined, settings: null, orders: undefined });
  fx.count.mockResolvedValue(null);
  fx.close.mockResolvedValue(null);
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
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fx.detail = new Error("secret detail");
  open();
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
  fx.accept.mockImplementationOnce(async () => {
    fx.detail = { ...(fx.detail as object), at: Date.parse("2035-02-08T09:00:00Z"), noTime: false, need: "send", version: "v2" };
    return { moved: 1 };
  });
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
  expect(await within(panel).findByText("Set for Thursday, Feb 8. Nothing goes out until you confirm it.")).toBeVisible();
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

const detail = (over: Record<string, unknown> = {}) => ({
  ...missed, text: "Three questions. The rest of it.", seen: "s1", timezone: "UTC", canEdit: true, firstComment: null, receipt: null, articleUrl: null, others: [], archivedAt: null, canArchive: true, ...over,
});
/** The page as it is after someone else changed something. */
const change = (ui: ReturnType<typeof render>, set: () => void) => { set(); ui.rerender(<FeedPage />); };
const top = () => screen.getByRole("region", { name: "Is my feed covered?" });
const openPlan = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Plan new dates" }));
  return within(await screen.findByRole("dialog"));
};

it("marks only the text that was on the screen as posted, and keeps what was typed", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  const row = { ...missed, status: "not-confirmed", need: "send", at: Date.parse("2035-02-06T09:00:00Z") };
  const weeks = feedWeeks({ cadence, now, weeks: 3, items: [{ id: "one", at: row.at, state: "needs-you" }] });
  fx.answer = page({ sendable: false, weeks }, [row]);
  fx.detail = detail({ ...row });
  const ui = render(<FeedPage />);
  fireEvent.click(screen.getByRole("button", { name: /Three questions/ }));
  const panel = within(await screen.findByRole("dialog"));
  fireEvent.click(panel.getByRole("button", { name: "Copy the text" }));
  expect(await panel.findByRole("button", { name: "Copied" })).toBeVisible();
  const address = panel.getByLabelText("Its address on LinkedIn (optional)");
  fireEvent.change(address, { target: { value: "https://www.linkedin.com/feed/update/urn:li:share:9" } });
  change(ui, () => { fx.detail = detail({ ...row, text: "Another text.", seen: "s2" }); });
  expect(panel.getByText("This post changed while you had it open")).toBeVisible();
  expect(panel.getByRole("button", { name: "Copy the text" })).toBeVisible();
  expect(address).toHaveValue("https://www.linkedin.com/feed/update/urn:li:share:9");
  const mark = panel.getByRole("button", { name: "Mark as posted" });
  expect(mark).toBeDisabled();
  // Should it be sent all the same, it still names the text that was copied, and the server refuses that.
  fx.mark.mockRejectedValueOnce({ data: { code: "FEED_REFUSED", message: "The text changed since you opened this. Look at it again." } });
  fireEvent.submit(mark.closest("form")!);
  expect(fx.mark).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ seen: "s1" }));
  await act(async () => {});
  fx.mark.mockClear();
  fireEvent.click(panel.getByRole("button", { name: "I have read it" }));
  expect(panel.queryByText("This post changed while you had it open")).toBeNull();
  fireEvent.click(mark);
  expect(fx.mark).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ seen: "s2" }));
  await act(async () => {});
  vi.unstubAllGlobals();
});

it("does not move a post another tab just changed, and says when it is moved", async () => {
  fx.detail = detail();
  const ui = render(<FeedPage />);
  const plan = await openPlan();
  fireEvent.click(plan.getByRole("button", { name: "Three questions" }));
  const panel = within(await screen.findByRole("dialog", { name: "Three questions" }));
  const date = panel.getByLabelText("New date");
  fireEvent.change(date, { target: { value: "2035-02-20" } });
  change(ui, () => { fx.detail = detail({ version: "v2" }); });
  expect(date).toHaveValue("2035-02-20");
  expect(panel.getByRole("button", { name: "Set this date" })).toBeDisabled();
  fireEvent.click(panel.getByRole("button", { name: "I have read it" }));
  // Its own change is not a surprise.
  let done!: (value: unknown) => void;
  fx.accept.mockReturnValueOnce(new Promise((resolve) => { done = resolve; }));
  fireEvent.click(panel.getByRole("button", { name: "Set this date" }));
  expect(fx.accept).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ moves: [
    { postId: "one", expectedVersion: "v2", scheduledDate: "2035-02-20", scheduledTime: "09:00" },
  ] }));
  const dated = { status: "not-confirmed", need: "send", at: Date.parse("2035-02-20T09:00:00Z"), version: "v3" };
  change(ui, () => { fx.detail = detail(dated); });
  expect(panel.queryByText("This post changed while you had it open")).toBeNull();
  await act(async () => done({ moved: 1 }));
  expect(panel.queryByText("This post changed while you had it open")).toBeNull();
  const said = "Moved to Tuesday, Feb 20. Nothing goes out until you confirm it.";
  expect(panel.getByText(said)).toBeVisible();
  // The sentence goes when it stops being true.
  change(ui, () => { fx.detail = detail({ ...dated, at: Date.parse("2035-02-21T09:00:00Z") }); });
  expect(panel.queryByText(said)).toBeNull();
});

it("stops saying a post is marked as soon as that is undone", async () => {
  fx.detail = detail();
  const ui = render(<FeedPage />);
  fireEvent.click((await openPlan()).getByRole("button", { name: "Three questions" }));
  const panel = within(await screen.findByRole("dialog", { name: "Three questions" }));
  fireEvent.click(panel.getByRole("button", { name: "Mark as posted", hidden: true }));
  await act(async () => {});
  change(ui, () => { fx.detail = detail({ status: "live", need: null, canMove: false, receipt: "r1" }); });
  expect(panel.getByText("Marked as posted. Resonate will never send it.")).toBeVisible();
  let undone!: () => void;
  fx.undo.mockReturnValueOnce(new Promise<void>((resolve) => { undone = resolve; }));
  fireEvent.click(panel.getByRole("button", { name: "It is not on LinkedIn" }));
  change(ui, () => { fx.detail = detail({ version: "v2" }); });
  await act(async () => undone());
  expect(panel.queryByText("This post changed while you had it open")).toBeNull();
  expect(panel.queryByText("Marked as posted. Resonate will never send it.")).toBeNull();
});

it("keeps what was typed when a post cannot be read for a moment", async () => {
  fx.detail = detail();
  const ui = render(<FeedPage />);
  fireEvent.click((await openPlan()).getByRole("button", { name: "Three questions" }));
  const panel = within(await screen.findByRole("dialog", { name: "Three questions" }));
  fireEvent.change(panel.getByLabelText("New date"), { target: { value: "2035-02-20" } });
  change(ui, () => { fx.detail = new Error("secret detail"); });
  expect(panel.getByText(/could not be read again/)).toBeVisible();
  expect(panel.getByLabelText("New date")).toHaveValue("2035-02-20");
});

it("keeps a changed post in a plan only after exactly that version was read", async () => {
  const write = (version: string, title: string) => {
    fx.answer = page({}, [{ ...missed, title, version }]);
    fx.detail = detail({ title, version, seen: version });
  };
  const ui = render(<FeedPage />);
  const plan = await openPlan();
  const set = plan.getByRole("button", { name: "Set 1 date" });
  change(ui, () => write("v2", "Three better questions"));
  expect(set).toBeDisabled();
  expect(plan.getByText("This post changed after the plan was made.")).toBeVisible();
  expect(plan.queryByRole("button", { name: "Keep it" })).toBeNull();
  const read = async (title: string) => {
    fireEvent.click(plan.getByRole("button", { name: "Read it again" }));
    return within(await screen.findByRole("dialog", { name: title }));
  };
  const close = async (title: string) => {
    fireEvent.keyDown(screen.getByRole("dialog", { name: title }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: title })).toBeNull());
  };
  await read("Three better questions");
  await close("Three better questions");
  expect(plan.getByRole("button", { name: "Keep it" })).toBeVisible();
  // Another change came after that.
  change(ui, () => write("v3", "Three last questions"));
  expect(plan.queryByRole("button", { name: "Keep it" })).toBeNull();
  const panel = await read("Three last questions");
  // One that lands while the post is open counts as read only when the owner says so.
  change(ui, () => write("v4", "Four questions"));
  await close("Four questions");
  expect(plan.queryByRole("button", { name: "Keep it" })).toBeNull();
  expect(panel).toBeTruthy();
  const last = await read("Four questions");
  expect(last.queryByText("This post changed while you had it open")).toBeNull();
  await close("Four questions");
  fireEvent.click(plan.getByRole("button", { name: "Keep it" }));
  // The plan names what will get the date.
  expect(plan.getByRole("button", { name: "Four questions" })).toBeVisible();
  fx.accept.mockResolvedValueOnce({ moved: 1 });
  fireEvent.click(set);
  expect(fx.accept).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ moves: [expect.objectContaining({ expectedVersion: "v4" })] }));
  await act(async () => {});
});

it("leaves a post out of the plan once it has another date, and a day once it is taken", async () => {
  const second = { ...missed, id: "two", title: "Four answers", version: "w1" };
  fx.answer = page({}, [missed, second]);
  const ui = render(<FeedPage />);
  const plan = await openPlan();
  // Even when the owner chose it themselves.
  fireEvent.click(plan.getByRole("button", { name: "Change Tuesday, Feb 6" }));
  fireEvent.change(plan.getByLabelText("Post for Tuesday, Feb 6"), { target: { value: "two" } });
  const dated = { ...second, status: "not-confirmed", need: "send", at: Date.parse("2035-02-22T09:00:00Z"), version: "w2" };
  change(ui, () => { fx.answer = page({ candidates: [], suggestions: [] }, [missed, dated]); });
  expect(plan.getAllByText("This post does not need a date any more.")).not.toHaveLength(0);
  expect(plan.getByRole("button", { name: "Set 0 dates" })).toBeDisabled();
  change(ui, () => {
    const weeks = feedWeeks({ cadence, now, weeks: 3, items: [{ id: "x", at: Date.parse("2035-02-06T09:00:00Z"), state: "covered" }] });
    fx.answer = { ...page({}, [missed, second]), weeks };
  });
  expect(plan.getByText("This day is not open any more.")).toBeVisible();
});

it("says why dates were refused even when the post has left the plan", async () => {
  const ui = render(<FeedPage />);
  const plan = await openPlan();
  let refuse!: (error: unknown) => void;
  fx.accept.mockReturnValueOnce(new Promise((_, reject) => { refuse = reject; }));
  fireEvent.click(plan.getByRole("button", { name: "Set 1 date" }));
  change(ui, () => { fx.answer = page({ candidates: [], suggestions: [] }, []); });
  await act(async () => refuse({ data: { code: "FEED_REFUSED", message: "This post was already sent, or is being sent.", postId: "one" } }));
  expect(plan.getByRole("alert")).toHaveTextContent("“Three questions”: This post was already sent, or is being sent. No date was changed.");
});

it("keeps the plan and its choices when a refresh fails", async () => {
  const ui = render(<FeedPage />);
  const plan = await openPlan();
  fireEvent.click(plan.getByRole("button", { name: "Change Tuesday, Feb 6" }));
  fireEvent.change(plan.getByLabelText("Post for Tuesday, Feb 6"), { target: { value: "" } });
  expect(plan.getByRole("button", { name: "Set 0 dates" })).toBeDisabled();
  change(ui, () => { fx.answer = new Error("offline"); });
  expect(screen.getByText(/could not be refreshed. It shows your queue as it was at 5:00 PM/)).toBeInTheDocument();
  change(ui, () => { fx.answer = page(); });
  expect(plan.getByRole("button", { name: "Set 0 dates" })).toBeDisabled();
  expect(screen.queryByText(/could not be refreshed/)).toBeNull();
});

it("goes back to the plan after a look at a post, and to the button after that", async () => {
  fx.detail = detail();
  render(<FeedPage />);
  const button = screen.getByRole("button", { name: "Plan new dates" });
  button.focus();
  const plan = await openPlan();
  const title = plan.getByRole("button", { name: "Three questions" });
  title.focus();
  fireEvent.click(title);
  fireEvent.keyDown(await screen.findByRole("dialog", { name: "Three questions" }), { key: "Escape" });
  await waitFor(() => expect(title).toHaveFocus());
  fireEvent.click(plan.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(button).toHaveFocus());
});

it("offers something to write when no post can fill the open days", async () => {
  fx.answer = page({}, []);
  render(<FeedPage />);
  fireEvent.click(within(top()).getByRole("button", { name: "Fill open days" }));
  const plan = within(await screen.findByRole("dialog"));
  expect(plan.getByText("No post is waiting for a day")).toBeVisible();
  expect(plan.getByRole("link", { name: "Write a post" })).toHaveAttribute("href", "/");
  expect(plan.getByRole("link", { name: "Look at your ideas" })).toHaveAttribute("href", "/ideas");
  expect(plan.queryByRole("button", { name: /^Set/ })).toBeNull();
});

it("lists every waiting post with the reason it is not in the plan", async () => {
  const held = { ...missed, id: "held", title: "A page that is not live" };
  const base = page({}, [missed, held]);
  fx.answer = { ...base, candidates: base.candidates.map((c) => ({ ...c, hold: c.id === "held" ? "article" : null })), suggestions: base.suggestions.slice(0, 1) };
  render(<FeedPage />);
  const plan = await openPlan();
  expect(plan.getByText("1 post still waits for a day")).toBeVisible();
  expect(plan.getByText("Its article is not confirmed as live")).toBeInTheDocument();
  expect(plan.getByRole("button", { name: "A page that is not live", hidden: true })).toBeInTheDocument();
});

it("speaks of posting by hand on an account Resonate cannot send to", async () => {
  const row = { ...missed, status: "not-confirmed", need: "send", at: Date.parse("2035-02-06T09:00:00Z") };
  const weeks = feedWeeks({ cadence, now, weeks: 3, items: [{ id: "one", at: row.at, state: "needs-you" }] });
  const free = weeks[0].days.find((day) => day.state === "open")!.at!;
  fx.answer = page({
    sendable: false, weeks, candidates: [{ id: "two", kind: "missed", articleIds: [], approved: true, at: missed.at, hold: null }],
    suggestions: [{ candidateId: "two", at: free, reason: { code: "missed", at: missed.at } }],
  }, [row, { ...missed, id: "two", title: "Four answers" }]);
  const ui = render(<FeedPage />);
  expect(screen.getByRole("button", { name: "Tuesday, Feb 6: you post this" })).toBeVisible();
  expect(screen.getByText("0 of 3 posted · 1 for you to post · 2 open")).toBeVisible();
  const mine = fx.answer as object;
  change(ui, () => { fx.answer = { ...mine, canEdit: false }; });
  expect(screen.getByRole("button", { name: "Tuesday, Feb 6: an editor posts this" })).toBeVisible();
  expect(screen.getAllByText("An editor posts this")).not.toHaveLength(0);
  expect(screen.queryByText("You post this")).toBeNull();
  expect(screen.getByText("0 of 3 posted · 1 for an editor to post · 2 open")).toBeVisible();
  expect(screen.queryByText(/for you to post/)).toBeNull();
  change(ui, () => { fx.answer = mine; });
  expect(screen.queryByText(/not confirmed/i)).toBeNull();
  const plan = await openPlan();
  fx.accept.mockResolvedValueOnce({ moved: 1 });
  fireEvent.click(plan.getByRole("button", { name: /^Set 1 date/ }));
  expect(await screen.findByText(/On that day, copy the text, post it on LinkedIn and mark it as posted\./)).toBeVisible();
});

const limitLabel = "The most posts to have in Buffer at once";
it("does not turn an unfinished check into a number", () => {
  const buffer = { identity: "a:b", used: null, limit: 10, allowed: 10, ownLimit: null, topUps: false, checkedAt: now - 60_000, certain: false };
  fx.answer = page({ buffer });
  const ui = render(<FeedPage />);
  expect(screen.getByText("The last check, 1 min ago, did not finish. We do not know how many places are free.")).toBeVisible();
  change(ui, () => { fx.answer = page({ buffer: { ...buffer, used: 0 } }); });
  expect(screen.getByText("0 of 10 places used. Checked 1 min ago.")).toBeVisible();
});

it("lets a viewer look at what went wrong without asking them to fix it", async () => {
  const failed = { ...missed, status: "failed", need: "retry", canMove: false };
  fx.answer = page({ canEdit: false, buffer: { identity: "a:b", used: 1, limit: 10, allowed: 10, ownLimit: null, topUps: true, checkedAt: now, certain: true } }, [failed]);
  fx.detail = detail({ ...failed, canEdit: false });
  render(<FeedPage showLimits />);
  expect(screen.getByText(/You can read this queue, but not change it/)).toBeVisible();
  expect(screen.queryByLabelText(limitLabel)).toBeNull();
  expect(screen.queryByRole("button", { name: /your own limit/ })).toBeNull();
  fireEvent.click(within(top()).getByRole("button", { name: "See what happened" }));
  const panel = within(await screen.findByRole("dialog"));
  expect(panel.getByText("Sending failed. Nothing was published.")).toBeVisible();
  expect(panel.queryByRole("button", { name: /Review|Set|Mark/ })).toBeNull();
});

it("has the server count again once for every read, and only when the menu says something else", () => {
  const { counts: { waiting } } = page().answer;
  const menu = (over = {}) => [{ brandId: "personal", waiting: 40, old: true }, { brandId: "corvo", waiting, old: false, ...over }];
  fx.waiting = menu();
  const ui = render(<FeedPage />);
  expect(fx.count).not.toHaveBeenCalled();
  change(ui, () => { fx.waiting = menu({ waiting: waiting + 2 }); });
  expect(fx.count).toHaveBeenCalledExactlyOnceWith({ brandId: "corvo", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  // Another page can disagree with this one, and have it counted its own way. That must not go back and forth.
  change(ui, () => { fx.waiting = menu(); });
  change(ui, () => { fx.waiting = menu({ waiting: waiting + 3 }); });
  change(ui, () => { fx.answer = page(); });
  expect(fx.count).toHaveBeenCalledOnce();
  change(ui, () => { fx.answer = page({ now: now + 1 }); });
  expect(fx.count).toHaveBeenCalledTimes(2);
  // The same number can be right by accident.
  change(ui, () => { fx.waiting = menu({ old: true }); fx.answer = page({ now: now + 2 }); });
  expect(fx.count).toHaveBeenCalledTimes(3);
  ui.unmount();
  // An account that is not linked has no number, and a failed read is no count.
  fx.answer = page({ now: now + 3 });
  fx.waiting = [];
  render(<FeedPage />).unmount();
  fx.waiting = new Error("offline");
  render(<FeedPage />);
  expect(fx.count).toHaveBeenCalledTimes(3);
});

it("turns emails on for the address that was typed, and off again", async () => {
  const off = { ready: true, on: false, address: null, sentAt: null, problem: null };
  fx.settings = off;
  const ui = render(<FeedPage />);
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
  const address = screen.getByLabelText("Send them to");
  expect(address).toHaveValue("");
  fireEvent.change(address, { target: { value: "robin@harbor.example" } });
  fx.settle.mockRejectedValueOnce({ data: { code: "FEED_REFUSED", message: "Enter one valid email address." } });
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Enter one valid email address.");
  expect(address).toHaveValue("robin@harbor.example");
  fx.settle.mockResolvedValueOnce(null);
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
  expect(fx.settle).toHaveBeenLastCalledWith({ on: true, address: "robin@harbor.example", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  await waitFor(() => expect(screen.queryByLabelText("Send them to")).toBeNull());
  const on = { ...off, on: true, address: "robin@harbor.example" };
  change(ui, () => { fx.settings = on; });
  expect(screen.getByText("The first one is on its way.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Change where emails go" }));
  expect(screen.getByLabelText("Send them to")).toHaveValue("robin@harbor.example");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  change(ui, () => { fx.settings = { ...on, sentAt: now - 3 * 60_000 }; });
  expect(screen.getByText("Last sent 3 min ago.")).toBeVisible();
  change(ui, () => { fx.settings = { ...on, sentAt: now, problem: "refused" }; });
  expect(screen.getByText("The last email was refused. Check the address.")).toBeVisible();
  change(ui, () => { fx.settings = { ...on, sentAt: now, problem: "unavailable" }; });
  expect(screen.getByText(/Resonate tries again every hour/)).toBeVisible();
  fx.settle.mockResolvedValueOnce(null);
  fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
  expect(fx.settle).toHaveBeenLastCalledWith(expect.objectContaining({ on: false }));
  await act(async () => {});
});

it("keeps an address that is being typed while another account is looked at", () => {
  fx.settings = { ready: true, on: false, address: null, sentAt: null, problem: null };
  const read = page();
  fx.answer = (args: { brandId: string }) => (args.brandId === "corvo" ? read : undefined);
  render(<FeedPage />);
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
  fireEvent.change(screen.getByLabelText("Send them to"), { target: { value: "robin@har" } });
  fireEvent.click(screen.getByRole("button", { name: "My profile" }));
  expect(screen.queryByLabelText("Send them to")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Corvo Labs" }));
  expect(screen.getByLabelText("Send them to")).toHaveValue("robin@har");
});

it("does not promise emails about an account that is not linked", () => {
  fx.settings = { ready: true, on: false, address: null, sentAt: null, problem: null };
  fx.answer = page();
  const ui = render(<FeedPage />);
  const about = "The account on this page is not linked, so no email is about it.";
  expect(screen.queryByText(about)).toBeNull();
  change(ui, () => { fx.answer = page({ linked: false }); });
  expect(screen.getByText(about)).toBeVisible();
  // One that has to be linked again can still be in them. The page says what is wrong with it.
  change(ui, () => { fx.answer = page({ linked: false, linkAgain: true }); });
  expect(screen.queryByText(about)).toBeNull();
  change(ui, () => { fx.answer = page({ linked: false }); });
  change(ui, () => { fx.settings = { ...fx.settings, on: true, address: "robin@harbor.example" }; });
  expect(screen.getByText(/For all your linked accounts\.$/)).toBeVisible();
  expect(screen.getByText(about)).toBeVisible();
});

it("says that emails cannot be sent yet, and shows nothing to someone without a linked account", () => {
  fx.settings = { ready: false, on: false, address: null, sentAt: null, problem: null };
  const ui = render(<FeedPage />);
  expect(screen.getByText(/email is not set up correctly/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  // Once they are on, it has to be said that they stopped, also before one failed, and they can be turned off.
  change(ui, () => { fx.settings = { ready: false, on: true, address: "robin@harbor.example", sentAt: null, problem: null }; });
  expect(screen.queryByText("The first one is on its way.")).toBeNull();
  expect(screen.getByText(/email is not set up correctly/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Turn off" })).toBeVisible();
  change(ui, () => { fx.settings = null; });
  expect(screen.queryByText("Emails")).toBeNull();
});

it("closes the email form while emails cannot be sent, and brings back what was typed", () => {
  fx.settings = { ready: true, on: false, address: null, sentAt: null, problem: null };
  const ui = render(<FeedPage />);
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
  fireEvent.change(screen.getByLabelText("Send them to"), { target: { value: "robin@har" } });
  change(ui, () => { fx.settings = { ...fx.settings as object, ready: false }; });
  expect(screen.queryByLabelText("Send them to")).toBeNull();
  expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  expect(screen.getByText(/email is not set up correctly/)).toBeVisible();
  change(ui, () => { fx.settings = { ...fx.settings as object, ready: true }; });
  expect(screen.getByLabelText("Send them to")).toHaveValue("robin@har");
});

it("says from when it knows that an article has no post", () => {
  const article = { id: "a1", title: "Before you leave the dock", lastAt: null, waiting: 0, days: [now], together: [] };
  fx.answer = page({ articles: [{ ...article, outSince: Date.parse("2033-05-14T12:00:00Z") }, { ...article, id: "a2", title: "Older server" }] });
  render(<FeedPage />);
  expect(screen.getByText(/^No known post since May 2033/)).toBeVisible();
  expect(screen.getByText(/^No known post yet/)).toBeVisible();
});

it("still asks to read a text that changed while a date was being saved", async () => {
  fx.detail = detail();
  const ui = render(<FeedPage />);
  fireEvent.click((await openPlan()).getByRole("button", { name: "Three questions" }));
  const panel = within(await screen.findByRole("dialog", { name: "Three questions" }));
  fireEvent.change(panel.getByLabelText("New date"), { target: { value: "2035-02-20" } });
  let done!: (value: unknown) => void;
  fx.accept.mockReturnValueOnce(new Promise((resolve) => { done = resolve; }));
  fireEvent.click(panel.getByRole("button", { name: "Set this date" }));
  const dated = { status: "not-confirmed", need: "send", at: Date.parse("2035-02-20T09:00:00Z"), version: "v3" };
  change(ui, () => { fx.detail = detail({ ...dated, text: "Another text.", seen: "s2" }); });
  await act(async () => done({ moved: 1 }));
  expect(panel.getByText("This post changed while you had it open")).toBeVisible();
  expect(panel.getByRole("button", { name: "Mark as posted", hidden: true })).toBeDisabled();
  fireEvent.click(panel.getByRole("button", { name: "I have read it" }));
  expect(panel.getByRole("button", { name: "Mark as posted", hidden: true })).toBeEnabled();
  // The same for a date that someone else set in that moment.
  fx.accept.mockReturnValueOnce(new Promise((resolve) => { done = resolve; }));
  fireEvent.click(panel.getByRole("button", { name: "Set this date" }));
  change(ui, () => { fx.detail = detail({ ...dated, text: "Another text.", seen: "s2", at: Date.parse("2035-02-22T09:00:00Z"), version: "v5" }); });
  await act(async () => done({ moved: 1 }));
  expect(panel.getByText("This post changed while you had it open")).toBeVisible();
});

it("stays with a post until its save is settled", async () => {
  const rows = ["one", "two"].map((id, index) => ({ ...missed, id, title: `Post ${id}`, status: "not-confirmed", need: "send", at: Date.parse(`2035-02-0${6 + index}T09:00:00Z`) }));
  const weeks = feedWeeks({ cadence, now, weeks: 3, items: rows.map(({ id, at }) => ({ id, at, state: "needs-you" as const })) });
  fx.answer = page({ weeks, answer: feedAnswer({ now, items: rows as never, weeks }), suggestions: [], candidates: [] }, rows);
  fx.detail = detail({ ...rows[0], others: [{ id: "two", kind: "post", title: "Its sister", status: "live", at: now, url: null }] });
  render(<FeedPage />);
  fireEvent.click(within(top()).getByRole("button", { name: "Review the first one" }));
  const panel = within(await screen.findByRole("dialog"));
  const address = panel.getByLabelText("Its address on LinkedIn (optional)");
  fireEvent.change(address, { target: { value: "https://www.linkedin.com/feed/update/urn:li:share:9" } });
  let refuse!: (error: unknown) => void;
  fx.mark.mockReturnValueOnce(new Promise((_, reject) => { refuse = reject; }));
  fireEvent.click(panel.getByRole("button", { name: "Mark as posted", hidden: true }));
  for (const name of [/^Next post/, "Its sister", "Set this date", "Review and confirm"]) expect(panel.getByRole("button", { name, hidden: true })).toBeDisabled();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  fireEvent.click(panel.getByRole("button", { name: "Close" }));
  await act(async () => refuse({ data: { code: "FEED_REFUSED", message: "That is not a LinkedIn address." } }));
  expect(panel.getByText("That is not a LinkedIn address.")).toBeInTheDocument();
  expect(address).toHaveValue("https://www.linkedin.com/feed/update/urn:li:share:9");
  expect(panel.getByRole("button", { name: /^Next post/ })).toBeEnabled();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("starts every plan from what is true when it opens", async () => {
  fx.answer = page({}, []);
  const ui = render(<FeedPage />);
  fireEvent.click(within(top()).getByRole("button", { name: "Fill open days" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  // While the far weeks are read again, the old plan must not come back.
  const fresh = page();
  change(ui, () => { fx.answer = ({ weeks }: { weeks: number }) => (weeks === 9 ? undefined : fresh); });
  const plan = await openPlan();
  expect(plan.getByText("Finding open days…")).toBeVisible();
  change(ui, () => { fx.answer = fresh; });
  expect(plan.getByRole("button", { name: "Set 1 date" })).toBeEnabled();
});

it("does not let a plan change while it is being saved", async () => {
  render(<FeedPage />);
  const plan = await openPlan();
  fireEvent.click(plan.getByRole("button", { name: "Change Tuesday, Feb 6" }));
  let refuse!: (error: unknown) => void;
  fx.accept.mockReturnValueOnce(new Promise((_, reject) => { refuse = reject; }));
  fireEvent.click(plan.getByRole("button", { name: "Set 1 date" }));
  expect(plan.getByLabelText("Post for Tuesday, Feb 6")).toBeDisabled();
  await act(async () => refuse({ data: { code: "FEED_REFUSED", message: "Another post already goes out on that day." } }));
  expect(plan.getByLabelText("Post for Tuesday, Feb 6")).toBeEnabled();
});

it("stays in the plan when the post that was opened from it is gone", async () => {
  const second = { ...missed, id: "two", title: "Four answers" };
  const both = page({}, [missed, second]);
  fx.answer = { ...both, suggestions: both.suggestions.slice(0, 1) };
  fx.detail = detail({ ...second });
  const ui = render(<FeedPage />);
  const plan = await openPlan();
  const title = plan.getByRole("button", { name: "Four answers", hidden: true });
  title.focus();
  fireEvent.click(title);
  await screen.findByRole("dialog", { name: "Four answers" });
  change(ui, () => { fx.answer = page({}, [missed]); fx.detail = detail({ ...second, status: "live", need: null, canMove: false }); });
  expect(title.isConnected).toBe(false);
  fireEvent.keyDown(screen.getByRole("dialog", { name: "Four answers" }), { key: "Escape" });
  await waitFor(() => expect(plan.getByRole("heading", { name: "Plan new dates" })).toHaveFocus());
});

it("keeps what was typed while the owner has to compare two posts first", async () => {
  fx.detail = detail();
  const ui = render(<FeedPage />);
  fireEvent.click((await openPlan()).getByRole("button", { name: "Three questions" }));
  const panel = within(await screen.findByRole("dialog", { name: "Three questions" }));
  const address = "https://www.linkedin.com/feed/update/urn:li:share:9";
  fireEvent.change(panel.getByLabelText("New date"), { target: { value: "2035-02-20" } });
  fireEvent.change(panel.getByLabelText("Time", { exact: false }), { target: { value: "11:30" } });
  fireEvent.change(panel.getByLabelText("Its address on LinkedIn (optional)"), { target: { value: address } });
  // An import finds a look-alike, and it turns out to be nothing.
  const question = { id: "found", text: "What went out", at: now, url: null, impressions: null, coming: false, seen: "pair", from: null };
  change(ui, () => { fx.detail = detail({ canMove: false, need: "answer", question }); });
  expect(panel.queryByLabelText("New date")).toBeNull();
  change(ui, () => { fx.detail = detail(); });
  expect(panel.getByLabelText("New date")).toHaveValue("2035-02-20");
  expect(panel.getByLabelText("Time", { exact: false })).toHaveValue("11:30");
  expect(panel.getByLabelText("Its address on LinkedIn (optional)")).toHaveValue(address);
  expect(panel.queryByText("This post changed while you had it open")).toBeNull();
  // Saving one of the two leaves the other as it is.
  fx.accept.mockImplementationOnce(async () => { fx.detail = detail({ status: "not-confirmed", need: "send", at: Date.parse("2035-02-20T11:30:00Z"), version: "v2" }); return { moved: 1 }; });
  fireEvent.click(panel.getByRole("button", { name: "Set this date" }));
  expect(await panel.findByText(/^Moved to Tuesday, Feb 20/)).toBeVisible();
  expect(panel.getByLabelText("Its address on LinkedIn (optional)")).toHaveValue(address);
});

it("asks to read a first comment that changed while a date was being saved, but not a post that failed before", async () => {
  fx.detail = detail({ status: "failed", need: "retry" });
  const ui = render(<FeedPage />);
  fireEvent.click((await openPlan()).getByRole("button", { name: "Three questions" }));
  const panel = within(await screen.findByRole("dialog", { name: "Three questions" }));
  const save = async (over: Record<string, unknown>) => {
    let done!: (value: unknown) => void;
    fx.accept.mockReturnValueOnce(new Promise((resolve) => { done = resolve; }));
    fireEvent.click(panel.getByRole("button", { name: "Set this date", hidden: true }));
    change(ui, () => { fx.detail = detail({ status: "failed", need: "retry", at: Date.parse("2035-02-20T09:00:00Z"), ...over }); });
    await act(async () => done({ moved: 1 }));
  };
  fireEvent.change(panel.getByLabelText("New date"), { target: { value: "2035-02-20" } });
  await save({ version: "v2" });
  expect(panel.queryByText("This post changed while you had it open")).toBeNull();
  await save({ version: "v3", firstComment: "Another comment" });
  expect(panel.getByText("This post changed while you had it open")).toBeVisible();
  expect(panel.getByRole("button", { name: "Set this date", hidden: true })).toBeDisabled();
});

it("says so when the clocks change at the chosen time", async () => {
  const zone = { ...cadence, timezone: "America/Los_Angeles" };
  fx.answer = page({ cadence: zone });
  fx.detail = detail({ timezone: zone.timezone });
  render(<FeedPage />);
  fireEvent.click((await openPlan()).getByRole("button", { name: "Three questions" }));
  const panel = within(await screen.findByRole("dialog", { name: "Three questions" }));
  fireEvent.change(panel.getByLabelText("New date"), { target: { value: "2035-03-11" } });
  fireEvent.change(panel.getByLabelText("Time", { exact: false }), { target: { value: "02:30" } });
  fireEvent.click(panel.getByRole("button", { name: "Set this date" }));
  expect(panel.getByRole("alert")).toHaveTextContent("The clocks change on that day");
  expect(fx.accept).not.toHaveBeenCalled();
});

it("does not close another account’s form when an earlier save is done", async () => {
  let done!: () => void;
  fx.other.mockReturnValueOnce(new Promise<void>((resolve) => { done = resolve; }));
  render(<FeedPage />);
  const rhythm = () => fireEvent.click(within(screen.getByText("Posting rhythm").closest("li")!).getByRole("button", { name: "Change" }));
  rhythm();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  // What is being saved cannot change under it.
  expect(screen.getByLabelText("Posts a week")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "My profile" }));
  rhythm();
  fireEvent.change(screen.getByLabelText("Posts a week"), { target: { value: "5" } });
  await act(async () => done());
  expect(screen.getByLabelText("Posts a week")).toHaveValue(5);
});

it("lets the owner out when a save hangs", async () => {
  fx.detail = detail();
  render(<FeedPage />);
  const plan = await openPlan();
  fireEvent.click(plan.getByRole("button", { name: "Three questions" }));
  const panel = within(await screen.findByRole("dialog", { name: "Three questions" }));
  vi.useFakeTimers();
  fx.accept.mockReturnValue(new Promise(() => {}));
  fireEvent.click(panel.getByRole("button", { name: "Set this date" }));
  act(() => { vi.advanceTimersByTime(9_000); });
  fireEvent.click(panel.getByRole("button", { name: "Close" }));
  expect(screen.getByRole("dialog", { name: "Three questions" })).toBeVisible();
  act(() => { vi.advanceTimersByTime(2_000); });
  expect(panel.getByText(/takes longer than usual/)).toBeVisible();
  fireEvent.click(panel.getByRole("button", { name: "Close" }));
  act(() => { vi.advanceTimersByTime(1_000); });
  expect(screen.queryByRole("dialog", { name: "Three questions" })).toBeNull();
  // The plan has the same way out.
  fireEvent.click(plan.getByRole("button", { name: "Set 1 date" }));
  expect(plan.getByRole("button", { name: "Cancel" })).toBeDisabled();
  act(() => { vi.advanceTimersByTime(11_000); });
  fireEvent.click(plan.getByRole("button", { name: "Cancel" }));
  act(() => { vi.advanceTimersByTime(1_000); });
  expect(screen.queryByRole("dialog")).toBeNull();
  fx.accept.mockReset();
});

describe("the images of a post in its panel", () => {
  const picture = { id: "image-1", fileName: "photo.png", altText: null as string | null, decorative: false, width: 40, height: 50, url: "https://files.example.com/1" };
  const images = (over: Partial<typeof picture> = {}, problem: string | null = null) => ({ images: { count: 1, problem, list: [{ ...picture, ...over }] } });
  const open = async (over: Record<string, unknown>, sendable = true, timezone = "UTC") => {
    const row = { ...missed, status: "not-confirmed", need: "send", at: Date.parse("2035-02-06T09:00:00Z") };
    fx.answer = page({ sendable, cadence: { ...cadence, timezone }, weeks: feedWeeks({ cadence, now, weeks: 3, items: [{ id: "one", at: row.at, state: "needs-you" }] }) }, [row]);
    fx.detail = detail({ ...row, ...over });
    const ui = render(<FeedPage />);
    fireEvent.click(screen.getByRole("button", { name: /Three questions/ }));
    return { ui, row, panel: within(await screen.findByRole("dialog")) };
  };
  it("says before the review that they are not ready to be sent", async () => {
    const { ui, row, panel } = await open(images({}, "Describe each image or mark it decorative."));
    expect(panel.getByText("The images are not ready to be sent")).toBeVisible();
    expect(panel.getByText("Describe each image or mark it decorative.")).toBeVisible();
    // Once it is out, there is nothing left to do about it.
    change(ui, () => { fx.detail = detail({ ...row, status: "live", need: null, canMove: false, ...images({}, "Describe each image or mark it decorative.") }); });
    expect(panel.queryByText("The images are not ready to be sent")).toBeNull();
  });
  it("asks to read the post again after an image or its description changed", async () => {
    const { ui, row, panel } = await open(images({ altText: "The harbor" }));
    const changed = () => panel.queryByText("This post changed while you had it open");
    change(ui, () => { fx.detail = detail({ ...row, ...images({ altText: "The harbor", url: "https://files.example.com/moved" }) }); });
    expect(changed()).toBeNull();
    change(ui, () => { fx.detail = detail({ ...row, ...images({ altText: "The pier" }) }); });
    expect(changed()).toBeVisible();
    fireEvent.click(panel.getByRole("button", { name: "I have read it" }));
    expect(changed()).toBeNull();
  });
  it("says so too while the post is still compared with another one, but not when the server only starts to tell", async () => {
    const question = { id: "found", text: "Three questions.", at: now - 86_400_000, url: null, impressions: null, coming: false, seen: "q1", from: null };
    const asked = { need: "answer", question, canMove: false };
    const { ui, row, panel } = await open(asked, false);
    const changed = () => panel.queryByText("This post changed while you had it open");
    change(ui, () => { fx.detail = detail({ ...row, ...asked, ...images({ altText: "The harbor" }) }); });
    expect(changed()).toBeNull();
    change(ui, () => { fx.detail = detail({ ...row, ...asked, ...images({ altText: "The pier" }) }); });
    expect(changed()).toBeVisible();
    fireEvent.click(panel.getByRole("button", { name: "I have read it" }));
    expect(changed()).toBeNull();
  });
  it("reminds the owner of them where the post is posted by hand", async () => {
    const { panel } = await open(images({ altText: "The harbor" }, "Check that each image is still stored and within the image limits."), false);
    expect(panel.getByText("This post has an image. Save it above, and add it on LinkedIn.")).toBeVisible();
    expect(panel.getByRole("button", { name: "Save the image" })).toBeVisible();
    // Resonate sends nothing here, so nothing stands in its way.
    expect(panel.queryByText("The images are not ready to be sent")).toBeNull();
  });
  it("offers the files as well while the owner still has to compare the post, and says when one is gone", async () => {
    const question = { id: "found", text: "Three questions.", at: now - 86_400_000, url: null, impressions: null, coming: false, seen: "q1", from: null };
    const { ui, row, panel } = await open({ ...images({ altText: "The harbor" }), need: "answer", question }, false);
    expect(panel.getByText("This post has an image. Save it above, and add it on LinkedIn.")).toBeVisible();
    expect(panel.getByRole("button", { name: "Save the image" })).toBeVisible();
    change(ui, () => { fx.detail = detail({ ...row, ...images({ altText: "The harbor", url: null as never }) }); });
    expect(panel.getByText("The file of its image is gone. Add it again in the editor before you post this.")).toBeVisible();
    expect(panel.queryByRole("button", { name: "Save the image" })).toBeNull();
  });
  it("says nothing about images or dates while the server is older than the page", async () => {
    const { panel } = await open({});
    expect(panel.queryByText(/image/i)).toBeNull();
    expect(panel.queryByText(/same article/)).toBeNull();
  });
  it("says that another post about the article is close", async () => {
    // Eight in the evening in Los Angeles, and the next day in UTC already.
    const { panel } = await open({ tooClose: { at: Date.parse("2035-02-14T04:00:00Z"), within: "two weeks" } }, true, "America/Los_Angeles");
    expect(panel.getByText("Another post promotes the same article within two weeks of that day, on Tuesday, Feb 13. You can keep this date.")).toBeVisible();
  });
});

describe("putting one post away", () => {
  const open = async (over: Record<string, unknown> = {}) => {
    fx.detail = detail(over);
    const ui = render(<FeedPage />);
    fireEvent.click((await openPlan()).getByRole("button", { name: "Three questions" }));
    return { ui, panel: within(await screen.findByRole("dialog", { name: "Three questions" })) };
  };
  it("archives it from its panel, says what that means, and brings it back", async () => {
    const { ui, panel } = await open();
    fx.archive.mockRejectedValueOnce({ data: { code: "FEED_REFUSED", message: "This post holds a place in the queue. Give that back first." } });
    fireEvent.click(panel.getByRole("button", { name: "Archive" }));
    expect(await panel.findByRole("alert")).toHaveTextContent("Give that back first.");
    let done!: (value: unknown) => void;
    fx.archive.mockReturnValueOnce(new Promise((resolve) => { done = resolve; }));
    fireEvent.click(panel.getByRole("button", { name: "Archive" }));
    expect(fx.archive).toHaveBeenLastCalledWith({ postId: "one" });
    // Nothing else starts before that is settled.
    expect(panel.getByRole("button", { name: "Set this date" })).toBeDisabled();
    change(ui, () => { fx.detail = detail({ status: "hidden", need: null, canMove: false, canArchive: false, archivedAt: now }); });
    await act(async () => done(null));
    expect(panel.getByText("This post is archived")).toBeVisible();
    expect(panel.queryByRole("alert")).toBeNull();
    for (const name of ["Archive", "Set this date", "Mark as posted"]) expect(panel.queryByRole("button", { name })).toBeNull();
    fx.restore.mockResolvedValueOnce(null);
    fireEvent.click(panel.getByRole("button", { name: "Restore" }));
    expect(fx.restore).toHaveBeenCalledExactlyOnceWith({ postId: "one" });
    await act(async () => {});
    change(ui, () => { fx.detail = detail(); });
    expect(panel.queryByText("This post is archived")).toBeNull();
    expect(panel.getByRole("button", { name: "Archive" })).toBeEnabled();
  });
  it("does not offer it where it is not possible, and says why a restore failed", async () => {
    const { ui, panel } = await open({ canArchive: false });
    expect(panel.queryByRole("button", { name: "Archive" })).toBeNull();
    change(ui, () => { fx.detail = detail({ status: "hidden", canMove: false, canArchive: false, archivedAt: now }); });
    fx.restore.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(panel.getByRole("button", { name: "Restore" }));
    expect(await panel.findByRole("alert")).toBeVisible();
    // Only to be read, for someone who cannot change it.
    change(ui, () => { fx.detail = detail({ status: "hidden", canMove: false, canArchive: false, canEdit: false, archivedAt: now }); });
    expect(panel.getByText(/until an editor restores it/)).toBeVisible();
    expect(panel.queryByRole("button", { name: "Restore" })).toBeNull();
  });
  it("keeps what was put away in a list, out of the way", () => {
    const ui = render(<FeedPage />);
    expect(screen.queryByText(/^Archived/)).toBeNull();
    change(ui, () => { fx.answer = page({ archived: [{ id: "old", title: "Winter notes" }] }); fx.detail = detail({ id: "old", title: "Winter notes", status: "hidden", archivedAt: now }); });
    fireEvent.click(screen.getByText("Archived (1)"));
    fireEvent.click(screen.getByRole("button", { name: "Winter notes" }));
    expect(within(screen.getByRole("dialog", { name: "Winter notes" })).getByText("This post is archived")).toBeVisible();
  });
});

describe("a limit that is changed in the middle of a review", () => {
  const post = { ...missed, status: "not-confirmed", need: "send", at: Date.parse("2035-02-07T09:00:00Z") };
  const buffer = { identity: "org:one", used: 0, limit: 0, allowed: 10, ownLimit: 0, topUps: true, checkedAt: now, certain: true };
  const open = async (over: Record<string, unknown>) => {
    const weeks = feedWeeks({ cadence, now, weeks: 3, items: [{ id: post.id, at: post.at, state: "needs-you" }] });
    const answer = (more: Record<string, unknown>) => page({ weeks, answer: feedAnswer({ now, items: [post] as never, weeks }), suggestions: [], candidates: [], ...more }, [post]);
    fx.answer = answer(over);
    fx.detail = detail(post);
    const fix = { kind: "action", target: "queuePlanning.confirmConstraint" };
    fx.readiness = { ready: false, route: { kind: "brand-route" }, checks: [
      { id: "capacity", result: "fail", sentence: "You set your own limit to 0.", fix },
    ] };
    const ui = render(<FeedPage />);
    fireEvent.click(within(top()).getByRole("button", { name: "Review it" }));
    const panel = within(await screen.findByRole("dialog"));
    fireEvent.click(panel.getByRole("button", { name: "Review and confirm" }));
    fireEvent.click(await panel.findByRole("button", { name: "Change the limit" }));
    return { ui, panel, answer };
  };
  const save = (panel) => fireEvent.click(panel.getByRole("button", { name: "Save" }));

  it("keeps the post open until the limit is saved, also when it is refused", async () => {
    const { panel } = await open({ buffer });
    const limit = panel.getByLabelText(limitLabel);
    expect(limit).toHaveValue(0);
    expect(panel.getByText("Buffer allows 10. With 0, Resonate sends nothing.")).toBeVisible();
    fireEvent.change(limit, { target: { value: "8" } });
    let refuse!: (error: unknown) => void;
    fx.limit.mockReturnValueOnce(new Promise((_, reject) => { refuse = reject; }));
    save(panel);
    expect(panel.getByRole("button", { name: "Review and confirm" })).toBeDisabled();
    fireEvent.click(panel.getByRole("button", { name: "Close" }));
    await act(async () => refuse({ data: { code: "FEED_REFUSED", message: "Not now." } }));
    expect(panel.getByRole("alert")).toBeVisible();
    expect(limit).toHaveValue(8);
    expect(panel.getByRole("button", { name: "Review and confirm" })).toBeEnabled();
  });

  it("waits with the limit while something else about the post is saved", async () => {
    const { panel } = await open({ buffer });
    let done!: (value: unknown) => void;
    fx.archive.mockReturnValueOnce(new Promise((resolve) => { done = resolve; }));
    fireEvent.click(panel.getByRole("button", { name: "Archive" }));
    expect(panel.getByLabelText(limitLabel)).toBeDisabled();
    await act(async () => done(null));
    expect(panel.getByLabelText(limitLabel)).toBeEnabled();
  });

  it("does not use what was seen for one account for another", async () => {
    const { ui, panel, answer } = await open({ buffer });
    fireEvent.change(panel.getByLabelText(limitLabel), { target: { value: "8" } });
    change(ui, () => { fx.answer = answer({ buffer: { ...buffer, identity: "org:two" } }); });
    expect(panel.getByRole("alert")).toHaveTextContent("another account in Buffer");
    expect(panel.getByRole("button", { name: "Save" })).toBeDisabled();
    change(ui, () => { fx.answer = answer({ buffer }); });
    save(panel);
    expect(fx.limit).toHaveBeenCalledExactlyOnceWith({ brandId: "corvo", identity: "org:one", channelLimit: 8, evidence: "Chosen on the Queue page." });
    await act(async () => {});
  });

  it("says what comes first when the account was never checked, without leaving the page", async () => {
    const { panel } = await open({ buffer: { ...buffer, identity: null } });
    expect(panel.getByText(/Resonate has not checked this account in Buffer yet/)).toBeVisible();
    expect(panel.getByRole("link", { name: "Open Settings" })).toHaveAttribute("target", "_blank");
    expect(panel.getByRole("link", { name: "Open Settings" })).toHaveFocus();
  });
});

describe("a post that is confirmed ahead", () => {
  const post = { ...missed, status: "confirmed", need: null, hold: null, changed: null, at: Date.parse("2035-02-07T09:00:00Z") };
  const buffer = { identity: "org:one", used: 10, limit: 10, allowed: 10, ownLimit: null, topUps: true, checkedAt: now, certain: true };
  const held = { need: "held", hold: "Buffer already has another post for that day, which did not come from Resonate." };
  const show = (over: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => {
    const row = { ...post, ...over };
    const state = row.status === "not-confirmed" ? "needs-you" as const : "covered" as const;
    const weeks = feedWeeks({ cadence, now, weeks: 3, items: [{ id: post.id, at: post.at, state }] });
    fx.answer = page({ weeks, answer: feedAnswer({ now, items: [row] as never, weeks }), suggestions: [], candidates: [], buffer, ...more }, [row]);
    fx.detail = detail({ ...row, ...("canEdit" in more ? { canEdit: more.canEdit } : {}) });
  };
  const open = async () => {
    const ui = render(<FeedPage />);
    fireEvent.click(screen.getAllByRole("button", { name: /Three questions/ })[0]);
    return { ui, panel: within(await screen.findByRole("dialog", { name: "Three questions" })) };
  };
  const waiting = "This is confirmed. Resonate sends it to Buffer as soon as a place is free.";

  it("asks for nothing, and can be taken back", async () => {
    show();
    const { ui, panel } = await open();
    expect(screen.getAllByText("Confirmed").length).toBeGreaterThan(0);
    expect(panel.getByText(waiting)).toBeVisible();
    expect(panel.queryByText(/will not go out until/)).toBeNull();
    fx.back.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(panel.getByRole("button", { name: "Take it back" }));
    expect(await panel.findByRole("alert")).toBeVisible();
    fx.back.mockImplementationOnce(async () => {
      change(ui, () => show({ status: "not-confirmed", need: "send", version: "v2" }));
      return { sentence: "Taken back. It will not go out until you confirm it again." };
    });
    fireEvent.click(panel.getByRole("button", { name: "Take it back" }));
    expect(await panel.findByText("Taken back. It will not go out until you confirm it again.")).toBeVisible();
    expect(fx.back).toHaveBeenLastCalledWith({ postId: "one" });
    expect(panel.queryByText(waiting)).toBeNull();
    // The owner did this, so there is nothing to read again.
    expect(panel.queryByText("This post changed while you had it open")).toBeNull();
    expect(panel.getByRole("button", { name: "Review and confirm" })).toBeEnabled();
  });

  it("does not say it was taken back when it was on its way already", async () => {
    show();
    const { ui, panel } = await open();
    fx.back.mockImplementationOnce(async () => {
      change(ui, () => show({ status: "sending", need: null, canMove: false }));
      return { sentence: "Resonate was already sending this post. Check what came of it.", sending: true };
    });
    fireEvent.click(panel.getByRole("button", { name: "Take it back" }));
    const said = await panel.findByText("Resonate was already sending this post. Check what came of it.");
    expect(said.closest("[data-tone]")).toHaveAttribute("data-tone", "attention");
  });

  it("says why it cannot go, first of all, and offers every way out", async () => {
    show(held);
    render(<FeedPage />);
    expect(within(top()).getByText("1 post cannot go out as it is")).toBeVisible();
    expect(screen.getAllByText("Cannot go out")).toHaveLength(1);
    fireEvent.click(within(top()).getByRole("button", { name: "See why" }));
    const panel = within(await screen.findByRole("dialog"));
    expect(panel.getByText("You confirmed this, but it cannot go out yet")).toBeVisible();
    expect(panel.getByText(`${held.hold} Resonate keeps checking, and sends it once this is solved.`)).toBeVisible();
    for (const name of ["Take it back", "Review it again", "Set this date", "Mark as posted"]) expect(panel.getByRole("button", { name, hidden: true })).toBeEnabled();
    expect(panel.getByText("With another date, you have to confirm it again.")).toBeInTheDocument();
  });

  it("is listed with its reason when something else comes first", async () => {
    const failed = { ...missed, id: "two", title: "Another one", status: "failed", need: "retry" };
    show(held);
    const base = fx.answer as ReturnType<typeof page>;
    const items = [{ ...post, ...held }, failed];
    fx.answer = { ...base, items, answer: feedAnswer({ now, items: items as never, weeks: base.weeks }) };
    render(<FeedPage />);
    const others = within(screen.getByRole("region", { name: "Also waiting for you" }));
    expect(others.getByText(held.hold)).toBeVisible();
    expect(others.getByText("Cannot go out")).toBeVisible();
  });

  it("asks for a new yes after a change, and says what changed", async () => {
    show({ status: "not-confirmed", need: "approve", changed: ["text"] });
    const { panel } = await open();
    expect(panel.getByText("It was confirmed, and then its text changed. It will not go out until you confirm it again.")).toBeVisible();
    expect(panel.getByRole("button", { name: "Review and confirm" })).toBeEnabled();
  });

  it("does not ask the owner to read again what they just confirmed", async () => {
    const reviewed = { checks: [], route: { kind: "brand-route" }, reviewed: "r", ready: false, waits: true,
      preview: { text: "Three questions. The rest of it.", accountLabel: "Harbor team", date: "2035-02-07", time: "09:00", timezone: "UTC" } };
    show({ status: "not-confirmed", need: "approve" });
    fx.readiness = reviewed;
    const { ui, panel } = await open();
    fireEvent.click(panel.getByRole("button", { name: "Review and confirm" }));
    fx.ahead.mockImplementationOnce(async () => {
      // Confirming approves the text, which makes another version of the post.
      fx.readiness = { ...reviewed, confirmation: { stands: true } };
      change(ui, () => show({ version: "v2" }));
      return { outcome: "waiting", sentence: "Confirmed." };
    });
    fireEvent.click(await panel.findByRole("button", { name: "Confirm" }));
    await panel.findByText(/^Confirmed for Wednesday, February 7, 2035/);
    fireEvent.click(panel.getByRole("button", { name: "Done" }));
    expect(panel.getByText(waiting)).toBeVisible();
    expect(panel.queryByText("This post changed while you had it open")).toBeNull();
    // What somebody else does after that is told.
    change(ui, () => show({ version: "v3" }));
    expect(panel.getByText("This post changed while you had it open")).toBeVisible();
  });

  it("promises nothing while automatic sending is switched off, and nothing to a viewer", async () => {
    show({}, { buffer: { ...buffer, topUps: false }, canEdit: false });
    const { panel } = await open();
    expect(panel.getByText(/Resonate does not send confirmed posts by itself now/)).toBeVisible();
    expect(panel.queryByRole("button", { name: /Take it back|Review/ })).toBeNull();
    expect(screen.queryByText(/a post you confirm waits here/)).toBeNull();
  });

  it("says whose limit it is", () => {
    show();
    const ui = render(<FeedPage />);
    expect(screen.getByText("10 of 10 places used. Checked just now.")).toBeVisible();
    expect(screen.getByText("While no place is free, a post you confirm waits here and goes to Buffer as soon as there is one.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Set your own limit" })).toBeVisible();
    change(ui, () => show({}, { buffer: { ...buffer, limit: 4, ownLimit: 4, used: 3 } }));
    expect(screen.getByText("3 of 10 places used. Checked just now.")).toBeVisible();
    expect(screen.getByText("You set your own limit to 4.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Change your own limit" })).toBeVisible();
    change(ui, () => show({}, { buffer: { ...buffer, limit: 0, ownLimit: 0 } }));
    expect(screen.getByText("You set your own limit to 0, so Resonate sends nothing.")).toBeVisible();
    // The same as what Buffer allows is no news.
    change(ui, () => show({}, { buffer: { ...buffer, ownLimit: 10 } }));
    expect(screen.queryByText(/You set your own limit/)).toBeNull();
  });
});

it("opens the editor and the series beside the queue, so that nothing typed here is lost", async () => {
  fx.detail = detail({ series: [{ id: "s", title: "A series", kind: "sequence", order: 2 }] });
  render(<FeedPage />);
  fireEvent.click((await openPlan()).getByRole("button", { name: "Three questions" }));
  const panel = within(await screen.findByRole("dialog", { name: "Three questions" }));
  for (const name of ["Open in the editor", "A series"]) expect(panel.getByRole("link", { name })).toHaveAttribute("target", "_blank");
});

it("asks nothing else while a date is saved, and remembers what was compared", async () => {
  fx.detail = detail();
  const ui = render(<FeedPage />);
  fireEvent.click((await openPlan()).getByRole("button", { name: "Three questions" }));
  const panel = within(await screen.findByRole("dialog", { name: "Three questions" }));
  let done!: (value: unknown) => void;
  fx.accept.mockReturnValueOnce(new Promise((resolve) => { done = resolve; }));
  fireEvent.click(panel.getByRole("button", { name: "Set this date" }));
  const question = { id: "found", text: "What went out", at: now, url: null, impressions: null, coming: false, seen: "pair", from: null };
  const asked = (over = {}) => detail({ canMove: false, need: "answer", question: { ...question, ...over } });
  change(ui, () => { fx.detail = asked(); });
  const no = () => panel.getByRole("button", { name: "No, a different post" });
  expect(no()).toBeDisabled();
  await act(async () => done({ moved: 1 }));
  expect(no()).toBeEnabled();
  // It goes for a moment, and comes back with another text.
  change(ui, () => { fx.detail = detail({ canMove: false }); });
  change(ui, () => { fx.detail = asked({ text: "Other words", seen: "pair-2" }); });
  expect(no()).toBeDisabled();
  fireEvent.click(panel.getByRole("button", { name: "I have compared them" }));
  expect(no()).toBeEnabled();
});

describe("writing a new post", () => {
  const article = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `About ${id}`, lastAt: null, waiting: 0, days: [] as number[], ...over });
  const offered = {
    refusal: null, sections: [{ key: "1:Keel", heading: "Keel", excerpt: "The keel.", told: false }, { key: "2:Sail", heading: "Sail", excerpt: "The sail.", told: true }],
    newer: [{ id: "newer", title: "A newer one" }], ideas: [{ id: "idea", title: "An idea" }], cost: { estimate: 8, used: 0, limit: 100 },
  };
  /** Two articles for the open days. The second one was promoted not long before the first days. */
  const withArticles = (over: Record<string, unknown> = {}) => {
    const base = page({}, []);
    const days = base.weeks.flatMap((week) => week.days.flatMap(({ at }) => (at === null ? [] : [at])));
    return { ...base, articles: [article("tide", { days }), article("lamp", { days: days.slice(4), lastAt: now - 57 * 86_400_000 })],
      writing: [{ candidateId: "tide", kind: "promote", at: days[1], reason: { code: "no-known-post" } }], ...over };
  };
  const start = async (name = "Write a post for Wednesday, Feb 7") => {
    fireEvent.click(await screen.findByRole("button", { name }));
    return within(await screen.findByRole("dialog"));
  };
  const lost = () => new Error("Connection lost while action was in flight");
  const refused = (message: string, more = {}) => ({ data: { code: "FEED_REFUSED", message, ...more } });
  beforeEach(() => { fx.answer = withArticles(); fx.options = offered; fx.write.mockReset(); });

  const detail = (over: Record<string, unknown>) => ({ ...missed, text: "Words.", others: [], archivedAt: null, canArchive: false, seen: "s", firstComment: null, receipt: null,
    articleUrl: null, canEdit: true, timezone: "UTC", ...over });
  const press = (name: string | RegExp, where: Pick<typeof screen, "getByRole"> = screen) => fireEvent.click(where.getByRole("button", { name }));
  /** Orders a draft and closes the form while it is being written. */
  const leave = async (panel: ReturnType<typeof within>) => {
    press("Write a draft", panel);
    fireEvent.click(await panel.findByRole("button", { name: "Continue in the background" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };
  const later = () => {
    let settle!: (value: unknown) => void, fail!: (error: unknown) => void;
    fx.write.mockReturnValueOnce(new Promise((resolve, reject) => { settle = resolve; fail = reject; }));
    return { settle: (value: unknown) => act(async () => settle(value)), fail: (error: unknown) => act(async () => fail(error)) };
  };

  it("repeats exactly the same order while nobody knows what came of it, whatever changed since", async () => {
    const ui = render(<FeedPage />);
    const panel = await start();
    fireEvent.change(panel.getByLabelText("Something to add (optional)"), { target: { value: "The crew was tired." } });
    fx.write.mockRejectedValueOnce(lost());
    press("Write a draft", panel);
    expect(await panel.findByRole("alert")).toHaveTextContent(/not clear whether the draft was saved\. Try again/);
    expect(panel.queryByText(/in flight/)).toBeNull();
    // It was saved after all. It took its day, told the first part, and used up what may be spent.
    const base = withArticles();
    fx.answer = { ...base, writing: [], articles: [article("tide", { lastAt: now + 86_400_000 })],
      weeks: base.weeks.map((week) => ({ ...week, days: week.days.map((day) => (day.day === "2035-02-07" ? { ...day, at: null, state: "taken" } : day)) })) };
    fx.options = { ...offered, refusal: "Drafts for today are used up.", sections: [offered.sections[1], { ...offered.sections[0], told: true }] };
    ui.rerender(<FeedPage />);
    // The form shows what was ordered, and nothing in it can be changed until that is settled.
    expect(panel.getByRole("radio", { name: /Keel/ })).toBeChecked();
    expect(panel.getByLabelText("Day")).toHaveValue("2035-02-07");
    expect(panel.queryByText(/not open any more|used up/)).toBeNull();
    for (const field of [panel.getByLabelText("Article"), panel.getByLabelText("Day"), panel.getByLabelText("Something to add (optional)"), ...panel.getAllByRole("radio")]) expect(field).toBeDisabled();
    fx.write.mockRejectedValueOnce(refused("Still being written.", { running: true }));
    press("Try again", panel);
    await waitFor(() => expect(panel.getByRole("alert")).toHaveTextContent("Still being written."));
    // Also after the form was closed, and from another form.
    press("Not now", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("The draft about “About tide”, with your note “The crew was tired.”: Still being written.").closest("[data-tone]")).toHaveAttribute("data-tone", "attention");
    fx.write.mockRejectedValueOnce(lost());
    press("Try again");
    await screen.findByText(/^The draft about “About tide”, with your note “The crew was tired\.”: No answer came back/);
    fx.write.mockResolvedValueOnce({ postId: "one", dated: true });
    press("Try again");
    await screen.findByText("The draft about “About tide” is written. It was put on Wednesday, Feb 7.");
    expect(fx.write).toHaveBeenCalledTimes(4);
    for (const [args] of fx.write.mock.calls) expect(args).toEqual(fx.write.mock.calls[0][0]);
    expect(fx.write.mock.calls[0][0]).toMatchObject({ brandId: "corvo", articleId: "tide", day: "2035-02-07", start: { kind: "section", key: "1:Keel" }, note: "The crew was tired." });
    fx.detail = detail({ status: "not-confirmed", need: "send" });
    press("Read it");
    expect(await screen.findByText("The draft is written")).toBeVisible();
    expect(screen.queryByText(/^The draft about/)).toBeNull();
  });

  it("makes a new order after an answer", async () => {
    render(<FeedPage />);
    const panel = await start();
    fx.write.mockRejectedValueOnce(refused("Nothing was saved.")).mockRejectedValueOnce(refused("Nothing again."));
    press("Write a draft", panel);
    expect(await panel.findByRole("alert")).toHaveTextContent("Nothing was saved.");
    press("Write a draft", panel);
    await waitFor(() => expect(panel.getByRole("alert")).toHaveTextContent("Nothing again."));
    expect(fx.write.mock.calls[1][0].requestId).not.toBe(fx.write.mock.calls[0][0].requestId);
    // What was said about the last order does not stay with other choices.
    fireEvent.change(panel.getByLabelText("Day"), { target: { value: "" } });
    expect(panel.queryByRole("alert")).toBeNull();
    fx.write.mockRejectedValueOnce(refused("Nothing at all."));
    press("Write a draft", panel);
    await panel.findByText("Nothing at all.");
    // A form is closed by accident too. Only the last order is left, until the owner lets go of it, and the ones before with it.
    press("Cancel", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getAllByText(/^The draft about/)).toHaveLength(1);
    expect(screen.getByText("The draft about “About tide”: Nothing at all.")).toBeVisible();
    expect(fx.close).not.toHaveBeenCalled();
    press("Leave it");
    expect(screen.queryByText(/^The draft about/)).toBeNull();
    expect(new Set(fx.close.mock.calls.map(([args]) => args.requestId))).toEqual(new Set(fx.write.mock.calls.map(([args]) => args.requestId)));
  });

  it("brings back everything that was filled in when a draft fails after the form was closed", async () => {
    render(<FeedPage />);
    let panel = await start();
    const fields = () => [panel.getByLabelText("Article"), panel.getByLabelText("Day"), panel.getByLabelText("Idea"), panel.getByLabelText("Something to add (optional)"), ...panel.getAllByRole("radio")];
    fireEvent.change(panel.getByLabelText("Article"), { target: { value: "lamp" } });
    fireEvent.click(panel.getByRole("radio", { name: "One of your ideas" }));
    fireEvent.change(panel.getByLabelText("Idea"), { target: { value: "idea" } });
    fireEvent.change(panel.getByLabelText("Something to add (optional)"), { target: { value: "A long thought." } });
    fireEvent.change(panel.getByLabelText("Day"), { target: { value: "2035-02-15" } });
    const job = later();
    press("Write a draft", panel);
    await panel.findByText(/^Writing\./);
    for (const field of fields()) expect(field).toBeDisabled();
    press("Continue in the background", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("The draft about “About lamp” is being written. This can take a minute or two.")).toBeVisible();
    await job.fail(refused("The writing service is busy. Nothing was saved."));
    // Looking at something else does not throw it away.
    fx.detail = null;
    panel = await start();
    expect(panel.queryByText(/^The draft about/)).toBeNull();
    press("Cancel", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const notice = screen.getByText("The draft about “About lamp”, with your note “A long thought.”: The writing service is busy. Nothing was saved.");
    expect(notice.closest("[data-tone]")).toHaveAttribute("data-tone", "attention");
    press("Open it again");
    panel = within(await screen.findByRole("dialog"));
    expect(panel.getByRole("alert")).toHaveTextContent("The writing service is busy. Nothing was saved.");
    expect(panel.getByLabelText("Article")).toHaveValue("lamp");
    expect(panel.getByLabelText("Day")).toHaveValue("2035-02-15");
    expect(panel.getByRole("radio", { name: "One of your ideas" })).toBeChecked();
    expect(panel.getByLabelText("Idea")).toHaveValue("idea");
    expect(panel.getByLabelText("Something to add (optional)")).toHaveValue("A long thought.");
    fx.write.mockResolvedValueOnce({ postId: "one", dated: true });
    fx.detail = detail({ status: "not-confirmed", need: "send" });
    press("Write a draft", panel);
    expect(await screen.findByText("The draft is written")).toBeVisible();
  });

  /** An order as the server keeps it. */
  const order = (over: Record<string, unknown> = {}, args: Record<string, unknown> = {}) => ({
    title: "About tide", state: "writing", ...over,
    args: { brandId: "corvo", articleId: "tide", start: { kind: "section", key: "2:Sail" }, note: "A long thought.", day: undefined, timezone: "UTC", requestId: "kept", ...args },
  });

  it("finds an order again after the page was loaded again", async () => {
    fx.orders = [order(), order({ state: "failed", problem: "Nothing was saved." }, { requestId: "older", brandId: "personal", start: { kind: "idea", ideaId: "idea" }, day: "2035-02-08" })];
    const ui = render(<FeedPage />);
    expect(screen.getByText("The draft about “About tide” is being written. This can take a minute or two.")).toBeVisible();
    // Nothing else is ordered meanwhile.
    let panel = await start();
    expect(panel.getByRole("button", { name: "Write a draft" })).toBeDisabled();
    expect(panel.queryByText(/Nothing was saved/)).toBeNull();
    press("Cancel", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fx.orders = [order({ state: "failed", problem: "Writing was interrupted." }), (fx.orders as unknown[])[1]];
    ui.rerender(<FeedPage />);
    press("Open it again", within(screen.getByText(/Writing was interrupted/).closest<HTMLElement>("[data-tone]")!));
    panel = within(await screen.findByRole("dialog"));
    expect(panel.getByLabelText("Article")).toHaveValue("tide");
    expect(panel.getByLabelText("Day")).toHaveValue("");
    expect(panel.getByRole("radio", { name: /Sail/ })).toBeChecked();
    expect(panel.getByLabelText("Something to add (optional)")).toHaveValue("A long thought.");
    expect(panel.getByRole("alert")).toHaveTextContent("Writing was interrupted.");
    // It stays an open order until it is answered by a new one.
    expect(fx.close).not.toHaveBeenCalled();
    fx.write.mockRejectedValueOnce(lost()).mockRejectedValueOnce(lost());
    press("Write a draft", panel);
    await panel.findByRole("alert");
    press("Try again", panel);
    await waitFor(() => expect(fx.write).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(panel.getByRole("alert")).toHaveTextContent(/No answer came back/));
    expect(fx.write.mock.calls[0][0]).toMatchObject({ articleId: "tide", note: "A long thought.", start: { kind: "section", key: "2:Sail" } });
    const { requestId } = fx.write.mock.calls[0][0];
    expect(requestId).not.toBe("kept");
    press("Not now", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(/Writing was interrupted/)).toBeNull();
    // Nobody knows whether the server has the new order. Until it does, the one before it is kept there.
    expect(fx.close).not.toHaveBeenCalled();
    fx.orders = [order({ state: "failed", problem: "Not this time." }, { requestId }), ...(fx.orders as unknown[])];
    ui.rerender(<FeedPage />);
    expect(screen.getByText("The draft about “About tide”, with your note “A long thought.”: Not this time.")).toBeVisible();
    expect(screen.queryByText(/Writing was interrupted/)).toBeNull();
    await waitFor(() => expect(fx.close.mock.calls).toEqual([[{ requestId: "kept" }]]));
    // The other one belongs to the profile.
    const other = within(screen.getByText(/^The draft about “About tide”, .+: Nothing was saved/).closest<HTMLElement>("[data-tone]")!);
    expect(other.getByText("My profile")).toBeVisible();
    press("Open it again", other);
    panel = within(await screen.findByRole("dialog"));
    expect(screen.getByRole("button", { name: "My profile", hidden: true })).toHaveAttribute("aria-pressed", "true");
    expect(panel.getByLabelText("Idea")).toHaveValue("idea");
    expect(panel.getByLabelText("Day")).toHaveValue("2035-02-08");
    press("Cancel", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fx.close).toHaveBeenCalledTimes(1);
    press("Leave it", within(screen.getByText(/^The draft about “About tide”, .+: Nothing was saved/).closest<HTMLElement>("[data-tone]")!));
    await throwAway("A long thought.");
    expect(fx.close).toHaveBeenLastCalledWith({ requestId: "older" });
    const told = fx.close.mock.calls.map(([args]) => args.requestId);
    expect(new Set(told).size).toBe(told.length);
  });

  it("keeps a failed order when its form could not show it, or when something else was chosen", async () => {
    const base = withArticles();
    fx.orders = [order({ state: "failed", problem: "Nothing was saved." }, { day: "2035-02-08" })];
    fx.answer = ({ weeks }: { weeks: number }) => (weeks === 9 ? new Error("Connection lost") : base);
    const ui = render(<FeedPage />);
    press("Open it again");
    let panel = within(await screen.findByRole("dialog"));
    expect(panel.getByText("Your articles could not be loaded. Close this and try again.")).toBeVisible();
    fireEvent.click(panel.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fx.answer = base;
    ui.rerender(<FeedPage />);
    press("Open it again");
    panel = within(await screen.findByRole("dialog"));
    expect(panel.getByRole("alert")).toHaveTextContent("Nothing was saved.");
    fireEvent.change(panel.getByLabelText("Day"), { target: { value: "" } });
    expect(panel.queryByRole("alert")).toBeNull();
    // What was said about the old day does not come back with the form.
    press("Cancel", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    press("Open it again");
    panel = within(await screen.findByRole("dialog"));
    expect(panel.getByLabelText("Day")).toHaveValue("");
    expect(panel.queryByRole("alert")).toBeNull();
    expect(panel.getByLabelText("Something to add (optional)")).toHaveValue("A long thought.");
    expect(fx.close).not.toHaveBeenCalled();
    // As good as loading the page again: the order is there as it was.
    ui.unmount();
    render(<FeedPage />);
    press("Open it again");
    panel = within(await screen.findByRole("dialog"));
    expect(panel.getByLabelText("Day")).toHaveValue("2035-02-08");
    fx.detail = detail({ status: "not-confirmed", need: "send" });
    fx.write.mockResolvedValueOnce({ postId: "one", dated: true });
    press("Write a draft", panel);
    expect(await screen.findByText("The draft is written")).toBeVisible();
    await waitFor(() => expect(fx.close.mock.calls.map(([args]) => args.requestId).sort()).toEqual([fx.write.mock.calls[0][0].requestId, "kept"].sort()));
  });

  const note = (panel: ReturnType<typeof within>) => panel.getByLabelText("Something to add (optional)");
  const close = async (panel: ReturnType<typeof within>, how: () => void = () => press("Cancel", panel)) => {
    how();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };
  const kept = () => screen.queryByText(/^You typed “/);
  /** Says yes to throwing away what the question shows. */
  const throwAway = async (words: string) => {
    const asked = within(await screen.findByRole("dialog", { name: "Throw this note away?" }));
    expect(asked.getByText(words)).toBeVisible();
    press("Throw it away", asked);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };

  it("keeps a note that was typed when the form is closed without an order", async () => {
    render(<FeedPage />);
    // Only what was typed is worth a word.
    let panel = await start();
    fireEvent.change(panel.getByLabelText("Article"), { target: { value: "lamp" } });
    await close(panel);
    expect(kept()).toBeNull();
    // The article that is chosen next cannot be read, and the form says to close it.
    fx.options = ({ articleId }: { articleId: string }) => (articleId === "lamp" ? new Error("Connection lost") : offered);
    panel = await start();
    fireEvent.change(note(panel), { target: { value: "The crew was tired." } });
    fireEvent.change(panel.getByLabelText("Article"), { target: { value: "lamp" } });
    expect(panel.getByText("The article could not be read. Close this and open it again. Your note is kept.")).toBeVisible();
    await close(panel, () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    expect(kept()).toHaveTextContent("You typed “The crew was tired.” for a post about “About lamp”, and did not order it. It is kept until you leave this page.");
    // Another form does not touch it, and it says whose it is.
    panel = await start();
    expect(note(panel)).toHaveValue("");
    expect(kept()).toBeNull();
    await close(panel);
    press("My profile");
    expect(within(kept()!.closest<HTMLElement>("[data-tone]")!).getByText("Corvo Labs")).toBeVisible();
    fx.options = offered;
    press("Go on writing");
    panel = within(await screen.findByRole("dialog"));
    expect(screen.getByRole("button", { name: "Corvo Labs", hidden: true })).toHaveAttribute("aria-pressed", "true");
    expect(panel.getByLabelText("Article")).toHaveValue("lamp");
    expect(note(panel)).toHaveValue("The crew was tired.");
    // Closed again as it was, or with something else in it: there is one note, with what the form held last.
    await close(panel);
    press("Go on writing");
    panel = within(await screen.findByRole("dialog"));
    fireEvent.change(note(panel), { target: { value: "The crew was wide awake." } });
    await close(panel);
    press("Go on writing");
    panel = within(await screen.findByRole("dialog"));
    expect(note(panel)).toHaveValue("The crew was wide awake.");
    fireEvent.change(panel.getByLabelText("Article"), { target: { value: "tide" } });
    fireEvent.change(panel.getByLabelText("Day"), { target: { value: "2035-02-15" } });
    fireEvent.click(panel.getByRole("radio", { name: "One of your ideas" }));
    fireEvent.change(panel.getByLabelText("Idea"), { target: { value: "idea" } });
    await close(panel);
    expect(screen.getAllByText(/^You typed “/)).toHaveLength(1);
    expect(kept()).toHaveTextContent("about “About tide”");
    press("Go on writing");
    panel = within(await screen.findByRole("dialog"));
    expect(note(panel)).toHaveValue("The crew was wide awake.");
    expect(panel.getByLabelText("Day")).toHaveValue("2035-02-15");
    expect(panel.getByRole("radio", { name: "One of your ideas" })).toBeChecked();
    expect(panel.getByLabelText("Idea")).toHaveValue("idea");
    // An order takes its place.
    fx.write.mockRejectedValueOnce(refused("Not now."));
    press("Write a draft", panel);
    await panel.findByText("Not now.");
    await close(panel);
    expect(kept()).toBeNull();
    expect(screen.getAllByText(/^The draft about/)).toHaveLength(1);
    expect(fx.close).not.toHaveBeenCalled();
  });

  it("forgets a note that was typed once the owner throws it away or empties it", async () => {
    render(<FeedPage />);
    let panel: ReturnType<typeof within>;
    for (const away of [async () => { press("Throw it away"); await throwAway("Half a thought."); }, async () => {
      press("Go on writing");
      const again = within(await screen.findByRole("dialog"));
      fireEvent.change(note(again), { target: { value: " " } });
      await close(again);
    }]) {
      panel = await start();
      fireEvent.change(note(panel), { target: { value: "Half a thought." } });
      await close(panel);
      expect(kept()).toBeVisible();
      await away();
      expect(kept()).toBeNull();
    }
    // One of two goes. The other one stays, also when the first one was looked at before.
    const long = "Another thought, and this one goes on for a good while before it comes to an end.";
    for (const words of ["One thought.", long]) {
      panel = await start();
      fireEvent.change(note(panel), { target: { value: words } });
      await close(panel);
    }
    fireEvent.click(screen.getAllByRole("button", { name: "Go on writing" })[0]);
    panel = within(await screen.findByRole("dialog"));
    expect(note(panel)).toHaveValue("One thought.");
    await close(panel);
    fireEvent.click(screen.getAllByRole("button", { name: "Throw it away" })[0]);
    await throwAway("One thought.");
    expect(kept()).toHaveTextContent("You typed “Another thought, and this one goes on for a good while befor…” for a post");
    press("Go on writing");
    expect(note(within(await screen.findByRole("dialog")))).toHaveValue(long);
    // The server never heard of any of them.
    expect(fx.close).not.toHaveBeenCalled();
  });

  it("keeps what was changed in a failed order when its form is closed", async () => {
    fx.orders = [order({ state: "failed", problem: "Nothing was saved." })];
    render(<FeedPage />);
    const reopen = async () => {
      press("Open it again");
      return within(await screen.findByRole("dialog"));
    };
    let panel = await reopen();
    // Only looking at it changes nothing: what was said about the order still goes for it.
    press("Cancel", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    panel = await reopen();
    expect(panel.getByRole("alert")).toHaveTextContent("Nothing was saved.");
    fireEvent.change(panel.getByLabelText("Article"), { target: { value: "lamp" } });
    fireEvent.change(panel.getByLabelText("Something to add (optional)"), { target: { value: "A longer thought." } });
    fireEvent.click(panel.getByRole("radio", { name: /Keel/ }));
    fireEvent.click(panel.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(kept()).toBeNull();
    // It still says what was ordered, not what the form was changed to.
    expect(screen.getAllByText("The draft about “About tide”, with your note “A long thought.”: Nothing was saved. You changed something in its form after that. It is kept until you leave this page.")).toHaveLength(1);
    // Throwing it away is about the note as it is now, for the article it was changed to.
    press("Leave it");
    const asked = within(await screen.findByRole("dialog", { name: "Throw this note away?" }));
    expect(asked.getByText("You typed it for a post about “About lamp”. It cannot be brought back.")).toBeVisible();
    press("Keep it", asked);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    panel = await reopen();
    expect(panel.getByLabelText("Article")).toHaveValue("lamp");
    expect(panel.getByLabelText("Something to add (optional)")).toHaveValue("A longer thought.");
    expect(panel.getByRole("radio", { name: /Keel/ })).toBeChecked();
    expect(fx.close).not.toHaveBeenCalled();
    // What was ordered is not mixed up with it: an order that nobody knows about is repeated as it was.
    fx.write.mockRejectedValueOnce(lost());
    press("Write a draft", panel);
    await panel.findByText(/No answer came back/);
    press("Not now", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getAllByText(/^The draft about/)).toHaveLength(1);
    expect(kept()).toBeNull();
    fx.write.mockRejectedValueOnce(refused("Not now."));
    press("Try again");
    await screen.findByText("The draft about “About lamp”, with your note “A longer thought.”: Not now.");
    expect(fx.write.mock.calls[1]).toEqual(fx.write.mock.calls[0]);
    expect(fx.write.mock.calls[0][0]).toMatchObject({ articleId: "lamp", note: "A longer thought.", start: { kind: "section", key: "1:Keel" } });
  });

  it("keeps failed orders in their places when one of them was opened", async () => {
    fx.orders = ["one", "two"].map((requestId) => order({ state: "failed", problem: `Problem ${requestId}.` }, { requestId }));
    render(<FeedPage />);
    const words = () => screen.getAllByText(/^The draft about/).map((notice) => notice.textContent);
    const before = words();
    for (const at of [1, 0]) {
      fireEvent.click(screen.getAllByRole("button", { name: "Open it again" })[at]);
      await close(within(await screen.findByRole("dialog")));
      expect(words()).toEqual(before);
    }
    fireEvent.click(screen.getAllByRole("button", { name: "Leave it" })[0]);
    await throwAway("A long thought.");
    expect(words()).toEqual([before[1]]);
  });

  it("keeps an order that was tried again in the place of the one before it", async () => {
    // The same article and the same refusal. Only the notes tell them apart.
    fx.orders = ["one", "two"].map((requestId) => order({ state: "failed", problem: "Nothing was saved." }, { requestId, note: `Note ${requestId}` }));
    render(<FeedPage />);
    const words = () => screen.getAllByText(/^The draft about/).map((notice) => notice.textContent);
    const before = words();
    expect(before[0]).toContain("“Note one”");
    fireEvent.click(screen.getAllByRole("button", { name: "Open it again" })[0]);
    const panel = within(await screen.findByRole("dialog"));
    fx.write.mockRejectedValueOnce(refused("Nothing was saved."));
    press("Write a draft", panel);
    await waitFor(() => expect(fx.write).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(panel.getByRole("button", { name: "Cancel" })).toBeEnabled());
    await close(panel);
    expect(words()).toEqual(before);
    fireEvent.click(screen.getAllByRole("button", { name: "Leave it" })[0]);
    await throwAway("Note one");
    expect(words()).toEqual([before[1]]);
    expect(fx.close.mock.calls.map(([args]) => args.requestId)).not.toContain("two");
  });

  it("shows the whole note before it throws one away, because two notices can look alike", async () => {
    const start = "The same sixty characters open both of these notes, word for word, and then";
    const made = (requestId: string, end: string) => order({ state: "failed", problem: "Nothing was saved." }, { requestId, note: `${start} ${end}` });
    const [one, two, again] = [made("one", "the first ends."), made("two", "the second ends."), made("again", "the first ends.")];
    fx.orders = [one, two];
    const ui = render(<FeedPage />);
    const words = () => screen.getAllByText(/^The draft about/).map((notice) => notice.textContent);
    expect(words()[0]).toBe(words()[1]);
    const ask = async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Leave it" })[0]);
      return within(await screen.findByRole("dialog", { name: "Throw this note away?" }));
    };
    // Read, and kept.
    let asked = await ask();
    expect(asked.getByText(`${start} the first ends.`)).toBeVisible();
    press("Keep it", asked);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Another tab tries the first one again, and now the second one is on top.
    fx.orders = [two, again];
    ui.rerender(<FeedPage />);
    asked = await ask();
    expect(asked.getByText(`${start} the second ends.`)).toBeVisible();
    expect(fx.close).not.toHaveBeenCalled();
    // The question stays about its own note when the notices change places under it.
    fx.orders = [made("new", "a third ends."), again, two];
    ui.rerender(<FeedPage />);
    await throwAway(`${start} the second ends.`);
    expect(fx.close.mock.calls).toEqual([[{ requestId: "two" }]]);
    // A page that was just loaded has the newest first.
    ui.unmount();
    fx.orders = [again, one];
    render(<FeedPage />);
    expect((await ask()).getByText(`${start} the first ends.`)).toBeVisible();
  });

  it("asks about the note that was changed last, and nothing when there is none", async () => {
    fx.orders = [order({ state: "failed", problem: "Nothing was saved." })];
    const ui = render(<FeedPage />);
    press("Open it again");
    const panel = within(await screen.findByRole("dialog"));
    fireEvent.change(note(panel), { target: { value: "A longer thought." } });
    await close(panel);
    press("Leave it");
    await throwAway("A longer thought.");
    expect(fx.close.mock.calls).toEqual([[{ requestId: "kept" }]]);
    ui.unmount();
    fx.orders = [order({ state: "failed", problem: "Nothing was saved." }, { requestId: "bare", note: " " })];
    render(<FeedPage />);
    press("Leave it");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fx.close).toHaveBeenLastCalledWith({ requestId: "bare" });
  });

  it("shows a kept note when no article is left to write about", async () => {
    fx.orders = [order({ state: "failed", problem: "Nothing was saved." })];
    const base = withArticles();
    fx.answer = { ...base, complete: true, articles: [] };
    render(<FeedPage />);
    press("Open it again");
    const panel = within(await screen.findByRole("dialog"));
    expect(panel.getByText("None of this account’s articles is confirmed as live.")).toBeVisible();
    expect(panel.getByText("A long thought.")).toBeVisible();
    fireEvent.click(panel.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(/^The draft about “About tide”, with your note/)).toBeVisible();
    expect(fx.close).not.toHaveBeenCalled();
  });

  it("keeps a note in its place when a draft that was ordered with it fails", async () => {
    render(<FeedPage />);
    for (const text of ["First thought.", "Second thought."]) {
      const panel = await start();
      fireEvent.change(note(panel), { target: { value: text } });
      await close(panel);
    }
    press("Go on writing", within(screen.getByText(/First thought/).closest<HTMLElement>("[data-tone]")!));
    const panel = within(await screen.findByRole("dialog"));
    fx.write.mockRejectedValueOnce(refused("Not now."));
    press("Write a draft", panel);
    await panel.findByText("Not now.");
    await close(panel);
    expect(screen.getAllByText(/(First|Second) thought/).map((notice) => notice.textContent)).toEqual([
      "The draft about “About tide”, with your note “First thought.”: Not now.",
      expect.stringMatching(/^You typed “Second thought\.”/),
    ]);
  });

  it.each<[string, (panel: ReturnType<typeof within>) => unknown, Record<string, unknown>?]>([
    ["another part", (panel) => fireEvent.click(panel.getByRole("radio", { name: /Keel/ }))],
    ["an idea", (panel) => fireEvent.click(panel.getByRole("radio", { name: "One of your ideas" }))],
    ["another idea", (panel) => fireEvent.change(panel.getByLabelText("Idea"), { target: { value: "" } }), { start: { kind: "idea", ideaId: "idea" } }],
    ["another note", (panel) => fireEvent.change(note(panel), { target: { value: "Something else." } })],
  ])("does not repeat an old refusal once %s was chosen", async (_, change, args = {}) => {
    fx.orders = [order({ state: "failed", problem: "Nothing was saved." }, args)];
    render(<FeedPage />);
    press("Open it again");
    let panel = within(await screen.findByRole("dialog"));
    expect(panel.getByRole("alert")).toHaveTextContent("Nothing was saved.");
    change(panel);
    expect(panel.queryByRole("alert")).toBeNull();
    await close(panel);
    press("Open it again");
    panel = within(await screen.findByRole("dialog"));
    expect(panel.queryByRole("alert")).toBeNull();
  });

  it("keeps what is typed when a later read finds no articles", async () => {
    const base = withArticles();
    const ui = render(<FeedPage />);
    const panel = await start();
    fireEvent.change(panel.getByLabelText("Something to add (optional)"), { target: { value: "Half a thought" } });
    fx.answer = { ...base, complete: false, articles: [], writing: [] };
    ui.rerender(<FeedPage />);
    expect(panel.getByText(/^There are more posts than can be checked at once, so it is not clear which articles/)).toBeVisible();
    expect(panel.getByRole("button", { name: "Write a draft" })).toBeDisabled();
    expect(panel.getByLabelText("Something to add (optional)")).toHaveValue("Half a thought");
    fx.answer = base;
    ui.rerender(<FeedPage />);
    expect(panel.queryByText(/more posts than can be checked/)).toBeNull();
    expect(panel.getByLabelText("Article")).toHaveValue("tide");
    expect(panel.getByRole("button", { name: "Write a draft" })).toBeEnabled();
  });

  it("takes the answer from the server when its own got lost", async () => {
    const ui = render(<FeedPage />);
    const panel = await start();
    fireEvent.click(panel.getByRole("radio", { name: "One of your ideas" }));
    fireEvent.change(panel.getByLabelText("Idea"), { target: { value: "idea" } });
    fx.write.mockRejectedValueOnce(lost());
    press("Write a draft", panel);
    await panel.findByRole("alert");
    const { requestId } = fx.write.mock.calls[0][0];
    fx.orders = [order({}, { requestId })];
    // The idea is used up by the draft, but the form still says what was ordered.
    fx.options = { ...offered, ideas: [], sections: [], newer: [] };
    ui.rerender(<FeedPage />);
    expect(panel.queryByRole("alert")).toBeNull();
    expect(panel.getByText(/^Writing\. This can take/)).toBeVisible();
    expect(panel.getByLabelText<HTMLSelectElement>("Idea").selectedOptions[0]).toHaveTextContent("An idea");
    fx.detail = detail({ status: "draft", need: "date", at: null });
    fx.orders = [order({ state: "written", postId: "one", dated: true }, { requestId })];
    ui.rerender(<FeedPage />);
    expect(await screen.findByText("The draft is written")).toBeVisible();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(fx.write).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(fx.close.mock.calls).toEqual([[{ requestId }]]));
  });

  it("still knows how an order ended after it was closed in another tab", async () => {
    const ui = render(<FeedPage />);
    const job = later();
    await leave(await start());
    const { requestId } = fx.write.mock.calls[0][0];
    fx.orders = [order({ state: "written", postId: "one", dated: true }, { requestId, day: "2035-02-07" })];
    ui.rerender(<FeedPage />);
    fx.orders = [];
    ui.rerender(<FeedPage />);
    await job.fail(lost());
    expect(screen.getByText("The draft about “About tide” is written. It was put on Wednesday, Feb 7.")).toBeVisible();
    expect(screen.queryByText(/No answer came back/)).toBeNull();
    // While it is not over, an order that is not told any more is not known to have ended.
    press("Read it");
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const panel = await start();
    fx.write.mockRejectedValueOnce(lost());
    press("Write a draft", panel);
    await panel.findByRole("alert");
    fx.orders = [order({}, { requestId: fx.write.mock.calls[1][0].requestId })];
    ui.rerender(<FeedPage />);
    expect(panel.queryByRole("alert")).toBeNull();
    fx.orders = [];
    ui.rerender(<FeedPage />);
    expect(panel.getByRole("alert")).toHaveTextContent(/No answer came back/);
  });

  it("does not take away what nobody has seen yet", async () => {
    const base = withArticles();
    const live = { status: "live", need: null, article: { id: "tide", title: "About tide", live: true } };
    fx.answer = { ...base, items: [missed, { ...missed, ...live, id: "out" }], candidates: [{ id: "one", kind: "missed", articleIds: [], approved: true, at: missed.at, hold: null }],
      suggestions: [{ candidateId: "one", at: base.articles[0].days[0], reason: { code: "missed", at: missed.at } }] };
    fx.detail = detail(live);
    render(<FeedPage />);
    press("My profile");
    const job = later();
    await leave(await start());
    press("Corvo Labs");
    fireEvent.click(within(screen.getByRole("region", { name: "Already out" })).getByRole("button"));
    const read = within(await screen.findByRole("dialog"));
    // It is finished behind a post of another account. A form that opens there tells it.
    await job.settle({ postId: "new", dated: true });
    press("Write another post about it", read);
    const written = () => screen.queryByText(/^The draft about “About tide” is written/);
    await waitFor(() => expect(written()).toBeVisible());
    fireEvent.click(within(written()!.closest<HTMLElement>("[role=dialog]")!).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByLabelText("Article")).toBeNull());
    fireEvent.click(read.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(written()).toBeVisible();

    // The same goes for a plan.
    press("Plan new dates");
    expect(written()).toBeNull();
    const plan = within(await screen.findByRole("dialog"));
    const form = async () => {
      press("Write a post for Wednesday, Feb 7", plan);
      return within((await screen.findByLabelText("Article")).closest<HTMLElement>("[role=dialog]")!);
    };
    const second = later();
    let panel = await form();
    press("Write a draft", panel);
    fireEvent.click(await panel.findByRole("button", { name: "Continue in the background" }));
    await waitFor(() => expect(screen.queryByLabelText("Article")).toBeNull());
    await second.settle({ postId: "newer", dated: true });
    panel = await form();
    expect(written()).toBeVisible();
    press("Cancel", panel);
    await waitFor(() => expect(screen.queryByLabelText("Article")).toBeNull());
    fx.accept.mockResolvedValueOnce({ moved: 1 });
    press("Set 1 date", plan);
    expect(await screen.findByText(/^1 post now has a new date/)).toBeVisible();
    expect(screen.getByText(/^The draft about “About tide” is written/)).toBeVisible();
    // Here it could be seen, so the next thing that opens replaces it.
    press("Fill open days");
    await screen.findByRole("dialog");
    expect(screen.queryByText(/^The draft about/)).toBeNull();
  });

  it("tells one thing about an order that both sides know", async () => {
    const ui = render(<FeedPage />);
    const job = later();
    await leave(await start());
    const { requestId } = fx.write.mock.calls[0][0];
    fx.orders = [order({}, { requestId })];
    ui.rerender(<FeedPage />);
    expect(screen.getAllByText(/^The draft about/)).toHaveLength(1);
    // The answer is here before the list is.
    await job.settle({ postId: "one", dated: true });
    expect(screen.getByText(/^The draft about “About tide” is written/)).toBeVisible();
    expect(screen.queryByText(/is being written/)).toBeNull();
  });

  it("keeps a failed order while another account gets a draft", async () => {
    render(<FeedPage />);
    const first = later();
    let panel = await start();
    fireEvent.change(panel.getByLabelText("Something to add (optional)"), { target: { value: "The first thought." } });
    await leave(panel);
    press("My profile");
    panel = await start();
    await first.fail(refused("The writing service is busy."));
    const second = later();
    await leave(panel);
    expect(screen.getByText(/is being written/)).toBeVisible();
    await second.settle({ postId: "new", dated: true });
    expect(screen.getByText(/^The draft about “About tide” is written/)).toBeVisible();
    press("Open it again");
    panel = within(await screen.findByRole("dialog"));
    expect(panel.getByLabelText("Something to add (optional)")).toHaveValue("The first thought.");
    expect(screen.getByRole("button", { name: "Corvo Labs", hidden: true })).toHaveAttribute("aria-pressed", "true");
  });

  it("does not start a second draft while the first one is not settled", async () => {
    render(<FeedPage />);
    const job = later();
    await leave(await start());
    let panel = await start("Write a post about About lamp");
    const go = () => panel.getByRole("button", { name: "Write a draft" });
    expect(panel.getByText(/^The draft about “About tide” is being written/)).toBeVisible();
    expect(go()).toBeDisabled();
    fireEvent.change(panel.getByLabelText("Something to add (optional)"), { target: { value: "For later." } });
    await job.fail(lost());
    expect(go()).toBeDisabled();
    fx.write.mockResolvedValueOnce({ postId: "new", dated: false });
    press("Try again", panel);
    // The answer does not close the form that is being filled in now.
    expect(await panel.findByText(/^The draft about “About tide” is written\. It could not get Wednesday, Feb 7 any more/)).toBeVisible();
    expect(panel.getByLabelText("Something to add (optional)")).toHaveValue("For later.");
    expect(go()).toBeEnabled();
    expect(fx.write.mock.calls[1]).toEqual(fx.write.mock.calls[0]);
    // The owner can also let go of one. What was read is gone when something else opens.
    press("Cancel", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(/^The draft about “About tide” is written/)).toBeVisible();
    panel = await start();
    expect(panel.queryByText(/is written/)).toBeNull();
    press("Cancel", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fx.write.mockRejectedValueOnce(lost());
    panel = await start();
    press("Write a draft", panel);
    await panel.findByRole("alert");
    press("Not now", panel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    press("Leave it");
    expect(screen.queryByText(/^The draft about/)).toBeNull();
    panel = await start();
    expect(go()).toBeEnabled();
  });

  it("says whose draft it is when another account is on the screen", async () => {
    render(<FeedPage />);
    const job = later();
    await leave(await start());
    press("My profile");
    expect(within(screen.getByText(/is being written/).closest<HTMLElement>("[data-tone]")!).getByText("Corvo Labs")).toBeVisible();
    await job.settle({ postId: "one", dated: true });
    const notice = within(screen.getByText(/^The draft about “About tide” is written/).closest<HTMLElement>("[data-tone]")!);
    expect(notice.getByText("Corvo Labs")).toBeVisible();
    fx.detail = detail({ status: "not-confirmed", need: "send" });
    fireEvent.click(notice.getByRole("button", { name: "Read it" }));
    expect(await screen.findByText("The draft is written")).toBeVisible();
    expect(screen.getByRole("button", { name: "Corvo Labs", hidden: true })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the form while a waiting post is read", async () => {
    const base = withArticles();
    fx.answer = { ...base, writing: [], items: [missed], candidates: [{ id: "one", kind: "missed", articleIds: ["tide"], approved: true, at: missed.at, hold: null }],
      articles: [{ ...base.articles[0], waiting: 1 }, base.articles[1]] };
    fx.detail = detail({ article: { id: "tide", title: "About tide", live: true } });
    render(<FeedPage />);
    const panel = await start("Write a post about About lamp");
    fireEvent.change(panel.getByLabelText("Article"), { target: { value: "tide" } });
    fireEvent.click(panel.getByRole("radio", { name: /Sail/ }));
    fireEvent.change(panel.getByLabelText("Something to add (optional)"), { target: { value: "Half a thought" } });
    press("Read it", panel);
    const post = await screen.findByRole("dialog", { name: "Three questions" });
    fireEvent.click(within(post).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Three questions" })).toBeNull());
    expect(panel.getByLabelText("Something to add (optional)")).toHaveValue("Half a thought");
    expect(panel.getByRole("radio", { name: /Sail/ })).toBeChecked();
    // A look that was not closed is not there in the next form.
    press("Read it", panel);
    await screen.findByRole("dialog", { name: "Three questions" });
    press("My profile", { getByRole: (role, options) => screen.getByRole(role, { ...options, hidden: true }) } as Pick<typeof screen, "getByRole">);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await start("Write a post about About lamp");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("says what to do when there is nothing to start from", async () => {
    fx.options = { ...offered, sections: [], newer: [], ideas: [] };
    render(<FeedPage />);
    const panel = await start();
    expect(panel.getByText(/^There is nothing to start from\./)).toBeVisible();
    expect(panel.getByRole("link", { name: "Save an idea" })).toHaveAttribute("href", "/ideas");
    // The note in this form stays where it is.
    expect(panel.getByRole("link", { name: "Save an idea" })).toHaveAttribute("target", "_blank");
    expect(panel.getByRole("button", { name: "Write a draft" })).toBeDisabled();
  });

  it("opens the draft, and says so when its day was taken", async () => {
    render(<FeedPage />);
    const panel = await start();
    fireEvent.click(panel.getByRole("radio", { name: /A newer one/ }));
    fx.write.mockResolvedValueOnce({ postId: "one", dated: false });
    fx.detail = { ...missed, status: "draft", need: "date", at: null, text: "The new words.", others: [], archivedAt: null, canArchive: false, seen: "s", firstComment: null, receipt: null, articleUrl: null, canEdit: true, timezone: "UTC" };
    fireEvent.click(panel.getByRole("button", { name: "Write a draft" }));
    expect(await screen.findByText("The draft is written")).toBeVisible();
    expect(screen.getByText(/^It could not get Wednesday, Feb 7 any more\. Read it first\./)).toBeVisible();
    expect(screen.getByText("The new words.")).toBeVisible();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(fx.write.mock.calls[0][0].start).toEqual({ kind: "article", articleId: "newer" });
  });

  it("keeps the 60 days between two posts about an article", async () => {
    const ui = render(<FeedPage />);
    const panel = await start();
    const day = panel.getByLabelText("Day") as HTMLSelectElement;
    const soon = () => [...day.options].filter(({ disabled }) => disabled).length;
    expect(soon()).toBe(0);
    fireEvent.click(panel.getByRole("radio", { name: /Sail/ }));
    fireEvent.change(panel.getByLabelText("Article"), { target: { value: "lamp" } });
    // Its first day that is free, and the first part of this article.
    expect(day).toHaveValue("2035-02-14");
    expect(soon()).toBe(4);
    expect(panel.getByRole("radio", { name: /Keel/ })).toBeChecked();
    // Something else gets a date in another tab.
    const base = withArticles();
    fx.answer = { ...base, articles: [base.articles[0], { ...base.articles[1], days: [], lastAt: now + 86_400_000 }] };
    ui.rerender(<FeedPage />);
    expect(panel.getByText(/less than 60 days from this day/)).toBeVisible();
    expect(panel.getByText(/^Last post planned for Feb 6\. No open day is 60 days away/)).toBeVisible();
    expect(panel.getByRole("button", { name: "Write a draft" })).toBeDisabled();
    fireEvent.change(day, { target: { value: "" } });
    expect(panel.getByRole("button", { name: "Write a draft" })).toBeEnabled();
  });

  describe("for the personal profile", () => {
    const titles = ["Keel", "Sail", "Rope"];
    const marks = (...on: string[]) => titles.map((title) => ({ id: title.toLowerCase(), title: `About the ${title}`, marked: on.includes(title) }));
    const mine = (over: Record<string, unknown> = {}) => ({ ...withArticles(), sendable: false, marks: marks("Keel"), ...over });
    const show = () => render(<FeedPage initialBrandId="personal" />);

    it("lets the owner mark the articles that may be suggested, one after another", async () => {
      fx.answer = mine({ articles: [], writing: [], marks: marks() });
      const ui = show();
      const list = within(screen.getByRole("region", { name: "Articles for your profile" }));
      expect(list.getByText("Mark your strongest articles").closest("details")).toHaveAttribute("open");
      let done!: (value: null) => void;
      fx.choose.mockReturnValueOnce(new Promise((resolve) => { done = resolve; }));
      fireEvent.click(list.getByRole("checkbox", { name: "About the Sail" }));
      expect(fx.choose).toHaveBeenCalledExactlyOnceWith({ brandId: "personal", articleId: "sail", marked: true });
      expect(list.getByRole("checkbox", { name: "About the Sail" })).toBeChecked();
      expect(list.getByRole("checkbox", { name: "About the Keel" })).toBeDisabled();
      fx.answer = mine({ marks: marks("Sail") });
      await act(async () => done(null));
      ui.rerender(<FeedPage initialBrandId="personal" />);
      expect(list.getByText("1 of 3 marked").closest("details")).toHaveAttribute("open");
      fx.choose.mockRejectedValueOnce({ data: { code: "FEED_REFUSED", message: "This article cannot be marked for this account." } });
      fireEvent.click(list.getByRole("checkbox", { name: "About the Rope" }));
      expect(await list.findByRole("alert")).toHaveTextContent("This article cannot be marked for this account.");
      expect(list.getByRole("checkbox", { name: "About the Rope" })).not.toBeChecked();
    });

    it("says what to do when nothing is marked, and shows no list where every article counts", async () => {
      fx.answer = mine({ articles: [], writing: [], marks: marks() });
      const ui = show();
      press("Fill open days");
      expect(within(await screen.findByRole("dialog")).getByText(/Close this and mark the articles you would like to post about/)).toBeVisible();
      ui.unmount();
      // The last one can lose its mark in another tab while its form is open.
      fx.answer = mine();
      const again = show();
      const panel = await start();
      fireEvent.change(panel.getByLabelText("Your side of it (optional)"), { target: { value: "We were cold." } });
      fx.answer = mine({ articles: [], writing: [], marks: marks() });
      again.rerender(<FeedPage initialBrandId="personal" />);
      expect(panel.getByText(/^No article is marked for your profile yet\./)).toBeVisible();
      expect(panel.getByLabelText("Your side of it (optional)")).toHaveValue("We were cold.");
      again.unmount();
      fx.answer = withArticles({ marks: null });
      render(<FeedPage />);
      expect(screen.queryByRole("region", { name: "Articles for your profile" })).toBeNull();
    });

    it("asks for what only the owner knows", async () => {
      fx.answer = mine();
      show();
      const panel = await start();
      expect(panel.getByLabelText("Your side of it (optional)")).toBeVisible();
      expect(panel.getByText(/Only you know that/)).toBeVisible();
      expect(panel.getByText(/^In your own voice,/)).toBeVisible();
      expect(panel.queryByRole("checkbox")).toBeNull();
    });

    it("keeps two weeks to the other account, unless the owner says the posts belong together", async () => {
      const base = mine();
      const [first, second, ...rest] = base.articles[0].days;
      fx.answer = { ...base, articles: [{ ...base.articles[0], days: rest, together: [
        { at: first, posts: [{ id: "p1", at: second }] }, { at: second, posts: [{ id: "p1", at: second }, { id: "p2", at: rest[0] }] },
      ] }], writing: [] };
      show();
      const panel = await start("Write a post about About tide");
      const day = panel.getByLabelText("Day") as HTMLSelectElement;
      expect([...day.options].slice(1, 4).map(({ textContent, disabled }) => [textContent, disabled])).toEqual([
        ["Tuesday, Feb 6 (near a post on the Corvo Labs page)", false], ["Wednesday, Feb 7 (near a post on the Corvo Labs page)", false], ["Thursday, Feb 8", false],
      ]);
      expect(day).toHaveValue("2035-02-08");
      expect(panel.queryByRole("checkbox")).toBeNull();
      fireEvent.change(day, { target: { value: "2035-02-07" } });
      expect(panel.getByText(/^There is a post about this article on the Corvo Labs page less than two weeks from this day\./)).toBeVisible();
      expect(panel.getByRole("button", { name: "Write a draft" })).toBeDisabled();
      // It covers exactly the posts it names, so it is asked again for a day with another one near.
      fireEvent.change(day, { target: { value: "2035-02-06" } });
      fireEvent.click(panel.getByRole("checkbox", { name: /^The two posts belong together ?About this article on the Corvo Labs page: Feb 7\. Posts/ }));
      expect(panel.queryByText(/less than two weeks from this day/)).toBeNull();
      fireEvent.change(day, { target: { value: "2035-02-07" } });
      expect(panel.getByRole("checkbox")).not.toBeChecked();
      expect(panel.getByRole("button", { name: "Write a draft" })).toBeDisabled();
      fireEvent.click(panel.getByRole("checkbox", { name: /^These posts belong together ?About this article on the Corvo Labs page: Feb 7 and Feb 8\./ }));
      expect(panel.queryByText(/less than two weeks from this day/)).toBeNull();
      fx.write.mockRejectedValueOnce(refused("The service is busy."));
      press("Write a draft", panel);
      expect(await panel.findByRole("alert")).toHaveTextContent("The service is busy.");
      expect(fx.write.mock.calls[0][0]).toMatchObject({ brandId: "personal", day: "2035-02-07", goesWith: ["p1", "p2"] });
      // It says nothing about another day.
      fireEvent.change(day, { target: { value: "2035-02-08" } });
      fx.write.mockRejectedValueOnce(refused("The service is busy."));
      press("Write a draft", panel);
      expect(await panel.findByRole("alert")).toHaveTextContent("The service is busy.");
      expect(fx.write.mock.calls[1][0]).not.toHaveProperty("goesWith");
    });

    it("offers an article whose only days are near a post on the other account, or further away than the page shows", async () => {
      const base = mine();
      const { days } = base.articles[0];
      fx.answer = { ...base, writing: [{ ...base.writing[0], candidateId: "lamp", at: days.at(-1)! }],
        articles: [{ ...base.articles[0], days: [], together: days.map((at) => ({ at, posts: [{ id: "p1", at }] })) }, { ...base.articles[1], days: days.slice(-1) }] };
      const ui = show();
      const list = () => within(screen.getByRole("region", { name: "Articles to promote" })).getAllByRole("listitem").map(({ textContent }) => textContent);
      expect(list()).toEqual(["About tideNo known post yet. The days it can still get are near a post on the Corvo Labs pageWrite a post", "About lampLast known post Dec 10Write a post"]);
      // Once the page shows that day, the article is offered there.
      press("Show more weeks");
      ui.rerender(<FeedPage initialBrandId="personal" />);
      expect(list()).toHaveLength(1);
      expect((await start("Write a post about About tide")).getByLabelText("Day")).toHaveValue("");
    });

    it("finds that answer again in an order that failed", async () => {
      const base = mine();
      const [first, ...rest] = base.articles[0].days;
      fx.answer = { ...base, articles: [{ ...base.articles[0], days: rest, together: [{ at: first, posts: [{ id: "p1", at: first }] }] }] };
      fx.orders = [{ args: { brandId: "personal", articleId: "tide", start: { kind: "section", key: "1:Keel" }, note: "", day: "2035-02-06", goesWith: ["p1"], timezone: "UTC", requestId: "r" }, title: "About tide", state: "failed", problem: "It did not work." }];
      show();
      press("Open it again");
      const panel = within(await screen.findByRole("dialog"));
      expect(panel.getByRole("checkbox")).toBeChecked();
      expect(panel.getByRole("button", { name: "Write a draft" })).toBeEnabled();
    });

    it("does not take an order to another account when its own is gone", async () => {
      fx.brands = [{ brandId: "corvo" }];
      fx.answer = withArticles({ marks: null });
      fx.orders = [{ args: { brandId: "personal", articleId: "tide", start: { kind: "section", key: "1:Keel" }, note: "Only for me.", timezone: "UTC", requestId: "r" }, title: "About tide", state: "failed", problem: "It did not work." }];
      render(<FeedPage />);
      expect(screen.getByText(/with your note “Only for me\.”/)).toBeVisible();
      expect(screen.queryByRole("button", { name: "Open it again" })).toBeNull();
    });

    it("reminds the owner of the preview card, only when there is a link to paste", async () => {
      const row = { ...missed, status: "not-confirmed", need: "send", at: Date.parse("2035-02-06T09:00:00Z") };
      const weeks = feedWeeks({ cadence, now, weeks: 3, items: [{ id: "one", at: row.at, state: "needs-you" }] });
      fx.answer = mine({ weeks, items: [row], articles: [], writing: [] });
      fx.detail = detail({ ...row, text: "I kept a log.\n\nhttps://example.com/log" });
      const ui = show();
      press(/Three questions/);
      const panel = within(await screen.findByRole("dialog"));
      expect(panel.getByRole("button", { name: "Copy the text" })).toBeVisible();
      expect(panel.getByText(/LinkedIn adds a preview card for the link\. Remove the card/)).toBeVisible();
      // What was typed by hand needs no check, and an older server does not say who wrote it.
      expect(panel.queryByText("Before you post this")).toBeNull();
      fx.detail = detail({ ...row, text: "I leveraged a log.", written: true });
      ui.rerender(<FeedPage initialBrandId="personal" />);
      expect(panel.queryByText(/preview card/)).toBeNull();
      expect(panel.getByText("Before you post this")).toBeVisible();
      expect(panel.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual([
        "Check that everything it says about you really happened.", "It still says “leveraged”, which you never use.", "It has 4 words. You want 120 to 200.",
      ]);
    });
  });

  const choices = (panel: ReturnType<typeof within>) => panel.getAllByRole("radio").map((radio) => radio.closest("label")!.textContent);

  it("lists the articles that need it most first, and plans around what is already meant for a day", async () => {
    const base = withArticles();
    const [first, second, third] = base.articles[0].days;
    fx.answer = { ...base, writing: [], articles: [
      article("waits", { waiting: 2, days: [first] }), article("recent", { days: [second, third], lastAt: now - 90 * 86_400_000 }),
      article("old", { days: [first], lastAt: now - 200 * 86_400_000 }), article("fresh", { days: [first] }), article("later", { days: [first], lastAt: now - 70 * 86_400_000 }), article("rests", { lastAt: now - 1 }),
    ], items: [missed], candidates: [{ id: "one", kind: "missed", articleIds: [], approved: true, at: missed.at, hold: null }], suggestions: [{ candidateId: "one", at: second, reason: { code: "missed", at: missed.at } }] };
    render(<FeedPage />);
    expect(within(screen.getByRole("region", { name: "Articles to promote" })).getAllByText(/^About/).map((title) => title.textContent)).toEqual(["About fresh", "About old", "About recent"]);
    fireEvent.click(screen.getByRole("button", { name: "Show all 4" }));
    const panel = await start("Write a post about About recent");
    const select = panel.getByLabelText("Article") as HTMLSelectElement;
    expect([...select.options].map((option) => option.textContent)).toEqual(["About fresh (no known post yet)", "About old (last known post Jul 20)",
      "About recent (last known post Nov 7)", "About later (last known post Nov 27)", "About rests (last known post Feb 5)", "About waits (2 posts waiting)"]);
    expect(select).toHaveValue("recent");
    // The missed post is meant for the day before it.
    expect(panel.getByLabelText("Day")).toHaveValue("2035-02-08");
  });

  it("offers another post about the article of one that is out, on the day meant for it", async () => {
    fx.answer = { ...withArticles(), items: [{ ...missed, status: "live", need: null, article: { id: "tide", title: "About tide", live: true } }] };
    fx.detail = detail({ status: "not-confirmed", need: "send", article: { id: "tide", title: "About tide", live: true } });
    const ui = render(<FeedPage />);
    fireEvent.click(within(screen.getByRole("region", { name: "Already out" })).getByRole("button"));
    await screen.findByRole("dialog");
    expect(screen.queryByRole("button", { name: "Write another post about it" })).toBeNull();
    fx.detail = detail({ status: "live", need: null, article: { id: "tide", title: "About tide", live: true } });
    ui.rerender(<FeedPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Write another post about it" }));
    const panel = within(await screen.findByRole("dialog", { name: "Write a post about an article" }));
    expect(panel.getByLabelText("Article")).toHaveValue("tide");
    expect(panel.getByLabelText("Day")).toHaveValue("2035-02-07");
  });

  it("keeps the form through a failed read, but never uses a choice that is gone", async () => {
    const ui = render(<FeedPage />);
    expect(screen.queryByRole("button", { name: "Fill Wednesday, Feb 7" })).toBeNull();
    const panel = await start();
    const go = panel.getByRole("button", { name: "Write a draft" });
    expect(choices(panel)).toEqual(["KeelThe keel.", "SailThe sail.Another post already tells this", "A newer one", "One of your ideas"]);
    fireEvent.click(panel.getByRole("radio", { name: "One of your ideas" }));
    expect(go).toBeDisabled();
    fireEvent.change(panel.getByLabelText("Idea"), { target: { value: "idea" } });
    expect(go).toBeEnabled();
    fireEvent.click(panel.getByRole("radio", { name: /Sail/ }));
    fx.options = new Error("secret");
    ui.rerender(<FeedPage />);
    expect(choices(panel)).toHaveLength(4);
    // The article was changed meanwhile. What was picked stays in sight, or stops the button when it is gone.
    const more = ["A", "B", "C"].map((heading) => ({ key: `9:${heading}`, heading, excerpt: heading, told: false }));
    fx.options = { ...offered, sections: [...more, offered.sections[1]] };
    ui.rerender(<FeedPage />);
    expect(panel.getByRole("radio", { name: /Sail/ })).toBeChecked();
    expect(go).toBeEnabled();
    fx.options = { ...offered, sections: more };
    ui.rerender(<FeedPage />);
    expect(go).toBeDisabled();
    // Another article never shows the parts of the last one.
    fx.options = ({ articleId }: { articleId: string }) => (articleId === "tide" ? offered : undefined);
    ui.rerender(<FeedPage />);
    fireEvent.change(panel.getByLabelText("Article"), { target: { value: "lamp" } });
    expect(panel.getByText("Reading the article…")).toBeVisible();
    expect(panel.queryByRole("radio")).toBeNull();
    // Its day was taken in another tab.
    fx.options = offered;
    const base = withArticles();
    fx.answer = { ...base, weeks: base.weeks.map((week) => ({ ...week, days: week.days.map((day) => (day.day === "2035-02-14" ? { ...day, at: null, state: "taken" } : day)) })) };
    ui.rerender(<FeedPage />);
    expect(panel.getByText("This day is not open any more. Choose another one.")).toBeVisible();
    expect(go).toBeDisabled();
  });

  it("fits new posts around the plan", async () => {
    const base = withArticles();
    fx.answer = { ...base, items: [missed], candidates: [{ id: "one", kind: "missed", articleIds: [], approved: true, at: missed.at, hold: null }],
      suggestions: [{ candidateId: "one", at: base.articles[0].days[0], reason: { code: "missed", at: missed.at } }] };
    const ui = render(<FeedPage />);
    fireEvent.click(screen.getByRole("button", { name: "Plan new dates" }));
    const panel = within(await screen.findByRole("dialog"));
    const offers = () => panel.queryAllByRole("button", { name: /^Write a post for/ }).length;
    expect(offers()).toBe(1);
    // The owner puts the waiting post on that day.
    fireEvent.click(panel.getByRole("button", { name: "Change Tuesday, Feb 6" }));
    fireEvent.change(panel.getByLabelText("Post for Tuesday, Feb 6"), { target: { value: "" } });
    fireEvent.click(panel.getByRole("button", { name: "Choose posts for them" }));
    fireEvent.click(panel.getByRole("button", { name: "Change Wednesday, Feb 7" }));
    fireEvent.change(panel.getByLabelText("Post for Wednesday, Feb 7"), { target: { value: "one" } });
    expect(offers()).toBe(0);
    // A draft that was written meanwhile took the day that was left open.
    const answer = fx.answer as typeof base;
    fx.answer = { ...answer, weeks: answer.weeks.map((week) => ({ ...week, days: week.days.map((day) => (day.day === "2035-02-06" ? { ...day, at: null, state: "taken" } : day)) })) };
    ui.rerender(<FeedPage />);
    expect(panel.getByText("This day is not open any more.")).toBeVisible();
  });

  it("counts and offers only what is still true after a draft was written from the plan", async () => {
    const base = withArticles();
    const days = base.articles[0].days;
    const taken = (day: string) => base.weeks.map((week) => ({ ...week, days: week.days.map((d) => (d.day === day ? { ...d, at: null, state: "taken" } : d)) }));
    const draft = { ...missed, id: "new", title: "The new draft", status: "draft", need: "date", at: null, approved: false, version: "n1" };
    const waits = { id: "new", kind: "undated", articleIds: ["tide"], approved: false, at: now, hold: null };
    const ui = render(<FeedPage />);
    // Without any post: the draft takes a day.
    press("Fill open days");
    const panel = within(await screen.findByRole("dialog"));
    const open = days.length;
    expect(panel.getByText(new RegExp(`^${open} days are open, but every post`))).toBeVisible();
    fx.answer = { ...base, weeks: taken("2035-02-07"), writing: [] };
    ui.rerender(<FeedPage />);
    expect(panel.getByText(new RegExp(`^${open - 1} days are open, but every post`))).toBeVisible();
    // Another one has no date. That is a post for the plan.
    fx.answer = { ...base, items: [draft], candidates: [waits], writing: [], suggestions: [{ candidateId: "new", at: days[0], reason: { code: "missed", at: now } }] };
    ui.rerender(<FeedPage />);
    expect(panel.queryByText(/every post you have is dated/)).toBeNull();
    expect(panel.getByRole("button", { name: "The new draft" })).toBeVisible();
    expect(panel.getByRole("button", { name: "Set 1 date" })).toBeEnabled();
    ui.unmount();

    // With a plan: its choices stay. The draft can be chosen, and a day that is gone is not counted.
    const first = { items: [missed], candidates: [{ id: "one", kind: "missed", articleIds: [], approved: true, at: missed.at, hold: null }], suggestions: [{ candidateId: "one", at: days[0], reason: { code: "missed", at: missed.at } }] };
    fx.answer = { ...base, ...first };
    const again = render(<FeedPage />);
    press("Plan new dates");
    const plan = within(await screen.findByRole("dialog"));
    expect(plan.getByText(`${open - 1} open days have no post that fits yet.`)).toBeVisible();
    fx.answer = { ...base, ...first, weeks: taken("2035-02-07"), items: [missed, draft], candidates: [...first.candidates, waits], writing: [] };
    again.rerender(<FeedPage />);
    expect(plan.getByText(`${open - 2} open days have no post that fits yet.`)).toBeVisible();
    expect(plan.getByText("1 post still waits for a day")).toBeVisible();
    press("Choose posts for them", plan);
    expect(plan.getByText("This day is not open any more.")).toBeVisible();
    expect(plan.queryByRole("button", { name: "Change Wednesday, Feb 7" })).toBeNull();
    press("Change Thursday, Feb 8", plan);
    fireEvent.change(plan.getByLabelText("Post for Thursday, Feb 8"), { target: { value: "new" } });
    // A day that is taken while its post is being chosen.
    press("Change Tuesday, Feb 13", plan);
    expect(plan.getByLabelText("Post for Tuesday, Feb 13")).toBeEnabled();
    fx.accept.mockResolvedValueOnce({ moved: 2 });
    fx.orders = [order({ state: "written", postId: "new", dated: false })];
    // It is in the plan as it was chosen. A later change has to be read first.
    fx.answer = { ...(fx.answer as typeof base), items: [missed, { ...draft, version: "n2" }], weeks: taken("2035-02-13") };
    again.rerender(<FeedPage />);
    expect(plan.queryByLabelText("Post for Tuesday, Feb 13")).toBeNull();
    expect(plan.getByText("This post changed after the plan was made.")).toBeVisible();
    expect(plan.getByRole("button", { name: "Set 2 dates" })).toBeDisabled();
    fx.answer = { ...(fx.answer as typeof base), items: [missed, draft] };
    again.rerender(<FeedPage />);
    press("Set 2 dates", plan);
    expect(await screen.findByText(/^2 posts now have a new date/)).toBeVisible();
    expect(screen.queryByText(/^The draft about/)).toBeNull();
    expect(fx.accept.mock.calls[0][0].moves).toEqual([expect.objectContaining({ postId: "one", expectedVersion: "v1" }), expect.objectContaining({ postId: "new", expectedVersion: "n1", scheduledDate: "2035-02-08" })]);
  });

  it("says why nothing can be written, before anything is typed for nothing", async () => {
    fx.options = { ...offered, refusal: "This account has no voice yet." };
    render(<FeedPage />);
    const panel = await start();
    expect(panel.getByText("This account has no voice yet.")).toBeVisible();
    expect(panel.getByRole("button", { name: "Write a draft" })).toBeDisabled();
    expect(panel.queryByText(/Costs up to/)).toBeNull();
  });

  it("points to a post that already waits, and to nothing that is offered twice", async () => {
    const base = withArticles();
    fx.answer = { ...base, writing: [], items: [missed], candidates: [{ id: "one", kind: "missed", articleIds: ["tide"], approved: true, at: missed.at, hold: null }],
      articles: [{ ...base.articles[0], waiting: 1 }, base.articles[1]] };
    const ui = render(<FeedPage />);
    const list = screen.getByRole("region", { name: "Articles to promote" });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["About lampLast known post Dec 10Write a post"]);
    const panel = await start("Write a post about About lamp");
    expect(panel.getByLabelText("Day")).toHaveValue("2035-02-14");
    fireEvent.change(panel.getByLabelText("Article"), { target: { value: "tide" } });
    expect(panel.getByText(/1 post about this article is already waiting for a day/)).toBeVisible();
    fx.detail = null;
    fireEvent.click(panel.getByRole("button", { name: "Read it" }));
    expect(await screen.findByText("This post is not there any more.")).toBeVisible();
    ui.unmount();
    fx.answer = { ...base, writing: base.weeks.flatMap((week) => week.days.flatMap(({ at }) => (at === null ? [] : [at]))).slice(0, 2).map((at, index) => ({ candidateId: ["tide", "lamp"][index], kind: "promote", at, reason: { code: "no-known-post" } })) };
    render(<FeedPage />);
    expect(screen.getAllByRole("button", { name: /^Write a post for/ })).toHaveLength(2);
    expect(screen.queryByRole("region", { name: "Articles to promote" })).toBeNull();
  });
});
