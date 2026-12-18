import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OutlineStep, type OutlineStepProps } from "../OutlineStep";

const state = vi.hoisted(() => ({
  plan: undefined as unknown, cost: undefined as unknown, drafting: undefined as unknown,
  pages: {} as Record<string, unknown>, queries: vi.fn(), mutations: {} as Record<string, ReturnType<typeof vi.fn>>, propose: vi.fn(),
}));
vi.mock("convex/react", () => ({
  useAction: () => state.propose,
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) => state.mutations[getFunctionName(ref).split(":")[1]],
  useQueries: (queries: Record<string, { query: Parameters<typeof getFunctionName>[0]; args: { sourceId?: string; cursor?: string } }>) =>
    (state.queries(queries), Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key,
      getFunctionName(query).endsWith(":getCampaignShape") ? state.plan : getFunctionName(query).endsWith(":getDraftingCost") ? state.cost :
      getFunctionName(query).endsWith(":getDrafting") ? state.drafting : state.pages[args.cursor ?? args.sourceId ?? "first"],
    ]))),
}));
const part = (n: number, title = `Harbor ${n}`) => ({ _id: `row-${n}`, partId: `part-${n}`, seq: n, title, angle: `Angle ${n}`, excerptCitations: [] });
const plan = (parts = [part(1), part(2), part(3)], status = "proposed") => ({ shape: { _id: "outline-one", status }, slots: parts });
const cost = (overrides = {}) => ({ voice: { name: "Harbor voice", version: 4 }, draftingSetUp: true, effectiveRunning: false,
  serverNow: Date.now(), leaseUntil: null, latestRun: null, activeRun: null, spentCents: 20, limitCents: 500,
  draftingEstimateCents: 60, refusal: null, input: { tooLarge: false }, ...overrides });
const drafting = (overrides = {}) => ({ effectiveRunning: false, spentCents: 20, limitCents: 500, draftingEstimateCents: 60,
  budgetRefusal: null, canReopenUndraftedOutline: false, reopenRefusal: null, ...overrides });
const props = (): OutlineStepProps => ({ setup: { campaignId: "series-campaign", series: { _id: "series-one" },
  basics: { brandId: "corvo", partCount: 3 }, voice: { state: "chosen", name: "Harbor voice", version: 4 } },
  modelActionsDisabled: false, onNext: vi.fn().mockResolvedValue(undefined), onBack: vi.fn().mockResolvedValue(undefined),
  onReopen: vi.fn().mockResolvedValue(undefined), registerBeforeNavigate: vi.fn(),
}) as unknown as OutlineStepProps;
function edit(label: string, value: string) { fireEvent.change(screen.getByLabelText(label), { target: { value } }); }
async function click(name: string) { await act(async () => { fireEvent.click(screen.getByRole("button", { name, exact: true })); }); }
async function replaceOutline() { await click("Propose again"); await click("Replace"); }
function deferred<T>() { let resolve!: (value: T) => void; return { promise: new Promise<T>(done => { resolve = done; }), resolve }; }
beforeEach(() => {
  state.plan = plan(); state.cost = cost(); state.drafting = drafting(); state.pages = {}; state.queries.mockClear();
  for (const name of ["updateSlot", "moveSlot", "addPart", "removePart", "acceptShape", "reopenUndraftedOutline"]) state.mutations[name] = vi.fn().mockResolvedValue({ ok: true });
  state.mutations.addPart.mockResolvedValue({ slotId: "row-4", partId: "part-4" });
  state.propose.mockReset().mockResolvedValue({ ok: true, runId: "run-one" });
});

describe("Outline setup", () => {
  it("retains the drafting connection warning on resume without retrying or hiding the plan", () => {
    const message = "Ask a workspace owner to check the connection before trying again.";
    state.cost = cost({ latestRun: { kind: "outline", status: "failed", reason: "drafting-auth-failed", message } });
    const view = render(<OutlineStep {...props()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText("Part 1 title")).toHaveValue("Harbor 1");
    expect(screen.getByRole("button", { name: "Propose again" })).toBeEnabled();
    expect(state.propose).not.toHaveBeenCalled();
    state.cost = cost({ latestRun: { kind: "outline", status: "stored" } });
    view.rerender(<OutlineStep {...props()} />);
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });
  it("proposes once, shows writing, and displays only server-stored parts", async () => {
    state.plan = plan([part(1, ""), part(2, "")]); const pending = deferred<{ ok: true; runId: string }>();
    state.propose.mockReturnValue(pending.promise); const p = props(); const view = render(<OutlineStep {...p} />);
    expect(screen.getByText("No outline yet")).toBeInTheDocument(); await click("Propose an outline");
    expect(state.propose).toHaveBeenCalledExactlyOnceWith({ campaignId: "series-campaign" });
    expect(screen.getByText("Writing an outline of 2 parts…")).toBeInTheDocument();
    await act(async () => { pending.resolve({ ok: true, runId: "run-one" }); });
    state.plan = plan([part(1), part(2)]); view.rerender(<OutlineStep {...p} />);
    expect(screen.getByLabelText("Part 1 title")).toHaveValue("Harbor 1");
    expect(screen.getByLabelText("Part 1 angle")).toHaveValue("Angle 1");
  });
  it("writes manually and enables Draft from local titles without a model call", async () => {
    state.plan = plan([part(1, ""), part(2, "")]); render(<OutlineStep {...props()} />);
    await click("Write the outline myself"); edit("Part 1 title", "Morning tide"); edit("Part 2 title", "Evening tide");
    expect(screen.getByRole("button", { name: "Draft all 2 parts" })).toBeEnabled(); expect(state.propose).not.toHaveBeenCalled();
  });
  it.each(["title", "angle"])("saves %s on blur, retains it by part id and resumes server text on reload", async field => {
    const p = props(); const view = render(<OutlineStep {...p} />); edit(`Part 1 ${field}`, "New words"); fireEvent.blur(screen.getByLabelText(`Part 1 ${field}`));
    await waitFor(() => expect(state.mutations.updateSlot).toHaveBeenCalledExactlyOnceWith({ shapeId: "outline-one", slotId: "row-1", [field]: "New words" }));
    state.plan = plan([{ ...part(1), [field]: "New words" }, part(2), part(3)]); view.unmount(); render(<OutlineStep {...p} />);
    expect(screen.getByLabelText(`Part 1 ${field}`)).toHaveValue("New words");
  });
  it.each(["title", "angle"])("flushes a pending %s before Draft and navigation", async field => {
    const save = deferred<{ updated: boolean }>(); state.mutations.updateSlot.mockReturnValue(save.promise);
    const p = props(); render(<OutlineStep {...p} />); edit(`Part 1 ${field}`, "Changed before blur");
    fireEvent.click(screen.getByRole("button", { name: "Draft all 3 parts" }));
    await waitFor(() => expect(state.mutations.updateSlot).toHaveBeenCalledTimes(1));
    expect(state.mutations.acceptShape).not.toHaveBeenCalled(); expect(p.onNext).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Draft all 3 parts" })).toBeDisabled();
    await act(async () => { save.resolve({ updated: true }); });
    expect(state.mutations.acceptShape).toHaveBeenCalledExactlyOnceWith({ shapeId: "outline-one" }); expect(p.onNext).toHaveBeenCalledTimes(1);
    expect(state.mutations.updateSlot.mock.invocationCallOrder[0]).toBeLessThan(state.mutations.acceptShape.mock.invocationCallOrder[0]);
    expect(state.mutations.acceptShape.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(p.onNext).mock.invocationCallOrder[0]);
  });
  it.each(["move", "propose", "add", "remove", "back", "frame"])("stops %s after a failed save, retaining the edit", async action => {
    state.mutations.updateSlot.mockRejectedValue(new Error("Part 1 title must be at most 200 characters."));
    const p = props(); render(<OutlineStep {...p} />); edit("Part 1 title", "x".repeat(201));
    if (action === "frame") await act(async () => { const guard = vi.mocked(p.registerBeforeNavigate!).mock.calls.at(-1)?.[0]; expect(await guard?.()).toBe(false); });
    else if (action === "move") await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Move down" })[0]); });
    else if (action === "remove") { await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]); }); await click("Remove"); }
    else if (action === "propose") { await click("Propose again"); await click("Replace"); }
    else await click(action === "add" ? "Add a part" : "Back");
    expect(await screen.findByText("Part 1 title must be at most 200 characters.")).toBeInTheDocument();
    expect(screen.getByLabelText("Part 1 title")).toHaveValue("x".repeat(201));
    for (const name of ["acceptShape", "moveSlot", "addPart", "removePart"]) expect(state.mutations[name]).not.toHaveBeenCalled();
    expect(state.propose).not.toHaveBeenCalled(); expect(p.onBack).not.toHaveBeenCalled();
  });
  it("does not resave or accept after a blurred failed field until it changes", async () => {
    state.mutations.updateSlot.mockRejectedValue(new Error("Part 1 title must be at most 200 characters."));
    render(<OutlineStep {...props()} />); edit("Part 1 title", "x".repeat(201)); fireEvent.blur(screen.getByLabelText("Part 1 title"));
    await screen.findByText("Part 1 title must be at most 200 characters.");
    expect(screen.getByRole("button", { name: "Draft all 3 parts" })).toBeDisabled();
    edit("Part 1 title", "Fixed title"); state.mutations.updateSlot.mockResolvedValue({ updated: true }); await click("Draft all 3 parts");
    expect(state.mutations.acceptShape).toHaveBeenCalledTimes(1);
  });
  it("serializes blur and click without duplicate writes", async () => {
    const save = deferred<{ updated: boolean }>(); state.mutations.updateSlot.mockReturnValue(save.promise);
    render(<OutlineStep {...props()} />); edit("Part 1 title", "New title"); fireEvent.blur(screen.getByLabelText("Part 1 title"));
    fireEvent.click(screen.getByRole("button", { name: "Draft all 3 parts" }));
    await act(async () => { save.resolve({ updated: true }); }); expect(state.mutations.updateSlot).toHaveBeenCalledTimes(1);
  });
  it("reorders server part ids with their title, angle and passages and restores focus", async () => {
    const cited = { ...part(1), excerptCitations: ["corpus://corvo/source-one#excerpt-1"] };
    state.plan = plan([cited, part(2), part(3)]);
    const p = props(); const view = render(<OutlineStep {...p} />);
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Move down" })[0]); });
    expect(state.mutations.moveSlot).toHaveBeenCalledExactlyOnceWith({ shapeId: "outline-one", slotId: "row-1", direction: 1 });
    state.plan = plan([{ ...part(2), seq: 1 }, { ...cited, seq: 2 }, part(3)]); view.rerender(<OutlineStep {...p} />);
    const rows = within(screen.getByRole("list", { name: "Outline parts" })).getAllByRole("listitem");
    expect(rows.map(row => row.getAttribute("data-part-id"))).toEqual(["part-2", "part-1", "part-3"]);
    expect(screen.getByLabelText("Part 2 title")).toHaveValue("Harbor 1"); expect(screen.getByLabelText("Part 2 angle")).toHaveValue("Angle 1");
    expect(within(rows[1]).getByRole("button", { name: "Draws on 1 passage" })).toBeInTheDocument();
    expect(screen.getByLabelText("Part 2 title")).toHaveFocus(); expect(await screen.findByText("Moved to part 2 of 3.")).toBeInTheDocument();
    expect(within(rows[0]).queryByRole("button", { name: "Move up" })).not.toBeInTheDocument();
    expect(within(rows[2]).queryByRole("button", { name: "Move down" })).not.toBeInTheDocument();
  });
  it("adds and focuses the new server part, removes only on confirmation, and observes count boundaries", async () => {
    const p = props(); const view = render(<OutlineStep {...p} />); await click("Add a part");
    expect(state.mutations.addPart).toHaveBeenCalledExactlyOnceWith({ shapeId: "outline-one" });
    state.plan = plan([part(1), part(2), part(3), part(4, "")]); view.rerender(<OutlineStep {...p} />); expect(screen.getByLabelText("Part 4 title")).toHaveFocus();
    fireEvent.click(screen.getAllByRole("button", { name: "Remove", exact: true })[0]); expect(state.mutations.removePart).not.toHaveBeenCalled(); await click("Keep");
    fireEvent.click(screen.getAllByRole("button", { name: "Remove", exact: true })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Remove", exact: true }));
    await waitFor(() => expect(state.mutations.removePart).toHaveBeenCalledExactlyOnceWith({ shapeId: "outline-one", slotId: "row-1" }));
    state.plan = plan([part(1), part(2)]); view.rerender(<OutlineStep {...p} />); expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
    state.plan = plan(Array.from({ length: 12 }, (_, n) => part(n + 1))); view.rerender(<OutlineStep {...p} />); expect(screen.queryByRole("button", { name: "Add a part" })).not.toBeInTheDocument();
  });
  it("asks before replacing saved or dirty edits and Keep mine makes no call", async () => {
    render(<OutlineStep {...props()} />); edit("Part 1 title", "My tide"); await click("Propose again");
    expect(screen.getByText("This replaces the outline, including your changes.")).toBeInTheDocument(); await click("Keep mine");
    expect(state.propose).not.toHaveBeenCalled(); expect(state.mutations.updateSlot).not.toHaveBeenCalled();
    await click("Propose again"); await click("Replace"); expect(state.mutations.updateSlot).toHaveBeenCalledTimes(1); expect(state.propose).toHaveBeenCalledTimes(1);
  });
  it.each(["voice-not-chosen", "drafting-not-set-up", "no-usable-passages", "over-limit", "input-too-large", "already-running", "stale", "invalid-outline", "source-access-denied"])("shows the %s answer without using response content", async code => {
    state.propose.mockResolvedValue({ ok: false, code, message: `Server says ${code}`, parts: [{ title: "Discarded text" }] });
    render(<OutlineStep {...props()} />); await replaceOutline();
    expect(await screen.findByText(`Server says ${code}`)).toBeInTheDocument(); expect(screen.queryByText("Discarded text")).not.toBeInTheDocument();
    if (code !== "source-access-denied") expect(screen.getByLabelText("Part 1 title")).toHaveValue("Harbor 1");
    else expect(screen.queryByLabelText("Part 1 title")).not.toBeInTheDocument();
    if (code === "no-usable-passages") expect(screen.getByRole("button", { name: "Back to Sources" })).toBeInTheDocument();
  });
  it.each(["voice", "configuration", "frame", "budget", "input"])("disables model actions for %s and uses server cost facts", kind => {
    if (kind === "voice") state.cost = cost({ voice: null, refusal: { code: "voice-not-chosen", message: "No voice set up yet for Corvo Labs." } });
    if (kind === "configuration") state.cost = cost({ draftingSetUp: false, refusal: { code: "drafting-not-set-up", message: "Drafting is not set up yet." } });
    if (kind === "budget") state.drafting = drafting({ budgetRefusal: { code: "over-limit", message: "Server budget sentence." } });
    if (kind === "input") {
      const refusal = { code: "input-too-large", message: "Remove a source, shorten the voice or outline, or use fewer parts." };
      state.cost = cost({ refusal }); state.drafting = drafting({ refusal });
    }
    const p = props(); if (kind === "frame") p.modelActionsDisabled = true; render(<OutlineStep {...p} />);
    expect(screen.getByRole("button", { name: "Draft all 3 parts" })).toBeDisabled();
    if (kind !== "budget") expect(screen.getByRole("button", { name: "Propose again" })).toBeDisabled();
    expect(screen.getByText("Drafting 3 parts costs up to $0.60, including one possible edit per part. This series has used $0.20 of its $5.00 limit.")).toBeInTheDocument();
    if (kind === "voice") expect(screen.getByRole("link", { name: "Set up a voice" })).toHaveAttribute("href", expect.stringContaining("return=%2Fseries%2Fnew%3Fid%3Dseries-one"));
    expect(state.propose).not.toHaveBeenCalled();
  });
  it("recovers a reloaded expired run using lease state, preserving spend and ignoring its late completion", async () => {
    const old = deferred<unknown>(); state.propose.mockReturnValueOnce(old.promise); const p = props(); const view = render(<OutlineStep {...p} />);
    await replaceOutline();
    await waitFor(() => expect(state.propose).toHaveBeenCalledTimes(1));
    state.cost = cost({ effectiveRunning: true, serverNow: Date.now(), leaseUntil: Date.now() + 10000, latestRun: { runId: "old", kind: "outline", status: "running" } });
    view.rerender(<OutlineStep {...p} />); expect(screen.getByLabelText("Part 1 title")).toBeDisabled();
    state.cost = cost({ effectiveRunning: false, latestRun: { runId: "old", kind: "outline", status: "running", reason: "expired" }, leaseUntil: 1 });
    view.rerender(<OutlineStep {...p} />); expect(screen.getByText("The outline was interrupted. Try again.")).toBeInTheDocument(); await click("Try again");
    expect(state.propose).toHaveBeenCalledTimes(2); await act(async () => { old.resolve({ ok: false, code: "stale", message: "Late answer" }); });
    expect(screen.queryByText("Late answer")).not.toBeInTheDocument(); expect(screen.getByLabelText("Part 1 title")).toHaveValue("Harbor 1");
  });
  it("shows acceptance refusal and does not navigate", async () => {
    state.mutations.acceptShape.mockRejectedValue(new Error("Part 2 needs a title.")); const p = props(); render(<OutlineStep {...p} />); await click("Draft all 3 parts");
    expect(await screen.findByText("Part 2 needs a title.")).toBeInTheDocument(); expect(p.onNext).not.toHaveBeenCalled();
  });
  it("renders accepted parts read-only, reopens only when permitted and preserves cost", async () => {
    state.plan = plan(undefined, "accepted"); state.drafting = drafting({ canReopenUndraftedOutline: true });
    const p = props(); const view = render(<OutlineStep {...p} />); expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByText("This outline has been accepted, so it can't be changed here.")).toBeInTheDocument();
    await click("Edit outline"); expect(state.mutations.reopenUndraftedOutline).toHaveBeenCalledExactlyOnceWith({ campaignId: "series-campaign" }); expect(p.onReopen).toHaveBeenCalledTimes(1);
    state.plan = plan(); view.rerender(<OutlineStep {...p} />); expect(screen.getByLabelText("Part 1 title")).toHaveValue("Harbor 1");
    state.plan = plan(undefined, "accepted"); state.drafting = drafting({ reopenRefusal: { code: "already-drafted", message: "This series already has drafts." }, budgetRefusal: { code: "over-limit", message: "Budget exhausted." } });
    view.rerender(<OutlineStep {...p} />); expect(screen.queryByRole("button", { name: "Edit outline" })).not.toBeInTheDocument();
    expect(screen.getByText("This series already has drafts.")).toBeInTheDocument(); expect(screen.getByText("Budget exhausted.")).toBeInTheDocument();
    await click("Go to Drafts"); expect(p.onNext).toHaveBeenCalledTimes(1); expect(state.mutations.acceptShape).not.toHaveBeenCalled();
  });
  it("reports a refused reopen without navigation", async () => {
    state.plan = plan(undefined, "accepted"); state.drafting = drafting({ canReopenUndraftedOutline: true });
    state.mutations.reopenUndraftedOutline.mockResolvedValue({ ok: false, code: "already-running", message: "Drafts are still being written." });
    const p = props(); render(<OutlineStep {...p} />); await click("Edit outline"); expect(await screen.findByText("Drafts are still being written.")).toBeInTheDocument(); expect(p.onReopen).not.toHaveBeenCalled();
  });
  it("shows cited passage text and provenance from later pages and removes all private content on access loss", async () => {
    const citation = "corpus://corvo/source-one#excerpt-51";
    state.plan = plan([{ ...part(1), excerptCitations: [citation] }, part(2), part(3)]);
    state.pages["source-one"] = { passages: [], hasMore: true, nextCursor: "page-two" };
    state.pages["page-two"] = { passages: [{ _id: "passage-51", citation, text: "Invented tide passage", provenance: "Issue body by sailor" }], hasMore: false, nextCursor: null };
    const p = props(); const view = render(<OutlineStep {...p} />); await click("Draws on 1 passage");
    expect(await screen.findByText("Invented tide passage")).toBeInTheDocument(); expect(screen.getByText("Issue body by sailor")).toBeInTheDocument();
    state.pages["source-one"] = new Error("You don't have access to one of the sources of this series."); view.rerender(<OutlineStep {...p} />);
    expect(screen.queryByText("Invented tide passage")).not.toBeInTheDocument(); expect(screen.queryByLabelText("Part 1 title")).not.toBeInTheDocument();
  });
  it("supports keyboard fields and actions, announces moves, and has no barred interface words", async () => {
    const user = userEvent; render(<OutlineStep {...props()} />);
    screen.getByLabelText("Part 1 title").focus(); await user.keyboard("{End}!"); await user.tab();
    await waitFor(() => expect(state.mutations.updateSlot).toHaveBeenCalledTimes(1)); expect(screen.getByLabelText("Part 1 angle")).toHaveFocus();
    screen.getAllByRole("button", { name: "Move down" })[0].focus(); await user.keyboard("{Enter}"); expect(state.mutations.moveSlot).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Part 1 of 3")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\b(slot|shape|idea|excerpt|campaign|provider|payload|fingerprint|Convex|Clerk)\b/i);
  });
  it("renews both clock subscriptions at lease expiry and waits for an explicit retry", async () => {
    state.cost = cost({ effectiveRunning: true, serverNow: 1000, leaseUntil: 1010,
      latestRun: { runId: "expired-run", kind: "outline", status: "running" } });
    const p = props(); const view = render(<OutlineStep {...p} />);
    await waitFor(() => expect(state.queries.mock.calls.some(([queries]) => queries.cost.args.refreshKey > 0 && queries.drafting.args.refreshKey > 0)).toBe(true));
    expect(state.propose).not.toHaveBeenCalled();
    state.cost = cost({ effectiveRunning: false, serverNow: 1011, leaseUntil: 1010, spentCents: 80,
      latestRun: { runId: "expired-run", kind: "outline", status: "running" } });
    view.rerender(<OutlineStep {...p} />);
    expect(screen.getByText("The outline was interrupted. Try again.")).toBeInTheDocument();
    expect(screen.getByText(/This series has used \$0.80 of its \$5.00 limit/)).toBeInTheDocument();
    await click("Try again"); expect(state.propose).toHaveBeenCalledExactlyOnceWith({ campaignId: "series-campaign" });
  });
  it("explains a live draft run on the accepted outline without offering edits", () => {
    state.plan = plan(undefined, "accepted");
    state.cost = cost({ effectiveRunning: true, serverNow: 1000, leaseUntil: 101000,
      activeRun: { kind: "drafts", status: "running" } });
    state.drafting = drafting({ effectiveRunning: true, reopenRefusal: { code: "already-running", message: "Drafts are already being written." } });
    render(<OutlineStep {...props()} />);
    expect(screen.getByText("Drafts are being written…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit outline" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
  it("moves up once through the server mutation", async () => {
    render(<OutlineStep {...props()} />);
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Move up" })[0]); });
    expect(state.mutations.moveSlot).toHaveBeenCalledExactlyOnceWith({ shapeId: "outline-one", slotId: "row-2", direction: -1 });
  });
  it("protects saved edits after reload with a replacement question", async () => {
    render(<OutlineStep {...props()} />); await click("Propose again");
    expect(screen.getByText("This replaces the outline, including your changes.")).toBeInTheDocument();
    await click("Keep mine"); expect(state.propose).not.toHaveBeenCalled();
  });
  it("uses the draft request refusal before acceptance without blocking an affordable proposal", () => {
    state.drafting = drafting({ refusal: { code: "input-too-large", message: "The draft requests are too large. Use fewer parts." } });
    render(<OutlineStep {...props()} />);
    expect(screen.getByRole("button", { name: "Draft all 3 parts" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Propose again" })).toBeEnabled();
    expect(screen.getByText("The draft requests are too large. Use fewer parts.")).toBeInTheDocument();
  });
  it("calls onAccepted only for a new acceptance, and onNext for read-only navigation", async () => {
    const p = { ...props(), onAccepted: vi.fn().mockResolvedValue(undefined) };
    const view = render(<OutlineStep {...p} />); await click("Draft all 3 parts");
    expect(p.onAccepted).toHaveBeenCalledTimes(1); expect(p.onNext).not.toHaveBeenCalled();
    state.plan = plan(undefined, "accepted"); view.rerender(<OutlineStep {...p} />); await click("Go to Drafts");
    expect(p.onNext).toHaveBeenCalledTimes(1); expect(p.onAccepted).toHaveBeenCalledTimes(1);
  });
  it.each(["move", "proposal"])("flushes every dirty field by stable id before %s", async action => {
    render(<OutlineStep {...props()} />); edit("Part 1 angle", "First angle"); edit("Part 3 title", "Third title");
    if (action === "move") await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Move down" })[0]); });
    else { await click("Propose again"); await click("Replace"); }
    expect(state.mutations.updateSlot.mock.calls).toEqual([
      [{ shapeId: "outline-one", slotId: "row-1", angle: "First angle" }],
      [{ shapeId: "outline-one", slotId: "row-3", title: "Third title" }],
    ]);
    const actionCall = action === "move" ? state.mutations.moveSlot : state.propose;
    expect(state.mutations.updateSlot.mock.invocationCallOrder[1]).toBeLessThan(actionCall.mock.invocationCallOrder[0]);
  });
  it("retains a changed angle and its server error when it exceeds 600 characters", async () => {
    state.mutations.updateSlot.mockRejectedValue(new Error("Part 1 angle must be at most 600 characters."));
    render(<OutlineStep {...props()} />); edit("Part 1 angle", "a".repeat(601)); await click("Draft all 3 parts");
    expect(await screen.findByText("Part 1 angle must be at most 600 characters.")).toBeInTheDocument();
    expect(screen.getByLabelText("Part 1 angle")).toHaveValue("a".repeat(601)); expect(screen.getByText("601 of 600 characters")).toBeInTheDocument();
    expect(state.mutations.acceptShape).not.toHaveBeenCalled();
  });
  it.each(["unmount", "access loss"])("stops acceptance if %s occurs during a field save", async kind => {
    const save = deferred<{ updated: boolean }>(); state.mutations.updateSlot.mockReturnValue(save.promise);
    const p = props(); const view = render(<OutlineStep {...p} />); edit("Part 1 title", "Pending title");
    fireEvent.click(screen.getByRole("button", { name: "Draft all 3 parts" })); await waitFor(() => expect(state.mutations.updateSlot).toHaveBeenCalledTimes(1));
    if (kind === "unmount") view.unmount(); else { state.cost = new Error("You don't have access to one of the sources of this series."); view.rerender(<OutlineStep {...p} />); }
    await act(async () => { save.resolve({ updated: true }); }); expect(state.mutations.acceptShape).not.toHaveBeenCalled(); expect(p.onNext).not.toHaveBeenCalled();
  });
  it("does not deadlock when onAccepted asks the frame to flush again", async () => {
    const p = props(); p.onAccepted = vi.fn(async () => { const guard = vi.mocked(p.registerBeforeNavigate!).mock.calls.at(-1)?.[0]; expect(await guard?.()).toBe(true); });
    render(<OutlineStep {...p} />); edit("Part 1 title", "Latest title"); await click("Draft all 3 parts");
    expect(p.onAccepted).toHaveBeenCalledTimes(1); expect(state.mutations.updateSlot).toHaveBeenCalledTimes(1);
  });
  it("contains untrusted diagnostics and unregisters navigation on unmount", async () => {
    state.mutations.updateSlot.mockRejectedValue(new Error("private server diagnostic")); const p = props(); const view = render(<OutlineStep {...p} />);
    edit("Part 1 title", "My title"); fireEvent.blur(screen.getByLabelText("Part 1 title")); expect(await screen.findByText("The outline could not be saved. Try again.")).toBeInTheDocument();
    expect(screen.queryByText("private server diagnostic")).not.toBeInTheDocument(); view.unmount(); expect(p.registerBeforeNavigate).toHaveBeenLastCalledWith(null);
  });
});


describe("Outline navigation lifecycle", () => {
  it.each(["loading", "inaccessible"])("allows leaving a clean %s outline and offers Back to Sources", async mode => {
    if (mode === "loading") { state.plan = undefined; state.cost = undefined; }
    else state.cost = cost({ refusal: { code: "source-access-denied", message: "Source access was removed." } });
    const p = props(); render(<OutlineStep {...p} />);
    const guard = vi.mocked(p.registerBeforeNavigate!).mock.calls.at(-1)?.[0];
    expect(await guard?.()).toBe(true);
    await click("Back to Sources"); expect(p.onBack).toHaveBeenCalledTimes(1);
  });
  it("keeps fields editable during blur saves and flushes newer edits before navigation", async () => {
    const save = deferred<{ updated: boolean }>(); state.mutations.updateSlot.mockReturnValueOnce(save.promise);
    const p = props(); render(<OutlineStep {...p} />);
    edit("Part 1 title", "First revision"); fireEvent.blur(screen.getByLabelText("Part 1 title"));
    expect(screen.getByLabelText("Part 1 title")).toBeEnabled();
    edit("Part 1 title", "Second revision");
    let leaving!: Promise<boolean>;
    await act(async () => { const guard = vi.mocked(p.registerBeforeNavigate!).mock.calls.at(-1)?.[0]; leaving = guard!(); });
    await act(async () => { save.resolve({ updated: true }); expect(await leaving).toBe(true); });
    expect(state.mutations.updateSlot).toHaveBeenLastCalledWith({ shapeId: "outline-one", slotId: "row-1", title: "Second revision" });
    expect(screen.getByLabelText("Part 1 title")).toHaveValue("Second revision");
  });
  it("drops private edits after access loss and does not restore them when access returns", () => {
    const p = props(); const view = render(<OutlineStep {...p} />); edit("Part 1 title", "Private unsaved wording");
    state.cost = cost({ refusal: { code: "source-access-denied", message: "Source access was removed." } });
    view.rerender(<OutlineStep {...p} />);
    state.cost = cost(); view.rerender(<OutlineStep {...p} />);
    expect(screen.getByLabelText("Part 1 title")).toHaveValue("Harbor 1");
  });
  it("reports navigation separately after successful outline acceptance", async () => {
    const p = props(); vi.mocked(p.onNext).mockRejectedValue(new Error("step failed"));
    render(<OutlineStep {...p} />); await click("Draft all 3 parts");
    expect(state.mutations.acceptShape).toHaveBeenCalledTimes(1);
    expect(screen.getByText("This step could not be saved. Try again.")).toBeInTheDocument();
    expect(screen.queryByText("The outline could not be saved. Try again.")).not.toBeInTheDocument();
  });
});

it("ignores an accepted response if the step unmounts before acceptance completes", async () => {
  const accepted = deferred<{ ok: true }>(); state.mutations.acceptShape.mockReturnValue(accepted.promise);
  const p = props(); const view = render(<OutlineStep {...p} />);
  await click("Draft all 3 parts"); view.unmount();
  await act(async () => { accepted.resolve({ ok: true }); });
  expect(p.onNext).not.toHaveBeenCalled();
});

it("treats our own proposal as progress during a double click and shows angle guidance", async () => {
  const waiting = deferred<{ ok: true }>();
  state.propose.mockReturnValueOnce(waiting.promise);
  state.plan = plan([part(1, ""), part(2, "")]);
  const p = props(); const view = render(<OutlineStep {...p} />);
  const propose = screen.getByRole("button", { name: "Propose an outline" });
  await act(async () => { fireEvent.click(propose); fireEvent.click(propose); });
  const refusal = { code: "already-running", message: "An outline is already being written." };
  state.cost = cost({ effectiveRunning: true, refusal });
  state.drafting = drafting({ effectiveRunning: true, refusal });
  view.rerender(<OutlineStep {...p} />);
  expect(state.propose).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Writing an outline of 2 parts…")).toBeInTheDocument();
  expect(screen.queryByText(refusal.message)).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  await act(async () => { waiting.resolve({ ok: true }); });
  state.cost = cost(); state.drafting = drafting(); state.plan = plan();
  view.rerender(<OutlineStep {...p} />);
  expect(screen.getByLabelText("Part 1 angle")).toHaveAccessibleDescription(/One or two sentences/);
});
