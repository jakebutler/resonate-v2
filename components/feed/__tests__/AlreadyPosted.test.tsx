import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { beforeEach, expect, it, vi } from "vitest";
import { AlreadyPosted } from "../AlreadyPosted";
import { ScheduleReview } from "../../publishing/ScheduleReview";

const fx = vi.hoisted(() => ({ detail: undefined as unknown, readiness: undefined as unknown, mark: vi.fn(), keep: vi.fn(), undo: vi.fn(), prepare: vi.fn() }));
type Ref = Parameters<typeof getFunctionName>[0];
vi.mock("convex/react", () => ({
  useConvex: () => ({ query: async () => fx.readiness }),
  useQueries: () => ({ readiness: fx.readiness, post: fx.detail }),
  useAction: () => fx.prepare,
  useMutation: (ref: Ref) => ({ "feed:markPosted": fx.mark, "feed:keepSeparate": fx.keep, "feed:undoPosted": fx.undo })[getFunctionName(ref)],
}));

const postId = "post" as Id<"v2Posts">;
const post = {
  text: "My draft", timezone: "UTC", canEdit: true, receipt: null as string | null,
  question: { id: "found", text: "What went out", at: Date.parse("2026-02-11T12:00:00Z"), url: "https://www.linkedin.com/feed/update/1", seen: "pair", coming: false, from: null as string | null },
};
beforeEach(() => {
  vi.clearAllMocks();
  fx.detail = post;
  for (const call of [fx.mark, fx.keep, fx.undo]) call.mockResolvedValue(null);
});

it("shows both texts and sends each answer with what was on the screen", async () => {
  const answered = vi.fn();
  render(<AlreadyPosted postId={postId} onAnswered={answered} />);
  expect(screen.getByText("My draft")).toBeVisible();
  expect(screen.getByText("What went out")).toBeVisible();
  expect(screen.getByText(/On LinkedIn, Feb 11/)).toBeVisible();
  expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute("href", post.question.url);
  const args = { postId, publishedId: "found", seen: "pair" };
  fireEvent.click(screen.getByRole("button", { name: "Yes, it is already out" }));
  await waitFor(() => expect(answered).toHaveBeenCalledTimes(1));
  expect(fx.mark).toHaveBeenCalledExactlyOnceWith(args);
  fireEvent.click(screen.getByRole("button", { name: "No, a different post" }));
  await waitFor(() => expect(answered).toHaveBeenCalledTimes(2));
  expect(fx.keep).toHaveBeenCalledExactlyOnceWith(args);
});

it("does not call a post out while it still waits in Buffer", async () => {
  fx.detail = { ...post, question: { ...post.question, coming: true, url: null, from: "The other draft" } };
  render(<AlreadyPosted postId={postId} />);
  expect(screen.getByText(/On its way, Feb 11/)).toBeVisible();
  expect(screen.getByText(/already sending that one, from “The other draft”/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /already out/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "No, a different post" }));
  await waitFor(() => expect(fx.keep).toHaveBeenCalledExactlyOnceWith({ postId, publishedId: "found", seen: "pair" }));
});

it("shows the server’s reason, but never the text of an unexpected error", async () => {
  const answered = vi.fn();
  fx.keep.mockRejectedValueOnce({ data: { code: "FEED_REFUSED", message: "The text changed since you opened this." } })
    .mockRejectedValueOnce(new Error("Uncaught TypeError at handler"));
  render(<AlreadyPosted postId={postId} onAnswered={answered} />);
  const no = screen.getByRole("button", { name: "No, a different post" });
  fireEvent.click(no);
  expect(await screen.findByRole("alert")).toHaveTextContent("The text changed since you opened this.");
  await waitFor(() => expect(no).toBeEnabled());
  fireEvent.click(no);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("That did not work. Nothing was changed. Try again."));
  expect(answered).not.toHaveBeenCalled();
});

it("lets a post marked by mistake come back, and gives a viewer no buttons", async () => {
  fx.detail = { ...post, question: null, receipt: "shown" };
  const ui = render(<AlreadyPosted postId={postId} />);
  fireEvent.click(screen.getByRole("button", { name: "It is not on LinkedIn" }));
  await waitFor(() => expect(fx.undo).toHaveBeenCalledExactlyOnceWith({ postId, receipt: "shown" }));
  fx.detail = { ...post, canEdit: false };
  ui.rerender(<AlreadyPosted postId={postId} />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("answers inside the schedule review, then checks the post again", async () => {
  const blocked = { ready: false, route: { kind: "brand-route" }, checks: [
    { id: "already-published", result: "fail", sentence: "This looks like a post that is already out or on its way.", fix: { kind: "action", target: "feed.answer" } },
  ] };
  fx.readiness = blocked;
  fx.prepare.mockResolvedValue(blocked);
  render(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
  expect(await screen.findByText("This looks like a post that is already out or on its way.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "How to fix" })).toBeNull();
  const ready = { ready: true, checks: [], reviewed: "r", route: { kind: "brand-route" }, preview: { text: "My draft", accountLabel: "Page", date: "2035-01-01", time: "09:00", timezone: "UTC" } };
  fx.keep.mockImplementation(async () => { fx.readiness = ready; fx.prepare.mockResolvedValue(ready); return null; });
  fireEvent.click(screen.getByRole("button", { name: "No, a different post" }));
  expect(await screen.findByRole("button", { name: "Confirm and schedule" })).toBeEnabled();
});

it("still offers the way back when an earlier send is on record", async () => {
  fx.detail = { ...post, question: null, receipt: "shown" };
  fx.readiness = {
    ready: false, route: { kind: "brand-route" },
    checks: [{ id: "already-published", result: "fail", sentence: "This post is marked as already published on LinkedIn." }],
    recovery: { attemptId: "a", outcome: "unknown", nextAction: "hold", sentence: "Sending again is blocked.", serverTime: 0,
      accountLabel: "Page", organizationId: "o", channelId: "c", date: "2035-01-01", time: "09:00", timezone: "UTC" },
  };
  const ui = render(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
  expect(await screen.findByText("This post is marked as already published on LinkedIn.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "It is not on LinkedIn" }));
  await waitFor(() => expect(fx.undo).toHaveBeenCalledExactlyOnceWith({ postId, receipt: "shown" }));
  // A send on record with nothing to answer adds nothing.
  fx.detail = { ...post, question: null };
  ui.rerender(<ScheduleReview postId={postId} unsavedChanges={false} onClose={vi.fn()} />);
  expect(screen.queryByText("This post is marked as already published on LinkedIn.")).toBeNull();
});

it("asks for a new answer when one of the texts changes under the owner’s hands", async () => {
  const ui = render(<AlreadyPosted postId={postId} />);
  fx.detail = { ...post, text: "Another draft", question: { ...post.question, seen: "pair 2" } };
  ui.rerender(<AlreadyPosted postId={postId} />);
  for (const name of ["Yes, it is already out", "No, a different post"]) expect(screen.getByRole("button", { name })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "I have compared them" }));
  // The next look-alike, which this answer brings up, is not a change. The page shows it before the answer is settled.
  let done!: () => void;
  fx.keep.mockReturnValueOnce(new Promise<void>((resolve) => { done = resolve; }));
  fireEvent.click(screen.getByRole("button", { name: "No, a different post" }));
  expect(fx.keep).toHaveBeenCalledExactlyOnceWith({ postId, publishedId: "found", seen: "pair 2" });
  fx.detail = { ...post, question: { ...post.question, id: "other", text: "One more", seen: "pair 3" } };
  ui.rerender(<AlreadyPosted postId={postId} />);
  await act(async () => done());
  expect(screen.getByText("One more")).toBeVisible();
  expect(screen.queryByText(/changed while you were looking/)).toBeNull();
  expect(screen.getByRole("button", { name: "Yes, it is already out" })).toBeEnabled();
});

it("keeps the two texts when a read fails, and says so when there never was one", () => {
  const ui = render(<AlreadyPosted postId={postId} />);
  fx.detail = new Error("secret detail");
  ui.rerender(<AlreadyPosted postId={postId} />);
  expect(screen.getByText("What went out")).toBeVisible();
  ui.unmount();
  render(<AlreadyPosted postId={postId} />);
  expect(screen.getByRole("alert")).toHaveTextContent("The other post could not be loaded. Close this and try again.");
  expect(document.body.textContent).not.toMatch(/secret/);
});

it("asks again when the same look-alike comes back with other words", async () => {
  const ui = render(<AlreadyPosted postId={postId} />);
  let done!: () => void;
  fx.keep.mockReturnValueOnce(new Promise<void>((resolve) => { done = resolve; }));
  fireEvent.click(screen.getByRole("button", { name: "No, a different post" }));
  fx.detail = { ...post, question: { ...post.question, text: "Edited since", seen: "pair 2" } };
  ui.rerender(<AlreadyPosted postId={postId} />);
  await act(async () => done());
  expect(screen.getByText(/changed while you were looking/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Yes, it is already out" })).toBeDisabled();
});
