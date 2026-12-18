import { expect, test } from "@playwright/test";
import { mockSyncFixture, type VoiceFixture } from "./test-support/fixtures";

test("Voice setup, writing, versioned saving, choosing and restoring stay offline", async ({page}) => {
  const fixture = await mockSyncFixture<VoiceFixture>(page, "voice");
  await page.goto("/settings/voice?brand=corvo&return=/series/new%3Fid%3Dabc");
  await expect(page.getByText("No voice set up yet")).toBeVisible();
  await expect(page.getByRole("link", {name:"Back to series setup"})).toHaveAttribute("href", "/series/new?id=abc");
  await page.getByRole("button", {name:"Start from Jake Butler, personal"}).click();
  await expect(page.getByRole("button", {name:"Jake Butler, personal", exact:true})).toBeVisible();
  await expect(page.getByText("Chosen", {exact:true})).toHaveCount(0);
  await page.getByRole("button", {name:"Jake Butler, personal", exact:true}).click();
  await page.getByRole("button", {name:"Use this voice for Corvo Labs", exact:true}).click();
  await expect(page.getByText("Chosen", {exact:true})).toHaveCount(1);
  await page.getByRole("button", {name:"Write a voice", exact:true}).click();
  await page.getByLabel("Name", {exact:true}).fill("Meadow notes");
  await page.getByLabel("Voice text", {exact:true}).fill("Invented meadow voice one. Describe paper kites in plain words.");
  await page.getByRole("button", {name:"Save", exact:true}).click();
  await expect(page.getByRole("heading", {name:"Meadow notes", exact:true})).toBeVisible();
  await page.getByRole("button", {name:"Use this voice for Corvo Labs instead of Jake Butler, personal"}).click();
  await expect(page.getByRole("button", {name:"Meadow notes", exact:true}).locator("..")).toContainText("Chosen");
  await expect(page.getByRole("button", {name:"Jake Butler, personal", exact:true}).locator("..")).not.toContainText("Chosen");
  for (const version of [2,3]) {
    await page.getByRole("button", {name:"Edit", exact:true}).click();
    await page.getByLabel("Voice text", {exact:true}).fill(`Invented meadow voice ${version}. Describe paper kites in plain words.`);
    await page.getByRole("button", {name:"Save", exact:true}).click();
    await expect(page.getByText(`Saved as version ${version}.`, {exact:true})).toBeVisible();
  }
  await page.getByRole("button", {name:"View version 1", exact:true}).click();
  await expect(page.getByLabel("Voice text", {exact:true})).toHaveAttribute("readonly", "");
  await page.getByRole("button", {name:"Restore this version"}).click();
  await expect(page.getByText("Saved as version 4.", {exact:true})).toBeVisible();
  await expect(page.getByLabel("Voice text", {exact:true})).toHaveValue("Invented meadow voice one. Describe paper kites in plain words.");
  for (const version of [1,2,3,4]) await expect(page.getByRole("button", {name:`View version ${version}`, exact:true})).toBeVisible();
  expect(fixture.writes).toEqual(["voice:addStartingChoice", "voice:chooseVoice", "voice:createProfile", "voice:chooseVoice", "voice:saveProfile", "voice:saveProfile", "voice:saveProfile"]);
});

test("Without voice access only metadata is shown", async ({page}) => {
  const fixture = await mockSyncFixture<VoiceFixture>(page, "voice"); fixture.mode = "no-grant";
  await page.goto("/settings/voice?brand=corvo");
  await expect(page.getByText("Chosen", {exact:true})).toBeVisible();
  await expect(page.getByText("You can see which voice is chosen. Reading or changing a voice needs access that is set on the server.")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", {name:/Write a voice|Edit|Save|Restore|Use this voice|Harbor notes/})).toHaveCount(0);
  await expect(page.getByText(/Invented voice version/)).toHaveCount(0);
  expect(fixture.writes).toEqual([]);
});

for (const width of [1360,390]) test(`Voice controls fit and work by keyboard at ${width}px`, async ({page}) => {
  await mockSyncFixture(page, "voice");
  await page.setViewportSize({width,height:1000});
  await page.goto("/settings/voice?brand=corvo");
  const write = page.getByRole("button", {name:"Write a voice", exact:true});
  await write.focus(); await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", {name:"Write a voice", exact:true})).toBeVisible();
  await expect(page.getByLabel("Voice text", {exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const button of await page.locator("main button, main input, main textarea").all()) {
    if (!await button.isVisible()) continue;
    const box = await button.boundingBox(); expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});

test("A refused save retains text and unsaved navigation is inline", async ({page}) => {
  const fixture = await mockSyncFixture<VoiceFixture>(page, "voice"); fixture.mode = "refused-save";
  await page.goto("/settings/voice?brand=corvo&return=/series/new");
  await page.getByRole("button", {name:"Harbor notes", exact:true}).click();
  await page.getByRole("button", {name:"Edit", exact:true}).click();
  await page.getByLabel("Voice text", {exact:true}).fill("Invented unsaved harbor notes.");
  await page.getByRole("button", {name:"Save", exact:true}).click();
  await expect(page.getByRole("button", {name:"Reload", exact:true})).toBeVisible();
  await expect(page.getByLabel("Voice text", {exact:true})).toHaveValue("Invented unsaved harbor notes.");
  await page.getByRole("link", {name:"Back to series setup"}).click();
  await page.getByRole("button", {name:"Keep editing", exact:true}).click();
  await expect(page.getByLabel("Voice text", {exact:true})).toHaveValue("Invented unsaved harbor notes.");
});

test("Voice read failures offer an inline retry", async ({page}) => {
  const fixture = await mockSyncFixture<VoiceFixture>(page, "voice"); fixture.mode = "error";
  await page.goto("/settings/voice?brand=corvo");
  await expect(page.getByText("Voices could not be loaded.", {exact:true})).toBeVisible();
  fixture.mode = "empty";
  await page.getByRole("button", {name:"Try again", exact:true}).click();
  await expect(page.getByText("No voice set up yet", {exact:true})).toBeVisible();
});
