import { afterEach, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { seedCapacity } from "../../test-support/queueCapacityFixture";
import { destinationIdentity } from "../../lib/bufferContracts";
import { socialReleaseVersion } from "../../lib/socialPayload";
import { fingerprintPostContent } from "../../lib/domain";
import { bufferProviderAdapter } from "../../lib/providerAdapters";

const modules = import.meta.glob("../**/*.ts");
const marker = "[corpus://private-source-823/passage]";
const note =
  "This text still has 1 source note. Remove it, then schedule again.";
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function fixture() {
  vi.stubEnv("BUFFER_LIVE_SUBMISSION", "approved");
  vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", "approved");
  vi.stubEnv("BUFFER_API_KEY", "fixture");
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new Error("unexpected request")),
  );
  const submit = vi
    .spyOn(bufferProviderAdapter, "submit")
    .mockImplementation(async ({ postId }) => ({
      ok: true,
      status: "success",
      providerStateStatus: "queued",
      providerPostId: "external-" + postId,
      sanitizedResponse: {},
    }));
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "editor" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const destination = {
    channelId: "fixture-page",
    organizationId: "fixture-org",
    displayName: "Fixture Company",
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
      evidence: "Fixture plan",
    },
  };
  await t.mutation(internal.bufferDestinations.record, {
    userId: "editor",
    brandId: "corvo",
    destination,
  });
  await seedCapacity(t, "editor", "corvo", destination);
  async function add({
    content = "A garden",
    title = "Garden",
    comment,
    tags = [],
    time = "09:00",
  }: {
    content?: string;
    title?: string;
    comment?: string;
    tags?: readonly string[];
    time?: string;
  } = {}) {
    const { postId, intentId } = await user.mutation(
      api.publishing.createPostWithIntent,
      {
        brandId: "corvo",
        channelId: "linkedin",
        title,
        content,
        scheduledDate: "2030-10-07",
        scheduledTime: time,
        timezone: "America/Los_Angeles",
      },
    );
    // Model approvals predating the text check, with current fingerprints and account review.
    const contentFingerprint = fingerprintPostContent({
      title,
      content,
      linkedinFirstComment: comment,
    });
    const post = await t.run(async (ctx) => {
      const approval = {
        approvalState: "approved" as const,
        contentFingerprint,
      };
      await ctx.db.patch(postId, {
        ...approval,
        linkedinFirstComment: comment,
        platformSettings: { hashtags: [...tags] },
      });
      await ctx.db.patch(intentId, approval);
      return (await ctx.db.get(postId))!;
    });
    await user.mutation(api.bufferDestinations.pin, {
      postId,
      expectedVersion: socialReleaseVersion(post),
      identity: destinationIdentity(destination),
    });
    async function attempt(
      status: "retryable-failure" | "pending" | "success",
    ) {
      await t.run((ctx) =>
        ctx.db.insert("v2PublishAttempts", {
          postId,
          intentId,
          userId: "editor",
          providerId: "buffer",
          status,
          providerPostId:
            status === "success" ? "external-existing" : undefined,
          retryCount: 0,
          idempotencyKey: intentId + ":" + contentFingerprint,
          submissionSnapshot: {
            postId,
            brandId: "corvo",
            channelId: "linkedin",
            title,
            content,
            timezone: post.timezone,
          },
          sanitizedResponse: {},
          createdAt: 1,
          updatedAt: 1,
        }),
      );
    }
    const state = () =>
      t.run(async (ctx) => ({
        post: await ctx.db.get(postId),
        intent: await ctx.db.get(intentId),
        attempts: await ctx.db.query("v2PublishAttempts").collect(),
        claims: await ctx.db.query("queueDispatchClaims").collect(),
        states: await ctx.db.query("v2ProviderStates").collect(),
      }));
    return { postId, attempt, state };
  }
  return { t, user, submit, add };
}

it.each([
  ["source", { content: marker }, note],
  [
    "link",
    { content: "{{articleUrl}}" },
    "This text still has 1 unfinished article link. Remove it, then schedule again.",
  ],
  [
    "path",
    { content: "See /Users/fixture/private.txt" },
    "This text still has 1 local path. Remove it, then schedule again.",
  ],
  ["comment", { comment: marker }, note],
  ["hashtag", { tags: [marker] }, note],
  [
    "mixed",
    { content: marker + " " + marker, comment: "{{articleUrl}}" },
    "This text still has 2 source notes and 1 unfinished article link. Remove them, then schedule again.",
  ],
  ["retry", { content: marker }, note],
] as const)(
  "refuses %s before claiming and audits counts only",
  async (kind, fields, reason) => {
    const { t, user, submit, add } = await fixture();
    const { postId, state, attempt } = await add(fields);
    if (kind === "retry") await attempt("retryable-failure");
    const before = await state();
    expect(before.intent?.activeBufferClaimKey).toBeUndefined();
    expect(before.post).toMatchObject({
      approvalState: "approved",
      scheduledDate: "2030-10-07",
    });
    expect(
      await user.action(internal.bufferLive.submit, {
        postId,
        retry: kind === "retry",
      }),
    ).toEqual({ submitted: false, liveGateOff: false, reason });
    expect(submit).not.toHaveBeenCalled();
    expect(await state()).toEqual(before);
    const skips = (
      await t.run((ctx) => ctx.db.query("v2AuditEvents").collect())
    ).filter((e) => e.postId === postId && e.action === "provider.skip");
    expect(skips.map((e) => e.summary)).toEqual([reason]);
    expect(JSON.stringify(skips)).not.toMatch(
      /private-source-823|corpus:|articleUrl|private.txt|Garden/,
    );
  },
);
it.each([
  marker,
  "{{articleUrl}}",
  "/Users/fixture/private.txt",
  "http://127.0.0.1",
  "t3-thread://private",
  "Public news",
])("agrees with approval on %s", async (content) => {
  const { user, add } = await fixture();
  const { postId } = await add({ content });
  const approved = await user
    .mutation(api.publishing.setApproval, { postId, approvalState: "approved" })
    .then(
      () => true,
      (err) => {
        expect(String(err)).toMatch(/UNPUBLISHABLE_TEXT|Fix these fields/);
        return false;
      },
    );
  expect((await user.action(internal.bufferLive.submit, { postId })).submitted).toBe(
    approved,
  );
});
it.each(["pending", "success"] as const)(
  "preserves the %s hold",
  async (status) => {
    const { user, submit, add } = await fixture();
    const { postId, state, attempt } = await add({ content: marker });
    await attempt(status);
    const before = await state();
    expect(
      (await user.action(internal.bufferLive.submit, { postId })).reason,
    ).toMatch(status === "pending" ? /pending/ : /receipt/);
    expect(await state()).toEqual(before);
    expect(submit).not.toHaveBeenCalled();
  },
);
it("checks only sent text and delivers the assembled body and comment", async () => {
  const { user, submit, add } = await fixture();
  const { postId } = await add({
    title: marker,
    tags: ["plants"],
    comment: "  Read more  ",
  });
  expect((await user.action(internal.bufferLive.submit, { postId })).submitted).toBe(
    true,
  );
  expect(submit.mock.calls[0][0]).toMatchObject({
    content: "A garden\n\n#plants",
    firstComment: "Read more",
  });
});
it("holds the affected row and queues both clean rows on their own review", async () => {
  const { t, user, submit, add } = await fixture();
  const a = await add(),
    b = await add({ content: marker, time: "10:00" }),
    c = await add({ content: "A second update with words of its own", time: "11:00" });
  const prepare = (postIds: (typeof a.postId)[]) =>
    user.mutation(api.queueRelease.prepare, { brandId: "corvo", postIds });
  const reviewId = await prepare([a.postId, b.postId, c.postId]);
  const rows = await t.run((ctx) => ctx.db.query("queueReleaseRows").collect());
  expect(rows.find((r) => r.postId === b.postId)).toMatchObject({
    status: "held",
    reason: note,
  });
  const ready = rows.filter((r) => r.status === "ready").map((r) => r.postId);
  expect(ready).toEqual([a.postId, c.postId]);
  await user.action(internal.bufferLive.queueSelected, { reviewId });
  expect(submit).not.toHaveBeenCalled();
  await user.action(internal.bufferLive.queueSelected, {
    reviewId: await prepare(ready),
  });
  expect(submit.mock.calls.map(([s]) => s.postId)).toEqual(ready);
});

it("keeps the account review ahead of findings and checks findings before capacity", async () => {
  const { t, user, add, submit } = await fixture();
  const { postId } = await add({ content: marker });
  await t.run(async (ctx) => {
    for (const row of await ctx.db.query("queueObservations").collect())
      await ctx.db.delete(row._id);
  });
  expect((await user.action(internal.bufferLive.submit, { postId })).reason).toBe(
    note,
  );
  await t.run((ctx) => ctx.db.patch(postId, { destinationReview: undefined }));
  expect((await user.action(internal.bufferLive.submit, { postId })).reason).toMatch(
    /Review/,
  );
  expect(submit).not.toHaveBeenCalled();
});
