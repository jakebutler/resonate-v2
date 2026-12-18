import { expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "../schema";
import { api } from "../_generated/api";

it("reports writable memberships and the newest owned post only", async () => {
  const t = convexTest(schema, import.meta.glob("../**/*.ts"));
  const user = t.withIdentity({subject:"author"});
  const other = t.withIdentity({subject:"other"});
  const defaults = () => user.query(api.publishing.getNewPostDefaults, {});
  for (const actor of [user, other]) await actor.mutation(api.publishing.seedMvpWorkspace, {});
  expect((await defaults()).lastCreatedBrandId).toBeNull();
  await t.run(async ctx => {
    const memberships = await ctx.db.query("v2BrandMemberships")
      .withIndex("by_user", q => q.eq("userId", "author")).collect();
    for (const membership of memberships) {
      await ctx.db.patch(membership._id, {role: membership.brandId === "freshproof" ? "viewer" : "editor"});
    }
  });
  for (const [actor, brandId] of [[user, "personal"], [user, "corvo"], [other, "lower-db"]] as const) {
    await actor.mutation(api.publishing.createPostWithIntent, {
      brandId, channelId:"linkedin", title:"Draft", content:"",
    });
  }
  const result = await defaults();
  expect(result.lastCreatedBrandId).toBe("corvo");
  expect(result.editableBrandIds.sort()).toEqual(["corvo", "lower-db", "personal"]);
});
