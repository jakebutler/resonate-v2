import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SeriesSetup } from "@/components/series/setup/SeriesSetup";
import type { SetupStepProps } from "@/components/series/setup/types";

const f = vi.hoisted(() => ({
  draft: vi.fn(), push: vi.fn(), replace: vi.fn(), flush: vi.fn(), step: vi.fn(),
  data: { series: { _id: "my-series", title: "Lantern" }, campaignId: "notes", step: "outline",
    basics: { brandId: "corvo", partCount: 5 }, voice: {state: "chosen", name: "Studio"}, modelActionsDisabled: false },
}));
vi.mock("next/navigation", () => ({ useRouter: () => f }));
vi.mock("convex/react", () => ({
  useConvexAuth: () => ({isAuthenticated:true}), useAction: () => f.draft, useQuery: () => f.data, useMutation: () => f.step,
}));
vi.mock("@/components/series/setup/OutlineStep", async () => {
  const { useEffect } = await import("react");
  return {OutlineStep: function Outline(props: SetupStepProps & {onAccepted: () => Promise<void>; registerBeforeNavigate: (flush: typeof f.flush | null) => void}) {
    const register = props.registerBeforeNavigate;
    useEffect(() => { register(f.flush); return () => register(null); }, [register]);
    return <><p>Outline ready</p><button onClick={props.onAccepted}>Start drafts</button><button onClick={props.onNext}>Go to Drafts</button></>;
  }};
});
beforeEach(() => {
  vi.clearAllMocks();
  f.data.step = "outline";
  f.flush.mockResolvedValue(false);
});
it("keeps an unsaved outline in place when a header or stepper save fails", async () => {
  render(<SeriesSetup initialSeriesId="my-series" />);
  expect(screen.getByText("Outline ready")).toBeVisible();
  fireEvent.click(screen.getByRole("button", {name: "Change"}));
  fireEvent.click(screen.getByRole("button", {name: /Completed: *Sources/}));
  fireEvent.click(screen.getByRole("link", {name: "Series"}));
  await waitFor(() => expect(f.flush).toHaveBeenCalledTimes(3));
  expect(f.step).not.toHaveBeenCalled();
  expect(f.push).not.toHaveBeenCalled();
  f.flush.mockResolvedValue(true);
  fireEvent.click(screen.getByRole("link", {name: "Series"}));
  await waitFor(() => expect(f.push).toHaveBeenCalledWith("/series"));
});

vi.mock("@/components/series/setup/DraftsStep", () => ({ DraftsStep: () => <p>Drafts open</p> }));
it.each(["Start drafts", "Go to Drafts"])("opens Drafts without waiting and only pays on acceptance with %s", async label => {
  f.draft.mockReturnValue(new Promise(() => {}));
  render(<SeriesSetup initialSeriesId="my-series" />);
  fireEvent.click(screen.getByRole("button", { name: label }));
  await screen.findByText("Drafts open");
  expect(f.step).toHaveBeenCalledWith({seriesId: "my-series", step: "drafts"});
  expect(f.draft).toHaveBeenCalledTimes(label === "Start drafts" ? 1 : 0);
  if (label === "Start drafts") expect(f.step.mock.invocationCallOrder[0]).toBeLessThan(f.draft.mock.invocationCallOrder[0]);
});
