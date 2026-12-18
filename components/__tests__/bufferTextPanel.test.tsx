import { fireEvent, render, screen } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { useQuery, useAction, useQueries } from "convex/react";
import { afterEach, expect, it, vi } from "vitest";
import { PersistedPublishingPanel } from "@/components/PersistedPublishingPanel";

vi.mock("convex/react", () => ({
  useQuery: vi.fn(), useQueries: vi.fn(), useConvex: () => ({ query: vi.fn() }),
  useAction: vi.fn(),
  useMutation: () => vi.fn(),
  useConvexAuth: () => ({ isLoading: false, isAuthenticated: true }),
}));
vi.mock("@/components/SocialConnectionsPanel", () => ({
  SocialConnectionsPanel: () => null,
}));
afterEach(() => {
  vi.useRealTimers();
});
it("shows the text refusal in Schedule without confirming or reporting success", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2030, 9, 7, 12));
  const reason =
    "This text still has 1 source note. Remove it, then schedule again.";
  const readiness = {ready:false, checks:[{id:"text", result:"fail", sentence:reason}]};
  const prepare = vi.fn().mockResolvedValue(readiness);
  const submit = vi.fn();
  vi.mocked(useQueries).mockReturnValue({readiness});
  vi.mocked(useAction).mockImplementation((ref) =>
    getFunctionName(ref) === "prepareForPublish:prepareForPublish" ? prepare : submit,
  );
  const schedule = {
    scheduledDate: "2030-10-07",
    scheduledTime: "09:00",
    timezone: "America/Los_Angeles",
  };
  vi.mocked(useQuery).mockImplementation((ref) => {
    switch (getFunctionName(ref)) {
      case "publishing:listBrands":
        return [{ brandId: "corvo", name: "Corvo Labs" }];
      case "publishing:bufferLiveSubmissionEnabled":
        return { enabled: true };
      case "publishing:listCalendarItems":
        return [
          {
            route: { kind: "brand-route" },
            post: {
              ...schedule,
              _id: "post_li",
              brandId: "corvo",
              channelId: "linkedin",
              platformId: "linkedin",
              title: "Garden",
              content: "[corpus://private-source-823]",
              status: "scheduled",
              approvalState: "approved",
              updatedAt: 10,
            },
            intent: { ...schedule, _id: "intent_li" },
            providerState: { providerId: "buffer", status: "not-submitted" },
            attemptCount: 0,
            lastAttempt: null,
          },
        ];
    }
  });
  render(<PersistedPublishingPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Schedule…" }));
  expect(await screen.findByText(reason)).toBeInTheDocument();
  expect(prepare).toHaveBeenCalledWith({ postId: "post_li" });
  expect(submit).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Confirm and schedule" })).not.toBeInTheDocument();
  expect(screen.queryByText(/queued in buffer/i)).not.toBeInTheDocument();
});
