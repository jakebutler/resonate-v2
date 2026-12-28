import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { mockSyncFixture, type Picture, type QueueFeedFixture } from "./test-support/fixtures";
import "./test-support/fixtures/scheduleReview.fixture";
import type { ScheduleReviewFixture } from "./test-support/fixtures/scheduleReview.fixture";
import { readPublishingCopy } from "./test-support/publishingWords";

const open = async (page: Page, set?: (fx: QueueFeedFixture) => void, url = "/queue") => {
  const fx = await mockSyncFixture<QueueFeedFixture>(page, "queue-feed");
  set?.(fx);
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Queue", level: 1 })).toBeVisible();
  return fx;
};
const sent = (fx: QueueFeedFixture, path: string) => fx.calls.filter((call) => call.path === path).map((call) => call.args);
const limitLabel = "The most posts to have in Buffer at once";
const answer = (page: Page) => page.getByRole("region", { name: "Is my feed covered?" });
/** Wait for the panel to finish sliding in. */
const still = (page: Page) => page.getByRole("dialog").evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => {}));
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/queue-${name}.png`, fullPage: true });

// The page asks in the zone of the reader, and that has to be the same on every machine.
test.use({ timezoneId: "America/Los_Angeles" });

for (const width of [1360, 390])
  test(`the queue reads well at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await expect(answer(page).getByRole("heading")).toHaveText("2 posts will not go out until you confirm them");
    await shot(page, `overview-${width}`);
    await answer(page).getByRole("button", { name: "Review the first one" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog").getByText("#Harbor")).toBeVisible();
    await still(page);
    await page.screenshot({ path: `test-results/queue-post-${width}.png` });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Plan new dates" }).click();
    await expect(page.getByRole("dialog").getByText("Three questions before you leave the dock").first()).toBeVisible();
    await still(page);
    await page.screenshot({ path: `test-results/queue-fill-${width}.png` });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
  });

const dialog = (page: Page) => page.getByRole("dialog");
const row = (page: Page, title: string) => page.getByRole("button", { name: title });

test("missed posts get new dates in one step", async ({ page }) => {
  const fx = await open(page, (fx) => { fx.posts = fx.posts.filter((post) => !post.id.startsWith("part-")); });
  await expect(answer(page).getByRole("heading")).toHaveText("5 days in the next two weeks are open");
  await expect(answer(page).getByText("3 posts missed their date and can fill them.")).toBeVisible();
  await answer(page).getByRole("button", { name: "Plan new dates" }).click();
  // Nothing is written until the owner accepts.
  await expect(dialog(page).getByRole("button", { name: "Set 3 dates" })).toBeEnabled();
  await dialog(page).getByRole("button", { name: "Change Thursday, Feb 8" }).click();
  await dialog(page).getByLabel("Post for Thursday, Feb 8").selectOption({ label: "Leave this day open" });
  await dialog(page).getByRole("button", { name: "Change Wednesday, Feb 7" }).click();
  await dialog(page).getByLabel("Post for Wednesday, Feb 7").selectOption({ label: "A note on borrowed boats" });
  expect(sent(fx, "feed:acceptDates")).toEqual([]);

  fx.refuse = { message: "Another post already goes out on that day.", postId: "draft-1" };
  await dialog(page).getByRole("button", { name: /^Set \d dates$/ }).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("“A note on borrowed boats”: Another post already goes out on that day. No date was changed.");
  await still(page);
  await page.screenshot({ path: "test-results/queue-fill-refused.png" });
  fx.refuse = undefined;
  fx.calls.length = 0;
  await dialog(page).getByRole("button", { name: /^Set \d dates$/ }).click();
  await expect(dialog(page)).toHaveCount(0);
  const [{ moves, ...rest }] = sent(fx, "feed:acceptDates") as { moves: { postId: string; scheduledDate: string }[] }[];
  expect(rest).toEqual({ brandId: "corvo", timezone: "America/Los_Angeles" });
  expect(moves.slice(0, 2)).toEqual([
    { postId: "draft-1", expectedVersion: "draft-1:null", scheduledDate: "2035-02-07", scheduledTime: "09:00" },
    expect.objectContaining({ scheduledDate: "2035-02-13" }),
  ]);
  await expect(page.getByText(/now have a new date, starting Wednesday, Feb 7\. Nothing goes out until you confirm each one\./)).toBeVisible();
  await expect(answer(page).getByRole("heading")).toContainText("will not go out until you confirm them");
});

test("a post can be read, and marked as posted, without losing the plan", async ({ page }) => {
  const fx = await open(page, (fx) => { fx.posts = fx.posts.filter((post) => !post.id.startsWith("part-")); });
  const start = answer(page).getByRole("button", { name: "Plan new dates" });
  await start.click();
  await dialog(page).getByRole("button", { name: "Change Thursday, Feb 8" }).click();
  await dialog(page).getByLabel("Post for Thursday, Feb 8").selectOption({ label: "Leave this day open" });
  const title = dialog(page).getByRole("button", { name: "Three questions before you leave the dock" });
  await title.click();
  await expect(dialog(page).getByText("#Harbor")).toBeVisible();
  await still(page);
  await page.screenshot({ path: "test-results/queue-fill-look.png" });
  await page.keyboard.press("Escape");
  await expect(title).toBeFocused();
  await title.click();
  await dialog(page).getByText("I posted this myself").click();
  await dialog(page).getByRole("button", { name: "Mark as posted" }).click();
  await expect(dialog(page).getByText("Marked as posted. Resonate will never send it.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page).getByText("This post does not need a date any more.")).toBeVisible();
  await still(page);
  await page.screenshot({ path: "test-results/queue-fill-changed.png" });
  await dialog(page).getByRole("button", { name: /^Set \d dates?$/ }).click();
  await expect(dialog(page)).toHaveCount(0);
  const [{ moves }] = sent(fx, "feed:acceptDates") as { moves: { postId: string; scheduledDate: string }[] }[];
  expect(moves.map((move) => move.postId)).not.toContain("missed-1");
  expect(moves.map((move) => move.scheduledDate)).not.toContain("2035-02-08");
});

test("an account with nothing waiting is shown where to start", async ({ page }) => {
  await open(page, (fx) => { fx.posts = fx.posts.filter((post) => post.status === "live"); });
  await answer(page).getByRole("button", { name: "Fill open days" }).click();
  await expect(dialog(page).getByText(/A new post about “Before you leave the dock” would fit Tuesday, Feb 6\./)).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "Write about an article" })).toBeVisible();
  await expect(dialog(page).getByRole("link", { name: "Look at your ideas" })).toBeVisible();
  await still(page);
  await page.screenshot({ path: "test-results/queue-empty.png" });
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(answer(page).getByRole("button", { name: "Fill open days" })).toBeFocused();
});

test("one open day can be filled from its own row", async ({ page }) => {
  const fx = await open(page);
  await page.getByRole("button", { name: "Fill Wednesday, Feb 14" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Fill Wednesday, Feb 14" })).toBeVisible();
  await expect(dialog(page).getByRole("listitem")).toHaveCount(1);
  await dialog(page).getByRole("button", { name: "Set 1 date" }).click();
  await expect(page.getByText("1 post now has a new date, starting Wednesday, Feb 14. Nothing goes out until you confirm it.")).toBeVisible();
  expect(sent(fx, "feed:acceptDates")).toHaveLength(1);
});

test("a post is confirmed from the queue, and only then counts as going out", async ({ page }) => {
  const fx = await open(page);
  await answer(page).getByRole("button", { name: "Review the first one" }).click();
  await dialog(page).getByRole("button", { name: "Review and confirm" }).click();
  const confirm = dialog(page).getByRole("button", { name: "Confirm and schedule" });
  await expect(confirm).toBeEnabled();
  await still(page);
  await page.screenshot({ path: "test-results/queue-confirm.png" });
  expect(sent(fx, "bufferLive:confirmAndSchedule")).toEqual([]);
  await confirm.click();
  await dialog(page).getByRole("button", { name: "Done" }).click();
  expect(sent(fx, "bufferLive:confirmAndSchedule")).toEqual([{ postId: "part-1", reviewed: "review-1" }]);
  await expect(dialog(page).getByText("In Buffer")).toBeVisible();
  await dialog(page).getByRole("button", { name: "Next post" }).click();
  await expect(dialog(page).getByRole("heading", { name: /part 2/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(answer(page).getByRole("heading")).toHaveText("1 post will not go out until you confirm it");
  await expect(answer(page).getByRole("button", { name: "Wednesday, Feb 7: going out" })).toBeVisible();
});

for (const width of [1360, 390])
  test(`a post is confirmed ahead while Buffer is full, and taken back, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const fx = await open(page, (fx) => { fx.buffer.used = 10; });
    await answer(page).getByRole("button", { name: "Review the first one" }).click();
    const panel = dialog(page);
    await panel.getByRole("button", { name: "Review and confirm" }).click();
    await expect(panel.getByText("No place in Buffer is free now.", { exact: false })).toBeVisible();
    await still(page);
    await page.screenshot({ path: `test-results/queue-ahead-review-${width}.png` });
    await panel.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(panel.getByText("Confirmed for Wednesday, February 7, 2035", { exact: false })).toBeVisible();
    await panel.getByRole("button", { name: "Done" }).click();
    expect(sent(fx, "sendConfirmations:confirm")).toEqual([{ postId: "part-1", reviewed: "review-1" }]);
    expect(sent(fx, "bufferLive:confirmAndSchedule")).toEqual([]);
    await expect(panel.getByText("This is confirmed. Resonate sends it to Buffer as soon as a place is free.")).toBeVisible();
    await page.screenshot({ path: `test-results/queue-ahead-panel-${width}.png` });
    await page.keyboard.press("Escape");
    // It counts as going out, and only the other one still needs the owner.
    await expect(answer(page).getByRole("heading")).toHaveText("1 post will not go out until you confirm it");
    await expect(answer(page).getByRole("button", { name: "Wednesday, Feb 7: going out" })).toBeVisible();
    await expect(row(page, "Reading the tide, part 1")).toContainText("Confirmed");
    await shot(page, `ahead-${width}`);

    await row(page, "Reading the tide, part 1").click();
    await panel.getByRole("button", { name: "Take it back" }).click();
    await expect(panel.getByText("Taken back. It will not go out until you confirm it again.")).toBeVisible();
    await panel.getByRole("button", { name: "Review and confirm" }).click();
    await expect(panel.getByRole("button", { name: "Confirm", exact: true })).toBeEnabled();
  });

test("a confirmed post that cannot go says why, and another date asks for a new yes", async ({ page }) => {
  const hold = "Buffer already has another post for that day, which did not come from Resonate.";
  await open(page, (fx) => { Object.assign(fx.posts.find(({ id }) => id === "part-1")!, { status: "confirmed", need: "held", hold }); });
  await expect(answer(page).getByRole("heading")).toHaveText("1 post cannot go out as it is");
  await expect(row(page, "Reading the tide, part 1")).toContainText("Cannot go out");
  // It was confirmed, so no day may say that this is what is missing.
  await expect(answer(page).getByRole("button", { name: "Wednesday, Feb 7: cannot go out" })).toBeVisible();
  await expect(answer(page).getByText("not confirmed")).toHaveCount(0);
  await shot(page, "ahead-held");
  await answer(page).getByRole("button", { name: "See why" }).click();
  await expect(dialog(page).getByText(hold, { exact: false })).toBeVisible();
  await still(page);
  await page.screenshot({ path: "test-results/queue-ahead-held-panel.png" });
  await dialog(page).getByText("Change the date").click();
  await dialog(page).getByLabel("New date").fill("2035-02-13");
  await dialog(page).getByRole("button", { name: "Set this date" }).click();
  await expect(dialog(page).getByText("Moved to Tuesday, Feb 13. Nothing goes out until you confirm it.")).toBeVisible();
  await expect(dialog(page).getByText("It was confirmed, and then its date or time changed.", { exact: false })).toBeVisible();
});

test("a look-alike is compared, answered, and the answer can be taken back", async ({ page }) => {
  const fx = await open(page, (fx) => { Object.assign(fx.posts.find((post) => post.id === "missed-1")!, { asks: "found-1", need: "answer" }); });
  await expect(answer(page).getByRole("heading")).toHaveText("Does this repeat another post?");
  await answer(page).getByRole("button", { name: "Compare the two" }).click();
  await expect(dialog(page).getByText("On LinkedIn, Jan 30")).toBeVisible();
  await still(page);
  await page.screenshot({ path: "test-results/queue-compare.png" });
  await dialog(page).getByRole("button", { name: "Yes, it is already out" }).click();
  await expect(dialog(page).getByText("You marked this as posted, so Resonate never sends it.")).toBeVisible();
  expect(sent(fx, "feed:markPosted")).toEqual([{ postId: "missed-1", publishedId: "found-1", seen: "missed-1+found-1" }]);
  await dialog(page).getByRole("button", { name: "It is not on LinkedIn" }).click();
  await expect(dialog(page).getByRole("button", { name: "Set this date" })).toBeVisible();
  expect(sent(fx, "feed:undoPosted")).toEqual([{ postId: "missed-1", receipt: "mark:missed-1" }]);
});

test("a repeat of a post that is still waiting in Buffer is never called out", async ({ page }) => {
  const fx = await open(page, (fx) => { Object.assign(fx.posts.find((post) => post.id === "missed-2")!, { asks: "queued-1", need: "answer" }); });
  await answer(page).getByRole("button", { name: "Compare the two" }).click();
  await expect(dialog(page).getByText("On its way, Feb 6")).toBeVisible();
  await expect(dialog(page).getByText(/already sending that one, from “The logbook that saved a season”/)).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "Yes, it is already out" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "No, a different post" }).click();
  await expect(dialog(page).getByRole("button", { name: "Set this date" })).toBeVisible();
  expect(sent(fx, "feed:keepSeparate")).toEqual([{ postId: "missed-2", publishedId: "queued-1", seen: "missed-2+queued-1" }]);
});

test("a post published by hand is marked with its day and address", async ({ page }) => {
  const fx = await open(page);
  await row(page, "Reading the tide, part 2").click();
  await dialog(page).getByText("I posted this myself").click();
  await dialog(page).getByLabel("The day it went out").fill("2035-02-04");
  await dialog(page).getByLabel("Its address on LinkedIn (optional)").fill("https://www.linkedin.com/feed/update/urn:li:share:99");
  await dialog(page).getByRole("button", { name: "Mark as posted" }).click();
  await expect(dialog(page).getByText("Marked as posted. Resonate will never send it.")).toBeVisible();
  expect(sent(fx, "feed:markPosted")).toEqual([{
    postId: "part-2", seen: "seen:part-2", url: "https://www.linkedin.com/feed/update/urn:li:share:99", at: Date.parse("2035-02-04T20:00:00Z"),
  }]);
  await expect(dialog(page).getByRole("link", { name: "Open on LinkedIn" })).toBeVisible();
});

test("the personal profile is for copying, and starts without a rhythm", async ({ page }) => {
  const fx = await open(page, (fx) => {
    fx.sendable = false;
    fx.cadence = { ...fx.cadence, perWeek: 0, saved: false };
    fx.posts = fx.posts.filter((post) => post.status === "live");
  });
  await page.getByRole("button", { name: "My profile" }).click();
  await expect.poll(() => sent(fx, "feed:overview").at(-1)?.brandId).toBe("personal");
  await expect(page.getByText("Resonate does not send to this account. Copy a post from here and publish it yourself.")).toBeVisible();
  await answer(page).getByRole("button", { name: "Set a rhythm" }).click();
  await page.getByLabel("Posts a week").fill("4");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Choose at least as many weekdays as posts a week.")).toBeVisible();
  await page.getByRole("button", { name: "Friday", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(answer(page).getByRole("heading")).toContainText("days in the next two weeks are open");
  expect(sent(fx, "feed:saveCadence")).toEqual([{ brandId: "personal", cadence: { perWeek: 4, weekdays: [2, 3, 4, 5], time: "09:00", timezone: "America/Los_Angeles" } }]);
  await shot(page, "personal");
});

for (const width of [1360, 390])
  test(`a post for the personal profile is written from a marked article at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const fx = await open(page, (fx) => {
      Object.assign(fx, { sendable: false, posts: [], elsewhere: [{ articleId: "gulls", ids: ["page-gulls"], at: Date.parse("2035-02-06T17:00:00Z") }] });
      fx.cadence = { ...fx.cadence, perWeek: 1, weekdays: [3, 4], saved: false };
    });
    await page.getByRole("button", { name: "My profile" }).click();
    await expect(page.getByText("1 post a week, on Wednesday or Thursday at 9:00 AM (Los Angeles time). This is a starting point.")).toBeVisible();
    const marks = page.getByRole("region", { name: "Articles for your profile" });
    await expect(marks.getByText("Mark your strongest articles")).toBeVisible();
    await shot(page, `profile-unmarked-${width}`);
    await marks.getByRole("checkbox", { name: "What the gulls know about the weather" }).check();
    await expect(marks.getByText("1 of 6 marked")).toBeVisible();
    expect(sent(fx, "feed:markArticle")).toEqual([{ brandId: "personal", articleId: "gulls", marked: true }]);
    await shot(page, `profile-marked-${width}`);
    // The company's own post about it goes out this week, so this one waits or joins in.
    await page.getByRole("button", { name: "Write a post about What the gulls know about the weather" }).click();
    await expect(dialog(page).getByLabel("Day")).toHaveValue("2035-02-21");
    await dialog(page).getByLabel("Day").selectOption("2035-02-07");
    await expect(dialog(page).getByText(/on the Corvo Labs page less than two weeks from this day/)).toBeVisible();
    await expect(dialog(page).getByRole("button", { name: "Write a draft" })).toBeDisabled();
    await still(page);
    await page.screenshot({ path: `test-results/queue-profile-near-${width}.png` });
    await dialog(page).getByRole("checkbox", { name: /The two posts belong together/ }).check();
    await dialog(page).getByLabel("Your side of it (optional)").fill("My kids asked why the gulls were so loud.");
    await dialog(page).getByLabel("Your side of it (optional)").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/queue-profile-write-${width}.png` });
    await dialog(page).getByRole("button", { name: "Write a draft" }).click();
    await expect(dialog(page).getByText("The draft is written")).toBeVisible();
    await expect(dialog(page).getByRole("button", { name: "Copy the text" })).toBeVisible();
    await expect(dialog(page).getByText(/Remove the card, and leave the link in the text\./)).toBeVisible();
    await expect(dialog(page).getByText("Check that everything it says about you really happened.")).toBeVisible();
    await still(page);
    await page.screenshot({ path: `test-results/queue-profile-written-${width}.png` });
    expect(sent(fx, "articlePosts:write")).toEqual([expect.objectContaining({ brandId: "personal", articleId: "gulls", day: "2035-02-07", goesWith: ["page-gulls"], note: "My kids asked why the gulls were so loud." })]);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
  });

test("the queue limit opens from its link, and a series is highlighted", async ({ page }) => {
  const fx = await open(page, undefined, "/queue?brandId=corvo&section=limits&seriesId=tide-series");
  await expect(page.getByText("The posts of “Reading the tide” are highlighted below.")).toBeVisible();
  await page.getByLabel(limitLabel).fill("4");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("1 of 10 places used.", { exact: false })).toBeVisible();
  await expect(page.getByText("You set your own limit to 4.")).toBeVisible();
  expect(sent(fx, "queuePlanning:confirmConstraint")).toEqual([
    { brandId: "corvo", identity: "harbor-org:harbor-page", channelLimit: 4, evidence: "Chosen on the Queue page." },
  ]);
});

test("the menu counts what waits, and emails are turned on from the page", async ({ page }) => {
  const fx = await open(page);
  // The hourly look said 9. The page counted again.
  const menu = page.getByRole("navigation", { name: "workspace surfaces" });
  await expect(menu.getByRole("link", { name: "Queue (2 posts need you)" })).toBeVisible();
  expect(sent(fx, "feedWatch:count")).toEqual([{ brandId: "corvo", timezone: await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) }]);
  await page.getByRole("button", { name: "Turn on" }).click();
  await page.getByLabel("Send them to").fill("robin@harbor.example");
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("To robin@harbor.example, when a post fails or misses its date, and on Mondays.", { exact: false })).toBeVisible();
  await expect(page.getByText("The first one is on its way.")).toBeVisible();
  expect(sent(fx, "feedWatch:saveSettings")).toEqual([{ on: true, address: "robin@harbor.example", timezone: await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) }]);
  await shot(page, "emails");
  await page.setViewportSize({ width: 390, height: 900 });
  await shot(page, "emails-390");
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Turn on" })).toBeVisible();
});

test("one post is put away from its panel, and brought back from the list", async ({ page }) => {
  const fx = await open(page);
  const menu = page.getByRole("navigation", { name: "workspace surfaces" });
  await page.getByRole("button", { name: "Plan new dates" }).click();
  await dialog(page).getByRole("button", { name: "Three questions before you leave the dock" }).click();
  await dialog(page).getByRole("button", { name: "Archive" }).click();
  await expect(dialog(page).getByText("This post is archived")).toBeVisible();
  await still(page);
  await page.screenshot({ path: "test-results/queue-archived.png" });
  // The plan it was opened from is still there, and leaves it out.
  await page.keyboard.press("Escape");
  await expect(dialog(page).getByText("This post does not need a date any more.")).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "Set 2 dates" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Queue (2 posts need you)" })).toBeVisible();
  await page.getByText("Archived (1)").click();
  await shot(page, "archived-list");
  await row(page, "Three questions before you leave the dock").click();
  await dialog(page).getByRole("button", { name: "Restore" }).click();
  await expect(dialog(page).getByText("This post is archived")).toHaveCount(0);
  await expect(dialog(page).getByRole("button", { name: "Archive" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Archived (1)")).toHaveCount(0);
  expect([...sent(fx, "postArchive:archive"), ...sent(fx, "postArchive:restore")]).toEqual([{ postId: "missed-1" }, { postId: "missed-1" }]);
});

test("the queue limit can be changed in the middle of a plan", async ({ page }) => {
  const fx = await open(page, (fx) => { fx.buffer.ownLimit = 0; });
  await expect(page.getByText("You set your own limit to 0, so Resonate sends nothing.")).toBeVisible();
  await page.getByRole("button", { name: "Plan new dates" }).click();
  const title = "Three questions before you leave the dock";
  await dialog(page).getByRole("button", { name: title }).first().click();
  const post = page.getByRole("dialog", { name: title });
  await post.getByRole("button", { name: "Set this date" }).click();
  await post.getByRole("button", { name: "Review and confirm" }).click();
  await post.getByRole("button", { name: "Change the limit" }).click();
  await expect(post.getByLabel(limitLabel)).toBeFocused();
  await post.getByLabel(limitLabel).fill("10");
  await post.getByRole("button", { name: "Save", exact: true }).click();
  await expect(post.getByLabel(limitLabel)).toHaveCount(0);
  await post.getByRole("button", { name: "Review and confirm" }).click();
  await expect(post.getByRole("button", { name: "Confirm and schedule" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(post).toHaveCount(0);
  // The plan is still there.
  await expect(page.getByRole("dialog", { name: "Plan new dates" })).toBeVisible();
  expect(sent(fx, "queuePlanning:confirmConstraint")).toHaveLength(1);
});

test("a viewer can read everything and change nothing", async ({ page }) => {
  await open(page, (fx) => { fx.role = "viewer"; });
  await expect(page.getByText("You can read this queue, but not change it.", { exact: false })).toBeVisible();
  await expect(answer(page).getByRole("heading")).toHaveText("2 posts will not go out until an editor confirms them");
  await expect(page.getByRole("button", { name: /^Fill|^Change$|^Check|Review/ })).toHaveCount(0);
  await page.getByRole("button", { name: "See the posts" }).first().click();
  await expect(dialog(page).getByRole("button", { name: "Three questions before you leave the dock" })).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: /^Set|^Change/ })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Close" }).first().click();
  await row(page, "Reading the tide, part 1").click();
  await expect(dialog(page).getByText("#Harbor")).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: /Review|Set this date|Mark as posted/ })).toHaveCount(0);
});

test("the page speaks plainly", async ({ page }) => {
  const fx = await open(page);
  const own = [...fx.posts.flatMap((post) => [post.title, post.content]), ...fx.history.map((found) => found.text), "Reading the tide"];
  expect(await readPublishingCopy(page.getByRole("main"), own)).toEqual([]);
  await answer(page).getByRole("button", { name: "Review the first one" }).click();
  await expect(dialog(page).getByText("#Harbor")).toBeVisible();
  expect(await readPublishingCopy(dialog(page), own)).toEqual([]);
});

test("the calendar shows what was posted outside Resonate, and opens it on LinkedIn", async ({ page }) => {
  await mockSyncFixture<QueueFeedFixture>(page, "queue-feed");
  await page.goto("/");
  const outside = page.getByRole("list", { name: "Posted on LinkedIn" });
  await expect(outside).toHaveCount(1);
  await expect(outside.getByRole("link", { name: /Low tide at dawn/ })).toHaveAttribute("href", "https://www.linkedin.com/feed/update/urn:li:share:11");
  await page.screenshot({ path: "test-results/calendar-outside.png", fullPage: true });
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(outside).toHaveCount(2);
  // Only what the filters still allow.
  await page.getByRole("checkbox", { name: "LinkedIn", exact: true }).press("Space");
  await expect(outside).toHaveCount(0);
});

for (const width of [1360, 390])
  test(`a new post is written about an article at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let finish = () => {};
    // Nothing is waiting any more, so every open day needs a new post.
    const fx = await open(page, (fx) => {
      fx.posts = fx.posts.filter((post) => !/^(missed|draft|part)/.test(post.id));
      fx.writing = new Promise((resolve) => { finish = () => resolve(); });
    });
    await expect(page.getByText("You could write about “Before you leave the dock”. No known post yet.")).toBeVisible();
    await shot(page, `writing-overview-${width}`);
    await page.getByRole("button", { name: "Write a post for Wednesday, Feb 7" }).click();
    await expect(dialog(page).getByLabel("Article")).toHaveValue("dock");
    await expect(dialog(page).getByLabel("Day")).toHaveValue("2035-02-07");
    await expect(dialog(page).getByRole("radio", { name: /The first storm/ })).toBeChecked();
    await still(page);
    await page.screenshot({ path: `test-results/queue-write-${width}.png` });
    await dialog(page).getByRole("radio", { name: "One of your ideas" }).check();
    await expect(dialog(page).getByRole("button", { name: "Write a draft" })).toBeDisabled();
    await dialog(page).getByLabel("Idea", { exact: true }).selectOption({ label: "Ask the crew what they skip" });
    await dialog(page).getByLabel("Something to add (optional)").fill("The crew skipped the same 2 lines every night.");
    await page.screenshot({ path: `test-results/queue-write-idea-${width}.png` });
    expect(sent(fx, "articlePosts:write")).toEqual([]);
    await dialog(page).getByRole("button", { name: "Write a draft" }).click();
    await expect(dialog(page).getByText(/Writing\. This can take a minute or two\./)).toBeVisible();
    await page.screenshot({ path: `test-results/queue-write-busy-${width}.png` });
    finish();
    await expect(dialog(page).getByText("The draft is written")).toBeVisible();
    await expect(dialog(page).getByText("Read it first. You can change it in the editor.")).toBeVisible();
    await expect(dialog(page).getByRole("button", { name: "Review and confirm" })).toBeVisible();
    await still(page);
    await page.screenshot({ path: `test-results/queue-written-${width}.png` });
    expect(sent(fx, "articlePosts:write")).toEqual([{
      brandId: "corvo", articleId: "dock", start: { kind: "idea", ideaId: "idea-2" }, note: "The crew skipped the same 2 lines every night.",
      day: "2035-02-07", timezone: "America/Los_Angeles", requestId: expect.any(String),
    }]);
    await page.keyboard.press("Escape");
    await expect(row(page, "Nobody read the log until the storm").first()).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
  });

test("the plan offers new posts for the days that are left, and keeps its choices meanwhile", async ({ page }) => {
  const fx = await open(page, (fx) => { fx.posts = fx.posts.filter((post) => !/^(part|missed-3)/.test(post.id)); });
  await answer(page).getByRole("button", { name: "Plan new dates" }).click();
  await expect(dialog(page).getByRole("button", { name: "Set 2 dates" })).toBeEnabled();
  await dialog(page).getByRole("button", { name: "Change Thursday, Feb 8" }).click();
  await dialog(page).getByLabel("Post for Thursday, Feb 8").selectOption({ label: "A note on borrowed boats" });
  await still(page);
  await page.screenshot({ path: "test-results/queue-fill-writing.png" });
  await dialog(page).getByRole("button", { name: /^Write a post for/ }).first().click();
  const panel = page.getByRole("dialog", { name: "Write a post about an article" });
  await expect(panel.getByRole("radio").first()).toBeChecked();
  await panel.getByRole("button", { name: "Write a draft" }).click();
  await expect(page.getByText("The draft is written")).toBeVisible();
  await page.keyboard.press("Escape");
  // The plan is still there, with what was chosen in it.
  await expect(page.getByRole("dialog", { name: "Plan new dates" }).getByText("A note on borrowed boats")).toBeVisible();
  expect(sent(fx, "articlePosts:write")).toHaveLength(1);
});

for (const width of [1360, 390])
  test(`a draft whose answer got lost is found again at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let lose = () => {};
    const fx = await open(page, (fx) => {
      fx.posts = fx.posts.filter((post) => !/^(missed|draft|part)/.test(post.id));
      fx.writing = new Promise((_, reject) => { lose = () => reject(new Error("gone")); });
    });
    await page.getByRole("button", { name: /^Write a post for/ }).first().click();
    await dialog(page).getByLabel("Something to add (optional)").fill("The crew was tired.");
    await dialog(page).getByRole("button", { name: "Write a draft" }).click();
    await dialog(page).getByRole("button", { name: "Continue in the background" }).click();
    await expect(dialog(page)).toHaveCount(0);
    const notice = page.getByRole("main").getByRole("status").filter({ hasText: "The draft about" });
    await expect(notice).toContainText("is being written");
    await shot(page, `writing-behind-${width}`);
    lose();
    await expect(notice).toContainText("No answer came back");
    await shot(page, `writing-lost-${width}`);
    // Another form waits for it, on whichever account it is.
    await page.getByRole("button", { name: /^Write a post for/ }).last().click();
    await expect(dialog(page).getByRole("button", { name: "Write a draft" })).toBeDisabled();
    await still(page);
    await page.screenshot({ path: `test-results/queue-writing-waits-${width}.png` });
    fx.writing = undefined;
    await dialog(page).getByRole("button", { name: "Try again" }).click();
    await expect(dialog(page).getByText(/^The draft about “.+” is written/)).toBeVisible();
    await page.keyboard.press("Escape");
    await notice.getByRole("button", { name: "Read it" }).click();
    await expect(dialog(page).getByText("The draft is written")).toBeVisible();
    const [first, second] = sent(fx, "articlePosts:write");
    expect(second).toEqual(first);
    expect(first).toMatchObject({ note: "The crew was tired." });
  });

test("a draft that failed while the page was closed is still there, with its note", async ({ page }) => {
  const fx = await open(page, (fx) => {
    fx.orders = [{
      title: "Before you leave the dock", state: "failed", problem: "The writing service is busy. Nothing was saved. Try again in a minute.",
      args: { brandId: "corvo", articleId: "dock", start: { kind: "idea", ideaId: "idea-2" }, note: "The crew was tired.", timezone: "America/Los_Angeles", requestId: "kept" },
    }];
  });
  await shot(page, "writing-failed");
  await page.getByRole("button", { name: "Open it again" }).click();
  await expect(dialog(page).getByLabel("Article")).toHaveValue("dock");
  await expect(dialog(page).getByLabel("Idea", { exact: true })).toHaveValue("idea-2");
  await expect(dialog(page).getByLabel("Something to add (optional)")).toHaveValue("The crew was tired.");
  await still(page);
  await page.screenshot({ path: "test-results/queue-writing-again.png" });
  await dialog(page).getByRole("button", { name: "Write a draft" }).click();
  await expect(dialog(page).getByText("The draft is written")).toBeVisible();
  // The failed one goes with the draft that took its place.
  expect(sent(fx, "articlePosts:close")).toHaveLength(2);
  expect(sent(fx, "articlePosts:close")).toContainEqual({ requestId: "kept" });
});

test("a note that was typed for a post is still there after the form was closed", async ({ page }) => {
  await open(page, (fx) => { fx.posts = fx.posts.filter((post) => !/^(missed|draft|part)/.test(post.id)); });
  await page.getByRole("button", { name: /^Write a post for/ }).first().click();
  const note = dialog(page).getByLabel("Something to add (optional)");
  await note.fill("The crew was tired.");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText(/^You typed “The crew was tired.” for a post about/)).toBeVisible();
  await shot(page, "writing-unsent");
  await page.getByRole("button", { name: "Go on writing" }).click();
  await expect(note).toHaveValue("The crew was tired.");
  // Letting go of it asks first, with the note in full.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Throw it away" }).click();
  const asked = page.getByRole("dialog", { name: "Throw this note away?" });
  await expect(asked.getByText("The crew was tired.", { exact: true })).toBeVisible();
  await still(page);
  await page.screenshot({ path: "test-results/queue-writing-throw-away.png" });
  await asked.getByRole("button", { name: "Keep it" }).click();
  await expect(asked).toHaveCount(0);
  await page.getByRole("button", { name: "Throw it away" }).click();
  await asked.getByRole("button", { name: "Throw it away" }).click();
  await expect(page.getByText(/^You typed “/)).toHaveCount(0);
  // The page can be used again.
  await page.getByRole("button", { name: /^Write a post for/ }).first().click();
  await expect(note).toHaveValue("");
});

test("the LinkedIn history leads to the voice that can learn from it", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("link", { name: "Compare your voice with these posts" }))
    .toHaveAttribute("href", "/settings/voice?brand=corvo&open=chosen&return=%2Fqueue%3FbrandId%3Dcorvo");
});

const chart = { file: "harbor-1.png", alt: "A chart of the water level at the pier in twelve weeks. It rises in week eight.", width: 1200, height: 675 };
const pier = { file: "harbor-2.png", alt: "The pier at low tide, seen from the harbor wall.", width: 1080, height: 1350 };
const wave = { file: "harbor-3.png", decorative: true, width: 1200, height: 400 };
/** Invented drawings, in the size the post says they have. Every file with another name cannot be loaded. */
const drawings = (page: Page) => page.context().route("https://files.example.com/**", async (route) => {
  const of = [chart, pier, wave].find(({ file }) => route.request().url().endsWith(file));
  if (!of) return route.fulfill({ status: 404 });
  const { width: w, height: h } = of;
  const bars = Array.from({ length: 12 }, (_, i) => `<rect x="${w * (0.06 + i * 0.075)}" y="${h * (i === 7 ? 0.2 : 0.62 - (i % 4) * 0.07)}" width="${w * 0.05}" height="${h * (i === 7 ? 0.7 : 0.28 + (i % 4) * 0.07)}" fill="${i === 7 ? "#b4552d" : "#15616d"}"/>`).join("");
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#eef3f3"/>${bars}<rect x="4" y="4" width="${w - 8}" height="${h - 8}" fill="none" stroke="#15616d" stroke-width="8"/></svg>`;
  await route.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: await sharp(Buffer.from(drawing)).png().toBuffer() });
});
/** Also the decorative ones, which have no role. */
const loaded = (page: Page, count: number) => expect.poll(() => dialog(page).locator("li img").evaluateAll((all) => all.map((img) => (img as HTMLImageElement).naturalWidth > 0))).toEqual(Array(count).fill(true));
const withImages = (...images: Picture[]) => (fx: QueueFeedFixture) => { Object.assign(fx.posts.find((post) => post.id === "part-1")!, { images }); };

for (const width of [1360, 390])
  test(`the images of a post can be judged from its panel at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await drawings(page);
    const fx = await open(page, withImages());
    const shows = async (name: string, ...images: Picture[]) => {
      withImages(...images)(fx);
      fx.push();
      await loaded(page, images.length);
      const wide = await dialog(page).evaluate((panel) => [...panel.querySelectorAll("*")].some((el) => el.getBoundingClientRect().right > innerWidth + 1));
      expect(wide).toBe(false);
      await dialog(page).getByRole("heading", { name: /image|Text/i }).last().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `test-results/queue-images-${name}-${width}.png` });
    };
    await row(page, "Reading the tide, part 1").click();
    await expect(dialog(page).getByText("This post has no image.")).toBeVisible();
    await expect(dialog(page).getByRole("link", { name: "Add one in the editor" })).toHaveAttribute("href", "/?postId=part-1");
    await still(page);
    await shows("none");

    withImages(chart)(fx);
    fx.push();
    const only = dialog(page).getByRole("img", { name: chart.alt });
    await expect(only).toBeVisible();
    // Another image is another post, so it has to be looked at first.
    await expect(dialog(page).getByText("This post changed while you had it open")).toBeVisible();
    await dialog(page).getByRole("button", { name: "I have read it" }).click();
    await shows("one", chart);
    const box = (await only.boundingBox())!;
    expect(box.width).toBeGreaterThan(width === 390 ? 340 : 500);
    await only.scrollIntoViewIfNeeded();
    const [full] = await Promise.all([page.waitForEvent("popup"), dialog(page).getByRole("link", { name: "Open the image in full size" }).click()]);
    await expect(full).toHaveURL("https://files.example.com/harbor-1.png");
    await full.close();

    await shows("several", chart, pier, wave);
    await expect(dialog(page).getByRole("listitem").filter({ hasText: "of 3" })).toHaveText([/^1 of 3Description: A chart/, /^2 of 3Description: The pier/, /^3 of 3Marked as decorative/]);
    await dialog(page).getByText("2 of 3").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/queue-images-several-second-${width}.png` });

    await dialog(page).getByRole("button", { name: "I have read it" }).click();
    await shows("undescribed", { ...chart, alt: undefined });
    await expect(dialog(page).getByText("The images are not ready to be sent")).toBeVisible();
    await expect(dialog(page).getByText("This image has no description.")).toBeVisible();
    await dialog(page).getByText("The images are not ready to be sent").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/queue-images-notice-${width}.png` });
  });

test("an image that does not load, or whose file is gone, is not mistaken for none", async ({ page }) => {
  await drawings(page);
  const fx = await open(page, withImages({ ...chart, file: "lost.png" }, { ...pier, file: null }));
  await row(page, "Reading the tide, part 1").click();
  await dialog(page).getByText("1 of 2").scrollIntoViewIfNeeded();
  await expect(dialog(page).getByText("This image could not be loaded.")).toBeVisible();
  await expect(dialog(page).getByText("The file of this image is gone.")).toBeVisible();
  await still(page);
  await page.screenshot({ path: "test-results/queue-images-broken.png" });
  await page.context().unroute("https://files.example.com/**");
  await page.route("https://files.example.com/lost.png", async (route) => route.fulfill({ contentType: "image/png", body: await sharp({ create: { width: 1200, height: 675, channels: 3, background: "#15616d" } }).png().toBuffer() }));
  await dialog(page).getByRole("button", { name: "Try again" }).click();
  await loaded(page, 1);
  await expect(dialog(page).getByText("This image could not be loaded.")).toHaveCount(0);
  // Someone who may only read the queue learns how many there are.
  fx.role = "viewer";
  fx.push();
  await expect(dialog(page).getByText("This post has 2 images. Only editors of this account can see them.")).toBeVisible();
  await expect(dialog(page).getByRole("img")).toHaveCount(0);
});

for (const width of [1360, 390])
  test(`the images of a post for the personal profile are saved from its panel at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await drawings(page);
    await open(page, (fx) => { fx.sendable = false; withImages(chart, { ...pier, file: "lost.png" })(fx); }, "/queue?brandId=personal");
    await row(page, "Reading the tide, part 1").click();
    await expect(dialog(page).getByText("This post has 2 images. Save them above, and add them in the same order on LinkedIn.")).toBeVisible();
    const [file] = await Promise.all([page.waitForEvent("download"), dialog(page).getByRole("button", { name: "Save image 1" }).click()]);
    expect(file.suggestedFilename()).toBe("1-harbor-1.png");
    expect((await sharp(await file.path()).metadata()).width).toBe(1200);
    await expect(dialog(page).getByText("The download has started.")).toBeVisible();
    await dialog(page).getByRole("button", { name: "Save image 2" }).click();
    await expect(dialog(page).getByText("It could not be saved here. Open the image and save it from there.")).toBeVisible();
    await dialog(page).getByText("2 of 2").scrollIntoViewIfNeeded();
    await still(page);
    await page.screenshot({ path: `test-results/queue-images-by-hand-${width}.png` });
  });

test("the panel works with a server that knows nothing about images yet", async ({ page }) => {
  await open(page, (fx) => { fx.olderServer = true; withImages(chart)(fx); });
  await row(page, "Reading the tide, part 1").click();
  await expect(dialog(page).getByRole("button", { name: "Review and confirm" })).toBeVisible();
  await expect(dialog(page).getByText(/image/i)).toHaveCount(0);
});

const close = "Another post promotes the same article within two weeks of that day, on Tuesday, Jan 30. You can keep this date.";
for (const width of [1360, 390])
  test(`a day close to another post about the article is said, and can be kept, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const editing = await mockSyncFixture<ScheduleReviewFixture>(page, "schedule-review");
    editing.remark = (day) => (day === "2035-01-25" ? close : null);
    await page.goto("/?postId=schedule-post");
    const editor = page.getByRole("complementary", { name: "Publishing item detail" });
    const day = editor.getByLabel("Date", { exact: true });
    await day.fill("2035-01-25");
    await expect(editor.getByText(close)).toBeVisible();
    await expect(editor.getByRole("button", { name: "Save Composer Changes" })).toBeEnabled();
    await day.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/editor-close-${width}.png` });
    await day.fill("2035-03-25");
    await expect(editor.getByText(close)).toHaveCount(0);
  });

test("an archived post that comes back near another one says so in its panel", async ({ page }) => {
  await open(page, (fx) => { Object.assign(fx.posts.find((post) => post.id === "part-1")!, { archivedAt: 1, tooClose: { at: Date.parse("2035-01-30T17:00:00Z"), within: "two weeks" } }); });
  await page.getByText("Archived (1)").click();
  await row(page, "Reading the tide, part 1").click();
  await expect(dialog(page).getByText(close)).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Restore" }).click();
  await expect(dialog(page).getByText(close)).toBeVisible();
  await still(page);
  await page.screenshot({ path: "test-results/queue-close.png" });
});
