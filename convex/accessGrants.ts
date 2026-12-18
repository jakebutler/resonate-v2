import { ConvexError, v } from "convex/values";
import {
  holdsGrant,
  parseGrants,
  type GrantCapability,
} from "../lib/accessGrants";
import { internal } from "./_generated/api";
import {
  internalQuery,
  query,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  requireBrandAccess,
  requireUserId,
  type BrandId,
} from "./campaignAccess";

type Context = QueryCtx | MutationCtx | ActionCtx;

function readGrants() {
  const raw = process.env.RESONATE_ACCESS_GRANTS;
  const result = parseGrants(raw);
  if (!result.ok && raw?.trim())
    console.warn("Access grant configuration is invalid.");
  return result;
}

export async function hasGrant(
  ctx: Context,
  userId: string,
  capability: GrantCapability,
  scope: string,
): Promise<boolean> {
  if (capability !== "source:github-import" && !("db" in ctx)) {
    return ctx.runQuery(internal.accessGrants.checkBrandGrant, {
      userId,
      capability,
      scope,
    });
  }
  const result = readGrants();
  if (!result.ok || !holdsGrant(result.grants, userId, capability, scope))
    return false;
  if (capability === "source:github-import") return true;
  if (!("db" in ctx)) return false;
  try {
    // The match above establishes that the scope is a validated brand.
    await requireBrandAccess(ctx, userId, scope as BrandId);
    return true;
  } catch {
    return false;
  }
}

export async function requireGrant(
  ctx: Context,
  userId: string,
  capability: GrantCapability,
  scope: string,
) {
  if (!(await hasGrant(ctx, userId, capability, scope))) {
    throw new ConvexError({ code: "GRANT_REQUIRED", capability });
  }
}

export const checkBrandGrant = internalQuery({
  args: {
    userId: v.string(),
    capability: v.union(v.literal("voice:edit"), v.literal("accounts:manage")),
    scope: v.string(),
  },
  returns: v.boolean(),
  handler: (ctx, { userId, capability, scope }): Promise<boolean> =>
    hasGrant(ctx, userId, capability, scope),
});

export const myGrants = query({
  args: {},
  returns: v.object({
    settingReadable: v.boolean(),
    grants: v.array(v.object({ capability: v.string(), scope: v.string() })),
  }),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const result = readGrants();
    if (!result.ok) return { settingReadable: false, grants: [] };
    const grants = [];
    for (const grant of result.grants) {
      if (grant.subject !== userId) continue;
      const { capability, scope } = grant;
      if (await hasGrant(ctx, userId, capability, scope))
        grants.push({ capability, scope });
    }
    return { settingReadable: true, grants };
  },
});
