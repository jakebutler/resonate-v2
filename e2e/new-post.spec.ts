import { expect, test } from "@playwright/test";
import { mockSyncFixture } from "./test-support/fixtures";

test("New post puts the cursor in Content on the calendar", async ({page}) => {
  await mockSyncFixture(page, "new-post");
  await page.goto("/");
  await page.getByRole("button", { name: "New post", exact:true }).click();
  const field = page.getByRole("textbox", {name:"Content", exact:true});
  await expect(field).toBeFocused();
  await page.keyboard.type("Notes for the first essay");
  await expect(field).toHaveValue("Notes for the first essay");
});
