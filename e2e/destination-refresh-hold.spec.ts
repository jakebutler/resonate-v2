import { test, expect } from "@playwright/test";
import { mockSyncFixture } from "./test-support/fixtures";

test("failed destination refresh retains account facts and blocks destination review", async ({
  page,
}) => {
  await mockSyncFixture(page, "destination-refresh-hold");
  await page.goto("/?postId=fixture-social");
  const detail = page.getByLabel("Publishing item detail");
  const panel = detail.getByRole("region", { name: "Buffer destination" });
  await expect(detail.getByRole("button", { name: /simulate submission|retry simulation/i })).toHaveCount(0);
  await expect(panel.getByText(/Fixture Company/)).toBeVisible();
  await expect(
    panel.getByText("Held: Connection lookup failed; refresh Connections."),
  ).toBeVisible();
  await detail.getByRole("button", { name: "Schedule…" }).click();
  const review = detail.getByLabel("Schedule review", { exact: true });
  await expect(review.getByText("We could not check the account. Check it before scheduling.", { exact: true })).toBeVisible();
  await expect(review.getByRole("button", { name: "Confirm and schedule" })).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "Review this destination and schedule" })).toHaveCount(0);
  await review.getByRole("button", { name: "Check account", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: "Refresh destination" }),
  ).toBeEnabled();
  await page.screenshot({
    path: "test-results/destination-refresh-held.png",
    fullPage: true,
  });
});
