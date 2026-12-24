import { expect, test } from "@playwright/test";
import { mockSyncFixture } from "./test-support/fixtures/registry";
import { SCHEDULE_PREVIEW_TEXT, type ScheduleReviewFixture, type ScheduleReviewMode } from "./test-support/fixtures/scheduleReview.fixture";
import { readPublishingCopy } from "./test-support/publishingWords";

const outcomes = ["scheduled", "stale-review", "refused", "cancelled-before-send", "rejected", "held-as-draft", "unknown"] as const;
const states = ["unsaved", "checking", "blocked", "viewer", "review", "confirming", "empty", "error", "pending", "unknown-with-id", "settled-hold", ...outcomes] as const;
for (const width of [1360, 390]) {
  test(`LM-03 upload timeout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.clock.install({ time: new Date("2035-01-22T18:00:00Z") });
    const fx = await mockSyncFixture<ScheduleReviewFixture>(page, "schedule-review");
    fx.mode = "upload-error";
    await page.goto("/?postId=schedule-post");
    const editor = page.getByRole("complementary", { name: "Publishing item detail" });
    await editor.getByRole("button", { name: "Schedule…" }).click();
    const review = editor.getByLabel("Schedule review", { exact: true });
    const confirm = review.getByRole("button", { name: "Confirm and schedule" });
    await confirm.click();
    await expect(review.getByText("Image upload timed out. Nothing was scheduled. Try again.")).toBeVisible();
    await expect(confirm).toBeEnabled();
    expect(fx.calls.filter(call => call.path === "bufferLive:confirmAndSchedule")).toHaveLength(1);
    await page.screenshot({ path: `test-results/lm-03-upload-error-${width}.png`, fullPage: true });
  });
  for (const state of states) {
    test(`UX-19b ${state} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.clock.install({ time: new Date("2035-01-22T18:00:00Z") });
      const fx = await mockSyncFixture<ScheduleReviewFixture>(page, "schedule-review");
      fx.mode = ["unsaved", ...outcomes].includes(state) ? "review" : state as ScheduleReviewMode;
      await page.goto("/?postId=schedule-post");
      const editor = page.getByRole("complementary", { name: "Publishing item detail" });
      await expect(editor).toBeVisible();
      if (state === "unsaved") await editor.getByRole("textbox", { name: "Content", exact: true }).fill("Unsaved harbor note");
      await editor.getByRole("button", { name: "Schedule…" }).click();
      const review = editor.getByLabel("Schedule review", { exact: true });
      await expect(review).toBeVisible();
      if (state === "unsaved") {
        await expect(review.getByText("Save your changes before scheduling.", { exact: true })).toBeVisible();
        expect(fx.calls).toEqual([]);
      } else if (state === "checking") {
        await expect.poll(() => fx.calls.some(call => call.path === "prepareForPublish:prepareForPublish")).toBe(true);
        await expect(review.getByText("Checking the account and its free slots…", { exact: true })).toBeVisible();
      } else if (["review", "confirming", ...outcomes].includes(state)) {
        const confirm = review.getByRole("button", { name: "Confirm and schedule", exact: true });
        await expect(confirm).toBeEnabled();
        expect(await review.getByTestId("schedule-review-text").textContent()).toBe(SCHEDULE_PREVIEW_TEXT);
        if (state !== "review") {
          fx.mode = state as ScheduleReviewMode;
          await confirm.click();
          if (state === "confirming") await expect(confirm).toBeDisabled();
          else if (state === "scheduled") await expect(review.getByText(/^Scheduled for .* on Harbor team\.$/)).toBeVisible();
          else if (state === "stale-review") await expect(review.getByText(/This post changed after you reviewed it: text, time/)).toBeVisible();
          else if (state === "refused") await expect(review.getByRole("list", { name: "What needs attention" })).toBeVisible();
          else if (state === "cancelled-before-send") await expect(review.getByText(/^Nothing was sent\./)).toBeVisible();
          else if (state === "rejected") await expect(review.getByText(/^Buffer did not accept this post:/)).toBeVisible();
          else if (state === "held-as-draft") await expect(review.getByText("Buffer holds this as a draft. It is not scheduled.", { exact: true })).toBeVisible();
          else await expect(review.getByText("We could not confirm this went out. Check the account before trying again.", { exact: true })).toBeVisible();
          expect(fx.calls.filter(call => call.path === "bufferLive:confirmAndSchedule")).toEqual([{ path: "bufferLive:confirmAndSchedule", args: { postId: "schedule-post", reviewed: "schedule-reviewed-exact" } }]);
        }
      } else if (state === "viewer") {
        await expect(review.getByText("You need editor access to schedule this post.", { exact: true })).toBeVisible();
        await expect(review.getByRole("button", { name: "Confirm and schedule" })).toHaveCount(0);
      } else if (state === "blocked") {
        await expect(review.getByRole("list", { name: "What needs attention" }).getByRole("listitem")).toHaveCount(3);
      } else if (state === "empty") await expect(review.getByText("Enter text for this post.", { exact: true })).toBeVisible();
      else if (state === "error") await expect(review.getByText("We could not check this post. Check again before scheduling.", { exact: true })).toBeVisible();
      else if (state === "pending") await expect(review.getByText("Checking whether Buffer accepted this post", { exact: true })).toBeVisible();
      else if (state === "unknown-with-id") {
        await expect(review.getByRole("button", { name: "Refresh status", exact: true })).toBeEnabled();
        await expect(review.getByRole("button", { name: /it is not there/ })).toHaveCount(0);
      } else if (state === "settled-hold") await expect(review.getByText(/You checked the account, but Buffer has not confirmed/)).toBeVisible();
      if (state !== "scheduled") await expect(review.getByText(/\bScheduled\b/)).toHaveCount(0);
      await expect(review.getByRole("button", { name: /retry/i })).toHaveCount(0);
      expect(await readPublishingCopy(review, [SCHEDULE_PREVIEW_TEXT, "More from the harbor crew."])).toEqual([]);
      await page.screenshot({ path: `test-results/ux-19b-${state}-${width}.png`, fullPage: true });
      if (state === "unknown") {
        await review.getByRole("button", { name: "I checked: it is not there", exact: true }).click();
        await expect(review.getByText(/drafts, scheduled and published posts/)).toBeVisible();
        await page.screenshot({ path: `test-results/ux-19b-settlement-confirm-${width}.png`, fullPage: true });
      }
      if (state === "checking" || state === "confirming") fx.release();
    });
  }
}

test("UX-19b pending reload rechecks the deadline, asks again, and retains original-account restrictions", async ({ page }) => {
  await page.clock.install({ time: new Date("2035-01-22T18:00:00Z") });
  const fx = await mockSyncFixture<ScheduleReviewFixture>(page, "schedule-review"); fx.mode = "pending";
  await page.goto("/?postId=schedule-post");
  const editor = page.getByRole("complementary", { name: "Publishing item detail" });
  await editor.getByRole("button", { name: "Schedule…" }).click();
  await page.reload(); await editor.getByRole("button", { name: "Schedule…" }).click();
  await expect(editor.getByText("Checking whether Buffer accepted this post", { exact: true })).toBeVisible();
  fx.mode = "unknown"; await page.clock.runFor(2000);
  const review = editor.getByLabel("Schedule review", { exact: true });
  await expect(review.getByText("Original harbor account", { exact: true })).toBeVisible();
  await review.getByRole("button", { name: "I checked: it is not there", exact: true }).click();
  await expect(review.getByText(/drafts, scheduled and published posts/)).toBeVisible();
  expect(fx.calls.some(call => call.path === "publishing:settleUnknownSend")).toBe(false);
  await review.getByRole("button", { name: "Confirm it is not there", exact: true }).click();
  await expect(review.getByText(/You checked the account, but Buffer has not confirmed/)).toBeVisible();
  expect(fx.calls.filter(call => call.path === "publishing:settleUnknownSend")).toEqual([{ path: "publishing:settleUnknownSend", args: { postId: "schedule-post", attemptId: "schedule-attempt" } }]);
  await expect(review.getByRole("link", { name: "Open original account" })).toHaveAttribute("href", "https://publish.buffer.com/channels/original-page");
  await expect(review.getByRole("button", { name: /retry|Review again|Confirm and schedule/i })).toHaveCount(0);
  expect(fx.calls.some(call => call.path === "bufferLive:confirmAndSchedule")).toBe(false);
});

test("UX-19b row keyboard review keeps focus inside and restores it on close", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2035-01-22T18:00:00Z"));
  const fx = await mockSyncFixture<ScheduleReviewFixture>(page, "schedule-review"); fx.mode = "blocked";
  await page.goto("/?postId=schedule-post");
  const row = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Read the tide", exact: true }) });
  const trigger = row.getByRole("button", { name: "Schedule…" }); await trigger.focus(); await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Schedule post" });
  await expect(dialog.getByRole("list", { name: "What needs attention" }).getByRole("listitem")).toHaveCount(3);
  await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "Check account", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: "Publishing item detail" }).getByRole("button", { name: "Refresh destination", exact: true })).toBeFocused();
  fx.mode = "review"; await trigger.focus(); await page.keyboard.press("Enter");
  await expect(dialog.getByRole("button", { name: "Confirm and schedule" })).toBeEnabled();
  await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "Confirm and schedule" })).toBeFocused();
  await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "Confirm and schedule" })).toBeFocused();
  // Check focus as soon as the updated controls enter the DOM. Waiting for a
  // later effect can hide a lost Tab between confirmation and the outcome.
  await dialog.evaluate(root => {
    const observer = new MutationObserver(() => {
      if (![...root.querySelectorAll("button")].some(button => button.textContent === "Done")) return;
      root.setAttribute("data-outcome-focus", String(root.contains(document.activeElement)));
      observer.disconnect();
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
  });
  await page.keyboard.press("Enter");
  const done = dialog.getByRole("button", { name: "Done", exact: true });
  await expect(done).toBeVisible();
  expect(await dialog.getAttribute("data-outcome-focus")).toBe("true");
  await page.keyboard.press("Tab");
  await expect(done).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
