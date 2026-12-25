import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConvexError } from "convex/values";
import { getFunctionName } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { VoiceComparison } from "../VoiceComparison";

const fx = vi.hoisted(() => ({ state: undefined as unknown, asked: [] as unknown[], call: vi.fn() }));
type Ref = Parameters<typeof getFunctionName>[0];
vi.mock("convex/react", () => {
  const call = (ref: Ref) => (args: unknown) => fx.call(getFunctionName(ref), args);
  return { useMutation: call, useAction: call, useQueries: (queries: { state: { args: unknown } }) => { fx.asked.push(queries.state.args); return { state: fx.state }; } };
});

const at = (month: number, day: number) => Date.UTC(2026, month - 1, day, 18);
const idle = { refusal: null, posts: 11, since: at(2, 8), cost: { estimate: 8, used: 4, limit: 100 }, latest: null, result: null };
const quotes = [{ text: "I stood on the tide pier.", sentAt: at(3, 2), url: "https://example.com/1" }, { text: "I stood on the gull pier.", sentAt: at(4, 1), url: null }];
const add = { id: "1", find: "", text: "Open with where you stood.", why: "Posts begin at a place.", quotes };
const change = { ...add, id: "2", find: "Never ask a question at the end.", text: "End with one question.", why: "Most end with one." };
const result = { runId: "run", version: 3, comparedAt: at(5, 1), posts: 11, from: at(2, 8), to: at(4, 1), outdated: 0, suggestions: [add, change] };
const saved = vi.fn(), busy = vi.fn();
const ui = () => <VoiceComparison profileId={"voice" as Id<"voiceProfiles">} version={3} onSaved={saved} onBusy={busy} />;
function show(state: unknown = idle) {
  fx.state = state;
  const view = render(ui());
  return (next: unknown) => { fx.state = next; view.rerender(ui()); };
}
const refused = (message: string) => new ConvexError({ code: "FEED_REFUSED", message });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const start = () => fireEvent.click(button("Compare with my posts"));

beforeEach(() => { fx.asked = []; fx.call.mockReset().mockResolvedValue(null); saved.mockReset(); busy.mockReset(); });
afterEach(() => vi.useRealTimers());

describe("before comparing", () => {
  it("says what it looks at, what it costs, and that nothing changes", async () => {
    show();
    expect(screen.getByText(/^Looks at how 11 posts of yours on LinkedIn are written, the oldest from Feb 8, 2026,.*Nothing changes until you save\.$/)).toBeVisible();
    expect(screen.getByText("Costs up to $0.08. $0.04 of $1.00 was used in the last 24 hours.")).toBeVisible();
    expect(fx.call).not.toHaveBeenCalled();
    start();
    expect(button("Compare with my posts")).toBeDisabled();
    await waitFor(() => expect(button("Compare with my posts")).toBeEnabled());
    expect(fx.call).toHaveBeenCalledExactlyOnceWith("voiceComparison:compare", { profileId: "voice", version: 3, requestId: expect.any(String) });
  });
  it("offers nothing that would be refused, and says why", () => {
    show({ ...idle, posts: 2, refusal: "There are too few posts to compare with: 2 of at least 5." });
    expect(screen.getByText(/^There are too few posts/)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/Costs up to/)).toBeNull();
  });
  it("leaves the voice alone when it cannot be read", () => {
    const next = show(new Error("private"));
    expect(screen.getByText(/cannot be read at the moment/)).toBeVisible();
    next(undefined);
    expect(screen.getByRole("status")).toHaveTextContent("Reading…");
    next(idle); next(new Error("private")); next(undefined);
    expect(button("Compare with my posts")).toBeVisible();
  });
});

describe("while and after comparing", () => {
  it("goes on after a reload, and looks again for one that broke off", () => {
    vi.useFakeTimers();
    const next = show({ ...idle, latest: { state: "comparing" } });
    expect(screen.getByRole("status")).toHaveTextContent("Comparing. This can take a minute, and the answer stays here if you leave.");
    expect(button("Compare with my posts")).toBeDisabled();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(fx.asked.at(-1)).toEqual({ profileId: "voice", refreshKey: 2 });
    next({ ...idle, latest: { state: "failed", runId: "run", problem: "The comparison was interrupted. Nothing was changed. Try again." } });
    expect(screen.getByText(/was interrupted/)).toBeVisible();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(fx.asked.at(-1)).toEqual({ profileId: "voice", refreshKey: 2 });
  });
  it("tells a problem once, and puts it away with the next try", async () => {
    const problem = "The writing service is busy. Nothing was saved. Try again in a minute.";
    const next = show();
    fx.call.mockRejectedValueOnce(refused(problem));
    start();
    expect(await screen.findByText(problem)).toBeVisible();
    next({ ...idle, latest: { state: "failed", runId: "old", problem } });
    expect(screen.getAllByText(problem)).toHaveLength(1);
    start();
    expect(screen.queryByText(problem)).toBeNull();
    await waitFor(() => expect(fx.call).toHaveBeenCalledWith("voiceComparison:close", { runId: "old" }));
    next(idle);
    await waitFor(() => expect(screen.queryByText(problem)).toBeNull());
  });
  it("does not call it failed when only its answer got lost", async () => {
    const next = show();
    fx.call.mockRejectedValueOnce(new Error("Connection lost while action was in flight"));
    start();
    expect(await screen.findByText(/did not work/)).toBeVisible();
    next({ ...idle, result });
    expect(screen.queryByText(/did not work/)).toBeNull();
    next(idle);
    expect(screen.queryByText(/did not work/)).toBeNull();
  });
  it("says that nothing stood out, and lets that go", async () => {
    show({ ...idle, result: { ...result, suggestions: [] } });
    expect(screen.getByText("No changes stood out in 11 posts from Feb 8, 2026 to Apr 1, 2026.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Compare with my posts" })).toBeNull();
    fireEvent.click(button("OK"));
    await waitFor(() => expect(fx.call).toHaveBeenCalledExactlyOnceWith("voiceComparison:close", { runId: "run" }));
  });
});

describe("the suggestions", () => {
  it("shows each with its reason and its quotes, and saves only what was ticked", async () => {
    show({ ...idle, result });
    expect(screen.getByText(/^Suggestions from 11 posts from Feb 8, 2026 to Apr 1, 2026\./)).toBeVisible();
    const [first, second] = screen.getAllByRole("checkbox");
    expect(first).toHaveAccessibleName("Add Open with where you stood.");
    expect(first).toHaveAccessibleDescription("Posts begin at a place.");
    expect(second).toHaveAccessibleName("Change From Never ask a question at the end. To End with one question.");
    const row = within(screen.getAllByRole("listitem")[0]);
    expect(row.getByText(/“I stood on the tide pier\.”/)).toBeVisible();
    expect(row.getByRole("link", { name: "Post of Mar 2, 2026 on LinkedIn" })).toHaveAttribute("href", "https://example.com/1");
    expect(screen.getByText("Never ask a question at the end.")).toBeVisible();
    expect(first).not.toBeChecked(); expect(second).not.toBeChecked();
    expect(button("Save as version 4")).toBeDisabled();
    fireEvent.click(first); fireEvent.click(second);
    expect(button("Save 2 changes as version 4")).toBeEnabled();
    fireEvent.click(first);
    fx.call.mockResolvedValue({ version: 4 });
    fireEvent.click(button("Save 1 change as version 4"));
    await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith(4));
    expect(fx.call).toHaveBeenCalledExactlyOnceWith("voiceComparison:save", { runId: "run", ids: ["2"] });
    expect(busy.mock.calls).toEqual([[true], [false]]);
  });
  it("keeps the ticks when it is refused, and drops one whose quote is gone", async () => {
    const next = show({ ...idle, result });
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    fx.call.mockRejectedValueOnce(refused("A post that was quoted has changed since then. Look at what is left, or compare again."));
    fireEvent.click(button("Save 2 changes as version 4"));
    expect(await screen.findByText(/^A post that was quoted has changed/)).toBeVisible();
    expect(saved).not.toHaveBeenCalled();
    next({ ...idle, result: { ...result, suggestions: [change], outdated: 1 } });
    expect(screen.getByText("1 suggestion is gone, because a post it quoted has changed.")).toBeVisible();
    fireEvent.click(button("Save 1 change as version 4"));
    await waitFor(() => expect(fx.call).toHaveBeenLastCalledWith("voiceComparison:save", { runId: "run", ids: ["2"] }));
  });
  it("starts without ticks for another result, and can be put away", async () => {
    const next = show({ ...idle, result });
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    next({ ...idle, result: { ...result, runId: "other" } });
    expect(screen.getAllByRole("checkbox")[0]).not.toBeChecked();
    fireEvent.click(button("None of these"));
    await waitFor(() => expect(fx.call).toHaveBeenCalledExactlyOnceWith("voiceComparison:close", { runId: "other" }));
    next({ ...idle, result: { ...result, suggestions: [], outdated: 2 } });
    expect(screen.getByText(/^The posts these suggestions quoted have changed on LinkedIn/)).toBeVisible();
    expect(screen.queryByText(/No changes stood out/)).toBeNull();
  });
});
