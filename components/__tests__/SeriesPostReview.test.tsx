import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useAction, useMutation, useQueries, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { expect, it, vi } from "vitest";
import { SeriesPostReview } from "../PersistedPublishingPanel";

const query = vi.hoisted(() => vi.fn());
vi.mock("convex/react", () => ({
  useQuery: vi.fn(), useQueries: vi.fn(), useMutation: vi.fn(), useAction: vi.fn(),
  useConvex: () => ({ query }), useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
}));

function show(options: {
  detached?: boolean; otherCampaign?: boolean; channel?: string; disabled?: boolean;
  prior?: "unknown" | "scheduled" | "rejected"; full?: boolean; blocked?: boolean | "account"; noSetup?: boolean; confirmation?: Record<string, unknown>; reading?: boolean;
} = {}) {
  const schedule = { scheduledDate: "2035-01-22", scheduledTime: "15:30", timezone: "UTC" };
  const post = {
    _id: "part-post", brandId: "corvo", channelId: options.channel ?? "linkedin",
    title: "Morning checklist", content: "Read the tide table before leaving.",
    status: "scheduled", approvalState: "unapproved", updatedAt: 1,
    sourceCampaignId: options.otherCampaign ? "unrelated" : "series-plan", ...schedule,
  };
  const row = {
    post, intent: schedule, attemptCount: options.prior ? 1 : 0, saveVersion: "saved-v1",
    providerState: { status: options.prior ? "queued" : "not-submitted" },
  };
  const setup = { series: { _id: "series-one", title: "Notes from the harbor" }, campaignId: "series-plan",
    basics: { brandId: "corvo", partCount: 5 } };
  const readiness = {
    confirmation: options.confirmation,
    ready: !options.prior && !options.blocked, ...(options.full ? { waits: true } : {}), reviewed: "reviewed-v1",
    checks: options.blocked === "account"
      ? [{ result: "fail", id: "account", sentence: "Check the account.", fix: { kind: "action", target: "bufferLive.refreshPostDestination" } }]
      : options.blocked ? [{ result: "fail", id: "time", sentence: "Change the time.", fix: { kind: "field", target: "scheduledTime" } }] : [],
    preview: { text: post.content, accountLabel: "Harbor team", date: schedule.scheduledDate, time: schedule.scheduledTime, timezone: schedule.timezone },
    recovery: options.prior ? { outcome: options.prior, nextAction: options.prior === "rejected" ? "review" : "inspect", attemptId: "earlier", sentence: "Check the earlier post.", accountLabel: "Harbor team",
      date: schedule.scheduledDate, time: schedule.scheduledTime, timezone: schedule.timezone } : undefined,
  };
  const asked: number[] = [];
  const save = vi.fn().mockImplementation(async args => {
    Object.assign(post, { content: args.content });
    readiness.preview.text = post.content;
    return { changed: true, saveVersion: "saved-v2" };
  });
  const prepare = vi.fn().mockResolvedValue(readiness);
  const confirm = vi.fn().mockResolvedValue({ outcome: "scheduled", sentence: "Confirmed." });
  const other = vi.fn(), ahead = vi.fn();
  vi.mocked(useMutation).mockImplementation(ref => ({
    "publishing:updateContent": save, "sendConfirmations:confirm": ahead,
  })[getFunctionName(ref)] ?? other);
  vi.mocked(useAction).mockImplementation(ref => ({
    "prepareForPublish:prepareForPublish": prepare,
    "bufferLive:confirmAndSchedule": confirm,
  })[getFunctionName(ref)] ?? other);
  vi.mocked(useQuery).mockImplementation((ref, args) => {
    if (args === "skip") return;
    switch (getFunctionName(ref)) {
      case "seriesSetup:get": return options.noSetup ? null : setup;
      case "series:entries": return { page: options.detached ? [] : [{ kind: "sequence", sequence: 1, posts: [row] }] };
      case "publishing:getCalendarItem": return row;
      case "publishing:bufferLiveSubmissionEnabled": return { enabled: !options.disabled };
      case "publishReadiness:getPublishReadiness":
        asked.push((args as { refreshKey: number }).refreshKey);
        return options.reading ? undefined : readiness;
      case "articleDependencies:details": return { post, hold: null, article: null };
    }
  });
  vi.mocked(useQueries).mockReturnValue({ readiness });
  query.mockResolvedValue(readiness);
  const ui = render(<SeriesPostReview seriesId="series-one" postId="part-post" />);
  const say = (confirmation: Record<string, unknown>) => {
    readiness.confirmation = confirmation;
    ui.rerender(<SeriesPostReview seriesId="series-one" postId="part-post" />);
  };
  return { prepare, save, confirm, ahead, other, post, say, asked, options };
}

it("lands directly on the draft with no automatic side effects, unrelated panels or inferred scheduling", () => {
  const fx = show();
  expect(screen.getByRole("link", { name: "Back to series" })).toHaveAttribute("href", "/series?seriesId=series-one");
  expect(screen.getByText("Part 1 of 5 · Corvo Labs · LinkedIn")).toBeVisible();
  expect(screen.getByText("Draft")).toBeVisible();
  expect(screen.getByLabelText("Post text")).toHaveValue(fx.post.content);
  expect(screen.getByLabelText("Date")).toHaveValue("2035-01-22");
  expect(screen.queryByText("Parent article and final link")).toBeNull();
  expect(screen.queryByText("Production deployment")).toBeNull();
  expect(screen.queryByText("Social connections")).toBeNull();
  expect(screen.queryByText("Refresh destination")).toBeNull();
  expect(screen.queryByRole("button", { name: /approve|submit|delete|confirm and schedule/i })).toBeNull();
  expect(fx.prepare).not.toHaveBeenCalled();
  expect(fx.confirm).not.toHaveBeenCalled();
  expect(fx.save).not.toHaveBeenCalled();
  expect(fx.other).not.toHaveBeenCalled();
});

it("guards dirty edits and reuses the saved version for the separate, explicit confirmation", async () => {
  const fx = show();
  fireEvent.change(screen.getByLabelText("Post text"), { target: { value: "Check the tide at dawn." } });
  fireEvent.click(screen.getByRole("button", { name: "Schedule…" }));
  const dialog = within(screen.getByRole("dialog", { name: "Schedule post" }));
  expect(dialog.getByText("Save your changes before scheduling.")).toBeVisible();
  expect(fx.prepare).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
  const submit = await screen.findByRole("button", { name: "Confirm and schedule" });
  expect(fx.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ postId: "part-post", expectedSaveVersion: "saved-v1", content: "Check the tide at dawn." }));
  expect(screen.getByTestId("schedule-review-text")).toHaveTextContent("Check the tide at dawn.");
  expect(fx.prepare).toHaveBeenCalledOnce();
  expect(fx.confirm).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await screen.findByText(/^Scheduled for .* on Harbor team\.$/, { selector: '[data-tone="success"] *' });
  expect(fx.confirm).toHaveBeenCalledExactlyOnceWith({ postId: "part-post", reviewed: "reviewed-v1" });
  expect(fx.other).not.toHaveBeenCalled();
});

it.each([{ detached: true }, { otherCampaign: true }, { noSetup: true }, { channel: "corvo-blog" }, { channel: "linkedin-article" }])(
  "never exposes review for a mismatched link %o", options => {
    const fx = show(options);
    expect(screen.getByText("This post is unavailable")).toBeVisible();
    expect(screen.queryByLabelText("Post text")).toBeNull();
    expect(screen.queryByRole("button", { name: "Schedule…" })).toBeNull();
    expect(fx.prepare).not.toHaveBeenCalled();
  },
);

it("keeps scheduling unavailable when the live switch is off", () => {
  show({ disabled: true });
  expect(screen.getByText(/Live sending is turned off/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /schedule|simulate|approve/i })).toBeNull();
});

it("returns a blocked review to the affected field without leaving the series", async () => {
  const fx = show({ blocked: true });
  fireEvent.click(screen.getByRole("button", { name: "Schedule…" }));
  fireEvent.click(await screen.findByRole("button", { name: "Edit post" }));
  expect(screen.getByLabelText("Time")).toHaveFocus();
  expect(fx.confirm).not.toHaveBeenCalled();
});

it.each(["scheduled", "unknown"] as const)("shows the verified recovery state for a prior %s result and never resends", async prior => {
  const fx = show({ prior });
  expect(screen.getByText(prior === "scheduled" ? "Scheduled" : "Check status")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "View status" }));
  expect(await screen.findByText(prior === "scheduled" ? /^Scheduled for/ : "Check the earlier post.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Confirm and schedule" })).toBeNull();
  expect(fx.prepare).not.toHaveBeenCalled();
  expect(fx.confirm).not.toHaveBeenCalled();
});

it("says that a confirmed part goes out by itself, for as long as that is so", () => {
  const given = { accountLabel: "Harbor team", date: "2035-01-23", time: "15:30", timezone: "UTC" };
  const cases = [
    [{ stands: true, given }, "Confirmed", "You confirmed this for Tuesday, January 23, 2035 at 3:30 PM (UTC time) on Harbor team. Resonate sends it to Buffer as soon as a place is free.", "Review it again"],
    [{ stands: true, given, sentence: "Your own limit for this account is 0, so nothing goes to Buffer." }, "Cannot go out", /is 0, so nothing goes to Buffer\. Resonate keeps checking/, "Review it again"],
    [{ stands: false, sentence: "You took this confirmation back." }, "Draft", "This date is only a plan. You took this confirmation back.", "Schedule…"],
  ] as const;
  for (const [confirmation, status, words, button] of cases) {
    show({ confirmation });
    expect(screen.getByText(status)).toBeVisible();
    expect(screen.getByText(words)).toBeVisible();
    expect(screen.getByRole("button", { name: button })).toBeVisible();
    cleanup();
  }
  // After an earlier try, what was confirmed since then counts.
  show({ prior: "unknown", confirmation: { stands: true, given } });
  expect(screen.getByText("Confirmed")).toBeVisible();
  cleanup();
  show({ prior: "unknown", confirmation: { stands: false, used: true } });
  expect(screen.getByText("Check status")).toBeVisible();
  cleanup();
  show({ reading: true });
  expect(screen.queryByText("Draft")).toBeNull();
  expect(screen.queryByText(/only a plan/)).toBeNull();
});

it("asks again while a confirmation stands, because time alone ends it", () => {
  vi.useFakeTimers();
  try {
    const fx = show({ confirmation: { stands: true } });
    expect(screen.getByText("Confirmed")).toBeVisible();
    // The new answer takes a moment, and says nothing until then.
    fx.options.reading = true;
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(fx.asked.at(-1)).toBe(1);
    expect(screen.getByText("Confirmed")).toBeVisible();
    fx.options.reading = false;
    fx.say({ stands: false, sentence: "Its time was too close to send it safely." });
    expect(screen.getByText("This date is only a plan. Its time was too close to send it safely.")).toBeVisible();
    act(() => { vi.advanceTimersByTime(90_000); });
    expect(fx.asked.at(-1)).toBe(1);
  } finally { vi.useRealTimers(); }
});

it("does not go on promising what a later change ended", async () => {
  const given = { accountLabel: "Harbor team", date: "2035-01-22", time: "15:30", timezone: "UTC" };
  const fx = show({ prior: "rejected", full: true });
  fireEvent.click(screen.getByRole("button", { name: "View status" }));
  fireEvent.click(await screen.findByRole("button", { name: "Review again" }));
  fx.ahead.mockImplementation(async () => { fx.say({ stands: true, given }); return { outcome: "waiting", sentence: "Confirmed." }; });
  fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
  fireEvent.click(await screen.findByRole("button", { name: "Done" }));
  expect(screen.getByText(/^You confirmed this for Monday, January 22, 2035/)).toBeVisible();
  // It is moved to another day, and the earlier try stays.
  fx.say({ stands: false, sentence: "The post changed after you confirmed it. Review it again." });
  expect(screen.queryByText(/as soon as a place is free/)).toBeNull();
  expect(screen.queryByText(/January 22/)).toBeNull();
});

it("opens the optional account controls only when a blocked review needs them", async () => {
  const fx = show({ blocked: "account" });
  expect(screen.queryByText("Refresh destination")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Schedule…" }));
  fireEvent.click(await screen.findByRole("button", { name: "Check account" }));
  const refresh = await screen.findByRole("button", { name: "Refresh destination" });
  expect(refresh).toBeVisible();
  expect(refresh).toHaveFocus();
  expect(fx.confirm).not.toHaveBeenCalled();
  expect(fx.other).not.toHaveBeenCalled();
});
