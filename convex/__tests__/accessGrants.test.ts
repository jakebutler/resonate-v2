import * as grantFunctions from "../accessGrants";
import { expectGrantEnforced } from "./helpers/grantContract";
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { requireGrant } from "../accessGrants";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const subject = "user_fixture";
const setting = "RESONATE_ACCESS_GRANTS";
const grant = { subject, capability: "voice:edit", scope: "corvo" } as const;
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("requires both the brand grant and membership in actions, queries and mutations", async () => {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject });
  vi.stubEnv(setting, JSON.stringify([grant]));
  await expect(
    user.action(async (ctx) =>
      requireGrant(ctx, subject, "voice:edit", "corvo"),
    ),
  ).rejects.toThrow(/GRANT_REQUIRED/);
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  await user.query(async (ctx) =>
    requireGrant(ctx, subject, "voice:edit", "corvo"),
  );
  await user.mutation(async (ctx) =>
    requireGrant(ctx, subject, "voice:edit", "corvo"),
  );
  await user.action(async (ctx) =>
    requireGrant(ctx, subject, "voice:edit", "corvo"),
  );
  vi.stubEnv(setting, "[]");
  await expect(
    user.query(async (ctx) =>
      requireGrant(ctx, subject, "voice:edit", "corvo"),
    ),
  ).rejects.toThrow(/GRANT_REQUIRED/);
});

it("reveals only caller grants, never the setting or the reason a grant is absent", async () => {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject });
  const other = t.withIdentity({ subject: "user_ungranted" });
  await other.mutation(api.publishing.seedMvpWorkspace, {});
  const repoGrant = {
    subject,
    capability: "source:github-import",
    scope: "example-org/notes",
  };
  vi.stubEnv(
    setting,
    JSON.stringify([
      repoGrant,
      { ...repoGrant, subject: "user_unrelated", scope: "example-org/other" },
    ]),
  );
  expect(await owner.query(api.accessGrants.myGrants, {})).toEqual({
    settingReadable: true,
    grants: [{ capability: repoGrant.capability, scope: repoGrant.scope }],
  });
  expect(await other.query(api.accessGrants.myGrants, {})).toEqual({
    settingReadable: true,
    grants: [],
  });
  await expect(t.query(api.accessGrants.myGrants, {})).rejects.toThrow(
    /Unauthorized/,
  );
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv(setting, "invalid-user_unrelated");
  expect(await owner.query(api.accessGrants.myGrants, {})).toEqual({
    settingReadable: false,
    grants: [],
  });
  warn.mockClear();
  await expect(
    owner.action(async (ctx) =>
      requireGrant(ctx, subject, "source:github-import", "example-org/notes"),
    ),
  ).rejects.toMatchObject({
    data: { code: "GRANT_REQUIRED", capability: "source:github-import" },
  });
  expect(warn).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(
    /user_unrelated|RESONATE_ACCESS_GRANTS/,
  );
});

it("proves the grant contract catches an unguarded call even for an owner", async () => {
  const t = convexTest(schema, modules);
  const capability = "source:github-import";
  const scope = "example-org/notes";
  const spies = [vi.fn(), vi.fn(), vi.fn()];
  for (const actor of ["user_granted", "user_ungranted"]) {
    await t
      .withIdentity({ subject: actor })
      .mutation(api.publishing.seedMvpWorkspace, {});
  }
  const run = async (actor: string) =>
    t.withIdentity({ subject: actor }).action(async (ctx) => {
      await requireGrant(ctx, actor, capability, scope);
      spies.forEach((spy) => spy());
    });
  await expectGrantEnforced({ run, capability, scope, spies });
  await expect(
    expectGrantEnforced({
      run: async () => spies.forEach((spy) => spy()),
      capability,
      scope,
      spies,
    }),
  ).rejects.toThrow(/resolved/);
});

it("keeps deployment configuration private and grants read-only", () => {
  expect(
    Object.keys(schema.tables).filter((name) => /grant/i.test(name)),
  ).toEqual([]);
  const registered = Object.entries(grantFunctions).filter(
    ([, value]) =>
      "isConvexFunction" in value ||
      "isQuery" in value ||
      "isMutation" in value ||
      "isAction" in value,
  );
  expect(registered.map(([key]) => key).sort()).toEqual([
    "checkBrandGrant",
    "myGrants",
  ]);
  expect(grantFunctions.myGrants.isPublic).toBe(true);
  expect(grantFunctions.myGrants.isQuery).toBe(true);
  expect(grantFunctions.checkBrandGrant.isInternal).toBe(true);
  expect(grantFunctions.checkBrandGrant.isQuery).toBe(true);
});
