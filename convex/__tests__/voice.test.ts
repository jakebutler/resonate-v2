import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { afterEach, expect, it, vi } from "vitest";
import schema from "../schema";
import { voiceForBrand } from "../voice";
import { expectGrantEnforced } from "./helpers/grantContract";
import { DEFAULT_WORKSPACE_STATE } from "../../lib/domain";
vi.mock("../../lib/domain", async importOriginal => {
  const actual = await importOriginal<typeof import("../../lib/domain")>();
  return { ...actual, DEFAULT_WORKSPACE_STATE: { ...actual.DEFAULT_WORKSPACE_STATE,
    voicePacks: [{ id: "voice-jake-personal", brandId: "corvo", name: "Invented starter", markdown: "Invented starting voice.", isDefault: true, updatedAt: "2026-01-01" }] } };
});

const modules = import.meta.glob("../**/*.ts");
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

/** Production sends the browser no other words of an error than these. */
const refused = (message: string) => ({ data: { code: "FEED_REFUSED", message } });

it("does not create or borrow a voice when no voice has been chosen", async () => {
  const t = convexTest(schema, modules);
  for (const brandId of ["corvo", "personal", "freshproof", "lower-db"] as const) {
    expect(await t.query(ctx => voiceForBrand(ctx, brandId))).toEqual({ state: "not-set-up" });
    expect(await t.query(makeFunctionReference<"query">("voice:resolveForBrand"), { brandId })).toEqual({ state: "not-set-up" });
  }
  expect(await t.run(ctx => ctx.db.query("voiceProfiles").collect())).toEqual([]);
});

const ref = {
  create: makeFunctionReference<"mutation">("voice:createProfile"),
  save: makeFunctionReference<"mutation">("voice:saveProfile"),
  choose: makeFunctionReference<"mutation">("voice:chooseVoice"),
  start: makeFunctionReference<"mutation">("voice:addStartingChoice"),
  list: makeFunctionReference<"query">("voice:listForBrand"),
  profile: makeFunctionReference<"query">("voice:getProfile"),
  version: makeFunctionReference<"query">("voice:getVersion"),
};
const setting = "RESONATE_ACCESS_GRANTS";
async function setup() {
  const t = convexTest(schema, modules);
  await t.run(async ctx => {
    for (const userId of ["user_granted", "user_ungranted"]) {
      for (const brandId of ["corvo", "personal", "lower-db", "freshproof"] as const) {
        await ctx.db.insert("v2BrandMemberships", { userId, brandId, role: "owner", createdAt: 1, updatedAt: 1 });
      }
    }
  });
  vi.stubEnv(setting, JSON.stringify([{ subject: "user_granted", capability: "voice:edit", scope: "corvo" }]));
  return { t, owner: t.withIdentity({ subject: "user_granted" }), other: t.withIdentity({ subject: "user_ungranted" }) };
}

it("creates an unchosen trimmed voice and returns text only with the brand grant", async () => {
  const { t, owner, other } = await setup();
  const profileId = await owner.mutation(ref.create, { brandId: "corvo", name: "  Clear notes  ", markdown: "  Invented private writing.  " });
  expect(await t.query(ctx => voiceForBrand(ctx, "corvo"))).toEqual({ state: "not-set-up" });
  const list = await other.query(ref.list, { brandId: "corvo" });
  expect(list).toMatchObject([{ profileId, name: "Clear notes", version: 1, chosen: false, savedBy: "user_granted", savedAt: expect.any(Number) }]);
  expect(JSON.stringify(list)).not.toContain("Invented private writing");
  expect(await owner.query(ref.profile, { profileId })).toMatchObject({ markdown: "Invented private writing.", versions: [{ version: 1, markdown: "Invented private writing." }] });
  expect(await owner.query(ref.version, { profileId, version: 1 })).toMatchObject({ markdown: "Invented private writing." });
  for (const read of [ref.profile, ref.version]) {
    expect(JSON.stringify(await other.query(read, { profileId, ...(read === ref.version ? { version: 1 } : {}) }))).not.toContain("Invented private writing");
  }
  vi.stubEnv(setting, "{");
  expect(JSON.stringify(await owner.query(ref.profile, { profileId }))).not.toContain("Invented private writing");
  await expect(t.query(ref.list, { brandId: "corvo" })).rejects.toThrow(/Unauthorized/);
  await t.run(async ctx => {
    const memberships = await ctx.db.query("v2BrandMemberships").collect();
    for (const membership of memberships) if (membership.userId === "user_ungranted") await ctx.db.delete(membership._id);
  });
  await expect(other.query(ref.profile, { profileId })).rejects.toThrow(/Brand access denied/);
  await expect(other.query(ref.version, { profileId, version: 1 })).rejects.toThrow(/Brand access denied/);
});

it.each([
  ["", "Invented text", "Give this voice a name."],
  ["   ", "Invented text", "Give this voice a name."],
  ["n".repeat(81), "Invented text", "Use a name of 80 characters or fewer."],
  ["Voice", "  ", "Add some text for this voice."],
  ["Voice", "x".repeat(40001), "Use 40,000 characters or fewer for this voice."],
])("refuses invalid create input without writing", async (name, markdown, message) => {
  const { t, owner } = await setup();
  await expect(owner.mutation(ref.create, { brandId: "corvo", name, markdown })).rejects.toMatchObject(refused(message));
  expect(await t.run(ctx => ctx.db.query("voiceProfiles").collect())).toEqual([]);
});

it("accepts exact limits and refuses duplicate trimmed names within a brand", async () => {
  const { owner } = await setup();
  await owner.mutation(ref.create, { brandId: "corvo", name: "n".repeat(80), markdown: "x".repeat(40000) });
  await expect(owner.mutation(ref.create, { brandId: "corvo", name: " " + "n".repeat(80) + " ", markdown: "Other invented text" })).rejects.toMatchObject(refused("A voice with that name already exists for this brand."));
});

it("requires two explicit acts to add and choose the starting voice, and never borrows brands", async () => {
  const { t, owner } = await setup();
  const profileId = await owner.mutation(ref.start, { brandId: "corvo", key: "voice-jake-personal" });
  expect(await t.query(ctx => voiceForBrand(ctx, "corvo"))).toEqual({ state: "not-set-up" });
  expect(await owner.query(ref.profile, { profileId })).toMatchObject({ name: "Jake Butler, personal", version: 1, chosen: false, markdown: "Invented starting voice." });
  await owner.mutation(ref.choose, { brandId: "corvo", profileId });
  const chosen = { state: "chosen", profileId, name: "Jake Butler, personal", version: 1, markdown: "Invented starting voice." };
  expect(await t.query(ctx => voiceForBrand(ctx, "corvo"))).toEqual(chosen);
  expect(await owner.action(ctx => ctx.runQuery(makeFunctionReference<"query">("voice:resolveForBrand"), { brandId: "corvo" }))).toEqual(chosen);
  const oldText = DEFAULT_WORKSPACE_STATE.voicePacks[0].markdown;
  DEFAULT_WORKSPACE_STATE.voicePacks[0].markdown = "Different invented constant.";
  try { expect(await t.query(ctx => voiceForBrand(ctx, "corvo"))).toEqual(chosen); }
  finally { DEFAULT_WORKSPACE_STATE.voicePacks[0].markdown = oldText; }
  for (const brandId of ["personal", "freshproof", "lower-db"] as const) expect(await t.query(ctx => voiceForBrand(ctx, brandId))).toEqual({ state: "not-set-up" });
  const snapshot = await t.run(ctx => ctx.db.query("voiceProfiles").collect());
  await owner.mutation(ref.choose, { brandId: "corvo", profileId });
  expect(await t.run(ctx => ctx.db.query("voiceProfiles").collect())).toEqual(snapshot);
  await expect(owner.mutation(ref.start, { brandId: "corvo", key: "voice-jake-personal" })).rejects.toMatchObject(refused("That voice has already been added."));
  for (const key of ["voice-corvo-placeholder", "unknown"]) await expect(owner.mutation(ref.start, { brandId: "corvo", key })).rejects.toMatchObject(refused("That starting voice is not available for this brand."));
  vi.stubEnv(setting, JSON.stringify([{ subject: "user_granted", capability: "voice:edit", scope: "personal" }]));
  await expect(owner.mutation(ref.start, { brandId: "personal", key: "voice-jake-personal" })).rejects.toMatchObject(refused("That starting voice is not available for this brand."));
  await expect(owner.mutation(ref.choose, { brandId: "personal", profileId })).rejects.toMatchObject(refused("This voice belongs to a different brand."));
  expect(await t.run(ctx => ctx.db.query("voiceProfiles").collect())).toEqual(snapshot);
});

it("retains exactly the latest six versions, rejects stale saves and switches the chosen voice", async () => {
  const { t, owner, other } = await setup();
  const profileId = await owner.mutation(ref.create, { brandId: "corvo", name: "Notes", markdown: "Invented v1" });
  const secondId = await owner.mutation(ref.create, { brandId: "corvo", name: "Second", markdown: "Invented other" });
  await owner.mutation(ref.choose, { brandId: "corvo", profileId: secondId });
  await owner.mutation(ref.choose, { brandId: "corvo", profileId });
  for (let version = 1; version <= 7; version++) {
    await owner.mutation(ref.save, { profileId, expectedVersion: version, name: `Notes ${version + 1}`, markdown: `Invented v${version + 1}` });
  }
  for (let version = 3; version <= 8; version++) {
    expect(await owner.query(ref.version, { profileId, version })).toMatchObject({ version, markdown: `Invented v${version}` });
    expect(JSON.stringify(await other.query(ref.version, { profileId, version }))).not.toContain("Invented");
  }
  for (const version of [1, 2]) await expect(owner.query(ref.version, { profileId, version })).rejects.toMatchObject(refused("This version is no longer available."));
  expect(await owner.query(ref.profile, { profileId })).toMatchObject({ version: 8, versions: [3,4,5,6,7,8].map(version => ({ version })) });
  expect(await t.query(ctx => voiceForBrand(ctx, "corvo"))).toMatchObject({ profileId, version: 8, markdown: "Invented v8" });
  const snapshot = await t.run(ctx => ctx.db.query("voiceProfiles").collect());
  await expect(owner.mutation(ref.save, { profileId, expectedVersion: 7, name: "Stale", markdown: "Stale invented text" })).rejects.toMatchObject(refused("This voice was changed somewhere else. Reload to see the latest version."));
  await expect(owner.mutation(ref.save, { profileId, expectedVersion: 8, name: "Second", markdown: "Duplicate invented text" })).rejects.toMatchObject(refused("A voice with that name already exists for this brand."));
  expect(await t.run(ctx => ctx.db.query("voiceProfiles").collect())).toEqual(snapshot);
  expect((await owner.query(ref.list, { brandId: "corvo" })).filter((p: { chosen: boolean }) => p.chosen)).toHaveLength(1);
});

it.each([
  ["", "Invented", "Give this voice a name."],
  ["x".repeat(81), "Invented", "Use a name of 80 characters or fewer."],
  ["Name", " ", "Add some text for this voice."],
  ["Name", "x".repeat(40001), "Use 40,000 characters or fewer for this voice."],
])("refuses invalid save input without changing any version", async (name, markdown, message) => {
  const { t, owner } = await setup();
  const profileId = await owner.mutation(ref.create, { brandId: "corvo", name: "Notes", markdown: "Invented" });
  const before = await t.run(ctx => ctx.db.query("voiceProfiles").collect());
  await expect(owner.mutation(ref.save, { profileId, expectedVersion: 1, name, markdown })).rejects.toMatchObject(refused(message));
  expect(await t.run(ctx => ctx.db.query("voiceProfiles").collect())).toEqual(before);
});

it.each(["create", "start", "save", "choose"] as const)("enforces the shared grant contract on %s and rejects another brand's grant", async operation => {
  const { t, owner } = await setup();
  const profileId = await owner.mutation(ref.create, { brandId: "corvo", name: "Existing", markdown: "Invented original" });
  const effect = vi.fn();
  const run = async (subject: string) => {
    const before = await t.run(ctx => ctx.db.query("voiceProfiles").collect());
    const user = t.withIdentity({ subject });
    try {
      if (operation === "create") await user.mutation(ref.create, { brandId: "corvo", name: "New", markdown: "Invented new" });
      if (operation === "start") await user.mutation(ref.start, { brandId: "corvo", key: "voice-jake-personal" });
      if (operation === "save") await user.mutation(ref.save, { profileId, expectedVersion: 1, name: "Saved", markdown: "Invented saved" });
      if (operation === "choose") await user.mutation(ref.choose, { brandId: "corvo", profileId });
    } finally {
      const after = await t.run(ctx => ctx.db.query("voiceProfiles").collect());
      if (JSON.stringify(before) !== JSON.stringify(after)) effect();
    }
  };
  await expectGrantEnforced({ run, capability: "voice:edit", scope: "corvo", spies: [effect] });
  vi.stubEnv(setting, JSON.stringify([{ subject: "user_granted", capability: "voice:edit", scope: "personal" }]));
  effect.mockClear();
  await expect(run("user_granted")).rejects.toThrow(/GRANT_REQUIRED/);
  expect(effect).not.toHaveBeenCalled();
});

it("keeps text private after grant removal or a grant for another brand", async () => {
  const { owner } = await setup();
  const profileId = await owner.mutation(ref.create, { brandId: "corvo", name: "Private", markdown: "Invented private text" });
  for (const grants of [[], [{ subject: "user_granted", capability: "voice:edit", scope: "personal" }]]) {
    vi.stubEnv(setting, JSON.stringify(grants));
    for (const result of [await owner.query(ref.profile, { profileId }), await owner.query(ref.version, { profileId, version: 1 })]) {
      expect(JSON.stringify(result)).not.toContain('"markdown"');
      expect(JSON.stringify(result)).not.toContain("Invented private text");
    }
  }
});

it("allows the same voice name in separate brands", async () => {
  const { owner } = await setup();
  await owner.mutation(ref.create, { brandId: "corvo", name: "Notes", markdown: "Invented Corvo text" });
  vi.stubEnv(setting, JSON.stringify([{ subject: "user_granted", capability: "voice:edit", scope: "personal" }]));
  await owner.mutation(ref.create, { brandId: "personal", name: "Notes", markdown: "Invented personal text" });
  expect(await owner.query(ref.list, { brandId: "personal" })).toMatchObject([{ name: "Notes", version: 1 }]);
});
