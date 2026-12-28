import { fireEvent, render, screen, within } from "@testing-library/react";
import { useAction, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { afterEach, expect, it, vi } from "vitest";
import { PersistedPublishingPanel } from "../PersistedPublishingPanel";

const client = vi.hoisted(() => ({ query: async () => null }));
vi.mock("convex/react", () => ({
  useConvex: () => client,
  useQuery: vi.fn(), useAction: vi.fn(), useMutation: () => vi.fn(),
  useConvexAuth: () => ({ isLoading: false, isAuthenticated: true }),
}));
vi.mock("../SocialConnectionsPanel", () => ({ SocialConnectionsPanel: () => null }));
afterEach(() => vi.useRealTimers());

function show(kind: string, filtered = false, live = true) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2035, 0, 22, 12));
  const schedule = { scheduledDate: "2035-01-22", scheduledTime: "09:30", timezone: "UTC" };
  const row = {
    route: { kind },
    post: {
      ...schedule, _id: "draft", updatedAt: 1, title: "Test", content: "Copy",
      brandId: kind === "brand-route" ? "personal" : "corvo", channelId: "linkedin", platformId: "linkedin",
      status: "scheduled", approvalState: "approved",
    },
    intent: schedule, providerState: { status: "not-submitted" }, attemptCount: 1,
    lastAttempt: { status: "retryable-failure" },
  };
  const refresh = vi.fn().mockResolvedValue({ verified: true });
  vi.mocked(useAction).mockImplementation(ref => getFunctionName(ref) === "bufferLive:refreshPostDestination" ? refresh : vi.fn());
  vi.mocked(useQuery).mockImplementation((ref, args) => {
    if (args === "skip") return;
    switch (getFunctionName(ref)) {
      case "publishing:listBrands": return [{ brandId: row.post.brandId, name: "Fixture" }];
      case "publishing:listCalendarItems": return filtered ? [] : [row];
      case "publishing:getCalendarItem": return row;
      case "publishing:bufferLiveSubmissionEnabled": return { enabled: live };
    }
  });
  render(<PersistedPublishingPanel initialPostId="draft" devMode />);
  return refresh;
}

it.each([true, false])("shows only the server-mapped route even when filtered=%s", async filtered => {
  const refresh = show("brand-route", filtered);
  expect(screen.getAllByRole("button", { name: "Schedule…" })).toHaveLength(filtered ? 1 : 2);
  const detail = within(screen.getByLabelText("Publishing item detail"));
  expect(detail.getByRole("button", { name: "Schedule…" })).toBeEnabled();
  fireEvent.click(detail.getByRole("button", { name: "Refresh destination" }));
  expect(refresh).toHaveBeenCalledWith({ postId: "draft" });
  await detail.findByText(/Saved. Review/);
});

it.each([["account", true], ["unassigned", true], ["unassigned", false]] as const)(
  "offers no direct send or retry for %s (live=%s)", (kind, live) => {
    show(kind, false, live);
    expect(screen.queryByRole("button", { name: /submit to buffer|retry buffer|simulate submission|retry simulation/i })).toBeNull();
    expect(screen.getByLabelText("Publishing item detail")).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: "Schedule…" })).toHaveLength(live ? 2 : 0);
  },
);
