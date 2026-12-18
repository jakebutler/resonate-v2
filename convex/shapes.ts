import { requireCitations } from "./sourceAccess";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import {
  audit,
  getOwnedCampaign,
  requireUserId,
} from "./campaignAccess";
import {
  applyPreset,
  countIncompleteSlots,
  isShapeComplete,
  partLengthError,
  SEQUENCE_SETUP_MESSAGE,
  type EditableSlot,
} from "@/lib/campaignShapes";

const presetValidator = v.union(
  v.literal("seed"),
  v.literal("standard"),
  v.literal("deep")
);

type ShapeCtx = QueryCtx | MutationCtx;

export const saveBrief = mutation({
  args: {
    campaignId: v.id("campaigns"),
    goal: v.optional(v.string()),
    audience: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const campaign = await getOwnedCampaign(ctx, userId, args.campaignId);

    const existing = await ctx.db
      .query("campaignBriefs")
      .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...(args.goal !== undefined ? { goal: args.goal } : {}),
        ...(args.audience !== undefined ? { audience: args.audience } : {}),
      });
    } else {
      await ctx.db.insert("campaignBriefs", {
        campaignId: campaign._id,
        goal: args.goal,
        audience: args.audience,
      });
    }
    return { saved: true };
  },
});

async function loadProposedShape(
  ctx: ShapeCtx,
  campaignId: string
) {
  const shape = await ctx.db
    .query("campaignShapes")
    .withIndex("by_campaign_and_status", (q) =>
      q.eq("campaignId", campaignId as never).eq("status", "proposed")
    )
    .first();
  return shape;
}

async function loadSlots(
  ctx: ShapeCtx,
  shapeId: string
) {
  const slots = await ctx.db
    .query("campaignSlots")
    .withIndex("by_shape", (q) => q.eq("shapeId", shapeId as never))
    .collect();
  return slots.sort((a, b) => a.seq - b.seq);
}

function campaignPlan(ctx: ShapeCtx, campaignId: Id<"campaigns">) {
  return ctx.db.query("campaignShapes")
    .withIndex("by_campaign", q => q.eq("campaignId", campaignId))
    .unique();
}

export async function loadSequencePlan(ctx: ShapeCtx, campaignId: string) {
  const campaign = await getOwnedCampaign(ctx, await requireUserId(ctx), campaignId);
  const shape = await campaignPlan(ctx, campaign._id);
  if (shape?.preset !== "sequence") return null;
  return { shape, parts: await loadSlots(ctx, shape._id) };
}

// Internal drafting functions already verified the owner using their explicit userId.
export async function refuseSequence(ctx: ShapeCtx, campaignId: Id<"campaigns">) {
  if ((await campaignPlan(ctx, campaignId))?.preset === "sequence") {
    throw new Error(SEQUENCE_SETUP_MESSAGE);
  }
}

function checkPartCount(count: number) {
  if (!Number.isInteger(count) || count < 2 || count > 12) {
    throw new Error("A series needs 2 to 12 parts.");
  }
}

async function insertPart(
  ctx: MutationCtx,
  shapeId: Id<"campaignShapes">,
  channel: Doc<"campaignSlots">["channel"],
  seq: number
) {
  const slotId = await ctx.db.insert("campaignSlots", {
    shapeId, channel, seq, role: "part", mediaType: channel === "corvo-blog" || channel === "linkedin-article" ? "article" : "post", title: "", angle: "",
  });
  // The database assigns a unique id even when a deleted position is reused.
  const partId = String(slotId);
  await ctx.db.patch(slotId, { partId });
  return { slotId, partId };
}

export const createSequencePlan = mutation({
  args: {
    campaignId: v.id("campaigns"),
    channel: v.union(
      v.literal("linkedin"), v.literal("x"), v.literal("youtube"),
      v.literal("instagram"), v.literal("tiktok"), v.literal("reddit")
    ),
    partCount: v.number(),
  },
  handler: async (ctx, { campaignId, channel, partCount }) => {
    const userId = await requireUserId(ctx);
    const campaign = await getOwnedCampaign(ctx, userId, campaignId);
    checkPartCount(partCount);
    if (await campaignPlan(ctx, campaignId)) throw new Error("This series already has an outline.");
    const now = Date.now();
    const shapeId = await ctx.db.insert("campaignShapes", {
      campaignId, preset: "sequence", status: "proposed", revision: 1,
      createdAt: now, updatedAt: now,
    });
    for (let seq = 1; seq <= partCount; seq++) {
      await insertPart(ctx, shapeId, channel, seq);
    }
    await audit(ctx, {
      userId, brandId: campaign.brandId, action: "campaign.create_sequence_plan",
      summary: `Created an outline with ${partCount} parts.`,
      metadata: { campaignId, shapeId, channel, partCount },
    });
    return { shapeId, slotCount: partCount };
  },
});

export const proposeShape = mutation({
  args: {
    campaignId: v.id("campaigns"),
    preset: presetValidator,
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const campaign = await getOwnedCampaign(ctx, userId, args.campaignId);

    const accepted = await ctx.db
      .query("campaignShapes")
      .withIndex("by_campaign_and_status", (q) =>
        q.eq("campaignId", campaign._id).eq("status", "accepted")
      )
      .first();
    if (accepted) {
      throw new Error(
        "This campaign already has an accepted shape — the durable plan cannot be re-proposed."
      );
    }

    // Inherit operator edits from any existing proposed shape (D-10).
    const existingShape = await loadProposedShape(ctx, campaign._id);
    if (existingShape?.preset === "sequence") {
      throw new Error("A series outline cannot be replaced by an article layout.");
    }
    const currentSlots: EditableSlot[] = existingShape
      ? (await loadSlots(ctx, existingShape._id)).map((slot) => ({
          role: slot.role,
          channel: slot.channel,
          mediaType: slot.mediaType,
          title: slot.title,
          angle: slot.angle,
          ideaId: slot.ideaId ? String(slot.ideaId) : undefined,
        }))
      : [];

    const nextSlots = applyPreset(currentSlots, args.preset);

    // Preset default linking: working-set ideas fill unlinked slots in
    // working-set order (prototype: "every slot links a working-set idea").
    const memberJoins = (
      await ctx.db
        .query("campaignIdeas")
        .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
        .collect()
    )
      .filter((join) => join.state === "member")
      .sort((a, b) => a.addedAt - b.addedAt);
    const linkedIds = new Set(
      nextSlots.map((slot) => slot.ideaId).filter(Boolean) as string[]
    );
    const availableIdeas = memberJoins
      .map((join) => String(join.ideaId))
      .filter((ideaId) => !linkedIds.has(ideaId));
    for (const slot of nextSlots) {
      if (!slot.ideaId && availableIdeas.length > 0) {
        slot.ideaId = availableIdeas.shift();
      }
    }

    const now = Date.now();
    let shapeId: string;
    if (existingShape) {
      await ctx.db.patch(existingShape._id, { preset: args.preset, updatedAt: now });
      shapeId = String(existingShape._id);
      for (const slot of await loadSlots(ctx, existingShape._id)) {
        await ctx.db.delete(slot._id);
      }
    } else {
      shapeId = String(
        await ctx.db.insert("campaignShapes", {
          campaignId: campaign._id,
          preset: args.preset,
          status: "proposed",
          createdAt: now,
          updatedAt: now,
        })
      );
    }

    let seq = 0;
    for (const slot of nextSlots) {
      seq += 1;
      await ctx.db.insert("campaignSlots", {
        shapeId: shapeId as never,
        seq,
        channel: slot.channel,
        mediaType: slot.mediaType,
        role: slot.role,
        title: slot.title,
        angle: slot.angle,
        ideaId: slot.ideaId ? (slot.ideaId as never) : undefined,
      });
    }

    await audit(ctx, {
      userId,
      brandId: campaign.brandId,
      action: "campaign.propose_shape",
      summary: `Proposed a ${args.preset} shape (${nextSlots.length} slots) for "${campaign.title}".`,
      metadata: { campaignId: String(campaign._id), preset: args.preset },
    });

    return { shapeId, slotCount: nextSlots.length };
  },
});

async function getOwnedShapeContext(
  ctx: ShapeCtx,
  userId: string,
  shapeId: string
) {
  const normalized = ctx.db.normalizeId("campaignShapes", shapeId as never);
  if (!normalized) throw new Error("Shape not found");
  const shape = await ctx.db.get(normalized);
  if (!shape) throw new Error("Shape not found");
  const campaign = await getOwnedCampaign(
    ctx,
    userId,
    String(shape.campaignId)
  );
  return { shape, campaign };
}

/**
 * D-8: an accepted shape is the durable plan. Slot mutators refuse to change
 * it — revision happens by proposing a new shape (which inherits edits, D-10).
 */
function assertShapeMutable(shape: { status: "proposed" | "accepted" }) {
  if (shape.status === "accepted") {
    throw new Error(
      "This shape is accepted and durable — propose a new shape to revise it."
    );
  }
}

/** Idea links must reference an idea owned by the caller (no cross-tenant writes). */
async function requireOwnedIdea(
  ctx: ShapeCtx,
  ideaId: string,
  userId: string
) {
  const normalized = ctx.db.normalizeId("ideas", ideaId as never);
  if (!normalized) throw new Error("Idea not found");
  const idea = await ctx.db.get(normalized);
  if (!idea || idea.userId !== userId) {
    throw new Error("Idea not found");
  }
  await requireCitations(ctx, userId, idea.excerptCitations);
  return idea;
}

function nextRevision(shape: Doc<"campaignShapes">) {
  if (shape.revision === undefined) throw new Error("The outline revision is missing.");
  return shape.revision + 1;
}

async function recordPartChange(
  ctx: MutationCtx,
  campaign: Doc<"campaigns">,
  shape: Doc<"campaignShapes">,
  action: "add_part" | "remove_part" | "update_part" | "move_part",
  slotId: Id<"campaignSlots">
) {
  const revision = nextRevision(shape);
  await ctx.db.patch(shape._id, { revision, updatedAt: Date.now() });
  await audit(ctx, {
    userId: campaign.userId, brandId: campaign.brandId, action: `campaign.${action}`,
    summary: `Updated the series outline to revision ${revision}.`,
    metadata: { campaignId: campaign._id, shapeId: shape._id, slotId, revision },
  });
}

async function editableSequence(ctx: MutationCtx, shapeId: Id<"campaignShapes">) {
  const { shape, campaign } = await getOwnedShapeContext(ctx, await requireUserId(ctx), shapeId);
  assertShapeMutable(shape);
  if (shape.preset !== "sequence") throw new Error("Only a series outline has parts.");
  const parts = await loadSlots(ctx, shapeId);
  return { shape, campaign, parts };
}

export const addPart = mutation({
  args: { shapeId: v.id("campaignShapes") },
  handler: async (ctx, { shapeId }) => {
    const { shape, campaign, parts } = await editableSequence(ctx, shapeId);
    checkPartCount(parts.length + 1);
    const part = await insertPart(ctx, shapeId, parts[0].channel, parts.length + 1);
    await recordPartChange(ctx, campaign, shape, "add_part", part.slotId);
    return part;
  },
});

export const removePart = mutation({
  args: { shapeId: v.id("campaignShapes"), slotId: v.id("campaignSlots") },
  handler: async (ctx, { shapeId, slotId }) => {
    const { shape, campaign, parts } = await editableSequence(ctx, shapeId);
    const index = parts.findIndex(part => part._id === slotId);
    if (index < 0) throw new Error("Part not found.");
    checkPartCount(parts.length - 1);
    await ctx.db.delete(slotId);
    for (let i = index + 1; i < parts.length; i++) {
      await ctx.db.patch(parts[i]._id, { seq: i });
    }
    await recordPartChange(ctx, campaign, shape, "remove_part", slotId);
    return { removed: true };
  },
});

export const updateSlot = mutation({
  args: {
    shapeId: v.id("campaignShapes"),
    slotId: v.id("campaignSlots"),
    title: v.optional(v.string()),
    angle: v.optional(v.string()),
    excerptCitations: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const { shape, campaign } = await getOwnedShapeContext(ctx, userId, args.shapeId);
    assertShapeMutable(shape);
    const slot = await ctx.db.get(args.slotId);
    if (!slot || String(slot.shapeId) !== String(shape._id)) {
      throw new Error("Slot not found");
    }
    if (shape.preset === "sequence") {
      const title = args.title ?? slot.title;
      const angle = args.angle ?? slot.angle;
      const excerptCitations = args.excerptCitations ?? slot.excerptCitations;
      const error = partLengthError({ seq: slot.seq, title, angle });
      if (error) throw new Error(error);
      if (title === slot.title && angle === slot.angle &&
          JSON.stringify(excerptCitations ?? []) === JSON.stringify(slot.excerptCitations ?? [])) {
        return { updated: false };
      }
      await ctx.db.patch(slot._id, { title, angle, excerptCitations });
      await recordPartChange(ctx, campaign, shape, "update_part", slot._id);
      return { updated: true };
    }
    if (args.excerptCitations !== undefined) throw new Error("Only series parts can list passages.");
    await ctx.db.patch(args.slotId, {
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.angle !== undefined ? { angle: args.angle } : {}),
    });
    return { updated: true };
  },
});

export const linkSlotIdea = mutation({
  args: {
    shapeId: v.id("campaignShapes"),
    slotId: v.id("campaignSlots"),
    ideaId: v.optional(v.id("ideas")),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const { shape } = await getOwnedShapeContext(ctx, userId, args.shapeId);
    assertShapeMutable(shape);
    if (shape.preset === "sequence") throw new Error("Series parts cannot link to ideas.");
    const slot = await ctx.db.get(args.slotId);
    if (!slot || String(slot.shapeId) !== String(shape._id)) {
      throw new Error("Slot not found");
    }
    if (args.ideaId !== undefined) {
      await requireOwnedIdea(ctx, args.ideaId, userId);
    }
    await ctx.db.patch(args.slotId, { ideaId: args.ideaId });
    return { linked: true };
  },
});

export const moveSlot = mutation({
  args: {
    shapeId: v.id("campaignShapes"),
    slotId: v.id("campaignSlots"),
    direction: v.union(v.literal(-1), v.literal(1)),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const { shape, campaign } = await getOwnedShapeContext(ctx, userId, args.shapeId);
    assertShapeMutable(shape);
    const slots = await loadSlots(ctx, shape._id);
    const index = slots.findIndex((slot) => String(slot._id) === String(args.slotId));
    if (index === -1) throw new Error("Slot not found");
    const neighborIndex = index + args.direction;
    if (neighborIndex < 0 || neighborIndex >= slots.length) {
      return { moved: false, reason: "already at the edge" };
    }
    const seqValues = [slots[index].seq, slots[neighborIndex].seq];
    await ctx.db.patch(slots[index]._id, { seq: seqValues[1] });
    await ctx.db.patch(slots[neighborIndex]._id, { seq: seqValues[0] });
    if (shape.preset === "sequence") {
      await recordPartChange(ctx, campaign, shape, "move_part", args.slotId);
    }
    return { moved: true };
  },
});

function validateSequence(parts: Doc<"campaignSlots">[]) {
  checkPartCount(parts.length);
  const ids = new Set<string>();
  for (const [index, part] of parts.entries()) {
    if (part.channel !== parts[0].channel || part.mediaType !== parts[0].mediaType ||
        ((part.channel === "corvo-blog" || part.channel === "linkedin-article") && part.mediaType !== "article")) {
      throw new Error("All parts must use one channel and the same format.");
    }
    if (!part.partId?.trim() || ids.has(part.partId)) {
      throw new Error("Each part needs a distinct ID.");
    }
    ids.add(part.partId);
    if (part.seq !== index + 1 || part.role !== "part" || part.ideaId) {
      throw new Error(`Part ${index + 1} is invalid.`);
    }
    const error = partLengthError(part);
    if (error) throw new Error(error);
    if (!part.title?.trim()) throw new Error(`Part ${part.seq} needs a title.`);
  }
}

export const acceptShape = mutation({
  args: { shapeId: v.id("campaignShapes") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const { shape, campaign } = await getOwnedShapeContext(
      ctx,
      userId,
      args.shapeId
    );
    if (shape.status === "accepted") {
      return { accepted: true, alreadyAccepted: true };
    }
    const slots = await loadSlots(ctx, shape._id);
    if (shape.preset === "sequence") {
      validateSequence(slots);
    } else {
      const incomplete = countIncompleteSlots(slots);
      if (incomplete > 0 || !isShapeComplete(slots)) {
        throw new Error(
          `${incomplete} slot(s) incomplete — every slot needs a linked idea before the shape can be accepted.`
        );
      }
    }

    await ctx.db.patch(shape._id, {
      status: "accepted", updatedAt: Date.now(),
      ...(shape.preset === "sequence" ? { revision: nextRevision(shape) } : {}),
    });
    await audit(ctx, {
      userId,
      brandId: campaign.brandId,
      action: "campaign.accept_shape",
      summary: `Accepted the ${shape.preset} shape (${slots.length} slots in publishing sequence) for "${campaign.title}".`,
      metadata: { campaignId: String(campaign._id), shapeId: String(shape._id) },
    });
    return { accepted: true };
  },
});

export const getCampaignShape = query({
  args: { campaignId: v.id("campaigns") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const campaign = await getOwnedCampaign(ctx, userId, args.campaignId);

    const shape =
      (
        await ctx.db
          .query("campaignShapes")
          .withIndex("by_campaign_and_status", (q) =>
            q.eq("campaignId", campaign._id).eq("status", "proposed")
          )
          .first()
      ) ??
      (
        await ctx.db
          .query("campaignShapes")
          .withIndex("by_campaign_and_status", (q) =>
            q.eq("campaignId", campaign._id).eq("status", "accepted")
          )
          .first()
      );

    const memberJoins = (
      await ctx.db
        .query("campaignIdeas")
        .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
        .collect()
    ).filter((join) => join.state === "member");
    const workingSet = (
      await Promise.all(
        memberJoins.map(async (join) => ({
          join,
          idea: await ctx.db.get(join.ideaId),
        }))
      )
    ).filter((entry) => entry.idea !== null);

    await requireCitations(ctx, userId, workingSet.flatMap(entry => entry.idea?.excerptCitations ?? []));
    if (!shape) {
      const briefOnly = await ctx.db
        .query("campaignBriefs")
        .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
        .first();
      return {
        campaign,
        shape: null,
        slots: [],
        workingSet,
        brief: briefOnly ?? null,
      };
    }

    const slots = await loadSlots(ctx, shape._id);
    const brief = await ctx.db
      .query("campaignBriefs")
      .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
      .first();

    return { campaign, shape, slots, workingSet, brief: brief ?? null };
  },
});

