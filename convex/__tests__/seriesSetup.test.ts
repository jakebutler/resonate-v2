import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import schema from "../schema";
const modules = import.meta.glob("../**/*.ts");
const start = makeFunctionReference<"mutation">("seriesSetup:start");
const save = makeFunctionReference<"mutation">("seriesSetup:saveBasics");
const step = makeFunctionReference<"mutation">("seriesSetup:setStep");
const get = makeFunctionReference<"query">("seriesSetup:get");
const list = makeFunctionReference<"query">("seriesSetup:listInSetup");
afterEach(() => vi.unstubAllEnvs());
const defaults = { brandId: "corvo", title: "Building Lantern", partCount: 5 };
async function fixture() {
  const t = convexTest(schema, modules);
  await t.run(async ctx => {
    for (const brandId of ["corvo", "personal"] as const) await ctx.db.insert("v2BrandMemberships", { userId: "owner", brandId, role: "editor", createdAt: 1, updatedAt: 1 });
  });
  return { t, owner: t.withIdentity({ subject: "owner" }), other: t.withIdentity({ subject: "other" }) };
}
async function attachPassage(t: ReturnType<typeof convexTest<typeof schema>>, campaignId: import("../_generated/dataModel").Id<"campaigns">) {
  return t.run(async ctx => {
    const sourceId = await ctx.db.insert("corpora", { brandId: "corvo", origin: "paste", version: 1, status: "active", createdAt: 1 });
    const documentId = await ctx.db.insert("corpusDocuments", { corpusId: sourceId, name: "Invented notes", kind: "md" });
    const passageId = await ctx.db.insert("corpusExcerpts", { corpusId: sourceId, documentId, seq: 1, text: "An invented observation about writing.", provenance: "Invented test notes", sensitivity: "public-safe", reviewState: "accepted" });
    await ctx.db.patch(campaignId, { corpusIds: [sourceId] });
    return { sourceId, passageId };
  });
}
async function snapshot(t: ReturnType<typeof convexTest<typeof schema>>) {
  return t.run(async ctx => ({ series: await ctx.db.query("postSeries").collect(), campaigns: await ctx.db.query("campaigns").collect(), shapes: await ctx.db.query("campaignShapes").collect(), parts: await ctx.db.query("campaignSlots").collect() }));
}
describe("series setup", () => {
  it("creates all linked rows and a guarded LinkedIn sequence atomically without a grant", async () => {
    const { t, owner } = await fixture();
    const seriesId = await owner.mutation(start, defaults);
    const rows = await snapshot(t);
    expect(rows.series).toMatchObject([{ _id: seriesId, kind: "sequence", setupStep: "basics", campaignId: rows.campaigns[0]._id }]);
    expect(rows.campaigns).toMatchObject([{ title: defaults.title, seriesId, corpusIds: [] }]);
    expect(rows.shapes).toMatchObject([{ campaignId: rows.campaigns[0]._id, preset: "sequence", revision: 1, status: "proposed" }]);
    expect(rows.parts).toHaveLength(5);
    expect(rows.parts.map(p => [p.seq, p.channel, p.role, p.title, p.partId])).toEqual(rows.parts.map((p, i) => [i + 1, "linkedin", "part", "", String(p._id)]));
    await expect(owner.mutation(makeFunctionReference<"mutation">("shapes:proposeShape"), { campaignId: rows.campaigns[0]._id, preset: "seed" })).rejects.toThrow(/series outline/);
    const data = await owner.query(get, { seriesId });
    expect(data).toMatchObject({ campaignId: rows.campaigns[0]._id, step: "basics", basics: defaults, voice: { state: "not-set-up" }, modelActionsDisabled: true, account: null });
  });
  it.each([{ title: "" }, { title: "x".repeat(121) }, { partCount: 1 }, { partCount: 13 }, { partCount: 2.5 }])("refuses invalid start and saves before writes: %j", async invalid => {
    const { t, owner } = await fixture();
    await expect(owner.mutation(start, { ...defaults, ...invalid })).rejects.toThrow();
    expect((await snapshot(t)).series).toHaveLength(0);
    const seriesId = await owner.mutation(start, defaults);
    const before = await snapshot(t);
    await expect(owner.mutation(save, { ...defaults, seriesId, ...invalid })).rejects.toThrow();
    expect(await snapshot(t)).toEqual(before);
  });
  it("changes only empty end parts, retains IDs and refuses resizing an outline", async () => {
    const { t, owner } = await fixture();
    const seriesId = await owner.mutation(start, defaults);
    const initial = await snapshot(t);
    await owner.mutation(save, { ...defaults, seriesId, partCount: 7 });
    const grown = await snapshot(t);
    expect(grown.parts).toHaveLength(7);
    expect(grown.parts.slice(0, 5)).toEqual(initial.parts);
    expect(grown.shapes[0].revision).toBe(3);
    await owner.mutation(save, { ...defaults, seriesId, partCount: 4 });
    expect((await snapshot(t)).parts).toEqual(initial.parts.slice(0, 4));
    await t.run(ctx => ctx.db.patch(initial.parts[0]._id, { title: "An outline" }));
    const before = await snapshot(t);
    await expect(owner.mutation(save, { ...defaults, seriesId, partCount: 5 })).rejects.toThrow(/Outline|outline/);
    expect(await snapshot(t)).toEqual(before);
    expect((await owner.query(get, { seriesId })).basics.partCountLocked).toBe(true);
  });
  it("changes the campaign and series brand together, refusing a source-attached change", async () => {
    const { t, owner } = await fixture();
    const seriesId = await owner.mutation(start, defaults);
    await owner.mutation(save, { ...defaults, seriesId, brandId: "personal", title: "A personal series" });
    const changed = await snapshot(t);
    expect(changed.series[0].brandId).toBe("personal");
    expect(changed.campaigns[0]).toMatchObject({ brandId: "personal", title: "A personal series" });
    await t.run(async ctx => {
      const sourceId = await ctx.db.insert("corpora", { brandId: "personal", origin: "paste", version: 1, status: "active", createdAt: 1 });
      await ctx.db.patch(changed.campaigns[0]._id, { corpusIds: [sourceId] });
    });
    const before = await snapshot(t);
    await expect(owner.mutation(save, { ...defaults, seriesId })).rejects.toThrow(/source/);
    expect(await snapshot(t)).toEqual(before);
  });
  it.each(["current", "target"])("requires an editor on the %s brand without any partial changes", async which => {
    const { t, owner } = await fixture();
    const seriesId = await owner.mutation(start, defaults);
    await t.run(async ctx => {
      const membership = await ctx.db.query("v2BrandMemberships").withIndex("by_user_and_brand", q => q.eq("userId", "owner").eq("brandId", which === "current" ? "corvo" : "personal")).unique();
      await ctx.db.patch(membership!._id, { role: "viewer" });
    });
    const before = await snapshot(t);
    await expect(owner.mutation(save, { ...defaults, seriesId, brandId: "personal", partCount: 7 })).rejects.toThrow(/editor/i);
    expect(await snapshot(t)).toEqual(before);
  });
  it("refuses other owners and article series and returns a safe missing state for links", async () => {
    const { t, owner, other } = await fixture();
    const seriesId = await owner.mutation(start, defaults);
    const article = await t.run(ctx => ctx.db.insert("postSeries", { userId: "owner", brandId: "corvo", title: "Old series", revision: 0, createdAt: 1, updatedAt: 1 }));
    for (const [caller, id] of [[other, seriesId], [owner, article]] as const) {
      expect(await caller.query(get, { seriesId: id })).toBeNull();
      await expect(caller.mutation(save, { ...defaults, seriesId: id })).rejects.toThrow();
      await expect(caller.mutation(step, { seriesId: id, step: "sources" })).rejects.toThrow();
    }
    expect(await owner.query(get, { seriesId: "invalid" })).toBeNull();
    await expect(t.mutation(start, defaults)).rejects.toThrow(/Unauthorized/);
  });
  it("saves one-step progress, rejects jumps and lists only owned unfinished setup rows newest first", async () => {
    const { t, owner, other } = await fixture();
    const first = await owner.mutation(start, defaults);
    const second = await owner.mutation(start, { ...defaults, title: "Newer" });
    await expect(owner.mutation(step, { seriesId: first, step: "outline" })).rejects.toThrow(/step/i);
    await owner.mutation(step, { seriesId: first, step: "sources" });
    expect((await owner.query(get, { seriesId: first })).step).toBe("sources");
    expect((await owner.query(list, {})).map((row: { _id: string }) => row._id)).toEqual([second, first]);
    expect(await other.query(list, {})).toEqual([]);
    await owner.mutation(step, { seriesId: first, step: "basics" });
    await attachPassage(t, (await owner.query(get, { seriesId: first })).campaignId);
    for (const s of ["sources", "outline"]) await owner.mutation(step, { seriesId: first, step: s });
    await expect(owner.mutation(step, {seriesId:first, step:"drafts"})).rejects.toThrow(/accept/i);
    const campaignId = (await owner.query(get, {seriesId:first})).campaignId;
    await t.run(async ({db}) => {
      const shape = (await db.query("campaignShapes").filter(q=>q.eq(q.field("campaignId"),campaignId)).unique())!;
      await db.patch(shape._id,{status:"accepted"});
    });
    await owner.mutation(step,{seriesId:first,step:"drafts"});
    await expect(owner.mutation(step,{seriesId:first,step:"schedule"})).rejects.toThrow(/draft/i);
    await owner.mutation(makeFunctionReference<"mutation">("seriesPlacement:createEmptyParts"),{campaignId});
    await owner.mutation(step,{seriesId:first,step:"schedule"});
    await expect(owner.mutation(step,{seriesId:first,step:"done"})).rejects.toThrow(/calendar/i);
    expect((await owner.query(get,{seriesId:first})).step).toBe("schedule");
    await t.run(async ({db}) => {
      for (const post of await db.query("v2Posts").collect()) {
        const intent = (await db.query("v2PublishingIntents").withIndex("by_post",q=>q.eq("postId",post._id)).unique())!;
        await db.patch(post._id,{scheduledDate:"2030-04-01"});
        await db.patch(intent._id,{scheduledDate:"2030-04-01",placement:undefined});
      }
    });
    await owner.mutation(step,{seriesId:first,step:"done"});
    expect((await owner.query(list, {})).map((row: { _id: string }) => row._id)).toEqual([second]);
  });
  it("returns only chosen voice metadata and a routable LinkedIn account", async () => {
    const { t, owner } = await fixture();
    const seriesId = await owner.mutation(start, defaults);
    await t.run(async ctx => {
      await ctx.db.insert("voiceProfiles", { brandId: "corvo", name: "Clear notes", version: 2, markdown: "Private invented voice text", chosen: true, savedAt: 1, savedBy: "owner", versions: [] });
      await ctx.db.insert("v2Channels", { brandId: "corvo", channelId: "linkedin", platformId: "linkedin", label: "LinkedIn", socialAccountLabel: "Lantern page", routable: true, createdAt: 1, updatedAt: 1 });
    });
    const data = await owner.query(get, { seriesId });
    expect(data.voice).toEqual({ state: "chosen", name: "Clear notes", version: 2 });
    expect(data.account).toEqual({ name: "Lantern page", channelId: "linkedin" });
    expect(data.modelActionsDisabled).toBe(false);
    expect(JSON.stringify(data)).not.toContain("Private invented");
  });
  it("recovers Drafts to Outline without writing when the proposed plan has no materialization or posts", async () => {
    const { t, owner } = await fixture();
    const seriesId = await owner.mutation(start, defaults);
    await t.run(ctx => ctx.db.patch(seriesId, { setupStep: "drafts" }));
    const before = await snapshot(t);
    expect((await owner.query(get, { seriesId })).step).toBe("outline");
    expect(await snapshot(t)).toEqual(before);
  });
});

it("requires currently accessible eligible passages to leave Sources", async () => {
  const { t, owner } = await fixture();
  const seriesId = await owner.mutation(start, defaults);
  await owner.mutation(step, { seriesId, step: "sources" });
  const campaignId = (await owner.query(get, { seriesId })).campaignId;
  await expect(owner.mutation(step, { seriesId, step: "outline" })).rejects.toThrow(/passage/);
  const { sourceId, passageId } = await attachPassage(t, campaignId);
  await t.run(ctx => ctx.db.patch(passageId, { text: "The file is /Users/example/private/notes.md" }));
  const before = await snapshot(t);
  await expect(owner.mutation(step, { seriesId, step: "outline" })).rejects.toThrow(/passage/);
  expect(await snapshot(t)).toEqual(before);
  await t.run(ctx => ctx.db.patch(passageId, { text: "An invented eligible observation." }));
  await owner.mutation(step, { seriesId, step: "outline" });
  await owner.mutation(step, { seriesId, step: "sources" });
  await t.run(ctx => ctx.db.patch(sourceId, { origin: "github-issue", sourceRepo: "example/notes", sourceIssueNumber: 1 }));
  vi.stubEnv("RESONATE_ACCESS_GRANTS", "[]");
  const revoked = await snapshot(t);
  await expect(owner.mutation(step, { seriesId, step: "outline" })).rejects.toThrow(/access/);
  expect(await snapshot(t)).toEqual(revoked);
});

it("refuses viewer creation and preserves every row on an unchanged save", async () => {
  const { t, owner } = await fixture();
  const seriesId = await owner.mutation(start, defaults);
  const before = await snapshot(t);
  await owner.mutation(save, { ...defaults, seriesId });
  expect(await snapshot(t)).toEqual(before);
  await t.run(async ctx => {
    const membership = await ctx.db.query("v2BrandMemberships").withIndex("by_user_and_brand", q => q.eq("userId", "owner").eq("brandId", "personal")).unique();
    await ctx.db.patch(membership!._id, { role: "viewer" });
  });
  await expect(owner.mutation(start, { ...defaults, brandId: "personal" })).rejects.toThrow(/editor/i);
  expect(await snapshot(t)).toEqual(before);
});

it("retains Drafts when a materialization exists after a proposed-outline recovery", async () => {
  const { t, owner } = await fixture();
  const seriesId = await owner.mutation(start, defaults);
  const { campaigns, shapes } = await snapshot(t);
  await t.run(async ctx => {
    await ctx.db.patch(seriesId, { setupStep: "drafts" });
    await ctx.db.insert("materializations", { campaignId: campaigns[0]._id, shapeId: shapes[0]._id, mode: "live", createdAt: 1 });
  });
  expect((await owner.query(get, { seriesId })).step).toBe("drafts");
});

it.each(["linkedin", "corvo-blog", "linkedin-article"])("keeps %s through outline editing, creation, and calendar placement", async format => {
  const { t, owner } = await fixture();
  const seriesId = await owner.mutation(start, { ...defaults, partCount: 2, format });
  const setup = await owner.query(get, { seriesId });
  expect(setup.basics.format).toBe(format);
  const shapeId = (await snapshot(t)).shapes[0]._id;
  await owner.mutation(makeFunctionReference<"mutation">("shapes:addPart"), { shapeId });
  for (const part of (await snapshot(t)).parts) {
    expect(part).toMatchObject({ channel: format, mediaType: format === "linkedin" ? "post" : "article" });
    await owner.mutation(makeFunctionReference<"mutation">("shapes:updateSlot"), { shapeId, slotId: part._id, title: "Part " + part.seq });
  }
  await owner.mutation(makeFunctionReference<"mutation">("shapes:acceptShape"), { shapeId });
  await expect(owner.mutation(save, { ...defaults, seriesId, partCount: 3, format: format === "linkedin" ? "corvo-blog" : "linkedin" })).rejects.toThrow(/outline/i);
  const campaignId = setup.campaignId;
  const { postIds: ids } = await owner.mutation(makeFunctionReference<"mutation">("seriesPlacement:createEmptyParts"), { campaignId });
  const rows = await owner.query(makeFunctionReference<"query">("seriesPlacement:listParts"), { campaignId });
  for (const row of rows) {
    await owner.mutation(makeFunctionReference<"mutation">("publishing:updateContent"), {
      postId: row.post._id, content: "We tried a different path " + row.part.seq, expectedSaveVersion: row.saveVersion,
    });
  }
  const cadence = { everyWeeks: 1, weekdays: [1, 2, 3, 4, 5], startDate: "2035-01-01", time: "09:00", timezone: "America/Los_Angeles" };
  expect(await owner.mutation(makeFunctionReference<"mutation">("seriesPlacement:placeByCadence"), { campaignId, cadence })).toMatchObject({ placed: 3 });
  const posts = await t.run(ctx => ctx.db.query("v2Posts").collect());
  expect(posts).toHaveLength(3);
  for (const post of posts) {
    expect(post).toMatchObject({ status: "draft", approvalState: "unapproved", channelId: format, editedAt: expect.any(Number) });
    expect(ids).toContain(post._id);
  }
  const states = await t.run(ctx => ctx.db.query("v2ProviderStates").collect());
  if (format === "linkedin-article") {
    expect(states.every(state => !state.providerId)).toBe(true);
    const result = await owner.query(makeFunctionReference<"query">("publishReadiness:getPublishReadiness"), { postId: ids[0] });
    expect(result.ready).toBe(false);
    expect(result.checks).toContainEqual(expect.objectContaining({ id: "channel", result: "fail" }));
  }
});

it("restricts blog publishing to its configured brand and preserves format on resize", async () => {
  const { t, owner } = await fixture();
  await expect(owner.mutation(start, { ...defaults, brandId: "personal", format: "corvo-blog" })).rejects.toThrow(/blog/);
  const seriesId = await owner.mutation(start, defaults);
  await owner.mutation(save, { ...defaults, seriesId, partCount: 6, format: "linkedin-article" });
  await owner.mutation(save, { ...defaults, seriesId, partCount: 7 });
  const rows = await snapshot(t);
  expect(rows.parts).toHaveLength(7);
  expect(rows.parts.every(p => p.channel === "linkedin-article" && p.mediaType === "article")).toBe(true);
});
