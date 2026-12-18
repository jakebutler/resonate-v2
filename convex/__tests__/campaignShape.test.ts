import { convexTest } from "convex-test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadSequencePlan } from "../shapes";
import { api, internal } from "../_generated/api";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");

const JAKE = { subject: "user-jake", name: "Jake" };
const OTHER = { subject: "user-other", name: "Other User" };

function createTestHarness() {
  return convexTest(schema, modules);
}

async function seed(t: ReturnType<typeof convexTest>) {
  const now = Date.now();
  await t.run(async (ctx) => {
    await ctx.db.insert("v2Brands", {
      brandId: "corvo",
      name: "Corvo Labs",
      description: "Test brand",
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("v2BrandMemberships", {
      userId: JAKE.subject,
      brandId: "corvo",
      role: "owner",
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("v2BrandMemberships", {
      userId: OTHER.subject,
      brandId: "corvo",
      role: "owner",
      createdAt: now,
      updatedAt: now,
    });
  });
}

async function setupCampaignWithWorkingSet(
  t: ReturnType<typeof convexTest>,
  workingSetSize = 5
) {
  const asUser = t.withIdentity(JAKE);
  const { campaignId } = await asUser.mutation(api.campaigns.createCampaign, {
    brandId: "corvo",
    title: "Shape test campaign",
  });

  const now = Date.now();
  const ideaIds: string[] = [];
  for (let i = 0; i < workingSetSize; i += 1) {
    const ideaId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("ideas", {
        userId: JAKE.subject,
        text: `Working-set idea ${i + 1} — a complete thought worth publishing.`,
        status: "idea",
        createdAt: now + i,
        updatedAt: now + i,
      });
      return String(id);
    });
    ideaIds.push(ideaId);
    await asUser.mutation(api.campaigns.addIdeaToCampaign, {
      campaignId,
      ideaId,
    });
  }
  return { asUser, campaignId, ideaIds };
}

describe("campaign shape", () => {
  let t: ReturnType<typeof convexTest>;

  beforeEach(async () => {
    t = createTestHarness();
    await seed(t);
  });

  it("proposes a Standard shape with sequence numbers and preset default linking", async () => {
    const { asUser, campaignId, ideaIds } = await setupCampaignWithWorkingSet(t, 5);

    const { shapeId, slotCount } = await asUser.mutation(api.shapes.proposeShape, {
      campaignId,
      preset: "standard",
    });
    expect(slotCount).toBe(5);

    const view = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    expect(view?.shape?.preset).toBe("standard");
    expect(view?.slots.map((slot) => slot.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(view?.slots.map((slot) => slot.role)).toEqual([
      "pillar",
      "hook",
      "satellite",
      "satellite",
      "recap",
    ]);
    expect(view?.slots.every((slot) => slot.ideaId)).toBe(true);
    void shapeId;
    void ideaIds;
  });

  it("blocks acceptance while any slot is incomplete (D-11)", async () => {
    const { asUser, campaignId } = await setupCampaignWithWorkingSet(t, 2);
    const { shapeId } = await asUser.mutation(api.shapes.proposeShape, {
      campaignId,
      preset: "standard",
    });

    const view = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    expect(view?.slots.filter((slot) => !slot.ideaId).length).toBeGreaterThan(0);

    await expect(
      asUser.mutation(api.shapes.acceptShape, { shapeId })
    ).rejects.toThrow(/incomplete/);
  });

  it("accepts a complete shape and locks it as the durable plan", async () => {
    const { asUser, campaignId } = await setupCampaignWithWorkingSet(t, 7);
    const { shapeId } = await asUser.mutation(api.shapes.proposeShape, {
      campaignId,
      preset: "deep",
    });

    const result = await asUser.mutation(api.shapes.acceptShape, { shapeId });
    expect(result.accepted).toBe(true);

    const view = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    expect(view?.shape?.status).toBe("accepted");

    await expect(
      asUser.mutation(api.shapes.proposeShape, { campaignId, preset: "seed" })
    ).rejects.toThrow(/already has an accepted shape/);

    const audits = await t.run(async (ctx) =>
      ctx.db.query("v2AuditEvents").collect()
    );
    expect(
      audits.find((event) => event.action === "campaign.accept_shape")
    ).toBeDefined();
  });

  it("preserves operator edits when switching presets (D-10)", async () => {
    const { asUser, campaignId } = await setupCampaignWithWorkingSet(t, 5);
    const { shapeId } = await asUser.mutation(api.shapes.proposeShape, {
      campaignId,
      preset: "standard",
    });

    const view = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    const pillarSlot = view?.slots.find((slot) => slot.role === "pillar");
    const satelliteSlots = view?.slots.filter((slot) => slot.role === "satellite") ?? [];

    await asUser.mutation(api.shapes.updateSlot, {
      shapeId,
      slotId: pillarSlot!._id as never,
      title: "My edited pillar title",
      angle: "Ground it in the approval-gate telemetry",
    });
    await asUser.mutation(api.shapes.linkSlotIdea, {
      shapeId,
      slotId: satelliteSlots[0]!._id as never,
      ideaId: undefined,
    });

    await asUser.mutation(api.shapes.proposeShape, {
      campaignId,
      preset: "deep",
    });

    const switched = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    expect(switched?.shape?.preset).toBe("deep");
    expect(switched?.slots).toHaveLength(7);

    const switchedPillar = switched?.slots.find((slot) => slot.role === "pillar");
    expect(switchedPillar?.title).toBe("My edited pillar title");
    expect(switchedPillar?.angle).toBe("Ground it in the approval-gate telemetry");
    expect(switchedPillar?.ideaId).toBeDefined();

    // Unmatched slots fill from the preset: hook (x/post) exists in both —
    // satellite(linkedin/post) matched too; essay/youtube/cta are new.
    const essay = switched?.slots.find((slot) => slot.mediaType === "essay");
    expect(essay?.ideaId).toBeDefined();
    void satelliteSlots;
  });

  it("moves slots within the publishing sequence without changing the schedule model", async () => {
    const { asUser, campaignId } = await setupCampaignWithWorkingSet(t, 5);
    const { shapeId } = await asUser.mutation(api.shapes.proposeShape, {
      campaignId,
      preset: "standard",
    });

    let view = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    const first = view!.slots[0];
    const second = view!.slots[1];

    const moved = await asUser.mutation(api.shapes.moveSlot, {
      shapeId,
      slotId: second!._id as never,
      direction: -1,
    });
    expect(moved.moved).toBe(true);

    view = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    expect(view?.slots[0].role).toBe("hook");
    expect(view?.slots[1].role).toBe("pillar");
    expect(view?.slots.map((slot) => slot.seq)).toEqual([1, 2, 3, 4, 5]);
    void first;
  });

  it("refuses edge moves and keeps sequence contiguous", async () => {
    const { asUser, campaignId } = await setupCampaignWithWorkingSet(t, 5);
    const { shapeId } = await asUser.mutation(api.shapes.proposeShape, {
      campaignId,
      preset: "standard",
    });
    const view = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    const first = view!.slots[0];

    const moved = await asUser.mutation(api.shapes.moveSlot, {
      shapeId,
      slotId: first!._id as never,
      direction: -1,
    });
    expect(moved.moved).toBe(false);
  });

  it("refuses to mutate an accepted shape's slots (D-8 durability)", async () => {
    const { asUser, campaignId } = await setupCampaignWithWorkingSet(t, 5);
    const { shapeId } = await asUser.mutation(api.shapes.proposeShape, {
      campaignId,
      preset: "standard",
    });
    const view = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    const slot = view!.slots[0]!;
    await asUser.mutation(api.shapes.acceptShape, { shapeId });

    await expect(
      asUser.mutation(api.shapes.updateSlot, {
        shapeId,
        slotId: slot._id as never,
        title: "Rewritten after acceptance",
      })
    ).rejects.toThrow(/durable/);
    // Un-linking a slot after acceptance (the D-11 hole) is refused too.
    await expect(
      asUser.mutation(api.shapes.linkSlotIdea, {
        shapeId,
        slotId: slot._id as never,
        ideaId: undefined,
      })
    ).rejects.toThrow(/durable/);
    await expect(
      asUser.mutation(api.shapes.moveSlot, {
        shapeId,
        slotId: slot._id as never,
        direction: 1,
      })
    ).rejects.toThrow(/durable/);

    // The slot is unchanged.
    const after = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    expect(after!.slots[0]!.title).toBe(slot.title);
    expect(after!.slots[0]!.ideaId).toBeDefined();
  });

  it("saves the progressive brief (D-3 goal/audience at the shape step)", async () => {
    const { asUser, campaignId } = await setupCampaignWithWorkingSet(t, 2);
    await asUser.mutation(api.shapes.saveBrief, {
      campaignId,
      goal: "Position excerpt-first drafting as Corvo's methodology",
      audience: "Engineering leaders shipping agentic workflows",
    });

    const view = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    expect(view?.brief?.goal).toContain("excerpt-first drafting");
    expect(view?.brief?.audience).toContain("Engineering leaders");
  });

  it("denies shape access to other users (cross-brand authorization)", async () => {
    const { asUser, campaignId } = await setupCampaignWithWorkingSet(t, 2);
    await asUser.mutation(api.shapes.proposeShape, { campaignId, preset: "seed" });
    const view = await asUser.query(api.shapes.getCampaignShape, { campaignId });
    const shapeId = view!.shape!._id as string;

    // Other user is a member of corvo but does not own the campaign.
    const otherUser = t.withIdentity(OTHER);
    await expect(
      otherUser.mutation(api.shapes.acceptShape, { shapeId })
    ).rejects.toThrow(/Campaign not found/);
    await expect(
      otherUser.query(api.shapes.getCampaignShape, { campaignId })
    ).rejects.toThrow(/Campaign not found/);
  });
});

describe("sequence plans", () => {
  async function setup(partCount = 2) {
    const t = createTestHarness();
    await seed(t);
    const { asUser, campaignId, ideaIds } = await setupCampaignWithWorkingSet(t, 1);
    const create = { campaignId, channel: "linkedin" as const, partCount };
    const { shapeId } = await asUser.mutation(api.shapes.createSequencePlan, create);
    const read = () => asUser.query(api.shapes.getCampaignShape, { campaignId });
    const { slots } = await read();
    const first = { shapeId, slotId: slots[0]._id };
    return { t, asUser, create, campaignId, shapeId, first, slots, read, ideaId: ideaIds[0] };
  }

  it.each([2, 5, 12])("creates %i distinct parts and protects the outline", async (count) => {
    const { asUser, create, read, first, slots, campaignId, ideaId, shapeId } = await setup(count);
    const before = await read();
    expect(before.shape).toMatchObject({ preset: "sequence", revision: 1, status: "proposed" });
    expect(new Set(slots.map(s => s.partId)).size).toBe(count);
    expect(slots.every((s, i) => s.partId && s.seq === i + 1 && s.role === "part" &&
      s.channel === "linkedin" && !s.title && !s.ideaId)).toBe(true);
    await expect(asUser.mutation(api.shapes.createSequencePlan, create)).rejects.toThrow(/already/);
    await expect(asUser.mutation(api.shapes.proposeShape, { campaignId, preset: "seed" })).rejects.toThrow();
    await expect(asUser.mutation(api.shapes.linkSlotIdea, { ...first, ideaId })).rejects.toThrow();
    if (count === 2) await expect(asUser.mutation(api.shapes.removePart, first)).rejects.toThrow(/2/);
    if (count === 12) await expect(asUser.mutation(api.shapes.addPart, { shapeId })).rejects.toThrow(/12/);
    expect(await read()).toEqual(before);
    await asUser.mutation(api.campaigns.removeIdeaFromCampaign, { campaignId, ideaId });
    expect(await read()).toMatchObject({ shape: before.shape, slots });
  });

  it("rejects invalid sizes, blog posts and replacing an article plan", async () => {
    const t = createTestHarness();
    await seed(t);
    const { asUser, campaignId } = await setupCampaignWithWorkingSet(t, 0);
    const create = { campaignId, channel: "x" as const, partCount: 3 };
    for (const partCount of [1, 2.5, 13]) {
      await expect(asUser.mutation(api.shapes.createSequencePlan, { ...create, partCount })).rejects.toThrow(/2.*12/);
    }
    await expect(asUser.mutation(api.shapes.createSequencePlan, { ...create, channel: "corvo-blog" })).rejects.toThrow();
    await asUser.mutation(api.shapes.proposeShape, { campaignId, preset: "deep" });
    expect(await asUser.run(ctx => loadSequencePlan(ctx, campaignId))).toBeNull();
    await expect(asUser.mutation(api.shapes.createSequencePlan, create)).rejects.toThrow(/already/);
  });

  it("keeps identities across edits, moves and replacement and only revises changes", async () => {
    const { t, campaignId, asUser, shapeId, first, slots, read } = await setup(3);
    const other = t.withIdentity(OTHER);
    await expect(other.run(ctx => loadSequencePlan(ctx, campaignId))).rejects.toThrow(/Campaign not found/);
    await expect(other.mutation(api.shapes.addPart, { shapeId })).rejects.toThrow(/Campaign not found/);
    const edit = { ...first, title: "First", angle: "Why", excerptCitations: ["corpus://source/v1#1"] };
    await asUser.mutation(api.shapes.updateSlot, edit);
    expect((await read()).shape?.revision).toBe(2);
    await asUser.mutation(api.shapes.updateSlot, edit);
    await asUser.mutation(api.shapes.moveSlot, { ...first, direction: -1 });
    expect((await read()).shape?.revision).toBe(2);
    await asUser.mutation(api.shapes.moveSlot, { ...first, direction: 1 });
    const moved = await read();
    expect(moved.shape?.revision).toBe(3);
    expect(moved.slots.map(s => s.partId)).toEqual([slots[1].partId, slots[0].partId, slots[2].partId]);
    await asUser.mutation(api.shapes.removePart, { shapeId, slotId: slots[1]._id });
    expect((await read()).shape?.revision).toBe(4);
    await asUser.mutation(api.shapes.addPart, { shapeId });
    const after = await read();
    expect(after.shape?.revision).toBe(5);
    expect(after.slots.map(s => s.seq)).toEqual([1, 2, 3]);
    expect(after.slots[0]).toMatchObject({ partId: slots[0].partId, excerptCitations: ["corpus://source/v1#1"] });
    expect(after.slots[1].partId).toBe(slots[2].partId);
    expect(slots.map(s => s.partId)).not.toContain(after.slots[2].partId);
    expect(await asUser.run(ctx => loadSequencePlan(ctx, campaignId))).toEqual({ shape: after.shape, parts: after.slots });
    const events = await t.run(ctx => ctx.db.query("v2AuditEvents").collect());
    expect(events.map(event => event.action).slice(-5)).toEqual([
      "campaign.create_sequence_plan", "campaign.update_part", "campaign.move_part",
      "campaign.remove_part", "campaign.add_part",
    ]);
    await asUser.mutation(api.shapes.updateSlot, { ...first, excerptCitations: [] });
    expect(await read()).toMatchObject({ shape: { revision: 6 } });
    expect((await read()).slots[0].excerptCitations).toEqual([]);
  });

  it.each([["title", 200], ["angle", 600]] as const)("counts Unicode points for %s on edit and acceptance", async (field, limit) => {
    const { t, asUser, first, read, shapeId, slots } = await setup();
    const valid = "😀".repeat(limit);
    const invalid = valid + "a";
    const error = `Part 1 ${field} must be at most ${limit} characters.`;
    await asUser.mutation(api.shapes.updateSlot, { ...first, title: "Intro", [field]: valid });
    await asUser.mutation(api.shapes.updateSlot, { shapeId, slotId: slots[1]._id, title: "End" });
    const before = await read();
    await expect(asUser.mutation(api.shapes.updateSlot, { ...first, [field]: invalid })).rejects.toThrow(error);
    expect(await read()).toEqual(before);
    await t.run(ctx => ctx.db.patch(first.slotId, { [field]: invalid }));
    const malformed = await read();
    await expect(asUser.mutation(api.shapes.acceptShape, { shapeId })).rejects.toThrow(error);
    expect(await read()).toEqual(malformed);
    await asUser.mutation(api.shapes.updateSlot, { ...first, [field]: valid });
    await asUser.mutation(api.shapes.acceptShape, { shapeId });
    const accepted = await read();
    expect(accepted.shape).toMatchObject({ status: "accepted", revision: 5 });
    await asUser.mutation(api.shapes.acceptShape, { shapeId });
    await expect(asUser.mutation(api.shapes.updateSlot, { ...first, title: "Changed" })).rejects.toThrow(/accepted/);
    await expect(asUser.mutation(api.shapes.moveSlot, { ...first, direction: 1 })).rejects.toThrow(/accepted/);
    await expect(asUser.mutation(api.shapes.addPart, { shapeId })).rejects.toThrow(/accepted/);
    await expect(asUser.mutation(api.shapes.removePart, first)).rejects.toThrow(/accepted/);
    expect(await read()).toEqual(accepted);
  });

  it("rechecks titles, channels, identity and count on acceptance", async () => {
    const { t, asUser, first, shapeId, slots } = await setup();
    const accept = () => asUser.mutation(api.shapes.acceptShape, { shapeId });
    await asUser.mutation(api.shapes.updateSlot, { ...first, title: "  " });
    await expect(accept()).rejects.toThrow("Part 1 needs a title.");
    await t.run(async ctx => {
      await ctx.db.patch(first.slotId, { title: "Start" });
      await ctx.db.patch(slots[1]._id, { title: "End", channel: "x" });
    });
    await expect(accept()).rejects.toThrow(/one channel/);
    await t.run(ctx => ctx.db.patch(slots[1]._id, { channel: "linkedin", partId: slots[0].partId }));
    await expect(accept()).rejects.toThrow(/distinct/);
    await t.run(ctx => ctx.db.delete(slots[1]._id));
    await expect(accept()).rejects.toThrow(/2.*12/);
  });

  it.each(["proposed", "accepted"])("blocks all legacy draft and check paths while %s", async status => {
    const { t, asUser, campaignId, shapeId, slots } = await setup();
    if (status === "accepted") {
      for (const slot of slots) {
        await asUser.mutation(api.shapes.updateSlot, { shapeId, slotId: slot._id, title: String(slot.seq) });
      }
      await asUser.mutation(api.shapes.acceptShape, { shapeId });
    }
    const snapshot = () => t.run(async ctx => Promise.all(
      (["campaignShapes", "campaignSlots", "v2Posts", "materializations", "cohesionRuns", "v2AuditEvents"] as const)
        .map(table => ctx.db.query(table).collect())
    ));
    const before = await snapshot();
    const error = "This series is drafted and checked from its setup steps, not here.";
    const args = { campaignId, userId: JAKE.subject };
    const fetch = vi.fn().mockRejectedValue(new Error("unexpected dispatch"));
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("OPENAI_API_KEY", "offline-test");
    try {
      await expect(asUser.mutation(api.draftSet.generateDraftSet, { campaignId, mockAckToken: "" })).rejects.toThrow(error);
      await expect(asUser.action(api.draftGeneration.generateLiveDraftSet, { campaignId })).rejects.toThrow(error);
      await expect(t.query(internal.draftGeneration.loadLiveDraftContext, args)).rejects.toThrow(error);
      await expect(t.mutation(internal.draftGeneration.recordLiveDraftSet, {
        ...args, model: "test", estimatedCostCents: 1, drafts: [],
      })).rejects.toThrow(error);
      await expect(asUser.mutation(api.cohesion.runCohesionGate, { campaignId })).rejects.toThrow(error);
      expect(fetch).not.toHaveBeenCalled();
      expect(await snapshot()).toEqual(before);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
