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

for (const width of [1360,390]) test(`Suggestions from published posts are read, picked and saved at ${width}px`, async ({page}) => {
  const fixture = await mockSyncFixture<VoiceFixture>(page, "voice"); fixture.mode = "chosen";
  await page.setViewportSize({width,height:1000});
  // The way that leads here from the Queue page.
  await page.goto("/settings/voice?brand=corvo&open=chosen&return=%2Fqueue%3FbrandId%3Dcorvo");
  await expect(page.getByRole("link", {name:"Back to Queue"})).toHaveAttribute("href", "/queue?brandId=corvo");
  await expect(page.getByLabel("Voice text", {exact:true})).toHaveValue(/Invented voice version 3/);
  const section = page.getByRole("region", {name:"Compare with your posts"});
  await expect(section.getByRole("heading")).toBeInViewport();
  await expect(section.getByText("Costs up to $0.08. $0.00 of $1.00 was used in the last 24 hours.")).toBeVisible();
  await page.screenshot({path:`test-results/voice-compare-${width}.png`, fullPage:true});
  await section.getByRole("button", {name:"Compare with my posts"}).click();
  await expect(section.getByText(/^Suggestions from 11 posts from Feb 8, 2026 to Nov 3, 2026\./)).toBeVisible();
  await expect(section.getByRole("button", {name:"Save as version 4"})).toBeDisabled();
  // A row is ticked by its words as well as by its box.
  await section.getByText("Open with where you stood").click();
  await section.getByRole("checkbox", {name:/^Change From Invented voice version 3.* To Invented voice version 3/}).press("Space");
  await page.screenshot({path:`test-results/voice-suggestions-${width}.png`, fullPage:true});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const button of await page.locator("main button, main input:not([type=checkbox]), main label:has(input[type=checkbox])").all()) {
    if (!await button.isVisible()) continue;
    const box = await button.boundingBox(); expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await section.getByRole("button", {name:"Save 2 changes as version 4"}).click();
  await expect(page.getByText("Saved as version 4. The version before it is in the list below.")).toBeVisible();
  await expect(page.getByLabel("Voice text", {exact:true})).toHaveValue(/end most posts with one question\.[^]*- Open with where you stood/);
  await expect(section.getByRole("button", {name:"Compare with my posts"})).toBeVisible();
  // Restoring is how a change is taken back.
  await page.getByRole("button", {name:"View version 3", exact:true}).click();
  await expect(section).toHaveCount(0);
  await page.getByRole("button", {name:"Restore this version"}).click();
  await expect(page.getByText("Saved as version 5.", {exact:true})).toBeVisible();
  expect(fixture.writes).toEqual(["voiceComparison:compare", "voiceComparison:save", "voice:saveProfile"]);
});

test("A comparison that brings nothing, is refused, or is not possible says so", async ({page}) => {
  const fixture = await mockSyncFixture<VoiceFixture>(page, "voice"); fixture.mode = "chosen"; fixture.comparison = "busy";
  await page.goto("/settings/voice?brand=corvo&open=chosen");
  const compare = page.getByRole("button", {name:"Compare with my posts"});
  await compare.click();
  await expect(page.getByText("The writing service is busy. Nothing was saved. Try again in a minute.")).toBeVisible();
  fixture.comparison = "nothing";
  await compare.click();
  await expect(page.getByText("No changes stood out in 11 posts from Feb 8, 2026 to Nov 3, 2026.")).toBeVisible();
  await expect(page.getByText(/The writing service is busy/)).toHaveCount(0);
  fixture.noComparing = "Today’s limit for writing with AI is reached. Try again tomorrow.";
  await page.getByRole("button", {name:"OK", exact:true}).click();
  await expect(page.getByText(/^Today’s limit/)).toBeVisible();
  await expect(compare).toHaveCount(0);
});
