import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SeriesSetup } from "@/components/series/setup/SeriesSetup";
import { useQuery, useMutation } from "convex/react";
const mocks = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), start: vi.fn(), save: vi.fn(), step: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace, push: mocks.push }) }));
vi.mock("convex/react", () => ({ useConvexAuth: () => ({ isAuthenticated: true }), useQueries: () => ({sources: []}), useAction: vi.fn(), useQuery: vi.fn(), useMutation: vi.fn() }));
vi.mock("@/convex/_generated/api", () => ({ api: { series: { restore: "restore" }, seriesDrafting: {draftParts: "draftParts"}, githubSources: { importIssue: "importIssue" }, seriesSources: { listSources: "listSources", attachSource: "attachSource" }, seriesSetup: { start: "start", saveBasics: "save", get: "get", setStep: "step" }, publishing: { listChannels: "channels", getNewPostDefaults: "defaults" }, voice: { listForBrand: "voice" } } }));
const data = { series: { _id: "series_1", title: "Lantern", brandId: "corvo", setupStep: "sources" }, campaignId: "campaign_1", step: "sources", basics: { title: "Lantern", brandId: "corvo", partCount: 5, brandLocked: false, partCountLocked: false }, voice: { state: "not-set-up" }, modelActionsDisabled: true, account: null };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.start.mockResolvedValue("series_1"); mocks.save.mockResolvedValue(null); mocks.step.mockResolvedValue(null);
  vi.mocked(useMutation).mockImplementation(((ref: string) => mocks[ref as "start" | "save" | "step"]) as never);
  vi.mocked(useQuery).mockImplementation(((ref: string, args: unknown) => args === "skip" ? undefined : ref === "get" ? data : ref === "defaults" ? { editableBrandIds: ["corvo", "freshproof"], lastCreatedBrandId: null } : []) as never);
});
it("focuses Title and creates no row for an empty visit", () => {
  render(<SeriesSetup />);
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveFocus();
  fireEvent.blur(screen.getByRole("textbox", { name: "Title" }));
  expect(mocks.start).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  expect(screen.getByText(/No voice set up yet for Corvo Labs/)).toBeInTheDocument();
  expect(screen.getByText(/No LinkedIn account is connected/)).toBeInTheDocument();
});
it("deduplicates overlapping initial saves and replaces the URL", async () => {
  vi.mocked(useQuery).mockImplementation(((ref: string, args: unknown) => args === "skip" ? undefined : ref === "get" ? { ...data, step: "basics" } : ref === "defaults" ? { editableBrandIds: ["corvo"], lastCreatedBrandId: null } : []) as never);
  let resolve!: (value: string) => void;
  mocks.start.mockReturnValue(new Promise<string>(r => { resolve = r; }));
  render(<SeriesSetup />);
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Lantern" } });
  fireEvent.blur(screen.getByRole("textbox", { name: "Title" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await act(async () => { resolve("series_1"); });
  await waitFor(() => expect(mocks.step).toHaveBeenCalledWith({ seriesId: "series_1", step: "sources" }));
  expect(mocks.start).toHaveBeenCalledTimes(1);
  expect(mocks.start).toHaveBeenCalledWith({ brandId: "corvo", title: "Lantern", partCount: 5 });
  expect(mocks.replace).toHaveBeenCalledWith("/series/new?id=series_1", { scroll: false });
});
it("resumes Sources with one disabled model flag and no forward Stepper action", () => {
  render(<SeriesSetup initialSeriesId="series_1" />);
  expect(screen.getByText(/No voice yet/)).toBeInTheDocument();
  expect(document.querySelector('[aria-current="step"]')).toHaveTextContent("Sources");
  expect(screen.getByLabelText(/GitHub issue link/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Outline" })).not.toBeInTheDocument();
  expect(screen.getByTestId("series-setup")).toHaveAttribute("data-model-actions-disabled", "true");
  const link = screen.getByRole("link", { name: "Set up a voice" });
  expect(link.getAttribute("href")).toBe("/settings/voice?brand=corvo&return=%2Fseries%2Fnew%3Fid%3Dseries_1");
});
it("shows a missing setup and routes done setups to the series", () => {
  vi.mocked(useQuery).mockReturnValue(null);
  const view = render(<SeriesSetup initialSeriesId="invalid" />);
  expect(screen.getByText("This series could not be found.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back to Series" })).toHaveAttribute("href", "/series");
  vi.mocked(useQuery).mockReturnValue({ ...data, step: "done" });
  view.rerender(<SeriesSetup initialSeriesId="series_1" />);
  expect(mocks.replace).toHaveBeenCalledWith("/series?seriesId=series_1");
});
it("ties invalid fields to explanations, retries a failed save and shows chosen voice metadata", async () => {
  vi.mocked(useQuery).mockImplementation(((ref: string) => ref === "get" ? { ...data, step: "basics", voice: { state: "chosen", name: "Clear notes", version: 3 } } : ref === "defaults" ? { editableBrandIds: ["corvo"], lastCreatedBrandId: null } : []) as never);
  mocks.save.mockRejectedValueOnce(new Error("The connection was interrupted."));
  render(<SeriesSetup initialSeriesId="series_1" />);
  expect(screen.getByText("Voice: Clear notes, version 3")).toBeInTheDocument();
  const title = screen.getByRole("textbox", { name: "Title" });
  fireEvent.change(title, { target: { value: "x".repeat(121) } });
  expect(title).toHaveAttribute("aria-invalid", "true");
  expect(title).toHaveAccessibleDescription(/120/);
  fireEvent.change(title, { target: { value: "New title" } });
  fireEvent.blur(title);
  await screen.findByText("The connection was interrupted.");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Saved");
  expect(mocks.save).toHaveBeenCalledTimes(2);
  expect(mocks.save).toHaveBeenLastCalledWith({ seriesId: "series_1", title: "New title", brandId: "corvo", partCount: 5 });
  fireEvent.change(screen.getByRole("spinbutton", { name: "Number of parts" }), { target: { value: "13" } });
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
});
it("keeps unexpected server diagnostics out of the save error", async () => {
  mocks.start.mockRejectedValueOnce(new Error("[Request ID: internal] Server Error: fixture detail"));
  render(<SeriesSetup />);
  const title = screen.getByRole("textbox", { name: "Title" });
  fireEvent.change(title, {target: {value: "Lantern"}});
  fireEvent.blur(title);
  expect(await screen.findByRole("alert")).toHaveTextContent("The series could not be saved. Try again.");
  expect(screen.queryByText(/fixture detail/)).not.toBeInTheDocument();
  expect(title).toHaveValue("Lantern");
});

it("offers only editable brands and uses an accessible last-created brand", () => {
  vi.mocked(useQuery).mockImplementation(((ref: string, args: unknown) => args === "skip" ? undefined : ref === "defaults" ? { editableBrandIds: ["freshproof"], lastCreatedBrandId: "freshproof" } : []) as never);
  render(<SeriesSetup />);
  expect(screen.getByRole("combobox", { name: "Brand" })).toHaveValue("freshproof");
  expect(screen.getByRole("combobox", { name: "Brand" }).querySelectorAll("option")).toHaveLength(1);
});
it("shows a no-access explanation and cannot create without an editable brand", () => {
  vi.mocked(useQuery).mockImplementation(((ref: string, args: unknown) => args === "skip" ? undefined : ref === "defaults" ? { editableBrandIds: [], lastCreatedBrandId: "corvo" } : []) as never);
  render(<SeriesSetup />);
  expect(screen.getByText(/You don't have access to edit a brand/)).toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Lantern" } });
  fireEvent.blur(screen.getByRole("textbox", { name: "Title" }));
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  expect(mocks.start).not.toHaveBeenCalled();
});
it("does not redirect when an initial blur save completes after unmount", async () => {
  let resolve!: (value: string) => void;
  mocks.start.mockReturnValue(new Promise<string>(r => { resolve = r; }));
  const view = render(<SeriesSetup />);
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Lantern" } });
  fireEvent.blur(screen.getByRole("textbox", { name: "Title" }));
  view.unmount();
  await act(async () => { resolve("series_1"); });
  expect(mocks.replace).not.toHaveBeenCalled();
});
it("warns on closing the tab with an unsaved Basics edit and clears the warning after save", async () => {
  render(<SeriesSetup />);
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Lantern" } });
  const dirty = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(dirty);
  expect(dirty.defaultPrevented).toBe(true);
  fireEvent.blur(screen.getByRole("textbox", { name: "Title" }));
  await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(1));
  await act(async () => {});
  const clean = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(clean);
  expect(clean.defaultPrevented).toBe(false);
});
it("does not report a Basics save failure when only navigation failed", async () => {
  vi.mocked(useQuery).mockImplementation(((ref: string, args: unknown) => args === "skip" ? undefined : ref === "get" ? { ...data, step: "basics" } : ref === "defaults" ? { editableBrandIds: ["corvo"], lastCreatedBrandId: null } : []) as never);
  mocks.step.mockRejectedValue(new Error("navigation failed"));
  render(<SeriesSetup />);
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Lantern" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByText("This step could not be saved. Try again.");
  expect(screen.queryByText("The series could not be saved. Try again.")).not.toBeInTheDocument();
  expect(screen.getByText("Saved")).toBeInTheDocument();
});

it("keeps creation-time edits when the new id reaches the route before the follow-up save finishes", async () => {
  vi.mocked(useQuery).mockImplementation(((ref: string, args: unknown) => args === "skip" ? undefined : ref === "get" ? { ...data, step: "basics" } : ref === "defaults" ? { editableBrandIds: ["corvo"], lastCreatedBrandId: null } : []) as never);
  let created!: (id: string) => void; let saved!: (value: null) => void;
  mocks.start.mockReturnValue(new Promise<string>(done => { created = done; }));
  mocks.save.mockReturnValue(new Promise<null>(done => { saved = done; }));
  const view = render(<SeriesSetup />);
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Lantern" } });
  fireEvent.blur(screen.getByRole("textbox", { name: "Title" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Lantern revised" } });
  await act(async () => { created("series_1"); });
  view.rerender(<SeriesSetup initialSeriesId="series_1" />);
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Lantern revised");
  await act(async () => { saved(null); });
  expect(mocks.start).toHaveBeenCalledTimes(1);
  expect(mocks.save).toHaveBeenLastCalledWith({ seriesId: "series_1", title: "Lantern revised", brandId: "corvo", partCount: 5 });
});
it("waits for editable brands and ignores an inaccessible last-created default", () => {
  let defaults: unknown = undefined;
  vi.mocked(useQuery).mockImplementation(((ref: string, args: unknown) => args === "skip" ? undefined : ref === "defaults" ? defaults : []) as never);
  const view = render(<SeriesSetup />);
  expect(screen.getByText("Loading brands…")).toBeInTheDocument();
  defaults = { editableBrandIds: ["freshproof"], lastCreatedBrandId: "corvo" };
  view.rerender(<SeriesSetup />);
  expect(screen.getByRole("combobox", { name: "Brand" })).toHaveValue("freshproof");
  expect(screen.getByRole("textbox", { name: "Title" })).toBeEnabled();
});
it("stops saving and hides voice/account details when editor access is removed", async () => {
  let brands = ["corvo"];
  vi.mocked(useQuery).mockImplementation(((ref: string, args: unknown) => args === "skip" ? undefined : ref === "get" ? { ...data, step: "basics", voice: { state: "chosen", name: "Private voice", version: 1 } } : ref === "defaults" ? { editableBrandIds: brands, lastCreatedBrandId: null } : []) as never);
  const view = render(<SeriesSetup initialSeriesId="series_1" />);
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Local title" } });
  brands = []; view.rerender(<SeriesSetup initialSeriesId="series_1" />);
  fireEvent.blur(screen.getByRole("textbox", { name: "Title" }));
  expect(mocks.save).not.toHaveBeenCalled();
  expect(screen.queryByText(/Private voice/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
});

it("offers a way to discard unsavable Basics edits and leave after editor access is lost", async () => {
  let brands = ["corvo"];
  vi.mocked(useQuery).mockImplementation(((ref: string, args: unknown) => args === "skip" ? undefined : ref === "get" ? { ...data, step: "basics" } : ref === "defaults" ? { editableBrandIds: brands, lastCreatedBrandId: null } : []) as never);
  const view = render(<SeriesSetup initialSeriesId="series_1" />);
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Unsavable edit" } });
  brands = []; view.rerender(<SeriesSetup initialSeriesId="series_1" />);
  fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  fireEvent.click(screen.getByRole("link", { name: "Back to Series" }));
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/series"));
  expect(mocks.save).not.toHaveBeenCalled();
});

it("offers the three formats and saves the selected article format", async () => {
  render(<SeriesSetup />);
  const format = screen.getByRole("combobox", { name: "Format" });
  expect(format).toHaveValue("linkedin");
  expect(screen.getByRole("option", { name: "Blog posts" })).toBeEnabled();
  expect(screen.getByRole("option", { name: "LinkedIn articles" })).toBeEnabled();
  fireEvent.change(format, { target: { value: "linkedin-article" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Lantern" } });
  fireEvent.blur(screen.getByRole("textbox", { name: "Title" }));
  await waitFor(() => expect(mocks.start).toHaveBeenCalledWith({ title: "Lantern", brandId: "corvo", partCount: 5, format: "linkedin-article" }));
});

it("offers restore instead of editing an archived setup link", async () => {
  const restore = vi.fn();
  vi.mocked(useMutation).mockReturnValue(restore as never);
  vi.mocked(useQuery).mockReturnValue({ ...data, series: { ...data.series, archivedAt: 2, canEdit: true } });
  render(<SeriesSetup initialSeriesId="series_1" />);
  expect(screen.getByText(/series is archived/i)).toBeVisible();
  fireEvent.click(screen.getByRole("button", {name:"Restore"}));
  await waitFor(() => expect(restore).toHaveBeenCalledWith({seriesId:"series_1"}));
  expect(screen.queryByLabelText(/GitHub issue link/)).toBeNull();
});
