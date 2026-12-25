import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { hasGrant, requireGrant } from "./accessGrants";
import { requireBrandAccess, requireUserId } from "./campaignAccess";
import { query, mutation, internalQuery, type QueryCtx, type MutationCtx } from "./_generated/server";
import { brandIdValidator, type BrandId } from "./campaignAccess";

type ReadContext = QueryCtx | MutationCtx;

/** Trusted server resolver. Setup is explicit; there is no fallback voice. */
export async function voiceForBrand(ctx: ReadContext, brandId: BrandId) {
  const profiles = await ctx.db.query("voiceProfiles")
    .withIndex("by_brand_chosen", q => q.eq("brandId", brandId).eq("chosen", true)).take(2);
  if (profiles.length !== 1) return { state: "not-set-up" } as const;
  const profile = profiles[0];
  return { state: "chosen", profileId: profile._id, name: profile.name,
    version: profile.version, markdown: profile.markdown } as const;
}

export const resolveForBrand = internalQuery({
  args: { brandId: brandIdValidator },
  handler: (ctx, { brandId }) => voiceForBrand(ctx, brandId),
});

export const LONGEST_VOICE = 40_000;
function validateText(nameInput: string, markdownInput: string) {
  const name = nameInput.trim();
  const markdown = markdownInput.trim();
  if (!name) throw new Error("Give this voice a name.");
  if (name.length > 80) throw new Error("Use a name of 80 characters or fewer.");
  if (!markdown) throw new Error("Add some text for this voice.");
  if (markdown.length > LONGEST_VOICE) throw new Error("Use 40,000 characters or fewer for this voice.");
  return { name, markdown };
}

async function requireWrite(ctx: MutationCtx, brandId: BrandId) {
  const userId = await requireUserId(ctx);
  await requireBrandAccess(ctx, userId, brandId);
  await requireGrant(ctx, userId, "voice:edit", brandId);
  return userId;
}

async function requireProfile(ctx: ReadContext, profileId: Id<"voiceProfiles">) {
  const userId = await requireUserId(ctx);
  const profile = await ctx.db.get(profileId);
  if (!profile) throw new Error("Voice not found.");
  await requireBrandAccess(ctx, userId, profile.brandId);
  return { userId, profile };
}

async function checkName(ctx: ReadContext, brandId: BrandId, name: string, profileId?: Id<"voiceProfiles">) {
  const matching = await ctx.db.query("voiceProfiles").withIndex("by_brand_name", q => q.eq("brandId", brandId).eq("name", name)).collect();
  if (matching.some(profile => profile._id !== profileId)) throw new Error("A voice with that name already exists for this brand.");
}

function summary(profile: Doc<"voiceProfiles">) {
  return { profileId: profile._id, brandId: profile.brandId, name: profile.name,
    version: profile.version, chosen: profile.chosen, savedAt: profile.savedAt, savedBy: profile.savedBy };
}

async function insertProfile(ctx: MutationCtx, brandId: BrandId, userId: string, nameInput: string, markdownInput: string, startingKey?: string) {
  const { name, markdown } = validateText(nameInput, markdownInput);
  await checkName(ctx, brandId, name);
  const savedAt = Date.now();
  const revision = { name, markdown, version: 1, savedAt, savedBy: userId };
  return ctx.db.insert("voiceProfiles", { brandId, ...revision, chosen: false,
    ...(startingKey ? { startingKey } : {}), versions: [revision] });
}

export const createProfile = mutation({
  args: { brandId: brandIdValidator, name: v.string(), markdown: v.string() },
  handler: async (ctx, { brandId, name, markdown }) => {
    const userId = await requireWrite(ctx, brandId);
    return insertProfile(ctx, brandId, userId, name, markdown);
  },
});

export const listForBrand = query({
  args: { brandId: brandIdValidator },
  handler: async (ctx, { brandId }) => {
    await requireBrandAccess(ctx, await requireUserId(ctx), brandId);
    return (await ctx.db.query("voiceProfiles").withIndex("by_brand", q => q.eq("brandId", brandId)).collect()).map(summary);
  },
});

export const getProfile = query({
  args: { profileId: v.id("voiceProfiles") },
  handler: async (ctx, { profileId }) => {
    const { profile, userId } = await requireProfile(ctx, profileId);
    const canRead = await hasGrant(ctx, userId, "voice:edit", profile.brandId);
    return { ...summary(profile), ...(canRead ? { markdown: profile.markdown } : {}),
      versions: profile.versions.map(({ markdown, ...metadata }) => ({ ...metadata, ...(canRead ? { markdown } : {}) })) };
  },
});

export const getVersion = query({
  args: { profileId: v.id("voiceProfiles"), version: v.number() },
  handler: async (ctx, { profileId, version }) => {
    const { profile, userId } = await requireProfile(ctx, profileId);
    const kept = profile.versions.find(revision => revision.version === version);
    if (!kept) throw new Error("This version is no longer available.");
    const { markdown, ...metadata } = kept;
    return { profileId, ...metadata, ...(await hasGrant(ctx, userId, "voice:edit", profile.brandId) ? { markdown } : {}) };
  },
});

export const addStartingChoice = mutation({
  args: { brandId: brandIdValidator, key: v.string() },
  handler: async (ctx, { brandId, key }) => {
    const userId = await requireWrite(ctx, brandId);
    if (brandId !== "corvo" || key !== "voice-jake-personal") {
      throw new Error("That starting voice is not available for this brand.");
    }
    const existing = await ctx.db.query("voiceProfiles")
      .withIndex("by_brand_starting_key", q => q.eq("brandId", brandId).eq("startingKey", key)).first();
    if (existing) throw new Error("That voice has already been added.");
    // Only this explicit setup operation reads the old starting text.
    const { DEFAULT_WORKSPACE_STATE } = await import("../lib/domain");
    const starting = DEFAULT_WORKSPACE_STATE.voicePacks.find(profile => profile.brandId === brandId && profile.id === key);
    if (!starting) throw new Error("That starting voice is not available for this brand.");
    return insertProfile(ctx, brandId, userId, "Jake Butler, personal", starting.markdown, key);
  },
});

/** Every change of a voice goes through here, so that the version before it can be restored. */
export async function writeRevision(ctx: MutationCtx, profile: Doc<"voiceProfiles">, { name, markdown }: { name: string; markdown: string }, userId: string) {
  const revision = { name, markdown, version: profile.version + 1, savedAt: Date.now(), savedBy: userId };
  await ctx.db.patch(profile._id, { ...revision, versions: [...profile.versions, revision].slice(-6) });
  return revision.version;
}

export const saveProfile = mutation({
  args: { profileId: v.id("voiceProfiles"), name: v.string(), markdown: v.string(), expectedVersion: v.number() },
  handler: async (ctx, { profileId, name: nameInput, markdown: markdownInput, expectedVersion }) => {
    const { profile } = await requireProfile(ctx, profileId);
    const userId = await requireWrite(ctx, profile.brandId);
    if (profile.version !== expectedVersion) {
      throw new Error("This voice was changed somewhere else. Reload to see the latest version.");
    }
    const { name, markdown } = validateText(nameInput, markdownInput);
    await checkName(ctx, profile.brandId, name, profileId);
    return writeRevision(ctx, profile, { name, markdown }, userId);
  },
});

export const chooseVoice = mutation({
  args: { brandId: brandIdValidator, profileId: v.id("voiceProfiles") },
  handler: async (ctx, { brandId, profileId }) => {
    await requireWrite(ctx, brandId);
    const profile = await ctx.db.get(profileId);
    if (!profile) throw new Error("Voice not found.");
    if (profile.brandId !== brandId) throw new Error("This voice belongs to a different brand.");
    if (profile.chosen) return null;
    const chosen = await ctx.db.query("voiceProfiles")
      .withIndex("by_brand_chosen", q => q.eq("brandId", brandId).eq("chosen", true)).collect();
    for (const old of chosen) await ctx.db.patch(old._id, { chosen: false });
    await ctx.db.patch(profileId, { chosen: true });
    return null;
  },
});
