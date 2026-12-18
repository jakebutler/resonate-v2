import { convexTest } from "convex-test";
import { it, expect } from "vitest";
import schema from "../schema";
import { loadDispatchEvidence } from "../postDispatchEvidence";
import { dispatchClass } from "../../lib/postDispatchState";
const modules = import.meta.glob("../**/*.ts");
it("keeps the claim on an older record and identifies the newest by update time", async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    const common = {
      userId: "user_fixture",
      brandId: "corvo",
      channelId: "linkedin",
      platformId: "linkedin",
      timezone: "UTC",
      approvalState: "unapproved",
      contentFingerprint: "sample",
      createdAt: 1,
      updatedAt: 1,
    } as const;
    const postId = await ctx.db.insert("v2Posts", {
      ...common,
      title: "Sample",
      content: "Sample",
      status: "draft",
    });
    const post = await ctx.db.get(postId);
    const latest = await ctx.db.insert("v2PublishingIntents", {
      ...common,
      postId,
      updatedAt: 3,
    });
    const older = await ctx.db.insert("v2PublishingIntents", {
      ...common,
      postId,
      activeBufferClaimKey: "held",
    });
    for (const intentId of [older, latest])
      await ctx.db.insert("v2ProviderStates", {
        intentId,
        postId,
        status: "not-submitted",
        createdAt: 1,
        updatedAt: 1,
      });
    const e = await loadDispatchEvidence(ctx, post!);
    expect(e.latestIntent?._id).toBe(latest);
    expect(e.intents).toHaveLength(2);
    expect(e.providerStates).toHaveLength(2);
    expect(dispatchClass(e)).toBe("in-flight");
  });
});
