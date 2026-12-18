import { convexTest } from "convex-test";
import { expect, it, vi, afterEach } from "vitest";
import { draftSetFingerprint } from "../../lib/draftSetFingerprint";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import * as evidence from "../postDispatchEvidence";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const userId = "calendar-owner";
const owner = { userId, brandId: "corvo", createdAt: 1, updatedAt: 1 } as const;
const common = {
  ...owner,
  channelId: "linkedin",
  platformId: "linkedin",
  timezone: "UTC",
  approvalState: "unapproved",
} as const;
const date = {
  scheduledDate: "2099-12-31",
  scheduledTime: "08:00",
  timezone: "UTC",
};
afterEach(() => {
  vi.restoreAllMocks();
});

async function fixture(placed = 0) {
  const t = convexTest(schema, modules);
  const asUser = t.withIdentity({ subject: userId });
  const { campaignId, ids, intents } = await t.run(async ({ db }) => {
    await db.insert("v2BrandMemberships", { ...owner, role: "owner" });
    const campaignId = await db.insert("campaigns", {
      ...owner,
      title: "Calendar",
      status: "active",
      corpusIds: [],
    });
    const shapeId = await db.insert("campaignShapes", {
      campaignId,
      preset: "standard",
      status: "accepted",
      createdAt: 1,
      updatedAt: 1,
    });
    const materializationId = await db.insert("materializations", {
      campaignId,
      shapeId,
      mode: "mock",
      createdAt: 1,
    });
    const ideaId = await db.insert("ideas", {
      userId,
      text: "Idea",
      status: "idea",
      createdAt: 1,
      updatedAt: 1,
    });
    const drafts = [];
    const intents: Id<"v2PublishingIntents">[] = [];
    for (let seq = 1; seq <= 5; seq++) {
      const sourceSlotId = await db.insert("campaignSlots", {
        shapeId,
        seq,
        channel: "linkedin",
        mediaType: "post",
        role: "satellite",
        ideaId,
      });
      const title = "Post " + seq,
        content = "Text",
        contentFingerprint = title + "\n" + content;
      const schedule =
        seq <= placed ? { ...date, scheduledTime: "0" + seq + ":00" } : {};
      const postId = await db.insert("v2Posts", {
        ...common,
        sourceCampaignId: campaignId,
        sourceSlotId,
        title,
        content,
        contentFingerprint,
        status: seq <= placed ? "scheduled" : "draft",
        ...schedule,
      });
      drafts.push({ postId, seq, title, content });
      if (seq <= placed) {
        const intentId = await db.insert("v2PublishingIntents", {
          ...common,
          postId,
          contentFingerprint,
          ...schedule,
        });
        intents.push(intentId);
        await db.insert("v2ProviderStates", {
          intentId,
          postId,
          status: "not-submitted",
          createdAt: 1,
          updatedAt: 1,
        });
      }
    }
    await db.insert("cohesionRuns", {
      materializationId,
      checks: [],
      passed: true,
      autoFixLog: [],
      createdAt: 1,
      draftSetFingerprint: draftSetFingerprint(drafts),
    });
    return { campaignId, ids: drafts.map((d) => d.postId), intents };
  });
  const run = () =>
    asUser.mutation(api.queue.materializeDraftSet, { campaignId });
  const queue = () => asUser.query(api.queue.getCampaignQueue, { campaignId });
  const publications = (count = 5) =>
    t.run(async (ctx) =>
      Promise.all(
        ids
          .slice(0, count)
          .map(async (id) =>
            evidence.loadDispatchEvidence(ctx, (await ctx.db.get(id))!),
          ),
      ),
    );
  const snapshot = async () => ({
    publications: await publications(),
    ...(await t.run(async ({ db }) => ({
      campaign: await db.get(campaignId),
      series: await db.query("postSeries").collect(),
      entries: await db.query("seriesEntries").collect(),
      links: await db.query("seriesPostLinks").collect(),
      audit: await db.query("v2AuditEvents").collect(),
      tasks: await db.system.query("_scheduled_functions").collect(),
    }))),
  });
  return { t, ids, intents, run, queue, publications, snapshot, campaignId };
}

it("finishes three scheduled and two new posts after the last date, then writes nothing", async () => {
  const f = await fixture(3);
  const before = await f.publications(3);
  expect(await f.queue()).toMatchObject({
    materialized: true,
    unplacedCount: 2,
  });
  expect(await f.run()).toMatchObject({
    materialized: true,
    draftCount: 5,
    scheduledCount: 2,
    refreshedCount: 0,
    skippedCount: 3,
  });
  expect(await f.publications(3)).toEqual(before);
  const after = await f.snapshot();
  for (const [i, row] of after.publications.slice(3).entries()) {
    const schedule = {
      scheduledDate: "2100-01-01",
      scheduledTime: ["09:00", "13:30"][i],
      timezone: "America/Los_Angeles",
      approvalState: "unapproved",
    };
    expect(row.post).toMatchObject({ ...schedule, status: "scheduled" });
    expect(row.latestIntent).toMatchObject(schedule);
    expect(row.providerStates).toMatchObject([{ status: "not-submitted" }]);
  }
  expect(after.audit.at(-1)?.metadata).toMatchObject({
    scheduledPostIds: f.ids.slice(3),
    skippedPostIds: f.ids.slice(0, 3),
    refreshedPostIds: [],
  });
  expect((await f.queue()).unplacedCount).toBe(0);
  expect(await f.run()).toMatchObject({
    materialized: false,
    skippedCount: 5,
    scheduledCount: 0,
    refreshedCount: 0,
  });
  expect(await f.snapshot()).toEqual(after);
});

it("keeps approval and refreshes only the latest dated record, reusing an undated one", async () => {
  const f = await fixture(4);
  const newest = await f.t.run(async ({ db }) => {
    await db.patch(f.ids[0], { status: "approved", approvalState: "approved" });
    await db.patch(f.intents[0], {
      approvalState: "approved",
      contentFingerprint: "approved text",
    });
    await db.patch(f.ids[1], {
      status: "draft",
      scheduledDate: undefined,
      scheduledTime: undefined,
    });
    await db.patch(f.intents[2], { contentFingerprint: "stale" });
    await db.patch(f.ids[3], {
      scheduledDate: undefined,
      scheduledTime: undefined,
    });
    await db.patch(f.intents[3], {
      scheduledDate: undefined,
      scheduledTime: undefined,
      contentFingerprint: "old",
    });
    return db.insert("v2PublishingIntents", {
      ...common,
      postId: f.ids[1],
      ...date,
      contentFingerprint: "stale",
      updatedAt: 2,
    });
  });
  const before = await f.publications();
  expect(await f.run()).toMatchObject({
    draftCount: 5,
    scheduledCount: 2,
    refreshedCount: 2,
    skippedCount: 1,
  });
  const after = await f.publications();
  expect(after[0]).toEqual(before[0]);
  expect(after[1].intents[1]).toEqual(before[1].intents[1]);
  expect(after[1].latestIntent).toMatchObject({
    ...date,
    _id: newest,
    contentFingerprint: before[1].post.contentFingerprint,
  });
  expect(after[1].post).toMatchObject({ ...date, status: "scheduled" });
  expect(after[2].latestIntent).toEqual({
    ...before[2].latestIntent,
    contentFingerprint: before[2].post.contentFingerprint,
    updatedAt: expect.any(Number),
  });
  expect(after[3].intents).toMatchObject([
    {
      _id: f.intents[3],
      scheduledDate: "2100-01-01",
      contentFingerprint: before[3].post.contentFingerprint,
    },
  ]);
  expect(after[4].post.status).toBe("scheduled");
  expect((await f.snapshot()).audit.at(-1)?.metadata.refreshedPostIds).toEqual(
    f.ids.slice(1, 3),
  );
});

async function protect(
  f: Awaited<ReturnType<typeof fixture>>,
  dated: boolean,
  pending = false,
) {
  await f.t.run(async ({ db }) => {
    const seriesId = await db.insert("postSeries", {
      ...owner,
      title: "Reservation",
      revision: 1,
    });
    for (let i = 0; i < 4; i++) {
      const postId = f.ids[i],
        intentId = f.intents[i];
      const identity = {
        userId,
        postId,
        identity: String(postId),
        channelId: "linkedin",
        organizationId: "org",
        updatedAt: 1,
      };
      if (!dated) {
        await db.patch(postId, {
          scheduledDate: undefined,
          scheduledTime: undefined,
          status: "draft",
        });
        await db.patch(intentId, {
          scheduledDate: undefined,
          scheduledTime: undefined,
        });
      }
      if (i < 2) {
        const attemptId = await db.insert("v2PublishAttempts", {
          postId,
          intentId,
          userId,
          providerId: "buffer",
          status: i === 0 && !pending ? "success" : "pending",
          idempotencyKey: String(postId),
          retryCount: 0,
          submissionSnapshot: {
            postId,
            brandId: "corvo",
            channelId: "linkedin",
            title: "Post",
            content: "Text",
            timezone: "UTC",
          },
          sanitizedResponse: {},
          createdAt: 1,
          updatedAt: 1,
        });
        if (i === 1)
          await db.insert("queueDispatchClaims", {
            ...identity,
            intentId,
            attemptId,
            status: "active",
          });
      } else if (i === 2)
        await db.insert("queueReservations", {
          ...identity,
          seriesId,
          brandId: "corvo",
          actor: userId,
          status: "reserved",
        });
      else await db.patch(postId, { prUrl: "https://example.com/pull/1" });
    }
  });
}

it.each([true, false])(
  "preserves success, pending with claim, reservation and PR (dated %s)",
  async (dated) => {
    const f = await fixture(4);
    await protect(f, dated);
    const before = await f.publications(4);
    expect(await f.run()).toMatchObject({
      materialized: true,
      skippedCount: 4,
      scheduledCount: 1,
    });
    expect(await f.publications(4)).toEqual(before);
  },
);

it.each([true, false])(
  "refuses a pending attempt without a claim (dated %s)",
  async (dated) => {
    const f = await fixture(4);
    await protect(f, dated, true);
    const before = await f.snapshot();
    expect(await f.run()).toMatchObject({
      materialized: false,
      reason: expect.stringContaining(f.ids[0]),
    });
    expect(await f.snapshot()).toEqual(before);
  },
);

it.each(["inconsistent", "dates", "unplaced"])(
  "refuses %s before any bridge, publication, audit or task write",
  async (kind) => {
    const f = await fixture(1);
    if (kind === "inconsistent")
      await f.t.run(({ db }) => db.patch(f.ids[0], { status: "published" }));
    if (kind === "dates")
      await f.t.run(({ db }) =>
        db.patch(f.ids[0], { scheduledDate: "2099-01-01" }),
      );
    if (kind === "unplaced") {
      // UX-35b owns the optional schema field. Supply it at the evidence boundary until then.
      const load = evidence.loadDispatchEvidence;
      vi.spyOn(evidence, "loadDispatchEvidence").mockImplementation(
        async (ctx, post) => {
          const e = await load(ctx, post);
          if (e.latestIntent)
            Object.assign(e.latestIntent, { placement: "unplaced" });
          return e;
        },
      );
    }
    const before = await f.snapshot();
    const result = await f.run();
    expect(result).toMatchObject({
      materialized: false,
      reason: expect.stringContaining(f.ids[0]),
    });
    if (kind === "unplaced") expect(result.reason).toMatch(/series screen/i);
    expect(await f.snapshot()).toEqual(before);
  },
);

it("repairs only missing relationships for protected posts, then writes nothing", async () => {
  const f = await fixture(5);
  await protect(f, true);
  for (const missing of ["series", "link"]) {
    if (missing === "link")
      await f.t.run(async ({ db }) =>
        db.delete((await db.query("seriesPostLinks").first())!._id),
      );
    const before = await f.snapshot();
    const result = await f.run();
    expect(result).toMatchObject({
      materialized: false,
      reason: "already materialized",
      seriesId: expect.any(String),
    });
    const after = await f.snapshot();
    expect(after.publications).toEqual(before.publications);
    expect(after.links).toHaveLength(5);
    expect(after.campaign?.seriesId).toBe(result.seriesId);
    expect(after.audit.slice(before.audit.length).map((a) => a.action)).toEqual(
      ["campaign.series_bridge"],
    );
    await f.run();
    expect(await f.snapshot()).toEqual(after);
  }
});

it("names every conflicting post before writing anything", async () => {
  const f = await fixture(2);
  await f.t.run(async ({ db }) => {
    await db.patch(f.ids[0], { scheduledTime: "11:00" });
    await db.patch(f.ids[1], { status: "published" });
  });
  const before = await f.snapshot();
  const result = await f.run();
  for (const id of f.ids.slice(0, 2)) expect(result.reason).toContain(id);
  expect(await f.snapshot()).toEqual(before);
});

it("rolls back the first article link when the second bridge entry is invalid", async () => {
  const f = await fixture();
  await f.t.run(async ({ db }) => {
    for (const id of f.ids.slice(0, 2))
      await db.patch(id, { channelId: "corvo-blog" });
    const seriesId = await db.insert("postSeries", {
      ...owner,
      title: "Legacy",
      revision: 1,
    });
    await db.patch(f.campaignId, { seriesId });
    await db.insert("seriesEntries", {
      seriesId,
      key: "campaign-slot-2",
      sequence: 2,
      companionPostIds: [],
    });
  });
  const before = await f.snapshot();
  await expect(f.run()).rejects.toThrow("Invalid campaign article entry");
  expect(await f.snapshot()).toEqual(before);
});

it("places new items after an ISO date without rewriting the retained item", async () => {
  const f = await fixture(1);
  const scheduledDate = "2099-12-31T13:00:00.000Z";
  await f.t.run(async ctx => {
    await ctx.db.patch(f.ids[0], { scheduledDate });
    await ctx.db.patch(f.intents[0], { scheduledDate });
  });
  const before = await f.publications(1);
  expect(await f.run()).toMatchObject({ materialized: true, scheduledCount: 4 });
  expect(await f.publications(1)).toEqual(before);
  expect((await f.publications())[1].post.scheduledDate).toBe("2100-01-01");
});
