import { StrictMode } from "react";
import { useQueries } from "convex/react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import type { PublishRecovery } from "@/lib/publishRecovery";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { barredPublishingCopy } from "../../../e2e/test-support/publishingWords";
import { ScheduleReview, ScheduleReviewTrigger } from "../ScheduleReview";

const fx = vi.hoisted(() => ({ query: vi.fn(), prepare: vi.fn(), confirm: vi.fn(), refresh: vi.fn(), settle: vi.fn(), ahead: vi.fn(), back: vi.fn(), readiness: undefined as unknown }));
vi.mock("convex/react", () => ({
  useConvex: () => ({ query: fx.query }),
  useQueries: vi.fn(() => ({ readiness: fx.readiness })),
  useAction: (ref: Parameters<typeof getFunctionName>[0]) => ({
    "prepareForPublish:prepareForPublish": fx.prepare,
    "bufferLive:confirmAndSchedule": fx.confirm,
    "bufferLive:refreshStatus": fx.refresh,
  })[getFunctionName(ref)],
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) => ({
    "sendConfirmations:confirm": fx.ahead, "sendConfirmations:takeBack": fx.back,
  })[getFunctionName(ref) as string] ?? fx.settle,
}));
const postId = "post-1" as Id<"v2Posts">;
const preview = { text: "A line 🌱\n\nAnother line\n#Together #Harbor", firstComment: "A first comment", accountLabel: "Harbor team", date: "2035-01-23", time: "09:00", timezone: "America/Los_Angeles" };
const ready = { ready: true, checks: [], preview, reviewed: 'unchanged-review-value', route: { kind: "brand-route" } };
const blocked = { ...ready, ready: false, reviewed: undefined, checks: [
  { id: "access", result: "fail", sentence: "You need edit access to schedule this post.", fix: { kind: "connections", target: "Connections" } },
  { id: "account", result: "unknown", sentence: "The account is disconnected.", fix: { kind: "action", target: "bufferLive.refreshPostDestination" } },
  { id: "first-comment", result: "unknown", sentence: "First-comment support is unknown.", fix: { kind: "action", target: "bufferDestinations.confirmFirstComment", alternatives: ["bufferDestinations.bodyLinkAlternative"] } },
] };
function recovery(values: Partial<PublishRecovery> = {}): PublishRecovery {
  return { attemptId: "attempt-1" as Id<"v2PublishAttempts">, outcome: "unknown", nextAction: "settle", serverTime: 1000, accountLabel: "Original account", organizationId: "original-org", channelId: "original-account", date: "2030-10-07", time: "09:00", timezone: "UTC", sentence: "We could not confirm this went out. Check the account before trying again.", ...values };
}
function show() { return render(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />); }
beforeEach(() => {
  vi.clearAllMocks(); fx.readiness = ready; fx.query.mockResolvedValue(ready); fx.prepare.mockResolvedValue(ready);
  fx.confirm.mockResolvedValue({ outcome: "scheduled", sentence: "Confirmed." }); fx.refresh.mockResolvedValue({ updated: false }); fx.settle.mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());
it("makes no server call while unsaved and proceeds after saving", async () => {
  const save = vi.fn(); const ui = render(<ScheduleReview postId={postId} unsavedChanges onSave={save} onClose={vi.fn()} />);
  expect(screen.getByText("Save your changes before scheduling.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Save", exact: true })); expect(save).toHaveBeenCalledOnce();
  expect(fx.prepare).not.toHaveBeenCalled(); expect(fx.confirm).not.toHaveBeenCalled(); expect(fx.query).not.toHaveBeenCalled();
  ui.rerender(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
  await screen.findByRole("button", { name: "Confirm and schedule" }); expect(fx.prepare).toHaveBeenCalledOnce();
});
it("shows checking then exact preview text, first comment, account and time", async () => {
  let finish!: (value: typeof ready) => void; fx.prepare.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  show(); await screen.findByText("Checking the account and its free slots…");
  await act(async () => finish(ready));
  expect(screen.getByTestId("schedule-review-text").textContent).toBe(preview.text);
  expect(screen.getByText(preview.firstComment)).toBeVisible(); expect(screen.getByText(preview.accountLabel)).toBeVisible();
  expect(screen.getByText("Tuesday, January 23, 2035 at 9:00 AM (Los Angeles time)")).toBeVisible();
});
it("lists every blocker, qualifies unknown causes and reaches first-comment and link choices", async () => {
  fx.readiness = blocked; fx.prepare.mockResolvedValue(blocked); const fix = vi.fn();
  render(<ScheduleReview postId={postId} unsavedChanges={false} onFix={fix} onClose={vi.fn()} />);
  const list = await screen.findByRole("list", { name: "What needs attention" }); expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  expect(within(list).getByText(/We could not check the account/)).toBeVisible();
  expect(within(list).queryByText("The account is disconnected.")).toBeNull();
  fireEvent.click(within(list).getByRole("button", { name: "Check first comment" })); expect(fix).toHaveBeenCalledWith("bufferDestinations.confirmFirstComment");
  fireEvent.click(within(list).getByRole("button", { name: "Put the link in the text" })); expect(fix).toHaveBeenCalledWith("bufferDestinations.bodyLinkAlternative");
  expect(screen.queryByRole("button", { name: "Confirm and schedule" })).toBeNull();
});
it("sends the unchanged review once, even on a double press", async () => {
  fx.confirm.mockImplementation(() => new Promise(() => {})); show();
  const confirm = await screen.findByRole("button", { name: "Confirm and schedule" }); fireEvent.click(confirm); fireEvent.click(confirm);
  expect(fx.confirm).toHaveBeenCalledExactlyOnceWith({ postId, reviewed: ready.reviewed }); expect(confirm).toBeDisabled();
});
it.each(["scheduled", "stale-review", "refused", "cancelled-before-send", "rejected", "held-as-draft", "unknown"] as const)("reports %s without claiming an unconfirmed schedule", async outcome => {
  fx.confirm.mockResolvedValue({ outcome, sentence: "The service answered.", changed: ["text", "time"] });
  fx.query.mockResolvedValue(outcome === "refused" ? blocked : { ...ready, recovery: outcome === "unknown" ? recovery() : undefined });
  if (outcome === "refused") fx.prepare.mockResolvedValueOnce(ready).mockResolvedValue(blocked);
  show(); fireEvent.click(await screen.findByRole("button", { name: "Confirm and schedule" }));
  if (outcome === "refused") await screen.findByRole("list", { name: "What needs attention" });
  else if (outcome === "scheduled") await screen.findByText(/^Scheduled for .* on Harbor team\.$/);
  else if (outcome === "stale-review") await screen.findByText(/This post changed after you reviewed it: text, time/);
  else if (outcome === "cancelled-before-send") await screen.findByText(/^Nothing was sent\./);
  else if (outcome === "rejected") await screen.findByText(/^Buffer did not accept this post:/);
  else if (outcome === "held-as-draft") await screen.findByText("Buffer holds this as a draft. It is not scheduled.");
  else await screen.findByText("We could not confirm this went out. Check the account before trying again.");
  if (outcome !== "scheduled") expect(screen.queryByText(/\bScheduled\b/)).toBeNull();
  if (["held-as-draft", "unknown"].includes(outcome)) expect(screen.queryByRole("button", { name: /Review again|Retry/ })).toBeNull();
});
it.each([true, false])("restores pending, rechecks at the server deadline, unknown with id=%s", async withId => {
  vi.useFakeTimers(); fx.readiness = { ...ready, recovery: recovery({ outcome: "pending", nextAction: "wait", serverTime: 5000, deadline: 7000 }) };
  fx.query.mockResolvedValue({ ...ready, recovery: recovery(withId ? { providerPostId: "buffer-1", nextAction: "refresh" } : {}) });
  show(); expect(screen.getByText("Checking whether Buffer accepted this post")).toBeVisible();
  expect(fx.prepare).not.toHaveBeenCalled(); await act(async () => { await vi.advanceTimersByTimeAsync(1999); }); expect(fx.query).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(1); }); expect(fx.query).toHaveBeenCalledOnce();
  expect(screen.getByText("Original account")).toBeVisible(); expect(screen.getByText("Monday, October 7, 2030 at 9:00 AM (UTC time)")).toBeVisible();
  expect(screen.getByRole("button", { name: withId ? "Refresh status" : "I checked: it is not there" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /retry|Confirm and schedule/i })).toBeNull(); expect(fx.confirm).not.toHaveBeenCalled();
});
it("requires a second confirmation, passes exact ids, then shows the remaining original-account restriction", async () => {
  fx.readiness = { ...ready, recovery: recovery() }; const ui = show();
  fireEvent.click(screen.getByRole("button", { name: "I checked: it is not there" })); expect(fx.settle).not.toHaveBeenCalled();
  expect(screen.getByText(/drafts, scheduled and published posts/)).toBeVisible();
  fx.query.mockResolvedValue({ ...blocked, recovery: recovery({ nextAction: "hold", sentence: "The account still needs attention." }) });
  fireEvent.click(screen.getByRole("button", { name: "Confirm it is not there" }));
  await waitFor(() => expect(fx.settle).toHaveBeenCalledExactlyOnceWith({ postId, attemptId: "attempt-1" }));
  await screen.findByText("The account still needs attention.");
  expect(screen.getByRole("link", { name: "Open original account" })).toHaveAttribute("href", expect.stringContaining("original-account"));
  expect(screen.getByText("attempt-1")).toBeInTheDocument(); expect(screen.queryByRole("button", { name: "Review again" })).toBeNull(); ui.unmount();
});
it("with a known id only refreshes status, never manually settles", async () => {
  fx.readiness = { ...ready, recovery: recovery({ providerPostId: "buffer-1", nextAction: "refresh" }) }; fx.query.mockResolvedValue(fx.readiness); show();
  fireEvent.click(screen.getByRole("button", { name: "Refresh status" }));
  await waitFor(() => expect(fx.refresh).toHaveBeenCalledExactlyOnceWith({ postId, attemptId: "attempt-1" }));
  expect(fx.settle).not.toHaveBeenCalled(); expect(screen.queryByRole("button", { name: /it is not there/ })).toBeNull();
});
it("reads recovery after a lost response without preparing or sending again", async () => {
  fx.confirm.mockRejectedValue(new Error("lost")); fx.query.mockResolvedValue({ ...ready, recovery: recovery() }); show();
  fireEvent.click(await screen.findByRole("button", { name: "Confirm and schedule" }));
  await screen.findByRole("button", { name: "I checked: it is not there" }); expect(fx.prepare).toHaveBeenCalledOnce(); expect(fx.confirm).toHaveBeenCalledOnce();
});
it("keeps confirmation disabled if live readiness changes or becomes unavailable", async () => {
  const ui = show(); await screen.findByRole("button", { name: "Confirm and schedule" });
  fx.readiness = new Error("unavailable"); ui.rerender(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "Confirm and schedule" })).toBeNull(); expect(fx.confirm).not.toHaveBeenCalled();
});
it("shows server setting names only in How to fix", async () => {
  const settings = { ...blocked, checks: [{ id: "credentials", result: "fail", sentence: "BUFFER_API_KEY is missing.", fix: { kind: "setting", target: "BUFFER_API_KEY" } }] };
  fx.readiness = settings; fx.prepare.mockResolvedValue(settings); show();
  await screen.findByText("The Buffer connection needs to be set up.");
  expect(screen.getByText(/Open Settings and check BUFFER_API_KEY/).closest("details")?.querySelector("summary")?.textContent).toBe("How to fix");
});
it("supports keyboard open, close and focus return", async () => {
  render(<ScheduleReviewTrigger postId={postId} />);
  const trigger = screen.getByRole("button", { name: "Schedule…" }); trigger.focus(); fireEvent.click(trigger);
  await screen.findByRole("button", { name: "Confirm and schedule" }); expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }); expect(screen.queryByRole("dialog")).toBeNull(); expect(trigger).toHaveFocus();
});
it("uses the shared plain publishing vocabulary in review, blockers and runtime errors", async () => {
  const ui = show(); await screen.findByRole("button", { name: "Confirm and schedule" });
  expect(barredPublishingCopy([screen.getByLabelText("Schedule review").textContent ?? ""], [preview.text, preview.firstComment])).toEqual([]);
  fx.prepare.mockRejectedValue(new Error("provider payload fingerprint BUFFER_API_KEY"));
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true })); ui.unmount(); show();
  await screen.findByText("We could not check this post. Check again before scheduling.");
  expect(barredPublishingCopy([screen.getByLabelText("Schedule review").textContent ?? ""])).toEqual([]);
});
it("requires an explicit fresh review when the server permits another attempt", async () => {
  fx.readiness = { ...ready, recovery: recovery({ outcome: "rejected", nextAction: "review", sentence: "Nothing was sent. Review the post again." }) };
  fx.query.mockResolvedValue(fx.readiness); fx.prepare.mockResolvedValue(fx.readiness); show();
  expect(fx.prepare).not.toHaveBeenCalled(); expect(screen.queryByRole("button", { name: "Confirm and schedule" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Review again" }));
  await screen.findByRole("button", { name: "Confirm and schedule" }); expect(fx.prepare).toHaveBeenCalledOnce(); expect(fx.confirm).not.toHaveBeenCalled();
});
it("does not grant a second send after settlement is refused", async () => {
  fx.readiness = { ...ready, recovery: recovery() }; fx.settle.mockRejectedValue(new Error("refused")); show();
  fireEvent.click(screen.getByRole("button", { name: "I checked: it is not there" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm it is not there" }));
  await screen.findByText("We could not check this post. Check again before scheduling.");
  expect(screen.queryByRole("button", { name: /Review again|Confirm and schedule|Retry/ })).toBeNull(); expect(fx.confirm).not.toHaveBeenCalled();
});

it("memoizes the subscription and refreshes its time key without refreshing the service or sending", async () => {
  vi.useFakeTimers(); const ui = show();
  await act(async () => { await Promise.resolve(); });
  const maps = vi.mocked(useQueries).mock.calls.map(call => call[0]);
  expect(maps.every(map => map === maps[0])).toBe(true);
  expect(maps[0].readiness.args).toEqual({ postId, refreshKey: 0 });
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(vi.mocked(useQueries).mock.lastCall?.[0].readiness.args).toEqual({ postId, refreshKey: 1 });
  expect(fx.prepare).toHaveBeenCalledOnce(); expect(fx.confirm).not.toHaveBeenCalled(); expect(fx.refresh).not.toHaveBeenCalled();
  ui.unmount(); const calls = vi.mocked(useQueries).mock.calls.length;
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(vi.mocked(useQueries).mock.calls).toHaveLength(calls);
});
it("finishes one preparation under StrictMode's repeated mount effects", async () => {
  render(<StrictMode><ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} /></StrictMode>);
  await screen.findByRole("button", { name: "Confirm and schedule" }); expect(fx.prepare).toHaveBeenCalledOnce();
});

it.each(["The original send failed. It cannot be sent again.", "The original send was cancelled. It cannot be sent again."])("preserves an inspect-only recovery cause: %s", sentence => {
  fx.readiness = { ...ready, recovery: recovery({ nextAction: "inspect", sentence }) }; show();
  expect(screen.getByText(sentence)).toBeVisible(); expect(screen.queryByRole("button", { name: /Review again|Confirm and schedule|it is not there/ })).toBeNull();
});
it.each(["rejected", "cancelled-before-send"] as const)("preserves the saved %s cause", outcome => {
  const sentence = outcome === "rejected" ? "Buffer did not accept this post: the account is disconnected. Nothing was sent." : "Nothing was sent. The account changed before sending.";
  fx.readiness = { ...ready, recovery: recovery({ outcome, nextAction: "review", sentence }) }; show();
  expect(screen.getByText(sentence)).toBeVisible(); expect(fx.prepare).not.toHaveBeenCalled();
});

it("keeps the safe upload refusal visible after the checks pass again", async () => {
  const sentence = "Image upload timed out. Nothing was scheduled. Try again.";
  fx.confirm.mockResolvedValue({ outcome: "refused", sentence });
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Confirm and schedule" }));
  expect(await screen.findByText(sentence)).toBeVisible();
  expect(fx.confirm).toHaveBeenCalledOnce();
});

it("names media when the reviewed images changed", async () => {
  fx.confirm.mockResolvedValue({ outcome: "stale-review", changed: ["media"], sentence: "Review again." });
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Confirm and schedule" }));
  expect(await screen.findByText(/changed after you reviewed it: media/)).toBeVisible();
});
it('shows only the ordered readiness media and descriptions beside the exact text', async () => {
  const media = [
    { id: 'invented-image-2', thumbnailUrl: 'data:image/png;base64,', fileName: 'second.png', altText: 'A quiet harbor', decorative: false, width: 20, height: 20 },
    { id: 'invented-image-1', thumbnailUrl: 'data:image/png;base64,', fileName: 'first.png', altText: 'Retained description', decorative: true, width: 20, height: 20 },
  ];
  fx.readiness = { ...ready, preview: { ...preview, media } }; fx.prepare.mockResolvedValue(fx.readiness);
  show(); await screen.findByText('A quiet harbor');
  expect(screen.getByText('Decorative, no description')).toBeVisible();
  expect(screen.queryByText('Retained description')).toBeNull();
  expect(screen.getByTestId('schedule-review-text').textContent).toBe(preview.text);
  expect(screen.getByRole('list').textContent).toContain('Image 1A quiet harborImage 2Decorative, no description');
});
it("says in the server's own words what is not known about the space", async () => {
  fx.readiness = { ...blocked, checks: [{ id: "capacity", result: "unknown", sentence: "The last count of Buffer’s queue is too old.", fix: { kind: "action", target: "bufferLive.refreshPostCapacity" } }] };
  fx.prepare.mockResolvedValue(fx.readiness); show();
  expect(await screen.findByText("The last count of Buffer’s queue is too old.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Check free spaces" }));
  await waitFor(() => expect(fx.prepare).toHaveBeenCalledTimes(2));
});
describe("a full queue", () => {
  const full = { ...ready, ready: false, waits: true, checks: [{ id: "capacity", result: "fail", sentence: "Buffer is full.", fix: { kind: "wait", target: "capacity" } }] };
  const given = { ...full, confirmation: { stands: true } };
  const notToday = "Buffer already has another post for that day, which did not come from Resonate.";
  const keeps = `${notToday} Resonate keeps checking, and sends it once this is solved.`;
  /** The count of the queue is more than five minutes old. */
  const old = { ...blocked, checks: [{ id: "capacity", result: "unknown", sentence: "The queue check is out of date.", fix: { kind: "action", target: "bufferLive.refreshPostCapacity" } }] };
  const answer = "Confirmed for Tuesday, January 23, 2035 at 9:00 AM (Los Angeles time) on Harbor team. Resonate sends it to Buffer as soon as a place is free.";
  const now = (readiness: unknown) => { fx.readiness = readiness; fx.query.mockResolvedValue(readiness); fx.prepare.mockResolvedValue(readiness); };
  beforeEach(() => { now(full); fx.ahead.mockResolvedValue({ outcome: "waiting", sentence: "Confirmed." }); });

  it("lets the owner confirm now, and sends nothing to Buffer itself", async () => {
    const told = vi.fn();
    render(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} onOutcome={told} />);
    const confirm = await screen.findByRole("button", { name: "Confirm" });
    expect(screen.getByText("No place in Buffer is free now. Confirm this, and Resonate sends it there as soon as there is one. If none is free before its time, it will not go out.")).toBeVisible();
    expect(screen.getByTestId("schedule-review-text").textContent).toBe(preview.text);
    fireEvent.click(confirm); fireEvent.click(confirm);
    expect(await screen.findByText(answer)).toBeVisible();
    expect(fx.ahead).toHaveBeenCalledExactlyOnceWith({ postId, reviewed: full.reviewed });
    expect(fx.confirm).not.toHaveBeenCalled();
    // The screen below keeps this one, so it does not say what a later change can end.
    expect(told).toHaveBeenCalledExactlyOnceWith("You confirmed a post. Until it goes out, the Queue page shows where it stands.");
    expect(screen.getByRole("button", { name: "Done" })).toBeVisible();
  });
  it("sends it right away when a place came free meanwhile", async () => {
    const ui = show(); await screen.findByRole("button", { name: "Confirm" });
    now(ready); ui.rerender(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm and schedule" }));
    await screen.findByText(/^Scheduled for/);
    expect(fx.ahead).not.toHaveBeenCalled();
  });
  it("offers to wait when the last place was taken meanwhile", async () => {
    now(ready); const ui = show(); await screen.findByRole("button", { name: "Confirm and schedule" });
    now(full); ui.rerender(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await screen.findByText(answer);
    expect(fx.confirm).not.toHaveBeenCalled();
  });
  it("does not say that anything may have been sent when no answer came back", async () => {
    fx.ahead.mockRejectedValue(new Error("offline")); show();
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    expect(await screen.findByText("We could not check this post. Check again before scheduling.")).toBeVisible();
    expect(screen.queryByText(/could not confirm this went out/)).toBeNull();
    // It was written down after all.
    now(given);
    fireEvent.click(screen.getByRole("button", { name: "Check status" }));
    expect(await screen.findByText("We could not check this post. Check again before scheduling.", {}, { timeout: 50 }).catch(() => null)).toBeNull();
  });
  it("says when it is confirmed already, and takes that back", async () => {
    now(given); const ui = show();
    expect(await screen.findByText("You confirmed this. Resonate sends it to Buffer as soon as a place is free.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Confirm/ })).toBeNull();
    fx.back.mockImplementation(async () => { now(full); return { sentence: "Taken back. It will not go out until you confirm it again." }; });
    fireEvent.click(screen.getByRole("button", { name: "Take it back" }));
    expect(await screen.findByText("Taken back. It will not go out until you confirm it again.")).toBeVisible();
    ui.rerender(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
    expect(fx.back).toHaveBeenCalledExactlyOnceWith({ postId });
    expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled();
  });
  it("does not go on promising what was taken back in another tab", async () => {
    fx.ahead.mockImplementation(async () => { now(given); return { outcome: "waiting", sentence: "Confirmed." }; });
    const ui = show(); const again = () => ui.rerender(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    expect(await screen.findByText(answer)).toBeVisible();
    again();
    expect(screen.getByText(answer)).toBeVisible();
    now({ ...full, confirmation: { stands: false, sentence: "You took this confirmation back." } }); again();
    expect(screen.queryByText(answer)).toBeNull();
    expect(screen.getByText("This does not go out by itself any more. You took this confirmation back.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled();
    // Every half a minute it is read again. Until that answers, what was said last counts.
    now(undefined); again();
    expect(screen.queryByText(answer)).toBeNull();
    expect(screen.getByText(/any more\. You took this confirmation back\./)).toBeVisible();
    // Confirmed there once more, it counts here too, for the day it has now.
    now({ ...given, confirmation: { stands: true, given: { ...preview, date: "2035-01-24" } } }); again();
    const other = answer.replace("Tuesday, January 23", "Wednesday, January 24");
    expect(screen.getByText(other)).toBeVisible();
    expect(screen.queryByText(/any more/)).toBeNull();
    now(undefined); again();
    expect(screen.getByText(other)).toBeVisible();
  });
  it("tells after an earlier refusal by Buffer that it was confirmed again", async () => {
    const recovery = { attemptId: "a", outcome: "rejected", nextAction: "review", sentence: "Buffer did not accept this post.", date: preview.date, time: preview.time, timezone: preview.timezone, accountLabel: preview.accountLabel, channelId: "c", organizationId: "o" };
    now({ ...full, recovery }); const ui = show();
    expect(await screen.findByText("Buffer did not accept this post.")).toBeVisible();
    expect(screen.queryByText(/You confirmed this again/)).toBeNull();
    expect(screen.queryByText("The earlier try")).toBeNull();
    now({ ...full, confirmation: { stands: true, given: { ...preview, date: "2035-01-24" } }, recovery });
    ui.rerender(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
    expect(screen.getByText("After that, you confirmed it again for Wednesday, January 24, 2035 at 9:00 AM (Los Angeles time) on Harbor team. Resonate sends it to Buffer as soon as a place is free.")).toBeVisible();
    expect(screen.getByText("The earlier try")).toBeVisible();
    expect(screen.getByText("Tuesday, January 23, 2035 at 9:00 AM (Los Angeles time)")).toBeVisible();
  });
  it("does not take a confirmation back in words once the post was handed to Buffer", async () => {
    fx.ahead.mockImplementation(async () => { now(given); return { outcome: "waiting", sentence: "Confirmed." }; });
    const ui = show(); const again = () => ui.rerender(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    expect(await screen.findByText(answer)).toBeVisible();
    const recovery = { attemptId: "a", outcome: "scheduled", nextAction: "none", sentence: "Buffer has it.", date: preview.date, time: preview.time, timezone: preview.timezone, accountLabel: preview.accountLabel, channelId: "c", organizationId: "o" };
    now({ ...blocked, confirmation: { stands: false, used: true }, recovery }); again();
    expect(screen.getByText(/^Scheduled for Tuesday/)).toBeVisible();
    now(undefined); again();
    expect(screen.queryByText(/any more/)).toBeNull();
    expect(screen.queryByText(answer)).toBeNull();
    expect(screen.getByText("Resonate handed this on to Buffer. Checking what came of it…")).toBeVisible();
  });
  it("does not call a confirmation over because a check is out of date", async () => {
    fx.ahead.mockImplementation(async () => { now(given); return { outcome: "waiting", sentence: "Confirmed." }; });
    const ui = show(); const again = () => ui.rerender(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    expect(await screen.findByText(answer)).toBeVisible();
    // The second is what a server says that does not know more.
    for (const state of [{ ...old, confirmation: { stands: true } }, old, given]) {
      now(state); again();
      expect(screen.getByText(answer)).toBeVisible();
      expect(screen.queryByText(/any more/)).toBeNull();
    }
    // Buffer got another post for that day meanwhile.
    now({ ...given, confirmation: { stands: true, sentence: notToday } }); again();
    expect(screen.getByText(`You confirmed this. ${keeps}`)).toBeVisible();
    expect(screen.queryByText(/as soon as a place is free/)).toBeNull();
    expect(screen.getByRole("button", { name: "Done" })).toBeVisible();
  });
  it("says that the yes still counts while something has to be checked again", async () => {
    now({ ...old, confirmation: { stands: true } }); show();
    expect(await screen.findByText("You confirmed this, and that still counts.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Check free spaces" })).toBeVisible();
  });
  it("says why it is held, instead of when it goes", async () => {
    now({ ...given, confirmation: { stands: true, sentence: notToday } }); const ui = show();
    expect(await screen.findByText(`You confirmed this. ${keeps}`)).toBeVisible();
    expect(screen.queryByText(/as soon as a place is free/)).toBeNull();
    now({ ...ready, confirmation: { stands: true, sentence: notToday } });
    ui.rerender(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
    expect(screen.getByText(`You confirmed this already. ${keeps} You can also do it yourself now.`)).toBeVisible();
    expect(screen.queryByText(/A place in Buffer is free now/)).toBeNull();
  });
  it("says that it was confirmed when a place has just come free", async () => {
    now({ ...ready, confirmation: { stands: true } }); show();
    expect(await screen.findByText("You confirmed this already. A place in Buffer is free now, and Resonate sends it there by itself if nothing else is in the way. You can also do it yourself now.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirm and schedule" })).toBeEnabled();
  });
  it("shows why it is not taken, and lets the owner read it again", async () => {
    fx.ahead.mockResolvedValue({ outcome: "stale-review", sentence: "", changed: ["text"] }); show();
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    expect(await screen.findByText(/This post changed after you reviewed it: text\. Review it again\./)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Review again" }));
    expect(await screen.findByRole("button", { name: "Confirm" })).toBeEnabled();
  });
});
it('sends a failing media check through the existing fix target', async () => {
  const fix = vi.fn(); fx.readiness = { ...blocked, checks: [{ id:'media', result:'fail', sentence:'Add alt text or mark this image as decorative.', fix:{kind:'field',target:'media'} }] };
  fx.prepare.mockResolvedValue(fx.readiness);
  render(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} onFix={fix} />);
  fireEvent.click(await screen.findByRole('button',{name:'Edit media'})); expect(fix).toHaveBeenCalledWith('media');
});
it("checks an article again right here, instead of sending the owner to the editor", async () => {
  const fix = vi.fn(); fx.readiness = { ...blocked, checks: [{ id: "article", result: "unknown", sentence: "The article could not be verified as live.", fix: { kind: "action", target: "articlePublication.refresh" } }] };
  fx.prepare.mockResolvedValue(fx.readiness);
  render(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} onFix={fix} />);
  fireEvent.click(await screen.findByRole("button", { name: "Check article" }));
  await waitFor(() => expect(fx.prepare).toHaveBeenCalledTimes(2)); expect(fix).not.toHaveBeenCalled();
});
it("does not call a post scheduled when its time passed without an answer, and asks Buffer again", async () => {
  fx.readiness = { ...ready, recovery: recovery({ outcome: "scheduled", nextAction: "inspect", providerPostId: "sent-1" }) };
  fx.query.mockResolvedValue(fx.readiness);
  const ui = render(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} plain overdue />);
  expect(await screen.findByText(/Buffer accepted this post, but has not said that it went out/)).toBeVisible();
  expect(screen.queryByText(/^Scheduled for/)).toBeNull(); expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
  // A check that was refused has not told us anything.
  fx.refresh.mockResolvedValueOnce({ updated: false, reason: "Live provider gate is off." });
  fireEvent.click(screen.getByRole("button", { name: "Ask Buffer again" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Buffer gave no new answer just now. Try again in a few minutes.");
  expect(screen.queryByText(/still has not said/)).toBeNull(); expect(document.body.textContent).not.toMatch(/gate/);
  expect(fx.refresh).toHaveBeenCalledExactlyOnceWith({ postId, attemptId: "attempt-1" });
  fx.refresh.mockResolvedValueOnce({ updated: true });
  await waitFor(() => expect(screen.getByRole("button", { name: "Ask Buffer again" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Ask Buffer again" }));
  expect(await screen.findByText(/still has not said that it went out/)).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull(); expect(fx.confirm).not.toHaveBeenCalled();
  // Nothing on this screen is for finding faults.
  expect(document.body.textContent).not.toMatch(/attempt-1|original-org|original-account|reference/i);
  ui.unmount();
  render(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
  expect(await screen.findByText(/^Scheduled for/)).toBeVisible(); expect(screen.getByText("Send details")).toBeInTheDocument();
});
it("does not name server settings on a plain screen", async () => {
  fx.readiness = { ...ready, ready: false, reviewed: undefined, checks: [{ id: "gate", result: "fail", sentence: "BUFFER_API_KEY is missing.", fix: { kind: "setting", target: "BUFFER_API_KEY" } }] };
  fx.prepare.mockResolvedValue(fx.readiness); const fix = vi.fn();
  render(<ScheduleReview postId={postId} unsavedChanges={false} onFix={fix} onClose={vi.fn()} plain />);
  expect(await screen.findByText("The Buffer connection needs to be set up.")).toBeVisible();
  expect(document.body.textContent).not.toMatch(/BUFFER_API_KEY/);
  fireEvent.click(screen.getByRole("button", { name: "Open Settings" })); expect(fix).toHaveBeenCalledWith("Settings");
});
it("puts everything under an embedded review out of reach until it closes", async () => {
  // As in the calendar, where the panel lies beside other things.
  const panel = (late?: boolean) => <div><nav>Elsewhere</nav><aside><header>Title</header><main>Text</main><footer><div><ScheduleReviewTrigger embedded postId={postId} /><button>Next post</button>{late && <button>Cancel in Buffer</button>}</div></footer></aside></div>;
  const ui = render(panel());
  const trigger = screen.getByRole("button", { name: "Schedule…" });
  const inert = () => [screen.getByText("Title"), screen.getByText("Text"), screen.getByRole("button", { name: "Next post" }), trigger].map((el) => Boolean(el.inert));
  fireEvent.click(trigger);
  await screen.findByRole("button", { name: "Confirm and schedule" });
  expect(inert()).toEqual([true, true, true, true]);
  expect(Boolean(screen.getByText("Elsewhere").inert)).toBe(false);
  // What appears while the review is open is covered as well.
  ui.rerender(panel(true));
  await waitFor(() => expect(screen.getByRole("button", { name: "Cancel in Buffer" }).inert).toBe(true));
  // Closing brings it back in time to take the focus.
  const focused: boolean[] = [];
  trigger.addEventListener("focus", () => focused.push(Boolean(trigger.inert)));
  fireEvent.keyDown(document.querySelector("[data-schedule-open]")!, { key: "Escape" });
  expect(inert()).toEqual([false, false, false, false]);
  expect(screen.getByRole("button", { name: "Cancel in Buffer" }).inert).toBe(false);
  expect(focused).toEqual([false]);
});
it("gets on with the review once a check that failed works again", async () => {
  fx.prepare.mockRejectedValueOnce(new Error("offline"));
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Check status" }));
  expect(await screen.findByRole("button", { name: "Confirm and schedule" })).toBeEnabled();
  expect(fx.prepare).toHaveBeenCalledTimes(2); expect(fx.confirm).not.toHaveBeenCalled();
});
it("does not open while its post is being saved", () => {
  const ui = render(<ScheduleReviewTrigger embedded disabled postId={postId} />);
  expect(screen.getByRole("button", { name: "Schedule…" })).toBeDisabled();
  ui.rerender(<ScheduleReviewTrigger embedded postId={postId} />);
  expect(screen.getByRole("button", { name: "Schedule…" })).toBeEnabled();
});
