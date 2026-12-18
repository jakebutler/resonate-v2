import { expect, test } from "@playwright/test";
import { mockSyncFixture } from "./test-support/fixtures";

test("UX-06 applies local Geist on the canvas and preserves local Forum on Ideas", async ({ page }) => {
  const externalFonts: string[] = [];
  page.on("request", (request) => {
    if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(request.url())) externalFonts.push(request.url());
  });
  await mockSyncFixture(page, "new-post");
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const body = page.locator("body");
  const geist = await page.locator("html").evaluate((element) => getComputedStyle(element).getPropertyValue("--font-geist").trim());
  const firstFamily = (families: string) => families.split(",")[0].trim().replace(/["']/g, "");
  expect(firstFamily(geist)).toMatch(/Geist/i);
  expect(firstFamily(await body.evaluate((element) => getComputedStyle(element).fontFamily))).toBe(firstFamily(geist));
  await expect(body).toHaveCSS("background-color", "rgb(247, 247, 244)");
  await page.goto("/ideas");
  const heading = page.getByRole("heading", { level: 1 }).first();
  await expect(heading).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const forum = await heading.evaluate((element) => getComputedStyle(element).getPropertyValue("--font-forum-loaded").trim());
  expect(firstFamily(forum)).toMatch(/Forum/i);
  expect(firstFamily(await heading.evaluate((element) => getComputedStyle(element).fontFamily))).toBe(firstFamily(forum));
  expect(externalFonts).toEqual([]);
});
