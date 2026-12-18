import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SeriesSetup } from "@/components/series/setup/SeriesSetup";
import type { SetupStepProps } from "@/components/series/setup/types";

const f = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(), flush: vi.fn(), step: vi.fn(),
  data: { series: { _id: "my-series", title: "Lantern" }, campaignId: "notes", step: "outline",
    basics: { brandId: "corvo", partCount: 5 }, voice: {state: "chosen", name: "Studio"}, modelActionsDisabled: false },
}));
vi.mock("next/navigation", () => ({ useRouter: () => f }));
vi.mock("convex/react", () => ({
  useConvexAuth: () => ({isAuthenticated:true}), useQuery: () => f.data, useMutation: () => f.step,
}));
vi.mock("@/components/series/setup/OutlineStep", async () => {
  const { useEffect } = await import("react");
  return {OutlineStep: function Outline(props: SetupStepProps & {registerBeforeNavigate: (flush: typeof f.flush | null) => void}) {
    const register = props.registerBeforeNavigate;
    useEffect(() => { register(f.flush); return () => register(null); }, [register]);
    return <p>Outline ready</p>;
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
