import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ScheduleStep } from "../ScheduleStep";
import type { SetupStepProps } from "../types";
import { barredPublishingCopy } from "../../../../e2e/test-support/publishingWords";

const state = vi.hoisted(() => ({ preview: undefined as unknown, place: vi.fn(), queries: vi.fn() }));
vi.mock("convex/react", () => ({
  useMutation: () => state.place,
  useQueries: (queries: unknown) => { state.queries(queries); return { preview: state.preview }; },
}));
const parts = Array.from({ length: 5 }, (_, i) => ({ postId: `post-${i + 1}`, partId: `part-${i + 1}`, seq: i + 1,
  scheduledDate: `2031-02-${String(5 + i * 3).padStart(2, "0")}`, scheduledTime: "17:43", timezone: "America/Los_Angeles", status: "proposed" as const }));
const preview = (patch = {}) => ({ canPlace: true, outOfOrder: false, parts, ...patch });
const props = (cadence?: unknown) => ({ setup: { campaignId: "campaign-one", series: { _id: "series-one", cadence },
  basics: { title: "Harbor notes", brandId: "corvo", partCount: 5 }, step: "schedule",
  account: { name: "Corvo Labs", channelId: "linkedin" }, voice: { state: "chosen", name: "Clear notes", version: 1 } },
  onNext: vi.fn().mockResolvedValue(undefined), onBack: vi.fn().mockResolvedValue(undefined), modelActionsDisabled: false,
}) as unknown as SetupStepProps;
const add = () => screen.getByRole("button", { name: /Add .*drafts to the calendar/ });
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
beforeEach(() => { state.preview = preview(); state.place.mockReset().mockResolvedValue({ placed: 5, alreadyPlaced: 0 }); state.queries.mockClear(); });

describe("Schedule setup", () => {
  it("opens on next Tuesday, one week at nine, and restates two days and every two weeks", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-17T12:00:00"));
    render(<ScheduleStep {...props()} />);
    expect(screen.getByLabelText("Every")).toHaveValue("1"); expect(screen.getByLabelText("Starting")).toHaveValue("2026-12-22");
    expect(screen.getByLabelText("At")).toHaveValue("09:00"); expect(screen.getByRole("button", { name: "Tuesday", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("One part every week on Tuesday at 9:00 AM starting Dec 22")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Thursday", exact: true }));
    expect(screen.getByText("Two parts every week, on Tuesday and Thursday, at 9:00 AM starting Dec 22")).toBeInTheDocument();
    change("Every", "2"); expect(screen.getByText("Two parts every 2 weeks, on Tuesday and Thursday, at 9:00 AM starting Dec 22")).toBeInTheDocument();
    vi.useRealTimers();
  });
  it("restores a stored rhythm and its timezone", () => {
    const cadence = { everyWeeks: 3, weekdays: [1, 5], time: "16:15", startDate: "2031-02-04", timezone: "America/New_York" };
    render(<ScheduleStep {...props(cadence)} />);
    expect(screen.getByLabelText("Every")).toHaveValue("3"); expect(screen.getByLabelText("At")).toHaveValue("16:15");
    expect(screen.getByRole("button", { name: "Monday", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Eastern Time")).toBeInTheDocument(); expect(state.queries).toHaveBeenLastCalledWith(expect.objectContaining({ preview: expect.objectContaining({ args: { campaignId: "campaign-one", cadence } }) }));
  });
  it("renders unusual server dates and times without deriving the dates from the rhythm", () => {
    render(<ScheduleStep {...props()} />);
    expect(screen.getByRole("list", { name: "Dates for each part" })).toHaveTextContent("Part 1 · Wed, Feb 5 · 5:43 PM");
    expect(screen.getByRole("list", { name: "Dates for each part" })).toHaveTextContent("Part 5 · Mon, Feb 17 · 5:43 PM");
    expect(screen.getByText("Publishing from Corvo Labs")).toBeInTheDocument();
    expect(screen.getByText("This saves draft dates in Resonate. Nothing will be published automatically.")).toBeVisible();
  });
  it("blocks on loading and stale previews until the edited rhythm has been checked", async () => {
    vi.useFakeTimers(); const p = props(); const view = render(<ScheduleStep {...p} />);
    change("At", "10:15"); expect(add()).toBeDisabled(); expect(screen.queryByRole("list", { name: "Dates for each part" })).not.toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(250); });
    expect(state.queries).toHaveBeenLastCalledWith(expect.objectContaining({ preview: expect.objectContaining({ args: expect.objectContaining({ cadence: expect.objectContaining({ time: "10:15" }) }) }) }));
    state.preview = undefined; view.rerender(<ScheduleStep {...p} />); expect(add()).toBeDisabled(); expect(screen.getByText("Checking dates…")).toBeInTheDocument();
    vi.useRealTimers();
  });
  it("keeps a weekday selected and shows the server's field error with no dates", () => {
    state.preview = new ConvexError({ code: "invalid-cadence", field: "startDate", message: "Choose a starting date today or later." });
    render(<ScheduleStep {...props()} />);
    expect(screen.getByLabelText("Starting")).toHaveAccessibleDescription("Choose a starting date today or later.");
    expect(screen.queryByRole("list", { name: "Dates for each part" })).not.toBeInTheDocument(); expect(add()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Tuesday", exact: true }));
    expect(screen.getByRole("button", { name: "Tuesday", exact: true })).toHaveAttribute("aria-pressed", "true");
  });
  it("clears dated rows when placement newly refuses an invalid starting field", async () => {
    state.place.mockRejectedValue(new ConvexError({ code: "invalid-cadence", field: "startDate", message: "Choose a start date of today or later." }));
    render(<ScheduleStep {...props()} />); fireEvent.click(add());
    await waitFor(() => expect(screen.getByLabelText("Starting")).toHaveAccessibleDescription("Choose a start date of today or later."));
    expect(screen.queryByRole("list", { name: "Dates for each part" })).not.toBeInTheDocument(); expect(add()).toBeDisabled();
  });
  it("puts the clash on its row and shows out-of-order notes above the list", () => {
    const message = 'Part 3 would land on Feb 11, when "Other harbor notes" already has a part going to the same account. Choose another day or start date.';
    state.preview = preview({ canPlace: false, outOfOrder: true, note: "Part 2 is dated after part 3.", reason: message,
      parts: parts.map(p => p.seq === 3 ? { ...p, status: "clash", clash: { code: "cadence-clash", message } } : p) });
    render(<ScheduleStep {...props()} />); expect(add()).toBeDisabled();
    const row = screen.getByText(/Part 3 ·/).closest("li")!;
    expect(within(row).getByText(message)).toBeInTheDocument(); expect(within(row).getByText("Choose another date")).toBeInTheDocument();
    expect(screen.getByText("Part 2 is dated after part 3.")).toBeVisible();
  });
  it("places exactly once using the displayed rhythm, saves done, focuses heading and links part one", async () => {
    const cadence = { everyWeeks: 2, weekdays: [2, 4], time: "11:20", startDate: "2031-02-04", timezone: "America/Los_Angeles" };
    let finish!: (value: { placed: number; alreadyPlaced: number }) => void;
    state.place.mockImplementation(() => new Promise(resolve => { finish = resolve; })); const p = props(cadence);
    render(<ScheduleStep {...p} />); fireEvent.click(add()); fireEvent.click(add());
    expect(state.place).toHaveBeenCalledTimes(1); expect(state.place).toHaveBeenCalledWith({ campaignId: "campaign-one", cadence,
      expectedDates: parts.map(({ partId, scheduledDate, scheduledTime, timezone }) => ({ partId, scheduledDate, scheduledTime, timezone })) }); expect(add()).toBeDisabled();
    await act(async () => { finish({ placed: 5, alreadyPlaced: 0 }); });
    expect(p.onNext).toHaveBeenCalledTimes(1); expect(screen.getByRole("heading", { name: "5 drafts are on the calendar" })).toHaveFocus();
    expect(screen.getByRole("link", { name: "Open part 1" })).toHaveAttribute("href", "/series/review?seriesId=series-one&postId=post-1");
    expect(screen.getByRole("link", { name: "View series" })).toHaveAttribute("href", "/series?seriesId=series-one");
    expect(screen.queryByRole("button", { name: "Back", exact: true })).not.toBeInTheDocument();
  });
  it.each([
    ["cadence-clash", 'Part 1 conflicts with "Other harbor notes". Choose another day.'],
    ["cadence-blocked", "Part 4 has no text yet."],
    ["cadence-blocked", "Part 2 has conflicting schedule records. Check the part before adding the series."],
    ["cadence-blocked", "You no longer have access to this series."],
  ])("contains a %s refusal, preserves unplaced rows, and never claims success", async (code, message) => {
    state.place.mockRejectedValue(new ConvexError({ code, message })); const p = props(); render(<ScheduleStep {...p} />);
    fireEvent.click(add()); expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("heading", { name: "5 drafts are on the calendar" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Not on the calendar")).toHaveLength(5); expect(p.onNext).not.toHaveBeenCalled();
    if (code === "cadence-blocked") { fireEvent.click(screen.getByRole("button", { name: "Back to Drafts" })); await waitFor(() => expect(p.onBack).toHaveBeenCalledTimes(1)); }
  });
  it("leaves two existing dates alone and only adds the remaining three", async () => {
    state.preview = preview({ parts: parts.map(p => ({ ...p, status: p.seq < 3 ? "already-placed" : "proposed" })) });
    state.place.mockResolvedValue({ placed: 3, alreadyPlaced: 2 }); render(<ScheduleStep {...props()} />);
    expect(add()).toHaveTextContent("Add the remaining 3 drafts to the calendar"); expect(screen.getByText(/Part 2 · already on the calendar · Sat, Feb 8 · 5:43 PM/)).toBeInTheDocument();
    fireEvent.click(add()); expect(await screen.findByRole("heading", { name: "5 drafts are on the calendar" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Dates for each part" })).toHaveTextContent("Part 2 · Sat, Feb 8 · 5:43 PM"); expect(state.place).toHaveBeenCalledTimes(1);
  });
  it("can finish an already placed series without calling placement again", async () => {
    state.preview = preview({ parts: parts.map(p => ({ ...p, status: "already-placed" })) }); const p = props(); render(<ScheduleStep {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue" })); expect(await screen.findByRole("link", { name: "Open part 1" })).toBeVisible(); expect(state.place).not.toHaveBeenCalled(); expect(p.onNext).toHaveBeenCalledTimes(1);
  });
  it("allows placement without an account and offers Connections without account or approval controls", () => {
    const p = props(); p.setup.account = null; render(<ScheduleStep {...p} />);
    expect(screen.getByRole("link", { name: "Connections" })).toHaveAttribute("href", "/#connections"); expect(add()).toBeEnabled();
    expect(screen.getAllByRole("combobox")).toHaveLength(1); expect(screen.queryByRole("button", { name: /approve|boost|schedule selected/i })).not.toBeInTheDocument();
  });
  it("keeps placed dates and next links if saving progress fails, and retries only progress", async () => {
    const p = props(); p.onNext = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    render(<ScheduleStep {...p} />); fireEvent.click(add()); expect(await screen.findByRole("heading", { name: "5 drafts are on the calendar" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save progress again" })); await waitFor(() => expect(p.onNext).toHaveBeenCalledTimes(2)); expect(state.place).toHaveBeenCalledTimes(1);
  });
  it("sets a weekday by keyboard, waits for the preview and reaches the next link without a pointer", async () => {
    render(<ScheduleStep {...props()} />);
    screen.getByRole("button", { name: "Thursday", exact: true }).focus(); await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Thursday", exact: true })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(add()).toBeEnabled());
    expect(barredPublishingCopy([document.body.textContent ?? ""])).toEqual([]);
    add().focus(); await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "5 drafts are on the calendar" })).toHaveFocus();
    expect(state.place).toHaveBeenCalledWith(expect.objectContaining({ cadence: expect.objectContaining({ weekdays: [2, 4] }) }));
    await userEvent.tab(); expect(screen.getByRole("link", { name: "Open part 1" })).toHaveFocus();
    expect(barredPublishingCopy([document.body.textContent ?? ""])).toEqual([]);
  });
  it("contains unexpected diagnostic errors and supports keyboard placement and done focus", async () => {
    state.place.mockRejectedValueOnce(new Error("Convex private payload")); render(<ScheduleStep {...props()} />); const user = userEvent;
    add().focus(); await user.keyboard("{Enter}"); expect(await screen.findByRole("alert")).toHaveTextContent("The drafts could not be added. Try again.");
    expect(document.body.textContent).not.toMatch(/private payload/); add().focus(); await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "5 drafts are on the calendar" })).toHaveFocus(); await user.tab(); expect(screen.getByRole("link", { name: "Open part 1" })).toHaveFocus();
  });
});

it("requires an explicit fresh preview after dates expire and never retries placement automatically", async () => {
  state.place.mockRejectedValueOnce(new ConvexError({ code: "cadence-blocked", field: "preview",
    message: "The preview dates have changed. Refresh dates and check them before adding the drafts." }));
  const p = props(); const view = render(<ScheduleStep {...p} />);
  fireEvent.click(add());
  expect(await screen.findByRole("alert")).toHaveTextContent("Refresh dates");
  expect(add()).toBeDisabled();
  expect(screen.queryByRole("list", { name: "Dates for each part" })).not.toBeInTheDocument();
  expect(p.onNext).not.toHaveBeenCalled(); expect(state.place).toHaveBeenCalledTimes(1);
  const initialQuery = state.queries.mock.calls.at(-1)![0];
  state.preview = undefined;
  fireEvent.click(screen.getByRole("button", { name: "Refresh dates" }));
  const refreshedQuery = state.queries.mock.calls.at(-1)![0];
  expect(refreshedQuery.preview.args).toMatchObject({ cadence: initialQuery.preview.args.cadence, refreshKey: expect.any(String) });
  expect(refreshedQuery.preview.args.refreshKey).not.toBe(initialQuery.preview.args.refreshKey);
  expect(add()).toBeDisabled(); expect(state.place).toHaveBeenCalledTimes(1);
  state.preview = preview({ parts: parts.map(part => ({ ...part, scheduledDate: "2031-03-01" })) });
  view.rerender(<ScheduleStep {...p} />);
  expect(add()).toBeEnabled(); expect(state.place).toHaveBeenCalledTimes(1);
  fireEvent.click(add());
  expect(await screen.findByRole("heading", { name: "5 drafts are on the calendar" })).toBeInTheDocument();
  expect(state.place).toHaveBeenCalledTimes(2);
  expect(state.place.mock.calls[1][0].expectedDates).toEqual(parts.map(({ partId, scheduledTime, timezone }) =>
    ({ partId, scheduledDate: "2031-03-01", scheduledTime, timezone })));
});

it("offers a full workweek over New Year and an every-day option", async () => {
  vi.useFakeTimers();
  const cadence = { everyWeeks: 2, weekdays: [2], time: "09:00", startDate: "2026-12-22", timezone: "America/Los_Angeles" };
  render(<ScheduleStep {...props(cadence)} />);
  fireEvent.click(screen.getByRole("button", { name: "Monday–Friday" }));
  expect(screen.getByLabelText("Starting")).toHaveValue("2026-12-28");
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(state.queries.mock.lastCall?.[0].preview.args.cadence).toEqual({ ...cadence, everyWeeks: 1, weekdays: [1,2,3,4,5], startDate: "2026-12-28" });
  fireEvent.click(screen.getByRole("button", { name: "Every day" }));
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(state.queries.mock.lastCall?.[0].preview.args.cadence.weekdays).toEqual([1,2,3,4,5,6,7]);
  expect(state.place).not.toHaveBeenCalled();
  vi.useRealTimers();
});
