import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { destinationIdentity } from "../../lib/bufferContracts";
import { companionReviewVersion } from "../../lib/articleContracts";
import { socialReleaseVersion } from "../../lib/socialPayload";
import { seedCapacity } from "../../test-support/queueCapacityFixture";
import { api, internal } from "../_generated/api";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
afterEach(() => {
  vi.useRealTimers();
});
const date = {
  scheduledDate: "2030-10-07",
  scheduledTime: "09:00",
  timezone: "UTC",
};
const changedDate = { ...date, scheduledDate: "2030-10-08" };
async function fixture(channelId: "corvo-blog" | "linkedin" = "corvo-blog") {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "editor" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const { postId, intentId } = await user.mutation(
    api.publishing.createPostWithIntent,
    {
      brandId: "corvo",
      channelId,
      title: "Original",
      content: "Original post copy for our readers.",
      ...date,
    },
  );
  if (channelId === "corvo-blog")
    await t.run(async (ctx) => {
      await ctx.db.patch(postId, {
        blogAuthor: "Editor",
        platformSettings: { statusFlag: "draft", categoryOverride: "testing" },
        approvalState: "approved",
        status: "scheduled",
      });
      await ctx.db.patch(intentId, { approvalState: "approved" });
    });
  const item = async () =>
    (await user.query(api.publishing.getCalendarItem, { postId }))!;
  const version = async () => (await item()).saveVersion;
  const snapshot = () =>
    t.run(async (ctx) => ({
      post: await ctx.db.get(postId),
      intents: await ctx.db.query("v2PublishingIntents").collect(),
      audit: await ctx.db.query("v2AuditEvents").collect(),
      tasks: await ctx.db.system.query("_scheduled_functions").collect(),
      attempts: await ctx.db.query("v2PublishAttempts").collect(),
      states: await ctx.db.query("v2ProviderStates").collect(),
      claims: await ctx.db.query("queueDispatchClaims").collect(),
      reservations: await ctx.db.query("queueReservations").collect(),
    }));
  const writes = {
    text: (expectedSaveVersion: string, acknowledgeApprovalReset?: boolean) =>
      user.mutation(api.publishing.updateContent, {
        postId,
        expectedSaveVersion,
        acknowledgeApprovalReset,
        content: "Updated post copy for readers.",
      }),
    settings: (
      expectedSaveVersion: string,
      acknowledgeApprovalReset?: boolean,
    ) =>
      user.mutation(api.publishing.updatePlatformSettings, {
        postId,
        expectedSaveVersion,
        acknowledgeApprovalReset,
        platformSettings: { statusFlag: "updated" },
      }),
    blog: (expectedSaveVersion: string, acknowledgeApprovalReset?: boolean) =>
      user.mutation(api.publishing.updateBlogMetadata, {
        postId,
        expectedSaveVersion,
        acknowledgeApprovalReset,
        metadata: { blogAuthor: "Other" },
      }),
    date: (expectedSaveVersion: string) =>
      user.mutation(api.publishing.reschedule, {
        postId,
        expectedSaveVersion,
        ...changedDate,
      }),
  };
  return { user, t, postId, intentId, item, version, snapshot, writes };
}
it("keeps approved text, settings, blog fields and date quiet even with a stale baseline", async () => {
  const { user, postId, version, snapshot } = await fixture();
  const before = await snapshot();
  const args = { postId, expectedSaveVersion: "stale" };
  const expected = { changed: false, saveVersion: await version() };
  expect(
    await user.mutation(api.publishing.updateContent, {
      ...args,
      title: "Original",
    }),
  ).toEqual(expected);
  expect(
    await user.mutation(api.publishing.updatePlatformSettings, {
      ...args,
      platformSettings: { categoryOverride: "testing", statusFlag: "draft" },
    }),
  ).toEqual(expected);
  expect(
    await user.mutation(api.publishing.updateBlogMetadata, {
      ...args,
      metadata: { blogAuthor: "Editor" },
    }),
  ).toEqual(expected);
  expect(
    await user.mutation(api.publishing.reschedule, { ...args, ...date }),
  ).toEqual(expected);
  expect(await snapshot()).toEqual(before);
});
it.each(["text", "settings", "blog", "date"] as const)(
  "rejects stale %s without changing anything",
  async (key) => {
    const { snapshot, writes } = await fixture();
    const before = await snapshot();
    await expect(writes[key]("old")).rejects.toThrow("SAVE_REFUSED_STALE");
    expect(await snapshot()).toEqual(before);
  },
);
it.each(["text", "settings", "blog"] as const)(
  "requires explicit acknowledgement for %s",
  async (key) => {
    const { snapshot, writes, version, item } = await fixture();
    const before = await snapshot();
    const original = await version();
    await expect(writes[key](original)).rejects.toThrow(
      "SAVE_NEEDS_ACKNOWLEDGEMENT",
    );
    expect(await snapshot()).toEqual(before);
    const result = await writes[key](original, true);
    expect(result).toEqual({ changed: true, saveVersion: await version() });
    expect(await item()).toMatchObject({
      post: { status: "draft", approvalState: "unapproved", ...date },
      intent: { approvalState: "unapproved", ...date },
    });
  },
);
it("also protects blog approval on the record alone", async () => {
  const { snapshot, writes, version, t, postId } = await fixture();
  await t.run((ctx) => ctx.db.patch(postId, { approvalState: "unapproved" }));
  const before = await snapshot();
  await expect(writes.blog(await version())).rejects.toThrow(
    "SAVE_NEEDS_ACKNOWLEDGEMENT",
  );
  expect(await snapshot()).toEqual(before);
});
it("chains only changed results and rejects reuse of the first version", async () => {
  const { version, writes, item, snapshot } = await fixture();
  const original = await version();
  const text = await writes.text(original, true);
  const before = await snapshot();
  await expect(writes.blog(original)).rejects.toThrow("SAVE_REFUSED_STALE");
  expect(await snapshot()).toEqual(before);
  const blog = await writes.blog(text.saveVersion);
  const moved = await writes.date(blog.saveVersion);
  expect([text.changed, blog.changed, moved.changed]).toEqual([
    true,
    true,
    true,
  ]);
  expect(await item()).toMatchObject({
    saveVersion: moved.saveVersion,
    post: {
      blogAuthor: "Other",
      content: "Updated post copy for readers.",
      ...changedDate,
    },
  });
});
it("a quiet stale save does not authorize overwriting another tab's approved date", async () => {
  const { user, postId, version, writes, item, snapshot } = await fixture();
  const original = await version();
  const result = await writes.date(original);
  expect(await item()).toMatchObject({
    post: { approvalState: "approved", ...changedDate },
    intent: { approvalState: "approved", ...changedDate },
  });
  const before = await snapshot();
  const args = { postId, expectedSaveVersion: original };
  expect(
    await user.mutation(api.publishing.updateContent, {
      ...args,
      title: "Original",
    }),
  ).toEqual({ changed: false, saveVersion: result.saveVersion });
  await expect(
    user.mutation(api.publishing.reschedule, { ...args, ...date }),
  ).rejects.toThrow("SAVE_REFUSED_STALE");
  expect(await snapshot()).toEqual(before);
});
async function claim() {
  const f = await fixture("linkedin");
  const { t, user, postId } = f;
  const destination = {
    channelId: "fixture-page",
    organizationId: "fixture-org",
    displayName: "Fixture Page",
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
  await t.run((ctx) =>
    ctx.db.patch(postId, {
      linkedinFirstComment: "https://corvolabs.com/blog/fixture",
    }),
  );
  await user.mutation(api.publishing.setApproval, {
    postId,
    approvalState: "approved",
  });
  const post = (await f.item()).post;
  await user.mutation(api.bufferDestinations.pin, {
    postId,
    expectedVersion: socialReleaseVersion(post),
    identity: destinationIdentity(destination),
  });
  const claimed = await t.mutation(internal.publishing.claimBufferSubmission, {
    postId,
    userId: "editor",
  });
  if (!claimed.eligible) throw new Error(claimed.reason);
  const {
    idempotencyKey,
    expectedDestination: _destination,
    ...submissionSnapshot
  } = claimed.submission;
  expect(_destination.channelId).toBe(destination.channelId);
  const answer = () =>
    t.mutation(internal.publishing.recordBufferSubmitResult, {
      postId,
      userId: "editor",
      intentId: claimed.intentId,
      brandId: claimed.brandId,
      attemptId: claimed.attemptId,
      idempotencyKey,
      retryCount: claimed.retryCount,
      submissionSnapshot,
      ok: true,
      status: "success",
      providerStateStatus: "queued",
      providerPostId: "real-buffer-id",
      sanitizedResponse: {},
    });
  return { ...f, answer, submissionSnapshot, claimed };
}
async function refuseAll(f: Awaited<ReturnType<typeof fixture>>) {
  const { user, postId, writes, snapshot, item } = f;
  const { post, saveVersion } = await item();
  const before = await snapshot();
  for (const call of [
    () => writes.text("stale"),
    () => writes.settings(saveVersion),
    () => writes.blog(saveVersion),
    () =>
      user.mutation(api.bufferDestinations.bodyLinkAlternative, {
        postId,
        expectedVersion: socialReleaseVersion(post),
      }),
    () =>
      user.mutation(api.articleDependencies.applyLink, {
        postId,
        expectedVersion: companionReviewVersion(post),
        canonicalUrl: "https://corvolabs.com/blog/fixture",
      }),
    () =>
      user.mutation(api.articleDependencies.link, {
        postId,
        articlePostId: postId,
        expectedVersion: companionReviewVersion(post),
        placement: "body",
      }),
  ])
    await expect(call()).rejects.toThrow("SAVE_REFUSED_SENT");
  await expect(writes.date(saveVersion)).rejects.toThrow(
    /SAVE_REFUSED_SENT|Cannot change a provider schedule/,
  );
  await expect(
    user.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "unapproved",
    }),
  ).rejects.toThrow(/SAVE_REFUSED_SENT|entered publishing/);
  expect(
    await user.mutation(api.publishing.updateContent, {
      postId,
      expectedSaveVersion: "stale",
      title: post.title,
    }),
  ).toEqual({ changed: false, saveVersion });
  expect(await snapshot()).toEqual(before);
}
it("protects a real pending claim, reconciles its success and protects the receipt", async () => {
  const f = await claim();
  const before = await f.snapshot();
  expect(before.attempts[0]).toMatchObject({
    status: "pending",
    submissionSnapshot: f.submissionSnapshot,
  });
  expect(before.intents[0].activeBufferClaimKey).toBeTruthy();
  await refuseAll(f);
  expect((await f.item()).post).toMatchObject({
    content: f.submissionSnapshot.content,
    linkedinFirstComment: f.submissionSnapshot.firstComment,
    ...date,
  });
  expect(await f.answer()).toMatchObject({ submitted: true, stale: false });
  await refuseAll(f);
});
it("retains a real success for review after out-of-band drift", async () => {
  const f = await claim();
  await f.t.run((ctx) => ctx.db.patch(f.postId, { content: "Direct edit" }));
  expect(await f.answer()).toMatchObject({ submitted: false, stale: true });
  expect((await f.snapshot()).states[0]).toMatchObject({
    status: "needs-review",
    providerPostId: "real-buffer-id",
  });
});
async function attempt(
  f: Awaited<ReturnType<typeof fixture>>,
  status: "ambiguous" | "retryable-failure" | "success",
  providerId: "mock" | "buffer" = "buffer",
) {
  await f.t.run((ctx) =>
    ctx.db.insert("v2PublishAttempts", {
      postId: f.postId,
      intentId: f.intentId,
      userId: "editor",
      providerId,
      status,
      retryCount: 0,
      idempotencyKey: "attempt",
      submissionSnapshot: {
        postId: f.postId,
        brandId: "corvo",
        channelId: "linkedin",
        title: "Fixture",
        content: "Copy",
        ...date,
      },
      sanitizedResponse: {},
      createdAt: 1,
      updatedAt: 1,
    }),
  );
}
it("protects an ambiguous attempt even without an open claim", async () => {
  const f = await fixture("linkedin");
  await f.user.mutation(api.publishing.setApproval, {
    postId: f.postId,
    approvalState: "approved",
  });
  await attempt(f, "ambiguous");
  await refuseAll(f);
});
it.each(["mock", "failed"] as const)("still edits a %s send", async (kind) => {
  const f = await fixture("linkedin");
  if (kind === "mock") await attempt(f, "success", "mock");
  else await attempt(f, "retryable-failure");
  expect((await f.writes.text(await f.version())).changed).toBe(true);
});
async function articlePr() {
  vi.useFakeTimers();
  const f = await fixture();
  const prUrl = "https://github.com/fixture/site/pull/1";
  await f.t.run(async (ctx) => {
    await ctx.db.patch(f.postId, {
      prUrl,
      blogPrStatus: "open",
      branchName: "blog/fixture",
      status: "pr-created",
    });
    const state = (await ctx.db.query("v2ProviderStates").first())!;
    await ctx.db.patch(state._id, {
      providerId: "github-pr",
      status: "submitted",
      prUrl,
    });
  });
  return f;
}
it("schedules exactly one sync for a clean article PR, preserving approval", async () => {
  const f = await articlePr();
  const original = await f.version();
  await expect(f.writes.text(original, true)).rejects.toThrow(
    "SAVE_REFUSED_SENT",
  );
  const saved = await f.writes.date(original);
  expect(saved).toEqual({ changed: true, saveVersion: await f.version() });
  expect(await f.item()).toMatchObject({
    post: {
      ...changedDate,
      approvalState: "approved",
      blogSyncPending: expect.any(String),
    },
    intent: { ...changedDate, approvalState: "approved" },
  });
  const before = await f.snapshot();
  expect(before.tasks).toHaveLength(1);
  expect(before.tasks[0].name).toContain("syncFrontmatterAfterReschedule");
  expect(await f.writes.date(original)).toEqual({ ...saved, changed: false });
  expect(await f.snapshot()).toEqual(before);
});
it.each(["export", "sync", "older claim", "ambiguous", "receipt"])(
  "refuses article date sync during %s",
  async (kind) => {
    const f = await articlePr();
    if (kind === "ambiguous") await attempt(f, "ambiguous");
    await f.t.run(async (ctx) => {
      if (kind === "export")
        await ctx.db.patch(f.postId, { blogExportClaimKey: "pending" });
      if (kind === "sync")
        await ctx.db.patch(f.postId, { blogSyncPending: "pending" });
      if (kind === "older claim") {
        const { _id, _creationTime, ...intent } = (await ctx.db.get(
          f.intentId,
        ))!;
        expect(_id).toBe(f.intentId);
        expect(_creationTime).toBeGreaterThan(0);
        await ctx.db.insert("v2PublishingIntents", {
          ...intent,
          updatedAt: 1,
          activeBufferClaimKey: "older",
        });
      }
      if (kind === "receipt")
        await ctx.db.insert("v2ProviderStates", {
          postId: f.postId,
          intentId: f.intentId,
          providerId: "buffer",
          status: "queued",
          providerPostId: "independent",
          createdAt: 1,
          updatedAt: 1,
        });
    });
    const before = await f.snapshot();
    await expect(f.writes.date(await f.version())).rejects.toThrow(
      /SAVE_REFUSED_SENT|pending|sync is in progress/,
    );
    expect(await f.snapshot()).toEqual(before);
  },
);

it("refuses to accept or move a pending variant with a live dispatch claim", async () => {
  const f = await claim();
  await f.t.run(ctx => ctx.db.patch(f.postId, { variantReviewStatus: "pending" }));
  const before = await f.snapshot();
  await expect(
    f.user.mutation(api.publishing.acceptVariantPost, { postId: f.postId, ...changedDate }),
  ).rejects.toThrow("SAVE_REFUSED_SENT");
  expect(await f.snapshot()).toEqual(before);
});
