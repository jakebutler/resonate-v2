import { expect, test } from "@playwright/test";
import { mockSyncFixture } from "./test-support/fixtures";
import "./test-support/fixtures/seriesSetup.fixture";
import type { SeriesSetupFixture } from "./test-support/fixtures/seriesSetup.fixture";

test("start, leave and resume a series with no chosen voice", async ({ page }) => {
  const fixture = await mockSyncFixture<SeriesSetupFixture>(page, "series-setup");
  await page.goto("/series");
  await page.getByRole("link", { name: "New series", exact: true }).click();
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await expect(title).toBeFocused();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  await title.fill("Building Lantern");
  await page.keyboard.press("Tab");
  await expect(page).toHaveURL(/\/series\/new\?id=setup-1$/);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await expect(page.getByText(/No voice set up yet for Corvo Labs/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Set up a voice", exact: true })).toHaveAttribute("href", /return=%2Fseries%2Fnew%3Fid%3Dsetup-1/);
  await expect(page.getByText(/No LinkedIn account is connected for Corvo Labs/)).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.locator('[aria-current="step"]')).toHaveText(/Sources/);
  await expect(page.getByTestId("series-setup")).toHaveAttribute("data-model-actions-disabled", "true");
  await expect(page.getByText(/No voice yet/)).toBeVisible();
  expect(fixture.starts).toBe(1);
  await page.getByRole("link", { name: "Series", exact: true }).last().click();
  const list = page.getByRole("region", { name: "In setup" });
  await expect(list.getByText("Building Lantern")).toBeVisible();
  await expect(list.getByText("Step 2 of 5 · Sources")).toBeVisible();
  await list.getByRole("link", { name: "Continue", exact: true }).click();
  await expect(page.locator('[aria-current="step"]')).toHaveText(/Sources/);
  await page.reload();
  await expect(page.locator('[aria-current="step"]')).toHaveText(/Sources/);
  expect(fixture.starts).toBe(1);
});

test("an empty visit leaves nothing to resume", async ({ page }) => {
  const fixture = await mockSyncFixture<SeriesSetupFixture>(page, "series-setup");
  await page.goto("/series/new");
  await expect(page.getByRole("textbox", { name: "Title" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.getByRole("link", { name: "Back to Series", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Publication series" })).toBeVisible();
  await expect(page.getByRole("region", { name: "In setup" })).toHaveCount(0);
  expect(fixture.starts).toBe(0);
});
