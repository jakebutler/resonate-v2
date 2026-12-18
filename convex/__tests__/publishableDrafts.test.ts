import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const userId = "ink-editor";
const owner = { userId, brandId: "corvo", createdAt: 1, updatedAt: 1 } as const;
const common = {
  ...owner, channelId: "linkedin", platformId: "linkedin", timezone: "UTC",
  approvalState: "unapproved", contentFingerprint: "old",
} as const;
const a = "corpus://ink/notes#excerpt-1";
const b = "corpus://ink/notes#excerpt-2";
const c = "corpus://ink/notes#excerpt-3";

async function outline() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: userId });
  const { campaignId, shapeId, slots } = await t.run(async ({ db }) => {
    await db.insert("v2BrandMemberships", { ...owner, role: "owner" });
    const campaignId = await db.insert("campaigns", {
      ...owner, title: "Making ink", status: "active", corpusIds: [],
    });
    const shapeId = await db.insert("campaignShapes", {
      campaignId, preset: "seed", status: "accepted", createdAt: 1, updatedAt: 1,
    });
    const ideaId = await db.insert("ideas", { userId, text: "Ink", status: "idea", createdAt: 1, updatedAt: 1 });
    const slots: Id<"campaignSlots">[] = [];
    for (const role of ["pillar", "cta"] as const) {
      slots.push(await db.insert("campaignSlots", {
        shapeId, seq: slots.length + 1, channel: "linkedin", mediaType: "post", role, ideaId,
      }));
    }
    return { campaignId, shapeId, slots };
  });
  return { t, campaignId, shapeId, slots,
    check: () => user.mutation(api.cohesion.runCohesionGate, { campaignId }),
    schedule: () => user.mutation(api.queue.materializeDraftSet, { campaignId }),
  };
}

it("stores clean live text before any checks, preserving the validated raw citation list", async () => {
  const { t, campaignId, slots } = await outline();
  await t.mutation(internal.draftGeneration.recordLiveDraftSet, {
    userId, campaignId, estimatedCostCents: 1, model: "offline",
    drafts: slots.map((slotId, i) => ({
      seq: i + 1, slotId, slotChannel: "linkedin", title: "Blue [" + a + "]",
      content: "Dry [" + b + ", " + b + "].", excerptCitations: [a, b, c],
    })),
  });
  const posts = await t.run(({ db }) => db.query("v2Posts").collect());
  expect(posts).toHaveLength(2);
  for (const post of posts) expect(post).toMatchObject({
    title: "Blue", content: "Dry.", contentFingerprint: "Blue\nDry.", sourceExcerptIds: [a, b, c],
  });
});

async function olderSet() {
  const f = await outline();
  const ids = await f.t.run(async ({ db }) => {
    await db.insert("materializations", { campaignId: f.campaignId, shapeId: f.shapeId, mode: "live", createdAt: 1 });
    return Promise.all(f.slots.map((sourceSlotId, i) => db.insert("v2Posts", {
      ...common, sourceSlotId, sourceCampaignId: f.campaignId, status: "draft",
      title: "Blue [" + a + "]", content: (i ? "Try it" : "Dry") + " [" + b + "].", sourceExcerptIds: [c, a],
    })));
  });
  const snapshot = () => f.t.run(async ({ db }) => ({
    posts: await db.query("v2Posts").collect(), intents: await db.query("v2PublishingIntents").collect(),
    states: await db.query("v2ProviderStates").collect(), campaign: await db.get(f.campaignId),
    series: await db.query("postSeries").collect(), entries: await db.query("seriesEntries").collect(),
    links: await db.query("seriesPostLinks").collect(), audit: await db.query("v2AuditEvents").collect(),
  }));
  return { ...f, ids, snapshot };
}

it("merges older citations before checks and schedules exactly the checked text", async () => {
  const f = await olderSet();
  expect(await f.check()).toMatchObject({ passed: true });
  const { posts } = await f.snapshot();
  expect(posts[0]).toMatchObject({
    title: "Blue", content: "Dry.", contentFingerprint: "Blue\nDry.", sourceExcerptIds: [c, a, b],
  });
  expect(await f.schedule()).toMatchObject({ materialized: true, scheduledCount: 2 });
  expect((await f.snapshot()).intents.map(i => i.contentFingerprint).sort())
    .toEqual(["Blue\nDry.", "Blue\nTry it."]);
});

it.each(["approved", "claimed", "approved intent"])("preserves %s posts even for repeated openings", async mode => {
  const f = await olderSet();
  await f.t.run(async ({ db }) => {
    for (const postId of f.ids) {
      await db.patch(postId, { content: "Same framing here today. [" + a + "]",
        approvalState: mode === "approved" ? "approved" : "unapproved" });
      if (mode !== "approved") await db.insert("v2PublishingIntents", {
        ...common, postId, approvalState: mode === "approved intent" ? "approved" : "unapproved",
        activeBufferClaimKey: mode === "claimed" ? "pending" : undefined,
      });
    }
  });
  const before = await f.snapshot();
  await f.check();
  expect((await f.snapshot()).posts).toEqual(before.posts);
});

it.each(["schedule", "refresh"])("refuses %s before any bridge or calendar writes", async mode => {
  const f = await olderSet();
  await f.t.run(async ({ db }) => {
    const postId = f.ids[1];
    await db.patch(postId, { content: "Try it [SOURCE: " + b + "]." });
    if (mode === "refresh") await db.insert("v2PublishingIntents", {
      ...common, postId, scheduledDate: "2032-01-01", scheduledTime: "10:00",
    });
  });
  expect(await f.check()).toMatchObject({ passed: true });
  const before = await f.snapshot();
  expect(before.series).toEqual([]);
  expect(before.posts[1].content).toContain("[SOURCE: " + b + "]");
  expect(await f.schedule()).toMatchObject({ materialized: false, reason: expect.stringMatching(/run the checks again/i) });
  expect(await f.snapshot()).toEqual(before);
});

it("does not block other drafts on a protected row's marker", async () => {
  const f = await olderSet();
  await f.t.run(({ db }) => db.patch(f.ids[0], { approvalState: "approved" }));
  await f.check();
  const before = await f.snapshot();
  expect(await f.schedule()).toMatchObject({ materialized: true, scheduledCount: 1, skippedCount: 1 });
  expect((await f.snapshot()).posts[0]).toEqual(before.posts[0]);
});
