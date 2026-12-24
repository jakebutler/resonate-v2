import { defineSchema } from "convex/server";
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import type { Cadence } from "../../lib/cadence";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const placement = api.seriesPlacement;
const userId = "writer";
const rhythm: Cadence = {
  everyWeeks: 1, weekdays: [2], time: "09:00", startDate: "2035-04-03", timezone: "America/Los_Angeles",
};
const tuesdays = ["2035-04-03", "2035-04-10", "2035-04-17", "2035-04-24", "2035-05-01"];
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

async function fixture(futureAccount = false) {
  // Only the forward-compatibility cases inject the future accountId field.
  const t = convexTest(futureAccount ? defineSchema(schema.tables, { schemaValidation: false }) : schema, modules);
  const user = t.withIdentity({ subject: userId });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  async function draft(title = "First", brandId: "corvo" | "lower-db" = "corvo") {
    const created = await user.mutation(api.campaigns.createCampaign, { title, brandId });
    const campaignId = created.campaignId as Id<"campaigns">;
    const { shapeId } = await user.mutation(api.shapes.createSequencePlan, { campaignId, channel: "linkedin", partCount: 5 });
    await t.run(async ({ db }) => {
      for (const slot of await db.query("campaignSlots").withIndex("by_shape", q => q.eq("shapeId", shapeId)).collect())
        await db.patch(slot._id, { title: title + " note " + slot.seq });
    });
    await user.mutation(api.shapes.acceptShape, { shapeId });
    await user.mutation(placement.createEmptyParts, { campaignId });
    const list = () => user.query(placement.listParts, { campaignId });
    for (const { post, saveVersion, part } of await list()) {
      await user.mutation(api.publishing.updateContent, {
        postId: post._id, content: "Report from the trail " + part.seq, expectedSaveVersion: saveVersion,
      });
    }
    return {
      campaignId, list, rows: await list(),
      preview: (cadence = rhythm) => user.query(placement.previewCadence, { campaignId, cadence }),
      place: (cadence = rhythm) => user.mutation(placement.placeByCadence, { campaignId, cadence }),
    };
  }
  const snapshot = () => t.run(async ({ db }) => ({
    campaigns: await db.query("campaigns").collect(), series: await db.query("postSeries").collect(),
    entries: await db.query("seriesEntries").collect(), links: await db.query("seriesPostLinks").collect(),
    posts: await db.query("v2Posts").collect(), intents: await db.query("v2PublishingIntents").collect(),
    states: await db.query("v2ProviderStates").collect(), audit: await db.query("v2AuditEvents").collect(),
    reservations: await db.query("queueReservations").collect(), attempts: await db.query("v2PublishAttempts").collect(),
  }));
  const destination = (brandId: "corvo" | "lower-db", channelId: string) =>
    t.mutation(internal.bufferDestinations.record, {
      userId, brandId, destination: {
        channelId, organizationId: "org", displayName: "Page", handle: "shared", accountType: "page",
        disconnected: false, locked: false, queuePaused: false, flagsVerified: true, checkedAt: Date.now(),
        firstComment: { value: "unknown", source: "unknown", checkedAt: Date.now(), evidence: "Fixture" },
      },
    });
  return { t, user, draft, snapshot, destination };
}

it.each([
  ["everyWeeks", 0], ["everyWeeks", 5], ["everyWeeks", 1.5], ["weekdays", []], ["weekdays", [2,2]],
  ["weekdays", [0]], ["weekdays", [8]], ["weekdays", [1.5]], ["time", "24:00"], ["time", "9:00"],
  ["timezone", "Invalid/Zone"], ["timezone", "+01:00"], ["startDate", "2001-01-01"], ["startDate", "2035-02-29"],
] as const)("rejects invalid %s %j in both paths without writes", async (field, value) => {
  const { draft, snapshot } = await fixture();
  const { preview, place } = await draft();
  const before = await snapshot();
  const cadence = { ...rhythm, [field]: value };
  const label = { everyWeeks: /weeks/i, weekdays: /weekday/i, timezone: /time zone/i, time: /time/i, startDate: /start date/i }[field];
  for (const action of [preview, place])
    await expect(action(cadence)).rejects.toMatchObject({ data: { code: "invalid-cadence", field, message: expect.stringMatching(label) } });
  expect(await snapshot()).toEqual(before);
});

it("previews five Tuesdays without writes, places matching unapproved drafts and retries without changes", async () => {
  const { draft, snapshot } = await fixture();
  const { rows, preview, place, list } = await draft();
  const before = await snapshot();
  const result = await preview();
  expect(await snapshot()).toEqual(before);
  expect(result).toMatchObject({ canPlace: true, outOfOrder: false });
  expect(result.parts).toEqual(rows.map(({ post, part, partId }, i) => ({
    seq: part.seq, partId, postId: post._id, status: "proposed", scheduledDate: tuesdays[i],
    scheduledTime: rhythm.time, timezone: rhythm.timezone,
  })));
  expect(await place()).toEqual({ placed: 5, alreadyPlaced: 0 });
  for (const [i, { post, intent }] of (await list()).entries()) {
    const { scheduledDate, scheduledTime, timezone } = result.parts[i];
    const date = { scheduledDate, scheduledTime, timezone, approvalState: "unapproved" };
    expect(post).toMatchObject({ ...date, status: "draft" });
    expect(intent).toMatchObject(date);
    expect(intent).not.toHaveProperty("placement");
  }
  const placed = await snapshot();
  expect(placed.series).toMatchObject([{ cadence: rhythm }]);
  expect(placed.links).toHaveLength(5);
  expect(placed.entries).toHaveLength(5);
  expect(placed.attempts).toEqual([]);
  expect(placed.reservations).toEqual([]);
  expect(await place({ ...rhythm, time: "10:00" })).toEqual({ placed: 0, alreadyPlaced: 5 });
  expect(await snapshot()).toEqual(placed);
});

it("keeps manual days in the chosen timezone, notes inversions and finishes an existing series", async () => {
  const { t, user, draft, snapshot } = await fixture();
  const { campaignId, rows, preview, place, list } = await draft();
  const seriesId = await user.mutation(api.series.create, { title: "Existing", brandId: "corvo", kind: "sequence" });
  await t.run(async ({ db }) => {
    await db.patch(campaignId, { seriesId });
    for (const [i, { post, intent }] of rows.slice(0, 2).entries()) {
      const date = { scheduledDate: ["2035-04-04", "2035-04-26"][i], scheduledTime: "01:00", timezone: "UTC" };
      await db.patch(post._id, date);
      await db.patch(intent!._id, { ...date, placement: undefined });
    }
  });
  const before = await list();
  const result = await preview();
  expect(result).toMatchObject({ canPlace: true, outOfOrder: true, note: expect.stringMatching(/order/i) });
  expect(result.parts.map(p => p.status)).toEqual(["already-placed", "already-placed", "proposed", "proposed", "proposed"]);
  expect(result.parts.map(p => p.scheduledDate)).toEqual(["2035-04-04", "2035-04-26", ...tuesdays.slice(1,4)]);
  expect(await place()).toEqual({ placed: 3, alreadyPlaced: 2 });
  expect((await list()).slice(0,2)).toEqual(before.slice(0,2));
  expect((await snapshot()).series).toMatchObject([{ _id: seriesId, cadence: rhythm }]);
});

it("refuses every clash by brand and channel without a destination and leaves the second series untouched", async () => {
  const { draft, snapshot } = await fixture();
  const first = await draft();
  const second = await draft("Second");
  await first.place();
  const before = await snapshot();
  const result = await second.preview();
  const message = 'Part 1 would land on 2035-04-03, when "First" already has a part going to the same account. Choose another day or start date.';
  expect(result.canPlace).toBe(false);
  expect(result.parts.map(p => p.status)).toEqual(Array(5).fill("clash"));
  expect(result.parts[0].clash).toEqual({ code: "cadence-clash", message });
  await expect(second.place()).rejects.toMatchObject({ data: { code: "cadence-clash", message } });
  expect(await snapshot()).toEqual(before);
});

it.each(["same", "different", "omitted", "unmapped"] as const)("honors %s identity under the server override across brands", async mode => {
  const { draft, destination } = await fixture();
  const first = await draft();
  const second = await draft("Second", "lower-db");
  vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "corvo:shared,lower-db:shared");
  if (mode !== "unmapped") {
    await destination("corvo", "page");
    await destination("lower-db", mode === "different" ? "other" : "page");
  }
  if (mode === "omitted") vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "corvo:shared");
  await first.place();
  expect((await second.preview()).canPlace).toBe(mode !== "same");
  if (mode === "same") await expect(second.place()).rejects.toMatchObject({ data: { code: "cadence-clash" } });
  else expect((await second.place()).placed).toBe(5);
});

it("serializes simultaneous series so exactly one can take those days", async () => {
  const { draft, snapshot } = await fixture();
  const first = await draft();
  const second = await draft("Second");
  const results = await Promise.allSettled([first.place(), second.place()]);
  expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
  expect(results.find(r => r.status === "rejected")).toMatchObject({ reason: { data: { code: "cadence-clash" } } });
  expect((await snapshot()).series).toHaveLength(1);
});

it("checks the local day even across a two-date shift and leaves manual rescheduling unrestricted", async () => {
  const { draft, user } = await fixture();
  const first = await draft();
  const second = await draft("Second");
  await first.place({ ...rhythm, startDate: "2035-04-05", weekdays: [4], timezone: "Pacific/Kiritimati", time: "00:15" });
  const cadence = { ...rhythm, timezone: "Etc/GMT+12" };
  expect((await second.preview(cadence)).canPlace).toBe(false);
  await expect(second.place(cadence)).rejects.toMatchObject({ data: { code: "cadence-clash" } });
  await second.place({ ...cadence, weekdays: [3] });
  const row = (await second.list())[0];
  await user.mutation(api.publishing.reschedule, {
    postId: row.post._id, expectedSaveVersion: row.saveVersion, scheduledDate: tuesdays[0],
  });
  expect((await second.list())[0].post.scheduledDate).toEqual(tuesdays[0]);
});

it("frees the day of a part that was archived by itself", async () => {
  const { draft, user } = await fixture();
  const first = await draft();
  const second = await draft("Second");
  await first.place();
  await user.mutation(api.postArchive.archive, { postId: first.rows[2].post._id });
  expect((await second.preview()).parts.map((part) => part.status)).toEqual(["clash", "clash", "proposed", "clash", "clash"]);
});

it("excludes ordinary posts, cancelled, removed, malformed and other owners' parts", async () => {
  const { draft, t, user, snapshot } = await fixture();
  const first = await draft();
  const second = await draft("Second");
  await first.place();
  await user.mutation(api.publishing.createPostWithIntent, {
    brandId: "corvo", channelId: "linkedin", title: "Ordinary", content: "Hello",
    scheduledDate: tuesdays[0], scheduledTime: rhythm.time, timezone: rhythm.timezone,
  });
  const { entries, links } = await snapshot();
  await t.run(async ({ db }) => {
    await db.patch(first.rows[0].post._id, { status: "cancelled" });
    await db.patch(first.rows[1].post._id, { status: "removed" });
    await db.patch(entries[2]._id, { key: "broken" });
    await db.patch(first.rows[3].post._id, { userId: "other" });
    await db.patch(links[4]._id, { entryId: entries[0]._id });
  });
  expect((await second.preview()).canPlace).toBe(true);
  expect((await second.place()).placed).toBe(5);
});

it.each(["new", "existing"] as const)("refuses an account on a %s part with no fallback or write", async mode => {
  const { draft, t, snapshot } = await fixture(true);
  const first = await draft();
  if (mode === "existing") await first.place();
  const target = mode === "new" ? first : await draft("Second");
  const patch = { accountId: "explicit", updatedAt: Date.now() };
  await t.run(ctx => ctx.db.patch(first.rows[4].post._id, patch));
  const before = await snapshot();
  for (const action of [target.preview, target.place]) {
    await expect(action()).rejects.toMatchObject({ data: { code: "cadence-route", message: expect.stringMatching(/accounts are not ready/) } });
  }
  expect(await snapshot()).toEqual(before);
});

it("shares placement blockers and reports a conflicting part safely", async () => {
  const { draft, t, snapshot } = await fixture();
  const { rows, preview, place } = await draft();
  await t.run(ctx => ctx.db.patch(rows[4].post._id, { content: "" }));
  const before = await snapshot();
  expect(await preview()).toMatchObject({ canPlace: false, reason: "Part 5 has no text yet." });
  await expect(place()).rejects.toMatchObject({ data: { code: "cadence-blocked", message: "Part 5 has no text yet." } });
  expect(await snapshot()).toEqual(before);
  await t.run(ctx => ctx.db.patch(rows[4].post._id, { scheduledDate: tuesdays[0] }));
  for (const action of [preview, place])
    await expect(action()).rejects.toMatchObject({ data: { code: "cadence-blocked", message: expect.stringMatching(/Part 5/) } });
});

it("rechecks access before naming a clashing series after a brand grant is lost", async () => {
  const { t, draft, destination, snapshot } = await fixture();
  const first = await draft("Restricted title");
  const second = await draft("Second", "lower-db");
  await destination("corvo", "shared");
  await destination("lower-db", "shared");
  await first.place();
  await t.run(async ({ db }) => {
    const membership = await db.query("v2BrandMemberships").withIndex("by_user_and_brand", q =>
      q.eq("userId", userId).eq("brandId", "corvo")).unique();
    await db.delete(membership!._id);
  });
  const before = await snapshot();
  for (const action of [first.preview, first.place, second.preview, second.place]) {
    await expect(action()).rejects.toMatchObject({
      data: { code: "cadence-blocked", message: expect.stringMatching(/Check your access/) },
    });
  }
  expect(await snapshot()).toEqual(before);
});

it("reports only the affected day and preserves a previously saved rhythm when a late clash appears", async () => {
  const { t, user, draft, snapshot } = await fixture();
  const first = await draft();
  const second = await draft("Second");
  const seriesId = await user.mutation(api.series.create, { title: "Second", brandId: "corvo", kind: "sequence" });
  await t.run(async ({ db }) => {
    await db.patch(second.campaignId, { seriesId });
    await db.patch(seriesId, { cadence: { ...rhythm, weekdays: [1] } });
  });
  expect((await second.preview()).canPlace).toBe(true);
  await first.place({ ...rhythm, startDate: tuesdays[4] });
  const before = await snapshot();
  await expect(second.place()).rejects.toMatchObject({
    data: { code: "cadence-clash", message: expect.stringMatching(/Part 5 would land on 2035-05-01/) },
  });
  expect((await second.preview()).parts.map(p => p.status)).toEqual(["proposed", "proposed", "proposed", "proposed", "clash"]);
  expect(await snapshot()).toEqual(before);
});

it("rejects expired preview dates before any write and accepts only an explicitly refreshed preview", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2035-04-03T15:59Z"));
  const { draft, user, snapshot } = await fixture();
  const first = await draft();
  const shown = await first.preview();
  const expectedDates = shown.parts.map(({ partId, scheduledDate, scheduledTime, timezone }) =>
    ({ partId, scheduledDate, scheduledTime, timezone }));
  clock.mockReturnValue(Date.parse("2035-04-03T16:01Z"));
  const before = await snapshot();
  await expect(user.mutation(placement.placeByCadence, { campaignId: first.campaignId, cadence: rhythm, expectedDates }))
    .rejects.toMatchObject({ data: { code: "cadence-blocked", field: "preview", message: expect.stringMatching(/Refresh.*dates/i) } });
  expect(await snapshot()).toEqual(before);
  const refreshed = await user.query(placement.previewCadence, { campaignId: first.campaignId, cadence: rhythm,
    refreshKey: "after-time-change" });
  expect(refreshed.parts[0].scheduledDate).toBe("2035-04-10");
  expect(await user.mutation(placement.placeByCadence, { campaignId: first.campaignId, cadence: rhythm,
    expectedDates: refreshed.parts.map(({ partId, scheduledDate, scheduledTime, timezone }) =>
      ({ partId, scheduledDate, scheduledTime, timezone })) })).toEqual({ placed: 5, alreadyPlaced: 0 });
});

it("allows a fully placed historical rhythm to preview and repeat without changing any row", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2035-04-03T15:59Z"));
  const { draft, snapshot } = await fixture();
  const first = await draft();
  await first.place();
  const before = await snapshot();
  clock.mockReturnValue(Date.parse("2036-01-01T12:00Z"));
  expect(await first.preview()).toMatchObject({ canPlace: true, parts: Array(5).fill(expect.objectContaining({ status: "already-placed" })) });
  expect(await first.place()).toEqual({ placed: 0, alreadyPlaced: 5 });
  expect(await snapshot()).toEqual(before);
});

it.each(["25:00", "01:30"])("names the date of another series' invalid time %s without exposing its title", async scheduledTime => {
  const { t, draft, snapshot } = await fixture();
  const first = await draft("Private series title");
  const second = await draft("Second");
  await first.place();
  const scheduledDate = scheduledTime === "01:30" ? "2035-11-04" : tuesdays[0];
  await t.run(ctx => ctx.db.patch(first.rows[0].post._id, { scheduledDate, scheduledTime }));
  const cadence = scheduledTime === "01:30" ? { ...rhythm, startDate: scheduledDate, weekdays: [7] } : rhythm;
  const before = await snapshot();
  for (const action of [second.preview, second.place]) {
    await expect(action(cadence)).rejects.toMatchObject({ data: { code: "cadence-blocked",
      message: expect.stringMatching(new RegExp(`Check.*${scheduledDate}`)) } });
    try { await action(cadence); } catch (error) { expect(String(error)).not.toContain("Private series title"); }
  }
  expect(await snapshot()).toEqual(before);
});

it("keeps a day blocked without naming a clashing series whose source access has been lost", async () => {
  const { t, draft, snapshot } = await fixture();
  const first = await draft("Hidden source title");
  const second = await draft("Second");
  await first.place();
  await t.run(async ({ db }) => {
    const sourceId = await db.insert("corpora", { origin: "github-issue", sourceRepo: "private/notes", version: 1,
      brandId: "corvo", createdAt: 1, status: "active" });
    await db.patch(first.campaignId, { corpusIds: [sourceId] });
  });
  const before = await snapshot();
  for (const action of [second.preview, second.place]) {
    await expect(action()).rejects.toMatchObject({ data: { code: "cadence-blocked", message: expect.stringMatching(/Check your access/) } });
  }
  expect(await snapshot()).toEqual(before);
});
