import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useAction, useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { afterEach, expect, it, vi } from "vitest";
import { PersistedPublishingPanel } from "../PersistedPublishingPanel";

vi.mock("convex/react", () => ({
  useQuery: vi.fn(), useAction: vi.fn(), useMutation: vi.fn(),
  useConvexAuth: () => ({ isLoading: false, isAuthenticated: true }),
}));
vi.mock("../SocialConnectionsPanel", () => ({ SocialConnectionsPanel: () => null }));
afterEach(() => vi.useRealTimers());

function panel(enabled: boolean, devMode: boolean, reason?: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2035, 0, 22, 12));
  const schedule = { scheduledDate: "2035-01-22", scheduledTime: "15:30", timezone: "UTC" };
  const row = {
    route: { kind: "brand-route" },
    post: {
      ...schedule, _id: "draft", updatedAt: 1, title: "Test", content: "Copy",
      brandId: "corvo", channelId: "linkedin", platformId: "linkedin",
      status: "scheduled", approvalState: "approved",
    },
    intent: schedule, providerState: { status: "not-submitted" }, attemptCount: 1,
    lastAttempt: { status: "retryable-failure" },
  };
  const live = vi.fn().mockResolvedValue({ submitted: false, liveGateOff: true, reason });
  const simulated = vi.fn().mockResolvedValue({ submitted: true });
  vi.mocked(useAction).mockImplementation(ref => getFunctionName(ref) === "bufferLive:submit" ? live : vi.fn());
  vi.mocked(useMutation).mockImplementation(ref => getFunctionName(ref) === "publishing:submitMockProvider" ? simulated : vi.fn());
  vi.mocked(useQuery).mockImplementation((ref, args) => {
    if (args === "skip") return;
    switch (getFunctionName(ref)) {
      case "publishing:listBrands": return [{ brandId: "corvo", name: "Fixture" }];
      case "publishing:listCalendarItems": return [row];
      case "publishing:getCalendarItem": return row;
      case "publishing:bufferLiveSubmissionEnabled": return { enabled };
    }
  });
  render(<PersistedPublishingPanel initialPostId="draft" devMode={devMode} />);
  return { live, simulated, detail: within(screen.getByLabelText("Publishing item detail")) };
}

for (const retry of [false, true]) {
  const name = retry ? "Retry Buffer submit" : "Submit to Buffer";
  const args = { postId: "draft", ...(retry ? { retry: true } : {}) };
  it.each(["Live sending is turned off.", "Live sending has not been approved.", "The Buffer key is missing."])(
    name + " reports %s without falling back, even in test mode",
    async reason => {
      const { live, simulated, detail } = panel(true, true, reason);
      fireEvent.click(detail.getByRole("button", { name }));
      await screen.findByText(reason);
      expect(live).toHaveBeenCalledExactlyOnceWith(args);
      expect(simulated).not.toHaveBeenCalled();
    },
  );

  it(name + " has a separate explicit test control", async () => {
    const { live, simulated, detail } = panel(false, true);
    fireEvent.click(detail.getByRole("button", { name: retry ? "Retry simulation" : "Simulate submission" }));
    await waitFor(() => expect(simulated).toHaveBeenCalledExactlyOnceWith({ ...args, mode: "success" }));
    expect(live).not.toHaveBeenCalled();
  });
}

it("shows the disabled live switch without offering a test send outside test mode", () => {
  panel(false, false);
  expect(screen.queryByRole("button", { name: /simulate submission|retry simulation/i })).toBeNull();
  expect(screen.getAllByText("Live sending is turned off.").length).toBeGreaterThan(0);
});
