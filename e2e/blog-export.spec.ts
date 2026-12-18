import { test, expect } from "@playwright/test";
import { mockSyncFixture, type BlogExportFixture } from "./test-support/fixtures";

test("canonical composer saves, reviews and exports published intent using mocks",async({page})=>{
  const fixture = await mockSyncFixture<BlogExportFixture>(page, "blog-export");
  await page.goto("/?postId=fixture-blog");
  const detail=page.getByLabel("Publishing item detail");
  await expect(detail).toBeVisible();
  await expect(page.getByLabel("Publication intent")).toHaveValue("draft");
  await page.getByLabel("Publication intent").selectOption("published");
  await page.getByLabel("Cover image alt text").fill("  Exact reviewed alt text.  ");
  await page.getByRole("button",{name:"Save Composer Changes"}).click();
  await expect.poll(()=>fixture.mutations.some(m=>m.udfPath==="publishing:updateBlogMetadata")).toBe(true);
  await page.getByText("Saved export preview",{exact:true}).click();
  await expect(page.getByText("fixture/site",{exact:false})).toBeVisible();
  await expect(page.getByText(/future date/).first()).toBeVisible();
  await page.getByRole("button",{name:/Approve/}).first().click();
  await detail.getByRole("button",{name:"Open PR",exact:true}).click();
  await expect.poll(()=>fixture.exports.length).toBe(1);
  expect(fixture.exports[0]).toEqual({postId:"fixture-blog"});
  expect(fixture.mutations.some(m=>m.udfPath==="bufferLive:submit")).toBe(false);
  await page.screenshot({path:"test-results/blog-export.png",fullPage:true});
  await page.reload();
  await expect(page.getByLabel("Cover image alt text")).toHaveValue("  Exact reviewed alt text.  ");
});

for (const width of [1360, 390]) {
  for (const scenario of ["stale", "sent", "approval"] as const) {
    test(`safe saves show ${scenario} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const fixture = await mockSyncFixture<BlogExportFixture>(page, "blog-export");
      fixture.setSaveScenario(scenario);
      await page.goto("/?postId=fixture-blog");
      const detail = page.getByLabel("Publishing item detail");
      const content = detail.getByRole("textbox", { name: "Content", exact: true });
      await content.fill("Keep these local edits.");
      await detail.getByRole("button", { name: "Save Composer Changes" }).click();
      const message = scenario === "approval"
        ? detail.getByText("Editing returns this post to draft. Edit anyway?")
        : scenario === "stale"
          ? detail.getByText("This post changed somewhere else.")
          : detail.getByText(/This post can no longer be edited.*Published/i);
      await expect(message).toBeVisible();
      await expect(content).toHaveValue("Keep these local edits.");
      await message.evaluate(element => element.scrollIntoView({block: "center"}));
      await page.screenshot({ path: `test-results/ux-17a-${scenario}-${width}.png` });
      if (scenario === "stale") {
        await detail.getByRole("button", { name: "Reload", exact: true }).click();
        await expect(content).toHaveValue(/Approved fixture prose/);
      } else if (scenario === "approval") {
        await detail.getByRole("button", { name: "Edit anyway" }).click();
        await expect.poll(() => fixture.mutations.filter(m => m.udfPath === "publishing:updateContent").length).toBe(2);
        expect(fixture.mutations.at(-1)?.args[0].acknowledgeApprovalReset).toBe(true);
      } else {
        await expect(content).toBeDisabled();
      }
    });
  }
}
