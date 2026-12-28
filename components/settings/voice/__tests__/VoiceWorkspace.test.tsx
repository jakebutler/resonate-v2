import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { VoiceWorkspace, safeReturnPath } from "../VoiceWorkspace";

const state = vi.hoisted(() => ({
  granted: true, loading: false, failLoad: false,
  rows: [] as Record<string, unknown>[],
  profile: null as Record<string, unknown> | null,
  mutate: vi.fn(), push: vi.fn(), compared: undefined as unknown,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: state.push }) }));
vi.mock("convex/react", () => ({
  useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) => (args: unknown) => state.mutate(getFunctionName(ref), args),
  useAction: (ref: Parameters<typeof getFunctionName>[0]) => (args: unknown) => state.mutate(getFunctionName(ref), args),
  useQueries: () => ({ state: state.compared }),
  useQuery: (ref: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === "skip" || state.loading) return undefined;
    const path = getFunctionName(ref);
    if (state.failLoad && path === "voice:listForBrand") throw new Error("private diagnostic");
    if (path === "accessGrants:myGrants") return { grants: state.granted ? [{ capability: "voice:edit", scope: "corvo" }] : [] };
    if (path === "voice:listForBrand") return state.rows;
    if (path === "voice:getProfile") return state.profile;
    return undefined;
  },
}));
const revision = (version: number) => ({ version, name: "Harbor notes", markdown: `Invented harbor text ${version}`, savedAt: 1797033600000, savedBy: "fictional" });
function withVoice(version = 1, chosen = false) {
  state.rows = [{ profileId: "voice-one", brandId: "corvo", name: "Harbor notes", version, chosen, savedAt: 1797033600000 }];
  state.profile = { ...state.rows[0], markdown: revision(version).markdown, versions: Array.from({length: version}, (_, i) => revision(i + 1)) };
}
/** What reaches the browser in production: the text of the error is gone, its data is not. */
const redacted = <T extends Error>(error: T) => Object.assign(error, { message: "[CONVEX M(voice:saveProfile)] [Request ID: 0a1b2c3d] Server Error\n  Called by client" });
const refused = (message: string) => redacted(new ConvexError({ code: "FEED_REFUSED", message }));
function deferred<T>() {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>((done) => { resolve = done; }), resolve: (value: T) => resolve(value) };
}
async function open() { fireEvent.click(screen.getByRole("button", { name: "Harbor notes", exact: true })); }
beforeEach(() => {
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.releasePointerCapture = () => {};
  HTMLElement.prototype.scrollIntoView = () => {};
  state.granted = true; state.loading = false; state.failLoad = false; state.rows = []; state.profile = null; state.compared = undefined; state.mutate.mockReset(); state.push.mockReset(); });
describe("Voice workspace", () => {
  it("has a safe return path and defaults to the first brand", () => {
    expect(safeReturnPath("/series/new?id=abc")).toBe("/series/new?id=abc");
    for (const path of ["https://example.com", "//example.com", "/\\example.com", "/\n/example.com"]) expect(safeReturnPath(path)).toBeUndefined();
    render(<VoiceWorkspace returnTo="/series/new?id=abc" />);
    expect(screen.getByLabelText("Brand")).toHaveTextContent("Personal");
    expect(screen.getByRole("link", { name: "Back to series setup" })).toHaveAttribute("href", "/series/new?id=abc");
    expect(screen.queryByText("Start from Jake Butler, personal")).not.toBeInTheDocument();
  });
  it("offers explicit setup for Corvo, and never chooses during setup", async () => {
    state.mutate.mockResolvedValue("voice-one");
    render(<VoiceWorkspace initialBrand="corvo" />);
    expect(screen.getByText("No voice set up yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start from Jake Butler, personal" }));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledWith("voice:addStartingChoice", {brandId:"corvo", key:"voice-jake-personal"}));
    expect(state.mutate).toHaveBeenCalledTimes(1);
  });
  it("writes a new voice with no implicit choice", async () => {
    withVoice(); state.rows = []; state.mutate.mockResolvedValue("voice-one");
    render(<VoiceWorkspace initialBrand="corvo" />);
    fireEvent.click(screen.getByRole("button", {name:"Write a voice"}));
    fireEvent.change(screen.getByLabelText("Name"), {target:{value:"Harbor notes"}});
    fireEvent.change(screen.getByLabelText("Voice text"), {target:{value:"Invented harbor text 1"}});
    fireEvent.click(screen.getByRole("button", {name:"Save", exact:true}));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledWith("voice:createProfile", {brandId:"corvo", name:"Harbor notes", markdown:"Invented harbor text 1"}));
    expect(await screen.findByRole("heading", {name:"Versions"})).toBeInTheDocument();
  });
  it("edits against the loaded version, disables unchanged saves and cancels", async () => {
    withVoice(); state.mutate.mockResolvedValue(2);
    render(<VoiceWorkspace initialBrand="corvo" />); await open();
    expect(screen.getByLabelText("Voice text")).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", {name:"Edit", exact:true}));
    expect(screen.getByRole("textbox", {name:"Name"})).toHaveFocus();
    expect(screen.getByRole("button", {name:"Save", exact:true})).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Voice text"), {target:{value:"Invented changed text"}});
    fireEvent.click(screen.getByRole("button", {name:"Cancel", exact:true}));
    expect(document.activeElement?.tagName).toBe("H2");
    expect(screen.getByLabelText("Voice text")).toHaveValue("Invented harbor text 1");
    fireEvent.click(screen.getByRole("button", {name:"Edit", exact:true}));
    fireEvent.change(screen.getByLabelText("Voice text"), {target:{value:"Invented changed text"}});
    fireEvent.click(screen.getByRole("button", {name:"Save", exact:true}));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledWith("voice:saveProfile", {profileId:"voice-one", expectedVersion:1, name:"Harbor notes", markdown:"Invented changed text"}));
    expect(await screen.findByText("Saved as version 2.")).toBeInTheDocument();
  });
  it("keeps stale unsaved text across live updates until Reload", async () => {
    withVoice(); state.mutate.mockRejectedValue(refused("This voice was changed somewhere else. Reload to see the latest version."));
    const view = render(<VoiceWorkspace initialBrand="corvo" />); await open();
    fireEvent.click(screen.getByRole("button", {name:"Edit", exact:true}));
    fireEvent.change(screen.getByLabelText("Voice text"), {target:{value:"Unsaved invented text"}});
    withVoice(2); view.rerender(<VoiceWorkspace initialBrand="corvo" />);
    fireEvent.click(screen.getByRole("button", {name:"Save", exact:true}));
    expect(await screen.findByRole("button", {name:"Reload", exact:true})).toBeInTheDocument();
    expect(screen.getByLabelText("Voice text")).toHaveValue("Unsaved invented text");
    fireEvent.click(screen.getByRole("button", {name:"Reload", exact:true}));
    expect(screen.getByLabelText("Voice text")).toHaveValue("Invented harbor text 2");
  });
  it("shows server validation next to the field", async () => {
    withVoice(); state.mutate.mockRejectedValue(refused("Use 40,000 characters or fewer for this voice."));
    render(<VoiceWorkspace initialBrand="corvo" />); await open();
    fireEvent.click(screen.getByRole("button", {name:"Edit", exact:true}));
    fireEvent.change(screen.getByLabelText("Voice text"), {target:{value:"changed"}});
    fireEvent.click(screen.getByRole("button", {name:"Save", exact:true}));
    await waitFor(() => expect(screen.getByLabelText("Voice text")).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByLabelText("Voice text")).toHaveAccessibleDescription("Markdown source. Use 40,000 characters or fewer for this voice.");
  });
  it.each([
    [refused("Use a name of 80 characters or fewer."), "Name", "80 characters or fewer. Use a name of 80 characters or fewer."],
    [refused("A voice with that name already exists for this brand."), "Name", "80 characters or fewer. A voice with that name already exists for this brand."],
    [refused("Add some text for this voice."), "Voice text", "Markdown source. Add some text for this voice."],
  ])("gives the right reason beside its field when the server only sends data: %#", async (error, label, description) => {
    withVoice(); state.mutate.mockRejectedValue(error);
    render(<VoiceWorkspace initialBrand="corvo" />); await open();
    fireEvent.click(screen.getByRole("button", {name:"Edit", exact:true}));
    fireEvent.change(screen.getByLabelText("Voice text"), {target:{value:"changed"}});
    fireEvent.click(screen.getByRole("button", {name:"Save", exact:true}));
    await waitFor(() => expect(screen.getByRole("textbox", {name:label})).toHaveAccessibleDescription(description));
  });
  it.each([
    [refused("This voice belongs to a different brand."), "This voice belongs to a different brand."],
    [redacted(new ConvexError({ code: "GRANT_REQUIRED", capability: "voice:edit" })), "Changing a voice needs access that is set on the server."],
    // Nobody wrote these words for the owner, so they are not shown.
    [redacted(new Error("Voice not found.")), "This change could not be saved. Try again."],
  ])("says why a voice could not be chosen: %#", async (error, words) => {
    withVoice(); state.mutate.mockRejectedValue(error);
    render(<VoiceWorkspace initialBrand="corvo" />); await open();
    fireEvent.click(screen.getByRole("button", {name:"Use this voice for Corvo Labs"}));
    expect(await screen.findByText(words)).toBeVisible();
    expect(screen.queryByText(/Server Error/)).toBeNull();
  });
  it("makes a replacement choice explicit", async () => {
    withVoice(); state.rows.push({ ...state.rows[0], profileId:"voice-two", name:"Meadow notes", chosen:true }); state.mutate.mockResolvedValue(null);
    render(<VoiceWorkspace initialBrand="corvo" />); await open();
    fireEvent.click(screen.getByRole("button", {name:"Use this voice for Corvo Labs instead of Meadow notes"}));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledWith("voice:chooseVoice", {brandId:"corvo", profileId:"voice-one"}));
  });
  it("views earlier versions read-only and restores as a new version", async () => {
    withVoice(3); state.mutate.mockResolvedValue(4);
    render(<VoiceWorkspace initialBrand="corvo" />); await open();
    fireEvent.click(screen.getByRole("button", {name:"View version 1"}));
    expect(screen.getByLabelText("Voice text")).toHaveValue("Invented harbor text 1");
    expect(screen.getByLabelText("Voice text")).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", {name:"Restore this version"}));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledWith("voice:saveProfile", {profileId:"voice-one", expectedVersion:3, name:"Harbor notes", markdown:"Invented harbor text 1"}));
    expect(await screen.findByText("Saved as version 4.")).toBeInTheDocument();
  });
  it.each(["the text", "the answer"])("shows the version that suggestions were saved as when %s comes first, and keeps comparing away from other texts", async (first) => {
    withVoice(3);
    const quotes = [1, 2].map((day) => ({ text: "I stood on the pier.", sentAt: Date.UTC(2026, 0, day, 18), url: null }));
    state.compared = { refusal: null, posts: 6, since: 1, cost: null, latest: null, result: {
      runId: "run", version: 3, comparedAt: 1, posts: 6, from: 1, to: 2, outdated: 0, suggestions: [{ id: "1", find: "", text: "Open with a place.", why: "Posts do.", quotes }] } };
    const view = render(<VoiceWorkspace initialBrand="corvo" />); await open();
    fireEvent.click(screen.getByRole("checkbox", { name: "Add Open with a place." }));
    fireEvent.click(screen.getByRole("button", { name: "Edit", exact: true }));
    expect(screen.queryByRole("heading", { name: "Compare with your posts" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "View version 1" }));
    expect(screen.queryByRole("heading", { name: "Compare with your posts" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to current version" }));
    expect(screen.getByRole("checkbox", { name: "Add Open with a place." })).toBeChecked();
    const textArrives = () => {
      withVoice(4); state.compared = { refusal: null, posts: 6, since: 1, cost: null, latest: null, result: null };
      act(() => view.rerender(<VoiceWorkspace initialBrand="corvo" />));
    };
    const answer = deferred<{ version: number }>(); state.mutate.mockReturnValue(answer.promise);
    fireEvent.click(screen.getByRole("button", { name: "Save 1 change as version 4" }));
    expect(state.mutate).toHaveBeenCalledWith("voiceComparison:save", { runId: "run", ids: ["1"] });
    expect(screen.getByRole("button", { name: "Edit", exact: true })).toBeDisabled();
    if (first === "the text") {
      textArrives();
      expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
    }
    await act(async () => answer.resolve({ version: 4 }));
    if (first === "the answer") {
      expect(screen.getByRole("status", { name: "Loading voices" })).toBeInTheDocument();
      textArrives();
    }
    expect(screen.getByText("Saved as version 4. The version before it is in the list below.")).toBeInTheDocument();
    expect(screen.getByLabelText("Voice text")).toHaveValue("Invented harbor text 4");
    // Changed in another tab: what is compared would not be what stands here.
    withVoice(5); view.rerender(<VoiceWorkspace initialBrand="corvo" />);
    expect(screen.queryByRole("heading", { name: "Compare with your posts" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(screen.getByLabelText("Voice text")).toHaveValue("Invented harbor text 5");
    expect(screen.queryByText(/^Saved as version/)).toBeNull();
  });
  it("starts at the comparison of the chosen voice when a link leads there", async () => {
    withVoice(3, true); state.compared = { refusal: null, posts: 6, since: 1, cost: null, latest: null, result: null };
    render(<VoiceWorkspace initialBrand="corvo" openChosen returnTo="/queue?brandId=corvo" />);
    expect(screen.getByRole("link", { name: "Back to Queue" })).toHaveAttribute("href", "/queue?brandId=corvo");
    expect(screen.getByRole("heading", { name: "Compare with your posts" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Edit", exact: true }));
    expect(screen.getByLabelText("Name")).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
    expect(screen.getByRole("heading", { name: "Harbor notes" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Write a voice" }));
    expect(screen.queryByRole("heading", { name: "Harbor notes" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
    expect(screen.queryByRole("heading", { name: "Harbor notes" })).toBeNull();
  });
  it("shows the top of the voice after a save, also when a link led to the comparison", async () => {
    withVoice(3, true);
    state.compared = { refusal: null, posts: 6, since: 1, cost: null, latest: null, result: {
      runId: "run", version: 3, comparedAt: 1, posts: 6, from: 1, to: 2, outdated: 0, suggestions: [{ id: "1", find: "", text: "Open with a place.", why: "Posts do.", quotes: [] }] } };
    render(<VoiceWorkspace initialBrand="corvo" openChosen />);
    state.mutate.mockImplementation(async () => { withVoice(4, true); return { version: 4 }; });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Save 1 change as version 4" }));
    expect(await screen.findByText(/^Saved as version 4/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Harbor notes" })).toHaveFocus();
  });
  it("keeps the voice that a link opened when another one is chosen somewhere else", () => {
    withVoice(3, true); const view = render(<VoiceWorkspace initialBrand="corvo" openChosen />);
    fireEvent.click(screen.getByRole("button", { name: "Edit", exact: true }));
    fireEvent.change(screen.getByLabelText("Voice text"), { target: { value: "Words of an afternoon" } });
    state.rows = [{ ...state.rows[0], chosen: false }, { ...state.rows[0], profileId: "voice-two", name: "Meadow notes", chosen: true }];
    view.rerender(<VoiceWorkspace initialBrand="corvo" openChosen />);
    expect(screen.getByLabelText("Voice text")).toHaveValue("Words of an afternoon");
  });
  it("leaves a failed comparison behind with the version it was for", async () => {
    withVoice(1, true); state.compared = { refusal: null, posts: 6, since: 1, cost: null, latest: null, result: null };
    render(<VoiceWorkspace initialBrand="corvo" openChosen />);
    state.mutate.mockRejectedValueOnce(new Error("private diagnostic"));
    fireEvent.click(screen.getByRole("button", { name: "Compare with my posts" }));
    expect(await screen.findByText(/^That did not work/)).toBeInTheDocument();
    state.mutate.mockResolvedValue(2);
    fireEvent.click(screen.getByRole("button", { name: "Edit", exact: true }));
    fireEvent.change(screen.getByLabelText("Voice text"), { target: { value: "Words of an afternoon" } });
    fireEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(await screen.findByText("Saved as version 2.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Compare with your posts" })).toBeVisible();
    expect(screen.queryByText(/^That did not work/)).toBeNull();
  });
  it("opens nothing by itself when no voice is chosen, or without such a link", () => {
    withVoice(3); const view = render(<VoiceWorkspace initialBrand="corvo" openChosen />);
    expect(screen.queryByRole("heading", { name: "Harbor notes" })).toBeNull();
    view.unmount(); withVoice(3, true); render(<VoiceWorkspace initialBrand="corvo" />);
    expect(screen.queryByRole("heading", { name: "Harbor notes" })).toBeNull();
  });
  it("without the grant shows metadata only even if a cached profile contains text", () => {
    withVoice(3, true); state.granted = false;
    render(<VoiceWorkspace initialBrand="corvo" />);
    expect(screen.getByText("Chosen")).toBeInTheDocument();
    expect(screen.getByText(/Reading or changing a voice needs access/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(/Invented harbor/)).not.toBeInTheDocument();
  });
  it("guards brand changes and links inline and Keep editing preserves text", async () => {
    withVoice(); render(<VoiceWorkspace initialBrand="corvo" returnTo="/series/new?id=abc" />); await open();
    fireEvent.click(screen.getByRole("button", {name:"Edit", exact:true}));
    fireEvent.change(screen.getByLabelText("Voice text"), {target:{value:"Unsaved invented text"}});
    await userEvent.click(screen.getByLabelText("Brand"));
    await userEvent.click(screen.getByRole("option", {name:"Personal", exact:true}));
    expect(screen.getByLabelText("Brand")).toHaveTextContent("Corvo Labs");
    expect(screen.getByRole("button", {name:"Keep editing"})).toHaveFocus();
    fireEvent.click(screen.getByRole("button", {name:"Keep editing"}));
    expect(screen.getByLabelText("Voice text")).toHaveValue("Unsaved invented text");
    fireEvent.click(screen.getByRole("link", {name:"Back to series setup"}));
    expect(state.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", {name:"Discard changes"}));
    expect(state.push).toHaveBeenCalledWith("/series/new?id=abc");
  });
  it("renders a list skeleton while loading", () => {
    state.loading = true; render(<VoiceWorkspace initialBrand="corvo" />);
    expect(screen.getByRole("status", {name:"Loading voices"})).toBeInTheDocument();
    expect(screen.queryByText("No voice set up yet")).not.toBeInTheDocument();
  });
  it("prevents duplicate saves while the request is pending", async () => {
    withVoice();
    let resolveSave!: (version:number) => void;
    state.mutate.mockImplementation(() => new Promise<number>(resolve => {resolveSave = resolve;}));
    render(<VoiceWorkspace initialBrand="corvo" />); await open();
    fireEvent.click(screen.getByRole("button", {name:"Edit", exact:true}));
    fireEvent.change(screen.getByLabelText("Voice text"), {target:{value:"Invented pending text"}});
    fireEvent.click(screen.getByRole("button", {name:"Save", exact:true}));
    expect(screen.getByRole("button", {name:"Save", exact:true})).toBeDisabled();
    expect(screen.getByLabelText("Voice text")).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", {name:"Save", exact:true}));
    expect(state.mutate).toHaveBeenCalledTimes(1);
    resolveSave(2);
    expect(await screen.findByText("Saved as version 2.")).toBeInTheDocument();
  });
  it("removes open text and editing controls when the grant is revoked", async () => {
    withVoice(); const view = render(<VoiceWorkspace initialBrand="corvo" />); await open();
    state.granted = false; view.rerender(<VoiceWorkspace initialBrand="corvo" />);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", {name:"Edit", exact:true})).not.toBeInTheDocument();
    expect(screen.getByText(/Reading or changing a voice needs access/)).toBeInTheDocument();
  });
  it("contains load failures and retries without leaking diagnostics", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    state.failLoad = true; render(<VoiceWorkspace initialBrand="corvo" />);
    expect(screen.getByText("Voices could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText("private diagnostic")).not.toBeInTheDocument();
    state.failLoad = false; fireEvent.click(screen.getByRole("button", {name:"Try again"}));
    expect(screen.getByText("No voice set up yet")).toBeInTheDocument(); log.mockRestore();
  });
});
