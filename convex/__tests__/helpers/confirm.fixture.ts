import { convexTest } from "convex-test";
import { expect, vi } from "vitest";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { fingerprintPostContent } from "../../../lib/domain";
import { seedCapacity } from "../../../test-support/queueCapacityFixture";

const modules = import.meta.glob("../../**/*.ts");
export const receipt = {
  id: "real",
  channelId: "page",
  dueAt: "2035-09-03T21:30:00.000Z",
  status: "scheduled",
};

export async function confirmFixture() {
  vi.stubEnv("BUFFER_LIVE_SUBMISSION", "approved");
  vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", "true");
  vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "");
  vi.stubEnv("BUFFER_API_KEY", "test-only");
  const userId = "writer",
    brandId = "corvo";
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: userId });
  const destination = {
    organizationId: "org",
    channelId: "page",
    displayName: "Company",
    handle: "corvo-labs-us",
    accountType: "page",
    disconnected: false,
    locked: false,
    queuePaused: false,
    flagsVerified: true,
    checkedAt: Date.now(),
    firstComment: {
      value: "supported" as const,
      source: "operator-confirmed" as const,
      checkedAt: Date.now(),
      evidence: "Plan",
    },
  };
  const service: {
    create: unknown;
    lookup: unknown;
    beforeCreate?: () => Promise<unknown>;
    afterCreate?: () => Promise<unknown>;
    creates: unknown[];
    lookups: number;
    organizationId: string;
    headers?: Record<string, string>;
  } = {
    create: { post: receipt },
    lookup: receipt,
    creates: [],
    lookups: 0,
    organizationId: "org",
  };
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const { query, variables } = JSON.parse(String(init?.body));
    if (query.includes("BufferAccount"))
      return Response.json({
        data: { account: { organizations: [{ id: service.organizationId }] } },
      });
    if (query.includes("BufferChannels")) {
      await service.beforeCreate?.();
      return Response.json({
        data: {
          channels: [
            {
              id: "page",
              organizationId: service.organizationId,
              name: destination.handle,
              service: "linkedin",
              isDisconnected: false,
              isLocked: false,
              isQueuePaused: false,
            },
          ],
        },
      });
    }
    if (query.includes("BufferCreatePost")) {
      service.creates.push(variables.input);
      await service.afterCreate?.();
      if (service.create instanceof Error) throw service.create;
      return Response.json({ data: { createPost: service.create } }, { headers: service.headers });
    }
    if (query.includes("query BufferPost")) {
      service.lookups++;
      if (service.lookup instanceof Error) throw service.lookup;
      return Response.json({ data: { post: service.lookup } });
    }
    throw new Error("Unexpected operation");
  });
  vi.stubGlobal("fetch", fetch);

  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const copy = { title: "A post", content: "An update", linkedinFirstComment: "More here" };
  const { postId, intentId } = await user.mutation(api.publishing.createPostWithIntent, {
    brandId,
    channelId: "linkedin",
    title: copy.title,
    content: copy.content,
    scheduledDate: "2035-09-03",
    scheduledTime: "14:30",
    timezone: "America/Los_Angeles",
  });
  await t.run(async ({ db }) => {
    const contentFingerprint = fingerprintPostContent(copy);
    await db.patch(postId, {
      ...copy,
      contentFingerprint,
      platformSettings: { hashtags: ["Tag"] },
    });
    await db.patch(intentId, { contentFingerprint });
  });
  await t.mutation(internal.bufferDestinations.record, { userId, brandId, destination });
  await seedCapacity(t, userId, brandId, destination, 1);
  const read = () => user.query(api.publishReadiness.getPublishReadiness, { postId });
  const { reviewed, ready } = await read();
  expect(ready).toBe(true);
  expect(reviewed).toBeTruthy();
  const confirm = (review = reviewed!) =>
    user.action(api.bufferLive.confirmAndSchedule, { postId, reviewed: review });
  const state = () =>
    t.run(async ({ db }) => ({
      post: (await db.get(postId))!,
      intent: (await db.get(intentId))!,
      attempts: await db.query("v2PublishAttempts").collect(),
      claims: await db.query("queueDispatchClaims").collect(),
      guards: await db.query("queueDispatchGuards").collect(),
      audits: await db.query("v2AuditEvents").collect(),
      states: await db.query("v2ProviderStates").collect(),
    }));
  const membership = (await t.run(({ db }) =>
    db
      .query("v2BrandMemberships")
      .withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId))
      .unique(),
  ))!;
  return {
    t,
    user,
    userId,
    postId,
    intentId,
    brandId,
    destination,
    service,
    fetch,
    membership,
    read,
    reviewed: reviewed!,
    confirm,
    state,
  };
}
