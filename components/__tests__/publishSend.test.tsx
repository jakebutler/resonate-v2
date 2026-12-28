import { ConvexError } from "convex/values";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useAction, useMutation, useQueries, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { afterEach, expect, it, vi } from "vitest";
import { PersistedPublishingPanel } from "../PersistedPublishingPanel";

const query = vi.hoisted(() => vi.fn());
const client = vi.hoisted(() => ({ query: (...args: [Parameters<typeof getFunctionName>[0]]) => query(...args) }));
vi.mock("convex/react", () => ({
  useQuery: vi.fn(), useQueries: vi.fn(), useAction: vi.fn(), useMutation: vi.fn(),
  useConvex: () => client, useConvexAuth: () => ({ isLoading: false, isAuthenticated: true }),
}));
vi.mock("../SocialConnectionsPanel", () => ({ SocialConnectionsPanel: () => null }));
afterEach(() => vi.useRealTimers());

function panel(enabled: boolean, devMode = false, channelId = "linkedin") {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2035, 0, 22, 12));
  const schedule = { scheduledDate: "2035-01-22", scheduledTime: "15:30", timezone: "UTC" };
  const row = { route: { kind: "brand-route" }, saveVersion: "version-1",
    post: { ...schedule, _id: "draft", updatedAt: 1, title: "Test", content: "Copy 🌱\n\nWith breaks", brandId: "corvo", channelId, platformId: channelId, status: "draft", approvalState: "unapproved" },
    intent: schedule, providerState: { status: "not-submitted" }, attemptCount: 1, lastAttempt: { status: "retryable-failure" },
  };
  const readiness = { ready: true, checks: [], preview: { text: `${row.post.content}\n#Harbor`, firstComment: "A first comment", accountLabel: "Harbor team", date: schedule.scheduledDate, time: schedule.scheduledTime, timezone: schedule.timezone }, reviewed: "same-exact-reviewed-value" };
  const confirm = vi.fn().mockResolvedValue({ outcome: "scheduled", sentence: "Confirmed." });
  const prepare = vi.fn().mockResolvedValue(readiness); const live = vi.fn(); const simulated = vi.fn().mockResolvedValue({ submitted: true });
  const save = vi.fn().mockImplementation(args => { Object.assign(row.post, args); return Promise.resolve({ changed: true, saveVersion: "version-2" }); });
  query.mockImplementation(async (ref) => (getFunctionName(ref) === "feed:dateRemark" ? null : readiness)); vi.mocked(useQueries).mockReturnValue({ readiness });
  vi.mocked(useAction).mockImplementation(ref => ({ "bufferLive:submit": live, "prepareForPublish:prepareForPublish": prepare, "bufferLive:confirmAndSchedule": confirm })[getFunctionName(ref)] ?? vi.fn());
  vi.mocked(useMutation).mockImplementation(ref => ({ "publishing:submitMockProvider": simulated, "publishing:updateContent": save })[getFunctionName(ref)] ?? vi.fn());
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
  return { live, simulated, prepare, confirm, save, readiness, detail: within(screen.getByLabelText("Publishing item detail")) };
}

it.each(["row", "drawer"])("%s schedules the same post with the same unchanged review", async source => {
  const fx = panel(true);
  const trigger = source === "drawer" ? fx.detail.getByRole("button", { name: "Schedule…" }) : within(screen.getAllByRole("article")[0]).getByRole("button", { name: "Schedule…" });
  expect(screen.queryByRole("button", { name: /Approve Test|Submit to Buffer|Retry Buffer/ })).toBeNull();
  trigger.focus(); fireEvent.click(trigger);
  const review = within(await screen.findByLabelText("Schedule review"));
  const confirm = await review.findByRole("button", { name: "Confirm and schedule" });
  expect(review.getByTestId("schedule-review-text").textContent).toBe(fx.readiness.preview.text);
  confirm.focus(); fireEvent.click(confirm); await review.findByText(/^Scheduled for/);
  expect(screen.getByLabelText("Schedule review")).toContainElement(document.activeElement as HTMLElement);
  expect(fx.confirm).toHaveBeenCalledExactlyOnceWith({ postId: "draft", reviewed: fx.readiness.reviewed }); expect(fx.live).not.toHaveBeenCalled(); expect(fx.simulated).not.toHaveBeenCalled();
  fireEvent.click(review.getByRole("button", { name: "Done" })); expect(trigger).toHaveFocus();
});
it("blocks both row and drawer for unsaved changes and uses the existing safe save", async () => {
  const fx = panel(true); fireEvent.change(fx.detail.getByLabelText("Content"), { target: { value: "Changed copy" } });
  const row = within(screen.getAllByRole("article")[0]); fireEvent.click(row.getByRole("button", { name: "Schedule…" }));
  await screen.findByText("Save your changes before scheduling."); expect(fx.prepare).not.toHaveBeenCalled(); expect(fx.confirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true })); fireEvent.click(fx.detail.getByRole("button", { name: "Schedule…" }));
  await screen.findByText("Save your changes before scheduling.");
  fireEvent.click(fx.detail.getByRole("button", { name: "Save", exact: true }));
  await waitFor(() => expect(fx.save).toHaveBeenCalledOnce()); const reopened = within(await fx.detail.findByLabelText("Schedule review"));
  expect(await reopened.findByRole("button", { name: "Confirm and schedule" })).toBeEnabled(); expect(fx.prepare).toHaveBeenCalledOnce();
});
it.each([false, true])("test mode keeps its explicit simulation control (retry=%s)", async retry => {
  const fx = panel(false, true); fireEvent.click(fx.detail.getByRole("button", { name: retry ? "Retry simulation" : "Simulate submission" }));
  // The unapproved post retains the existing disabled submission rule.
  if (!retry) expect(fx.simulated).not.toHaveBeenCalled();
  else await waitFor(() => expect(fx.simulated).toHaveBeenCalledExactlyOnceWith({ postId: "draft", mode: "success", retry: true }));
  expect(fx.confirm).not.toHaveBeenCalled(); expect(fx.live).not.toHaveBeenCalled();
  expect(fx.detail.getByRole("button", { name: "Approve Test" })).toBeEnabled(); expect(screen.queryByRole("button", { name: "Schedule…" })).toBeNull();
});
it("keeps article approval and Open pull request", () => {
  const fx = panel(true, false, "corvo-blog"); expect(fx.detail.getByRole("button", { name: "Approve Test" })).toBeEnabled();
  expect(fx.detail.getByRole("button", { name: /Open PR/ })).toBeInTheDocument(); expect(screen.queryByRole("button", { name: "Schedule…" })).toBeNull();
});
it("shows the disabled live switch without offering test sends outside test mode", () => {
  panel(false); expect(screen.queryByRole("button", { name: /simulate submission|retry simulation/i })).toBeNull(); expect(screen.getAllByText("Live sending is turned off.").length).toBeGreaterThan(0);
});

it("reveals the existing approval-reset confirmation during Save, then reopens review", async () => {
  const fx = panel(true); fx.save.mockRejectedValueOnce(new ConvexError({ code: "SAVE_NEEDS_ACKNOWLEDGEMENT" }));
  fireEvent.change(fx.detail.getByLabelText("Content"), { target: { value: "Approved copy changed" } });
  fireEvent.click(fx.detail.getByRole("button", { name: "Schedule…" }));
  fireEvent.click(await screen.findByRole("button", { name: "Save", exact: true }));
  const acknowledgement = await screen.findByRole("alertdialog", { name: "Confirm edit" });
  expect(acknowledgement).toBeVisible(); expect(screen.queryByLabelText("Schedule review")).toBeNull(); expect(fx.prepare).not.toHaveBeenCalled();
  fireEvent.click(within(acknowledgement).getByRole("button", { name: "Edit anyway" }));
  const reopened = within(await fx.detail.findByLabelText("Schedule review"));
  expect(await reopened.findByRole("button", { name: "Confirm and schedule" })).toBeEnabled(); expect(fx.save).toHaveBeenCalledTimes(2); expect(fx.prepare).toHaveBeenCalledOnce();
});

it("disables Save for an empty title and returns to the post for correction", async () => {
  const fx = panel(true); fireEvent.change(fx.detail.getByLabelText("Title", { exact: true }), { target: { value: "" } });
  fireEvent.click(fx.detail.getByRole("button", { name: "Schedule…" }));
  expect(await screen.findByRole("button", { name: "Save", exact: true })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Back to post", exact: true }));
  expect(screen.queryByLabelText("Schedule review")).toBeNull(); expect(fx.detail.getByLabelText("Title", { exact: true })).toBeVisible();
  expect(fx.prepare).not.toHaveBeenCalled(); expect(fx.save).not.toHaveBeenCalled();
});
it("keeps Save disabled after a stale refusal and exposes the existing correction controls", async () => {
  const fx = panel(true); fx.save.mockRejectedValueOnce(new ConvexError({ code: "SAVE_REFUSED_STALE" }));
  fireEvent.change(fx.detail.getByLabelText("Content"), { target: { value: "Changed copy" } });
  fireEvent.click(fx.detail.getByRole("button", { name: "Save Composer Changes" })); await screen.findByText("This post changed somewhere else.");
  fireEvent.click(fx.detail.getByRole("button", { name: "Schedule…" })); expect(await screen.findByRole("button", { name: "Save", exact: true })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Back to post", exact: true }));
  expect(fx.detail.getByRole("button", { name: "Reload", exact: true })).toBeVisible(); expect(fx.prepare).not.toHaveBeenCalled();
});
