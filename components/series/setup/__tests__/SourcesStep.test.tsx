import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SourcesStep } from "../SourcesStep";
import type { SetupStepProps } from "../SeriesSetup";

const state = vi.hoisted(() => ({
  sources: [] as unknown[], sourceError: false as boolean | string, loading: false,
  pages: {} as Record<string, unknown>, pageError: false,
  importIssue: vi.fn(), attachSource: vi.fn(), queries: vi.fn(),
}));
vi.mock("convex/react", () => ({
  useAction: () => state.importIssue,
  useMutation: () => state.attachSource,
  useQueries: (queries: Record<string, { query: Parameters<typeof getFunctionName>[0]; args: { cursor?: string } }>) => {
    state.queries(queries);
    return Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key,
      getFunctionName(query) === "seriesSources:listSources"
        ? state.sourceError ? new Error(typeof state.sourceError === "string" ? state.sourceError : "private source diagnostic") : state.loading ? undefined : state.sources
        : state.pageError ? new Error("private passage diagnostic") : state.pages[args.cursor ?? "first"],
    ]));
  },
}));
const url = "https://github.com/example/field-notes/issues/42";
const denied = "You don't have access to one of the sources of this series.";
const source = (overrides = {}) => ({
  sourceId: "source-one", kind: "GitHub issue", label: "example/field-notes #42 · Harbor observations",
  title: "Harbor observations", repo: "example/field-notes", issueNumber: 42,
  commentCount: 14, commentsKept: 14, cut: null, passageCount: 86,
  eligiblePassageCount: 83, localPathExcludedCount: 3, ...overrides,
});
const imported = { ok: true, sourceId: "source-one", repo: "example/field-notes", issueNumber: 42,
  title: "Harbor observations", commentCount: 14, commentsKept: 14, passageCount: 86, cut: null };
const passage = (n: number, reason?: string) => ({ _id: `passage-${n}`, text: `Invented harbor observation ${n}`,
  provenance: `${n === 1 ? "Issue body" : `Comment ${n}`} by octo-dev on 2026-12-01`,
  eligibility: reason ? { eligible: false, reason } : { eligible: true }, exclusion: "local-path" });
const props = () => ({ setup: { campaignId: "series-campaign", series: { _id: "series-one" },
  basics: { title: "Harbor observations", brandId: "corvo", partCount: 5, brandLocked: false, partCountLocked: false },
  step: "sources", voice: { state: "not-set-up" }, account: null },
  onNext: vi.fn().mockResolvedValue(undefined), onBack: vi.fn().mockResolvedValue(undefined), modelActionsDisabled: true,
}) as unknown as SetupStepProps;
async function add() {
  fireEvent.change(screen.getByLabelText("GitHub issue link"), { target: { value: url } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Add source" })); });
}
beforeEach(() => {
  state.sources = []; state.sourceError = false; state.pageError = false; state.loading = false; state.pages = {};
  state.importIssue.mockReset().mockResolvedValue(imported);
  state.attachSource.mockReset().mockResolvedValue(null); state.queries.mockClear();
});

describe("Sources setup", () => {
  it("shows the empty reason and checks links before calling the server", () => {
    render(<SourcesStep {...props()} />);
    expect(screen.getByText("No sources yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(screen.getByText("Add a source to continue.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("GitHub issue link"), { target: { value: "https://github.com/example/field-notes/pull/42" } });
    expect(screen.getByRole("alert")).toHaveTextContent("That is not a GitHub issue link.");
    expect(screen.getByRole("button", { name: "Add source" })).toBeDisabled();
    expect(state.importIssue).not.toHaveBeenCalled();
  });
  it("imports using the series brand, then attaches using its campaign, and shows server counts", async () => {
    let finish!: (value: typeof imported) => void;
    state.importIssue.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<SourcesStep {...props()} />); await add();
    expect(screen.getByRole("status")).toHaveTextContent("Reading the issue and its comments…");
    expect(screen.getByLabelText("GitHub issue link")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add source" })).toBeDisabled();
    expect(state.importIssue).toHaveBeenCalledWith({ brandId: "corvo", url });
    await act(async () => { finish(imported); });
    expect(state.attachSource).toHaveBeenCalledWith({ campaignId: "series-campaign", sourceId: "source-one" });
    state.sources = [source()]; view.rerender(<SourcesStep {...props()} />);
    expect(screen.getByText("example/field-notes #42")).toBeInTheDocument();
    expect(screen.getByText("Harbor observations")).toBeInTheDocument();
    expect(screen.getByText("Issue and 14 comments · 86 passages found")).toBeInTheDocument();
    expect(screen.getByText("3 passages mention file paths on your computer. They are not sent to the drafting model.")).toBeInTheDocument();
  });
  it.each([
    ["not-an-issue-link", "That is not a GitHub issue link. It should look like https://github.com/owner/repo/issues/42."],
    ["pull-request", "That number is a pull request. Paste an issue link."],
    ["no-access", "You don't have access to import from example/field-notes."],
    ["not-set-up", "GitHub sources are not set up on this server."],
    ["cannot-read", "Resonate could not read example/field-notes. Check that the source token can read that repository and that the issue exists."],
    ["moved", "GitHub answered with a redirect for example/field-notes. Paste the issue's current link."],
    ["rate-limited", "GitHub is limiting requests right now. Try again in a few minutes."],
    ["timed-out", "GitHub took too long to answer. Try again."],
    ["secret-found", "Comment 4 by octo-dev contains what looks like an access key."],
  ])("shows the %s refusal unchanged and keeps the link", async (reason, message) => {
    state.importIssue.mockResolvedValue({ ok: false, reason, message });
    render(<SourcesStep {...props()} />); await add();
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText("GitHub issue link")).toHaveValue(url);
    expect(state.attachSource).not.toHaveBeenCalled();
    expect(screen.queryByText("Harbor observations")).not.toBeInTheDocument();
  });
  it("keeps a read source after a ten-source refusal and retries only attachment", async () => {
    state.attachSource.mockRejectedValueOnce(new Error("[server wrapper] A series can draw on up to ten sources. Called by client"));
    const view = render(<SourcesStep {...props()} />); await add();
    expect(await screen.findByText("Read, but not added to this series.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("A series can draw on up to ten sources.");
    expect(screen.getByLabelText("GitHub issue link")).toHaveValue(url);
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(state.attachSource).toHaveBeenCalledTimes(2));
    expect(state.importIssue).toHaveBeenCalledTimes(1);
    state.sources = [source()]; view.rerender(<SourcesStep {...props()} />);
    expect(screen.queryByText("Read, but not added to this series.")).not.toBeInTheDocument();
  });
  it.each([
    ["comments", 37, "Only the first 100 comments were read. 37 later comments were left out."],
    ["size", 9, "This thread is long. The last 9 comments were left out."],
    ["time", 20, "GitHub was slow. 20 comments were left out; add the link again to retry."],
  ])("explains the %s cut using stored facts", (by, commentsLeftOut, copy) => {
    state.sources = [source({ cut: { by, commentsLeftOut }, commentsKept: by === "comments" ? 100 : 14 })];
    render(<SourcesStep {...props()} />); expect(screen.getByText(copy)).toBeInTheDocument();
  });
  it("keeps source order and individual counts, omitting path copy when none were excluded", async () => {
    const view = render(<SourcesStep {...props()} />); await add();
    state.sources = [source()]; view.rerender(<SourcesStep {...props()} />);
    state.importIssue.mockResolvedValue({ ...imported, sourceId: "source-two", issueNumber: 43 }); await add();
    state.sources = [source(), source({ sourceId: "source-two", issueNumber: 43, title: "Evening tide", commentsKept: 0, commentCount: 0, passageCount: 12, localPathExcludedCount: 0 })];
    view.rerender(<SourcesStep {...props()} />);
    const rows = within(screen.getByRole("list", { name: "Sources" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("example/field-notes #42"); expect(rows[1]).toHaveTextContent("example/field-notes #43");
    expect(rows[1]).toHaveTextContent("Issue · 12 passages found"); expect(rows[1]).not.toHaveTextContent("file paths");
  });
  it("uses live eligibility counts, independent of preview, path exclusions and voice", async () => {
    state.sources = [source({ eligiblePassageCount: 0, localPathExcludedCount: 0 })];
    const p = props(); const view = render(<SourcesStep {...p} />);
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(screen.getByText("None of the passages in these sources can be used. Add another source.")).toBeInTheDocument();
    state.sources = [source({ eligiblePassageCount: 1 })]; view.rerender(<SourcesStep {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(p.onNext).toHaveBeenCalledTimes(1));
  });
  it("reviews attributed read-only passages using live reasons, and pages beyond 1,000", async () => {
    state.sources = [source({ passageCount: 1051 })];
    for (let page = 0; page < 22; page++) state.pages[page ? `cursor-${page}` : "first"] = {
      passages: Array.from({ length: page === 21 ? 1 : 50 }, (_, i) => passage(page * 50 + i + 1,
        page === 0 ? ["local-path", "internal", "not-accepted", "secret"][i] : undefined)),
      nextCursor: page < 21 ? `cursor-${page + 1}` : null, hasMore: page < 21,
    };
    render(<SourcesStep {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Review passages" }));
    expect(screen.getByText("Issue body by octo-dev on 2026-12-01")).toBeInTheDocument();
    for (const copy of ["mentions a file path", "internal material", "not accepted", "contains a secret"]) expect(screen.getByText(`Not sent to the drafting model: ${copy}`)).toBeInTheDocument();
    expect(screen.getAllByText("Not sent to the drafting model: mentions a file path")).toHaveLength(1);
    expect(screen.queryByRole("textbox", { name: /passage/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit|split|merge|accept/i })).not.toBeInTheDocument();
    for (let n = 1; n <= 21; n++) fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getByText("Invented harbor observation 1051")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
    expect(state.queries.mock.lastCall?.[0]).toEqual(expect.objectContaining({ sources: expect.objectContaining({ args: { campaignId: "series-campaign" } }) }));
    const pageArgs = Object.values(state.queries.mock.lastCall?.[0] ?? {}).map(q => (q as { args: unknown }).args);
    expect(pageArgs).toContainEqual({ campaignId: "series-campaign", sourceId: "source-one", cursor: "cursor-21" });
  }, 15_000); // Render all 22 pages under CI coverage.
  it("keeps size refusals distinct from access loss without exposing diagnostic text", async () => {
    const error = "Private detail. These sources are too large to read together. Remove a source or use a shorter one, then try again.";
    state.attachSource.mockRejectedValueOnce(new Error(error));
    const view = render(<SourcesStep {...props()} />);
    await add();
    expect(await screen.findByRole("alert")).toHaveTextContent(/too large/);
    state.sourceError = error;
    view.rerender(<SourcesStep {...props()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/too large/);
    expect(screen.getByRole("alert")).not.toHaveTextContent(/Private detail|access/);
    expect(screen.queryByLabelText("GitHub issue link")).not.toBeInTheDocument();
  });
  it.each(["list", "page", "attach"])("clears all private rows and previews after a %s access refusal", async kind => {
    state.sources = [source()]; state.pages.first = { passages: [passage(1)], nextCursor: "next", hasMore: true };
    const view = render(<SourcesStep {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Review passages" }));
    expect(screen.getByText("Invented harbor observation 1")).toBeInTheDocument();
    if (kind === "list") state.sourceError = true;
    if (kind === "page") {
      state.pages.next = new Error("private next-page diagnostic");
      fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    }
    if (kind === "attach") { state.attachSource.mockRejectedValue(new Error(denied)); await add(); }
    view.rerender(<SourcesStep {...props()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(denied);
    for (const text of ["example/field-notes #42", "Harbor observations", "Invented harbor observation 1", "private source diagnostic", "private passage diagnostic"]) expect(screen.queryByText(text)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("GitHub issue link")).not.toBeInTheDocument();
  });
  it("updates open previews and Continue when a passage is reclassified", () => {
    state.sources = [source({ eligiblePassageCount: 1, localPathExcludedCount: 0 })];
    state.pages.first = { passages: [passage(1)], nextCursor: null, hasMore: false };
    const p = props(); const view = render(<SourcesStep {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Review passages" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    expect(screen.queryByText(/Not sent to the drafting model/)).not.toBeInTheDocument();
    state.sources = [source({ eligiblePassageCount: 0, localPathExcludedCount: 0 })];
    state.pages.first = { passages: [passage(1, "internal")], nextCursor: null, hasMore: false };
    view.rerender(<SourcesStep {...p} />);
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(screen.getByText("Not sent to the drafting model: internal material")).toBeInTheDocument();
  });
  it.each(["unmount", "access refusal"])("cancels a pending import on %s before it can attach", async kind => {
    let finish!: (value: typeof imported) => void;
    state.importIssue.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const p = props(); const view = render(<SourcesStep {...p} />); await add();
    if (kind === "unmount") view.unmount();
    else { state.sourceError = true; view.rerender(<SourcesStep {...p} />); }
    await act(async () => { finish(imported); });
    expect(state.attachSource).not.toHaveBeenCalled();
  });
  it("recovers without a stale reading state when access returns after a cancelled import", async () => {
    let finish!: (value: typeof imported) => void;
    state.importIssue.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const p = props(); const view = render(<SourcesStep {...p} />); await add();
    state.sourceError = true; view.rerender(<SourcesStep {...p} />);
    await act(async () => { finish(imported); });
    state.sourceError = false; view.rerender(<SourcesStep {...p} />);
    expect(screen.queryByText("Reading the issue and its comments…")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add source" })).toBeEnabled();
    expect(state.attachSource).not.toHaveBeenCalled();
    await add(); expect(state.attachSource).toHaveBeenCalledTimes(1);
  });
  it("does not attach an import that completes after leaving or going Back", async () => {
    let finish!: (value: typeof imported) => void;
    state.importIssue.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const p = props(); const view = render(<SourcesStep {...p} />); await add();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(p.onBack).toHaveBeenCalledTimes(1)); view.unmount();
    await act(async () => { finish(imported); }); expect(state.attachSource).not.toHaveBeenCalled();
    render(<SourcesStep {...props()} />);
    expect(screen.getByText("No sources yet")).toBeInTheDocument();
    expect(screen.queryByText("Harbor observations")).not.toBeInTheDocument();
  });
  it("contains unexpected server diagnostics", async () => {
    state.importIssue.mockRejectedValue(new Error("private raw diagnostic"));
    render(<SourcesStep {...props()} />); await add();
    expect(await screen.findByRole("alert")).toHaveTextContent("The source could not be added. Try again.");
    expect(screen.queryByText("private raw diagnostic")).not.toBeInTheDocument();
  });
  it("supports keyboard add, review, paging and continue with announced messages", async () => {
    const user = userEvent; const p = props(); const view = render(<SourcesStep {...p} />);
    await user.tab(); expect(screen.getByLabelText("GitHub issue link")).toHaveFocus();
    await user.paste(url); await user.tab(); await user.keyboard("{Enter}");
    await waitFor(() => expect(state.attachSource).toHaveBeenCalledTimes(1));
    state.sources = [source()]; state.pages.first = { passages: [passage(1)], nextCursor: "next", hasMore: true };
    state.pages.next = { passages: [passage(2)], nextCursor: null, hasMore: false };
    view.rerender(<SourcesStep {...p} />);
    await user.tab(); expect(screen.getByLabelText("GitHub issue link")).toHaveFocus();
    await user.tab(); expect(screen.getByRole("button", { name: "Review passages" })).toHaveFocus(); await user.keyboard("{Enter}");
    await user.tab(); expect(screen.getByRole("button", { name: "Show more" })).toHaveFocus(); await user.keyboard("{Enter}");
    expect(screen.getByText("Invented harbor observation 2")).toBeInTheDocument();
    // Focus returns to the review control when the final paging button disappears.
    expect(screen.getByRole("button", { name: "Hide passages" })).toHaveFocus();
    await user.tab(); await user.tab(); expect(screen.getByRole("button", { name: "Continue" })).toHaveFocus(); await user.keyboard("{Enter}");
    await waitFor(() => expect(p.onNext).toHaveBeenCalledTimes(1));
  });
});
