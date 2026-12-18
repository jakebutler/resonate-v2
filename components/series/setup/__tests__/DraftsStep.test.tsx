import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftsStep, type DraftsStepProps } from "../DraftsStep";

const state = vi.hoisted(() => ({
  data: {} as Record<string, unknown>, part: null as unknown, queries: vi.fn(),
  draft: vi.fn(), reopen: vi.fn(), save: vi.fn(), mutations: vi.fn(),
}));
vi.mock("convex/react", () => ({
  useAction: () => state.draft,
  useMutation: (query: Parameters<typeof getFunctionName>[0]) => getFunctionName(query) === "publishing:updateContent"
    ? (...args: unknown[]) => { state.mutations("save"); return state.save(...args); }
    : (...args: unknown[]) => { state.mutations("reopen"); return state.reopen(...args); },
  useQueries: (queries: Record<string, { query: Parameters<typeof getFunctionName>[0]; args: unknown }>) => {
    state.queries(queries);
    return Object.fromEntries(Object.entries(queries).map(([key, { query }]) => [key,
      getFunctionName(query) === "seriesDrafting:getDrafting" ? state.data : state.part,
    ]));
  },
}));
const row = (seq: number, content = `Invented harbor observation ${seq}.\nA second line.`) => ({
  part: { seq, title: `Harbor ${seq}` }, partId: `part-${seq}`,
  post: { _id: `post-${seq}`, sourceCampaignId: "series-campaign", content, title: `Harbor ${seq}`, linkedinFirstComment: seq === 2 ? "More harbor detail." : undefined },
  saveVersion: `version-${seq}`, placed: false,
});
const run = (overrides = {}) => ({ runId: "run-one", kind: "drafts", status: "failed", callsMade: 2,
  reason: "drafting-failed", message: "The drafting answer was incomplete.", leaseUntil: 1100, ...overrides });
const data = (overrides = {}) => ({
  latestRun: null, activeRun: null, effectiveRunning: false, serverNow: 1000, leaseUntil: null,
  spentCents: 2, limitCents: 100, draftingEstimateCents: 5, budgetRefusal: null,
  planStatus: "accepted", canReopenUndraftedOutline: true, reopenRefusal: null,
  parts: [], notes: [], blocked: false, partCount: 5, refusal: null, ...overrides,
});
const props = () => ({ setup: { campaignId: "series-campaign", series: { _id: "series-one" },
  basics: { title: "Harbor observations", brandId: "corvo", partCount: 5 }, voice: { state: "chosen" }, step: "drafts" },
  onNext: vi.fn().mockResolvedValue(undefined), onBack: vi.fn().mockResolvedValue(undefined),
  onSources: vi.fn().mockResolvedValue(undefined), onClearLaunchError: vi.fn(), onDirtyChange: vi.fn(), modelActionsDisabled: false,
}) as unknown as DraftsStepProps;
const click = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole("button", { name })); }); };
function fiveParts() { state.data = data({ parts: Array.from({ length: 5 }, (_, i) => row(i + 1)), canReopenUndraftedOutline: false }); }
beforeEach(() => {
  state.data = data(); state.part = row(2); state.queries.mockClear(); state.mutations.mockClear();
  state.draft.mockReset().mockResolvedValue({ ok: true, runId: "run-two" });
  state.reopen.mockReset().mockResolvedValue({ ok: true, nextStep: "outline" });
  state.save.mockReset().mockResolvedValue({ changed: true, saveVersion: "saved-version" });
  window.history.replaceState(null, "", "/series/new?id=series-one");
});
afterEach(() => { vi.useRealTimers(); });

describe("Drafts setup", () => {
  it("starts only on a press, shows cost and prevents duplicate unresolved starts", async () => {
    const p = props(); state.draft.mockReturnValue(new Promise(() => {}));
    render(<DraftsStep {...p} />);
    expect(screen.getByText("Nothing drafted yet")).toBeInTheDocument();
    expect(screen.getByText(/\$0.05/)).toHaveTextContent("$0.02");
    expect(state.draft).not.toHaveBeenCalled(); expect(state.mutations).not.toHaveBeenCalled();
    const startButton = screen.getByRole("button", { name: "Draft all 5 parts" });
    await click("Draft all 5 parts");
    expect(state.draft).toHaveBeenCalledExactlyOnceWith({ campaignId: "series-campaign" });
    expect(p.onClearLaunchError).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Draft all 5 parts" })).not.toBeInTheDocument();
    fireEvent.click(startButton); expect(state.draft).toHaveBeenCalledTimes(1);
    await click("Back"); expect(p.onBack).toHaveBeenCalledTimes(1);
  });
  it("shows persisted progress for either run kind and refreshes at lease expiry without writing", async () => {
    vi.useFakeTimers();
    state.data = data({ effectiveRunning: true, latestRun: run({ status: "running" }),
      activeRun: run({ status: "running", callsMade: 3 }), leaseUntil: 1100 });
    const p = props(); const view = render(<DraftsStep {...p} />);
    expect(screen.getByRole("status")).toHaveTextContent("Drafting part 3 of 5…");
    expect(screen.queryByRole("button", { name: /Draft all|Try again/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose dates" })).toBeDisabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(101); });
    expect(state.queries.mock.lastCall?.[0].drafting.args).toEqual({ campaignId: "series-campaign", refreshKey: 1 });
    state.data = data({ latestRun: run({ status: "running", reason: "interrupted", message: "Drafting was interrupted. Nothing was saved." }), leaseUntil: 1100, serverNow: 1101 });
    view.rerender(<DraftsStep {...p} />);
    expect(screen.getByText("Drafting was interrupted. Nothing was saved.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(state.mutations).not.toHaveBeenCalled(); expect(state.draft).not.toHaveBeenCalled();
  });
  it.each(["voice-not-chosen", "source-access-denied", "drafting-not-set-up", "part-without-passages", "no-usable-passages", "input-too-large", "over-limit"])("offers the specific recovery for %s without paid retry", code => {
    const message = `Server guidance for ${code}.`;
    state.data = data({ refusal: { code, message }, ...(code === "over-limit" ? { spentCents: 100 } : {}) });
    render(<DraftsStep {...props()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Draft all/ })).not.toBeInTheDocument();
    if (code === "voice-not-chosen" || code === "input-too-large") expect(screen.getByRole("link", { name: "Voice" })).toHaveAttribute("href", expect.stringContaining("return="));
    if (code === "source-access-denied") expect(screen.getByRole("button", { name: "Sources" })).toBeInTheDocument();
    if (["part-without-passages", "no-usable-passages", "input-too-large"].includes(code)) expect(screen.getByRole("button", { name: "Edit outline" })).toBeEnabled();
    if (code === "over-limit") expect(screen.getByText(/does not restore/)).toBeInTheDocument();
  });
  it.each(["drafting-failed", "drafting-auth-failed", "stale", "interrupted"])("shows failed %s runs and retries once", async reason => {
    state.data = data({ latestRun: run({ reason }) }); render(<DraftsStep {...props()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("The drafting answer was incomplete.");
    expect(screen.getByRole("alert")).toHaveTextContent("Nothing was saved.");
    await click("Try again"); expect(state.draft).toHaveBeenCalledTimes(1);
  });
  it("recovers the accepted outline only through the mutation and then persists navigation", async () => {
    state.data = data({ refusal: { code: "part-without-passages", message: "Part 1 needs passages." } });
    const p = props(); render(<DraftsStep {...p} />); await click("Edit outline");
    expect(state.reopen).toHaveBeenCalledExactlyOnceWith({ campaignId: "series-campaign" });
    expect(p.onBack).toHaveBeenCalledTimes(1);
    expect(state.reopen.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(p.onBack).mock.invocationCallOrder[0]);
  });
  it("shows a recovery refusal without navigating and respects live recovery guards", async () => {
    state.data = data({ refusal: { code: "part-without-passages", message: "Part 1 needs passages." } });
    state.reopen.mockResolvedValue({ ok: false, code: "already-drafted", message: "This series already has drafts." });
    const p = props(); const view = render(<DraftsStep {...p} />); await click("Edit outline");
    expect(screen.getByText("This series already has drafts.")).toBeInTheDocument(); expect(p.onBack).not.toHaveBeenCalled();
    state.data = data({ refusal: { code: "part-without-passages", message: "Part 1 needs passages." }, canReopenUndraftedOutline: false, reopenRefusal: { code: "busy", message: "Drafting is still running." } });
    view.rerender(<DraftsStep {...p} />);
    expect(screen.getByRole("button", { name: "Edit outline" })).toBeDisabled();
    expect(screen.getByText("Drafting is still running.")).toBeInTheDocument();
  });
  it("lists five ordered titles, first lines and advisory notes without writes or approval", async () => {
    fiveParts(); state.data.notes = [{ partId: "part-3", blocks: false, code: "repeated-opening", message: "Part 3 opens the same way as part 1." }];
    render(<DraftsStep {...props()} />);
    expect(screen.getByRole("heading", { name: "5 of 5 drafted" })).toBeInTheDocument();
    const rows = within(screen.getByRole("list", { name: "Drafts" })).getAllByRole("listitem");
    rows.forEach((part, index) => { expect(part).toHaveTextContent(`Part ${index + 1} of 5`); expect(part).toHaveTextContent(`Harbor ${index + 1}`); });
    expect(screen.getByText("Part 3 opens the same way as part 1.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose dates" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /Approve/i })).not.toBeInTheDocument();
    fireEvent.click(within(rows[1]).getByRole("button", { name: "Open" }));
    expect(await screen.findByLabelText("Post text")).toHaveFocus();
    expect(screen.getByLabelText("Post text")).toHaveValue(state.part && row(2).post.content);
    expect(screen.getByLabelText("First comment")).toHaveValue("More harbor detail.");
    expect(window.location.search).toContain("part=part-2");
    await click("Close"); expect(within(rows[1]).getByRole("button", { name: "Open" })).toHaveFocus();
    expect(window.location.search).not.toContain("part="); expect(state.mutations).not.toHaveBeenCalled();
  });
  it("opens an addressed part after reload and guards saves using the read version", async () => {
    fiveParts(); window.history.replaceState(null, "", "/series/new?id=series-one&part=part-2");
    const p = props(); const view = render(<DraftsStep {...p} />);
    expect(screen.getByLabelText("Post text")).toHaveValue(row(2).post.content);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Post text"), { target: { value: "A revised harbor observation." } });
    expect(p.onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole("button", { name: "Choose dates" })).toBeDisabled();
    await click("Save");
    expect(state.save).toHaveBeenCalledExactlyOnceWith({ postId: "post-2", expectedSaveVersion: "version-2", content: "A revised harbor observation.", linkedinFirstComment: "More harbor detail." });
    state.part = { ...row(2, "A revised harbor observation."), saveVersion: "saved-version" };
    state.data = data({ parts: [row(2, "A revised harbor observation.")] }); view.rerender(<DraftsStep {...p} />);
    await click("Close"); expect(screen.getByText("A revised harbor observation.")).toBeInTheDocument();
  });
  it("retains typed text on a stale refusal and reloads only when requested", async () => {
    fiveParts(); window.history.replaceState(null, "", "/series/new?id=series-one&part=part-2");
    state.save.mockRejectedValue(new ConvexError({ code: "SAVE_REFUSED_STALE", message: "This post changed elsewhere." }));
    const p = props(); const view = render(<DraftsStep {...p} />);
    fireEvent.change(screen.getByLabelText("Post text"), { target: { value: "My local text" } });
    state.part = { ...row(2, "New saved text"), saveVersion: "new-version" }; view.rerender(<DraftsStep {...p} />);
    expect(screen.getByLabelText("Post text")).toHaveValue("My local text");
    await click("Save"); expect(screen.getByRole("alert")).toHaveTextContent("This post changed elsewhere.");
    expect(screen.getByLabelText("Post text")).toHaveValue("My local text"); await click("Reload");
    expect(screen.getByLabelText("Post text")).toHaveValue("New saved text"); expect(state.save).toHaveBeenCalledTimes(1);
  });
  it("confirms dirty close inline and restores row focus on discard", async () => {
    fiveParts(); const p = props(); render(<DraftsStep {...p} />);
    const open = screen.getAllByRole("button", { name: "Open" })[1]; fireEvent.click(open);
    fireEvent.change(screen.getByLabelText("Post text"), { target: { value: "Unsaved harbor text" } });
    await click("Close"); expect(screen.getByRole("button", { name: "Keep editing" })).toBeInTheDocument();
    await click("Keep editing"); expect(screen.getByLabelText("Post text")).toHaveFocus();
    await click("Close"); await click("Discard changes"); expect(open).toHaveFocus(); expect(state.save).not.toHaveBeenCalled();
  });
  it("blocks only the server blocking notes and enables dates after the saved query clears them", () => {
    fiveParts(); state.data.blocked = true; state.data.notes = [{ partId: "part-4", code: "empty-text", blocks: true, message: "Part 4 has no text yet." }];
    const p = props(); const view = render(<DraftsStep {...p} />);
    expect(screen.getByText("Fix before scheduling")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose dates" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Choose dates" })).toHaveAccessibleDescription("Part 4 has no text yet.");
    state.data.notes = []; state.data.blocked = false; view.rerender(<DraftsStep {...p} />);
    expect(screen.getByRole("button", { name: "Choose dates" })).toBeEnabled();
  });
  it("opens, edits, saves, closes and continues using the keyboard", async () => {
    const user = userEvent; fiveParts(); const p = props(); render(<DraftsStep {...p} />);
    const open = screen.getAllByRole("button", { name: "Open" })[1]; open.focus(); await user.keyboard("{Enter}");
    expect(screen.getByLabelText("Post text")).toHaveFocus(); await user.clear(screen.getByLabelText("Post text")); await user.type(screen.getByLabelText("Post text"), "Keyboard harbor text.");
    await user.tab(); expect(screen.getByLabelText("First comment")).toHaveFocus(); await user.tab(); await user.keyboard("{Enter}");
    await waitFor(() => expect(state.save).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus(); await user.keyboard("{Enter}"); expect(open).toHaveFocus();
    screen.getByRole("button", { name: "Choose dates" }).focus(); await user.keyboard("{Enter}"); expect(p.onNext).toHaveBeenCalledTimes(1);
  });
});

describe("Drafts recovery and access boundaries", () => {
  it("allows retry after persisted lease expiry even if the first browser action never resolves", async () => {
    state.draft.mockReturnValueOnce(new Promise(() => {}));
    const p = props(); const view = render(<DraftsStep {...p} />); await click("Draft all 5 parts");
    state.data = data({ latestRun: run({ status: "running" }), activeRun: run({ status: "running" }), effectiveRunning: true, leaseUntil: 1100 });
    view.rerender(<DraftsStep {...p} />);
    state.data = data({ latestRun: run({ reason: "expired", message: "Drafting was interrupted. Nothing was saved." }), leaseUntil: 1100, serverNow: 1101, spentCents: 4 });
    view.rerender(<DraftsStep {...p} />); await click("Try again");
    expect(state.draft).toHaveBeenCalledTimes(2);
    expect(state.draft.mock.calls[1]).toEqual([{ campaignId: "series-campaign" }]);
    expect(state.mutations).not.toHaveBeenCalled();
  });
  it("holds all paid controls during an outline run and after a reload", () => {
    state.data = data({ latestRun: run({ kind: "outline", status: "running" }), activeRun: run({ kind: "outline", status: "running" }), effectiveRunning: true, leaseUntil: 900000 });
    const first = render(<DraftsStep {...props()} />); expect(screen.getByText("Writing the outline…")).toBeInTheDocument(); first.unmount();
    render(<DraftsStep {...props()} />); expect(screen.getByText("Writing the outline…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Draft all|Try again/ })).not.toBeInTheDocument(); expect(state.draft).not.toHaveBeenCalled();
  });
  it("lets budget exhaustion override another input refusal and a previous launch error", () => {
    const p = props(); p.launchError = { code: "stale", message: "Old launch failed." };
    state.data = data({ budgetRefusal: { code: "over-limit", message: "The drafting budget is exhausted." }, refusal: { code: "voice-not-chosen", message: "Choose a voice." }, spentCents: 100 });
    render(<DraftsStep {...p} />);
    expect(screen.getByText("The drafting budget is exhausted.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Try again|Draft all/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Voice" })).not.toBeInTheDocument();
  });
  it("clears private rows and the editor when live source access is refused", () => {
    fiveParts(); const p = props(); const view = render(<DraftsStep {...p} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Open" })[1]);
    expect(screen.getByLabelText("Post text")).toBeInTheDocument();
    state.data = data({ parts: [row(2)], refusal: { code: "source-access-denied", message: "You don't have access to one of the sources of this series." } });
    view.rerender(<DraftsStep {...p} />);
    expect(screen.queryByText("Harbor 2")).not.toBeInTheDocument(); expect(screen.queryByLabelText("Post text")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sources" })).toBeInTheDocument(); expect(state.mutations).not.toHaveBeenCalled();
  });
  it("contains unexpected read errors and refuses an addressed part from another series", () => {
    fiveParts(); state.part = { ...row(2), post: { ...row(2).post, sourceCampaignId: "another-series" } };
    window.history.replaceState(null, "", "/series/new?id=series-one&part=part-2");
    render(<DraftsStep {...props()} />);
    expect(screen.getByText("This part is not available.")).toBeInTheDocument(); expect(screen.queryByLabelText("Post text")).not.toBeInTheDocument();
  });
  it("saves only once while unresolved, retains a refusal, and never writes a date or approval", async () => {
    fiveParts(); let finish!: (value: { changed: boolean; saveVersion: string }) => void;
    state.save.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    render(<DraftsStep {...props()} />); fireEvent.click(screen.getAllByRole("button", { name: "Open" })[1]);
    fireEvent.change(screen.getByLabelText("Post text"), { target: { value: "Only changed text." } });
    await click("Save"); expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText("Post text").closest("form")!);
    expect(screen.getByRole("button", { name: "Close" })).toBeDisabled(); expect(state.save).toHaveBeenCalledTimes(1);
    expect(state.save.mock.calls[0][0]).not.toHaveProperty("scheduledDate"); expect(state.save.mock.calls[0][0]).not.toHaveProperty("approvalState");
    await act(async () => { finish({ changed: true, saveVersion: "saved-version" }); });
    expect(state.mutations.mock.calls).toEqual([["save"]]);
  });
});

describe("Drafts saved checks and vocabulary", () => {
  it("clears the empty-text blocker from the saved subscription after editing the empty part", async () => {
    const empty = row(2, ""); state.part = empty;
    state.data = data({ parts: [empty], blocked: true, notes: [{ partId: "part-2", code: "empty-text", blocks: true, message: "Part 2 has no text yet." }] });
    state.save.mockImplementation(async () => {
      state.part = { ...row(2, "Now there is harbor text."), saveVersion: "saved-version" };
      state.data = data({ parts: [state.part], blocked: false, notes: [] });
      return { changed: true, saveVersion: "saved-version" };
    });
    const p = props(); const view = render(<DraftsStep {...p} />);
    expect(screen.getByRole("button", { name: "Choose dates" })).toBeDisabled(); await click("Open");
    fireEvent.change(screen.getByLabelText("Post text"), { target: { value: "Now there is harbor text." } });
    await click("Save"); view.rerender(<DraftsStep {...p} />);
    expect(state.save).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Fix before scheduling")).not.toBeInTheDocument(); expect(screen.queryByText("Part 2 has no text yet.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose dates" })).toBeEnabled();
  });
  it("keeps the step copy within the publishing vocabulary", () => {
    fiveParts(); const view = render(<DraftsStep {...props()} />);
    const barred = /\b(item|companion|variant|campaign|entry|slot|installment|corpus|document|excerpt|shape|destination|ingest|materialize|provider|intent|receipt|packet|canonical|payload|fingerprint|SHA|idempotency|Convex|Clerk|legacy|simulated|commit|spawn|MVP|operator|pillar|satellite|cohesion|gate|hold)\b/i;
    expect(view.container.textContent).not.toMatch(barred);
    fireEvent.click(screen.getAllByRole("button", { name: "Open" })[1]); expect(view.container.textContent).not.toMatch(barred);
  });
});


it("shows starting state over a previous drafts failure while the new claim is pending", () => {
  state.data = data({ latestRun: run() });
  render(<DraftsStep {...props()} launching />);
  expect(screen.getByText("Starting drafts…")).toBeInTheDocument();
  expect(screen.queryByText("The drafting answer was incomplete.")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
});
it("clears a dirty editor on access loss so Sources remains reachable", async () => {
  fiveParts(); const p = props(); const view = render(<DraftsStep {...p} />);
  fireEvent.click(screen.getAllByRole("button", { name: "Open" })[1]);
  fireEvent.change(screen.getByLabelText("Post text"), { target: { value: "Private changes" } });
  state.data = data({ refusal: { code: "source-access-denied", message: "Source access was removed." } });
  view.rerender(<DraftsStep {...p} />);
  expect(p.onDirtyChange).toHaveBeenLastCalledWith(false);
  await click("Sources"); expect(p.onSources).toHaveBeenCalledTimes(1);
  state.data = data({ parts: [row(2)] }); view.rerender(<DraftsStep {...p} />);
  expect(screen.queryByLabelText("Post text")).not.toBeInTheDocument();
});

it("uses the launch's prior run after remount so an expired claimed run can be retried", () => {
  state.data = data({ latestRun: run({ reason: "expired", message: "Drafting was interrupted. Nothing was saved." }), serverNow: 1101, leaseUntil: 1100 });
  render(<DraftsStep {...props()} launching launchPriorRun="older-outline-run" />);
  expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  expect(screen.queryByText("Starting drafts…")).not.toBeInTheDocument();
});
it("hides an old access failure while launching, while keeping current access refusals authoritative", () => {
  state.data = data({ latestRun: run({ reason: "source-access-denied", message: "Old source refusal." }) });
  const p = props(); const view = render(<DraftsStep {...p} launching />);
  expect(screen.getByText("Starting drafts…")).toBeInTheDocument();
  expect(screen.queryByText("Old source refusal.")).not.toBeInTheDocument();
  state.data = data({ refusal: { code: "source-access-denied", message: "Current source refusal." } });
  view.rerender(<DraftsStep {...p} launching />);
  expect(screen.getByText("Current source refusal.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sources" })).toBeEnabled();
});

it("fills previews only for received parts, then marks the editor and saved changes", async () => {
  state.data = data({ effectiveRunning: true, activeRun: run({ status: "running", callsMade: 2 }), previews: ["First verified preview"] });
  const p = props(); const view = render(<DraftsStep {...p} />);
  const rows = within(screen.getByRole("list", { name: "Draft progress" })).getAllByRole("listitem");
  expect(rows).toHaveLength(5);
  expect(rows[0]).toHaveTextContent("First verified preview");
  expect(rows[1]).toHaveTextContent("Writing…");
  expect(rows[2]).toHaveTextContent("Waiting");
  expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  fiveParts(); view.rerender(<DraftsStep {...p} />);
  fireEvent.click(screen.getAllByRole("button", { name: "Open" })[1]);
  expect(screen.getByRole("button", { name: "Editing" }).closest("li")).toHaveAttribute("aria-current", "true");
  fireEvent.change(screen.getByLabelText("Post text"), { target: { value: "A revision" } });
  expect(screen.getByText("Unsaved changes")).toBeVisible();
  await click("Save");
  const revised = row(2, "A revision");
  state.data = data({ parts: [{ ...revised, post: { ...revised.post, editedAt: 123 } }] });
  view.rerender(<DraftsStep {...p} />);
  expect(screen.getByText("Edited")).toBeVisible();
  expect(screen.queryByText("First verified preview")).toBeNull();
});

it("lets an author correct a title without regenerating a draft", async () => {
  fiveParts();
  window.history.replaceState(null, "", "/series/new?id=series-one&part=part-2");
  render(<DraftsStep {...props()} />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Taking the short route" } });
  await click("Save");
  expect(state.save).toHaveBeenCalledWith(expect.objectContaining({ title: "Taking the short route", content: row(2).post.content, expectedSaveVersion: "version-2" }));
  expect(state.draft).not.toHaveBeenCalled();
});

it("distinguishes a draft awaiting an edit from completed parts without counting calls as parts", () => {
  state.data = data({ effectiveRunning: true, activeRun: run({ status: "running", callsMade: 6, partsStarted: 3 }),
    previews: ["A", "B", "C"], previewStatuses: ["Edited for AI patterns", "Kept original: A number changed.", "Drafted"] });
  render(<DraftsStep {...props()} />);
  expect(screen.getByText("Drafting part 3 of 5…")).toBeVisible();
  const rows = within(screen.getByRole("list", { name: "Draft progress" })).getAllByRole("listitem");
  expect(rows[0]).toHaveTextContent("Edited for AI patterns");
  expect(rows[1]).toHaveTextContent("Kept original: A number changed.");
  expect(rows[2]).toHaveTextContent("Drafted");
  expect(rows[3]).toHaveTextContent("Waiting");
});

it("highlights unsaved copy and selects the flagged phrase without sending or editing the author's text", () => {
  fiveParts();
  render(<DraftsStep {...props()} />);
  fireEvent.click(screen.getAllByRole("button", { name: "Open" })[1]);
  const area = screen.getByLabelText("Post text") as HTMLTextAreaElement;
  const text = "A revolutionary buoy.";
  fireEvent.change(area, { target: { value: text } });
  const mark = screen.getByText("revolutionary", { selector: "mark" });
  expect(mark).toBeVisible();
  expect(screen.getByText(/Replace praise with an observable result/)).toBeVisible();
  fireEvent.click(mark);
  expect(area).toHaveValue(text);
  expect(text.slice(area.selectionStart, area.selectionEnd)).toBe("revolutionary");
  fireEvent.change(area, { target: { value: "A copper buoy." } });
  expect(screen.queryByText("revolutionary")).toBeNull();
  expect(state.draft).not.toHaveBeenCalled();
  expect(state.save).not.toHaveBeenCalled();
});
