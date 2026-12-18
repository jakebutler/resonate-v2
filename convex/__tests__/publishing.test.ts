import {seedCapacity} from "../../test-support/queueCapacityFixture";
import {socialReleaseVersion} from "../../lib/socialPayload";
import {destinationIdentity} from "../../lib/bufferContracts";
import { convexTest } from "convex-test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";

const publishingPath = join(process.cwd(), "convex/publishing.ts");
const schemaPath = join(process.cwd(), "convex/schema.ts");
const v2TypesPath = join(process.cwd(), "lib/domain.ts");

const modules = import.meta.glob("../**/*.ts");
const CORVO_ONLY_USER = { subject: "user-corvo-only", name: "Corvo User" };

function createTestHarness() {
  return convexTest(schema, modules);
}

async function setupCorvoOnlyMember(t: ReturnType<typeof convexTest>) {
  const asUser = t.withIdentity(CORVO_ONLY_USER);
  const userId = CORVO_ONLY_USER.subject;
  const now = Date.now();

  await asUser.run(async (ctx) => {
    await ctx.db.insert("v2Brands", {
      brandId: "corvo",
      name: "Corvo Labs",
      description: "Test brand",
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("v2Brands", {
      brandId: "lower-db",
      name: "the lower dB",
      description: "Test brand",
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("v2BrandMemberships", {
      userId,
      brandId: "corvo",
      role: "owner",
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("v2Channels", {
      brandId: "corvo",
      channelId: "linkedin",
      platformId: "linkedin",
      label: "linkedin",
      providerId: "buffer",
      routable: true,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("v2Channels", {
      brandId: "lower-db",
      channelId: "linkedin",
      platformId: "linkedin",
      label: "linkedin",
      providerId: "buffer",
      routable: true,
      createdAt: now,
      updatedAt: now,
    });
  });

  return { asUser, userId };
}

async function insertLowerDbPost(
  t: ReturnType<typeof convexTest>,
  userId: string
): Promise<Id<"v2Posts">> {
  return await t.run(async (ctx) => {
    const now = Date.now();
    const postId = await ctx.db.insert("v2Posts", {
      userId,
      brandId: "lower-db",
      channelId: "linkedin",
      platformId: "linkedin",
      title: "Lower dB post",
      content: "Test content",
      status: "draft",
      approvalState: "unapproved",
      timezone: "America/Los_Angeles",
      contentFingerprint: "Lower dB post\nTest content",
      createdAt: now,
      updatedAt: now,
    });
    const intentId = await ctx.db.insert("v2PublishingIntents", {
      postId,
      userId,
      brandId: "lower-db",
      channelId: "linkedin",
      platformId: "linkedin",
      timezone: "America/Los_Angeles",
      approvalState: "unapproved",
      contentFingerprint: "Lower dB post\nTest content",
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("v2ProviderStates", {
      postId,
      intentId,
      providerId: "buffer",
      status: "not-submitted",
      createdAt: now,
      updatedAt: now,
    });
    return postId;
  });
}

describe("v2 publishing platform settings", () => {
  it("exposes getPostById for editor routing", () => {
    const publishing = readFileSync(publishingPath, "utf8");
    expect(publishing).toContain("export const getPostById = query");
    expect(publishing).toContain('args: { postId: v.string() }');
  });

  it("persists platform settings and clears approval", () => {
    const publishing = readFileSync(publishingPath, "utf8");
    expect(publishing).toContain("export const updatePlatformSettings = mutation");
    expect(publishing).toContain("platformSettings: args.platformSettings");
    expect(publishing).toContain('approvalState: "unapproved"');
    expect(publishing).toContain("post.platform_settings_change");
  });

  it("stores typed platform settings on v2Posts", () => {
    const schemaSource = readFileSync(schemaPath, "utf8");
    const v2Types = readFileSync(v2TypesPath, "utf8");

    expect(schemaSource).toContain("platformSettings: v.optional(v2PlatformSettings)");
    expect(v2Types).toContain("export type LinkedInPlatformSettings");
    expect(v2Types).toContain("export type RedditPlatformSettings");
    expect(v2Types).toContain("export type CorvoBlogPlatformSettings");
  });
});

async function reviewFixtureDestination(t:ReturnType<typeof convexTest>,user:ReturnType<ReturnType<typeof convexTest>["withIdentity"]>,userId:string,postId:Id<"v2Posts">){
 const d={channelId:"fixture-channel",organizationId:"fixture-org",displayName:"Fixture Page",handle:"corvo-labs-us",accountType:"page",disconnected:false,locked:false,queuePaused:false,flagsVerified:true,checkedAt:Date.now(),firstComment:{value:"supported" as const,source:"operator-confirmed" as const,checkedAt:Date.now(),evidence:"Sanitized fixture account"}};
 await t.mutation(internal.bufferDestinations.record,{userId,brandId:"corvo",destination:d});await seedCapacity(t,userId,"corvo",d);let post=(await t.run(ctx=>ctx.db.get(postId)))!;if(!post.scheduledTime){await user.mutation(api.publishing.reschedule,{postId,expectedSaveVersion: (await user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion, scheduledDate:post.scheduledDate!,scheduledTime:"09:00"});post=(await t.run(ctx=>ctx.db.get(postId)))!;}await user.mutation(api.bufferDestinations.pin,{postId,expectedVersion:socialReleaseVersion(post),identity:destinationIdentity(d)});
}

describe("publishing cross-brand authorization", () => {
  it("denies setApproval on a lower-db post for corvo-only members", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const postId = await insertLowerDbPost(t, userId);

    await expect(
      asUser.mutation(api.publishing.setApproval, {
        postId,
        approvalState: "approved",
      })
    ).rejects.toThrow("Brand access denied");
  });

  it("denies updateContent on a lower-db post for corvo-only members", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const postId = await insertLowerDbPost(t, userId);

    await expect(
      asUser.mutation(api.publishing.updateContent, {
        postId,
        expectedSaveVersion: "inaccessible", acknowledgeApprovalReset: true,
        title: "Updated title",
      })
    ).rejects.toThrow("Brand access denied");
  });

  it("denies reschedule on a lower-db post for corvo-only members", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const postId = await insertLowerDbPost(t, userId);

    await expect(
      asUser.mutation(api.publishing.reschedule, {
        postId,
        expectedSaveVersion: "inaccessible",
        scheduledDate: "2030-06-10",
      })
    ).rejects.toThrow("Brand access denied");
  });

  it("denies submitMockProvider on a lower-db post for corvo-only members", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const postId = await insertLowerDbPost(t, userId);

    await expect(
      asUser.mutation(api.publishing.submitMockProvider, {
        postId,
        mode: "success",
      })
    ).rejects.toThrow("Brand access denied");
  });

  it("auto-provisions workspace channels for a new signed-in user", async () => {
    const t = createTestHarness();
    const asUser = t.withIdentity({ subject: "fresh-user", name: "Fresh User" });

    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "corvo-blog",
      title: "First blog draft",
      content: "Provisioned on first create.",
      scheduledDate: "2030-06-20",
    });

    const channel = await t.run(async (ctx) =>
      ctx.db
        .query("v2Channels")
        .withIndex("by_brand_and_channel", (q) =>
          q.eq("brandId", "corvo").eq("channelId", "corvo-blog")
        )
        .first()
    );
    const membership = await t.run(async (ctx) =>
      ctx.db
        .query("v2BrandMemberships")
        .withIndex("by_user_and_brand", (q) =>
          q.eq("userId", "fresh-user").eq("brandId", "corvo")
        )
        .first()
    );
    const post = await t.run(async (ctx) => ctx.db.get(postId));

    expect(channel?.providerId).toBe("github-pr");
    expect(membership?.role).toBe("owner");
    expect(post?.channelId).toBe("corvo-blog");
  });

  it("deletes a draft and related publishing records", async () => {
    const t = createTestHarness();
    const { asUser } = await setupCorvoOnlyMember(t);
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "linkedin",
      title: "Delete me",
      content: "Temporary draft",
    });

    await asUser.mutation(api.publishing.deletePost, { postId });

    const post = await t.run(async (ctx) => ctx.db.get(postId));
    const intents = await t.run(async (ctx) =>
      ctx.db
        .query("v2PublishingIntents")
        .withIndex("by_post", (q) => q.eq("postId", postId))
        .collect()
    );

    expect(post).toBeNull();
    expect(intents).toHaveLength(0);
  });

  it("allows setApproval on a corvo post for corvo members", async () => {
    const t = createTestHarness();
    const { asUser } = await setupCorvoOnlyMember(t);
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "linkedin",
      title: "Corvo post",
      content: "Allowed content",
    });

    await asUser.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });

    const post = await t.run(async (ctx) => ctx.db.get(postId));
    expect(post?.approvalState).toBe("approved");
  });

  it("refuses to revert approval once the post has entered publishing", async () => {
    const t = createTestHarness();
    const { asUser } = await setupCorvoOnlyMember(t);
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "linkedin",
      title: "Queued post",
      content: "Queued content",
    });

    await asUser.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });

    // Simulate the release pipeline claiming the post.
    await t.run(async (ctx) => {
      await ctx.db.patch(postId, { status: "queued" });
    });

    await expect(
      asUser.mutation(api.publishing.setApproval, {
        postId,
        approvalState: "unapproved",
      })
    ).rejects.toThrow(/can no longer be reverted/);

    // The refusal is not cosmetic: the approval stays in place and audited.
    const post = await t.run(async (ctx) => ctx.db.get(postId));
    expect(post?.approvalState).toBe("approved");
  });

  it("creates, accepts, and rejects variant posts linked to ideas", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const ideaId = await asUser.run(async (ctx) => {
      const now = Date.now();
      return await ctx.db.insert("capturedIdeas", {
        userId,
        brandId: "corvo",
        status: "inbox",
        tags: [],
        latestEntryPreview: "Variant source idea",
        lastCapturedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    });

    const { postId } = await asUser.mutation(api.publishing.createVariantPost, {
      ideaId,
      brandId: "corvo",
      channelId: "linkedin",
      title: "LinkedIn variant",
      content: "Generated draft body",
    });

    let post = await t.run(async (ctx) => ctx.db.get(postId));
    expect(post?.variantReviewStatus).toBe("pending");

    await asUser.mutation(api.publishing.acceptVariantPost, {
      postId,
      scheduledDate: "2030-06-20",
    });

    post = await t.run(async (ctx) => ctx.db.get(postId));
    expect(post?.variantReviewStatus).toBe("accepted");
    expect(post?.approvalState).toBe("approved");
    expect(post?.status).toBe("scheduled");

    const rejectId = (
      await asUser.mutation(api.publishing.createVariantPost, {
        ideaId,
        brandId: "corvo",
        channelId: "linkedin",
        title: "Reject me",
        content: "Another variant",
      })
    ).postId;

    await asUser.mutation(api.publishing.rejectVariantPost, { postId: rejectId });
    post = await t.run(async (ctx) => ctx.db.get(rejectId));
    expect(post?.variantReviewStatus).toBe("rejected");
    expect(post?.status).toBe("unavailable");
  });

  it("marks mock provider submissions as simulated", async () => {
    const t = createTestHarness();
    const { asUser } = await setupCorvoOnlyMember(t);
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "linkedin",
      title: "Simulated post",
      content: "Body",
      scheduledDate: "2030-06-20",
    });

    await asUser.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });
    await asUser.mutation(api.publishing.submitMockProvider, {
      postId,
      mode: "success",
    });

    const providerState = await t.run(async (ctx) => {
      const intent = await ctx.db
        .query("v2PublishingIntents")
        .withIndex("by_post", (q) => q.eq("postId", postId))
        .first();
      return intent
        ? await ctx.db
            .query("v2ProviderStates")
            .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
            .first()
        : null;
    });

    expect(providerState?.simulated).toBe(true);
  });

  it("rejects Buffer live context for unapproved LinkedIn posts", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "linkedin",
      title: "Unapproved LinkedIn",
      content: "Must not hit Buffer",
      scheduledDate: "2030-06-20",
    });

    const context = await asUser.query(internal.publishing.getBufferSubmissionContext, {
      postId,
      userId,
    });

    expect(context.eligible).toBe(false);
    if (!context.eligible) {
      expect(context.reason).toBe("Post is not approved.");
    }
  });

  it("records Buffer submit attempt with provider post id and non-simulated state", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "linkedin",
      title: "Approved LinkedIn",
      content: "Queue me",
      scheduledDate: "2030-06-20",
      scheduledTime: "09:00",
    });
    await asUser.mutation(api.publishing.updateContent, {
      postId,
      expectedSaveVersion: (await asUser.query(api.publishing.getCalendarItem, { postId }))!.saveVersion, acknowledgeApprovalReset: true,
      linkedinFirstComment: "https://corvolabs.com/blog/approved-article",
    });
    await asUser.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });

    await reviewFixtureDestination(t,asUser,userId,postId);
    const claimed = await asUser.mutation(internal.publishing.claimBufferSubmission, {
      postId,
      userId,
    });
    expect(claimed.eligible).toBe(true);
    if (!claimed.eligible) throw new Error("expected eligible");

    const recorded = await asUser.mutation(internal.publishing.recordBufferSubmitResult, {
      postId,
      userId,
      intentId: claimed.intentId,
      brandId: claimed.brandId,
      attemptId: claimed.attemptId,
      idempotencyKey: claimed.idempotencyKey,
      retryCount: claimed.retryCount,
      submissionSnapshot: {
        postId: claimed.submission.postId,
        brandId: claimed.submission.brandId,
        channelId: claimed.submission.channelId,
        title: claimed.submission.title,
        content: claimed.submission.content,
        firstComment: claimed.submission.firstComment,
        scheduledDate: claimed.submission.scheduledDate,
        scheduledTime: claimed.submission.scheduledTime,
        timezone: claimed.submission.timezone,
      },
      ok: true,
      status: "success",
      providerStateStatus: "submitted",
      providerPostId: "buffer-post-123",
      sanitizedResponse: {
        providerId: "buffer",
        providerPostId: "buff...0123",
        accessToken: "should-not-persist",
      },
    });

    expect(recorded.submitted).toBe(true);

    const providerState = await t.run(async (ctx) => {
      const intent = await ctx.db
        .query("v2PublishingIntents")
        .withIndex("by_post", (q) => q.eq("postId", postId))
        .first();
      return intent
        ? await ctx.db
            .query("v2ProviderStates")
            .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
            .first()
        : null;
    });
    const attempt = await t.run(async (ctx) => ctx.db.get(recorded.attemptId));
    const audits = await t.run(async (ctx) =>
      ctx.db
        .query("v2AuditEvents")
        .withIndex("by_post", (q) => q.eq("postId", postId))
        .collect()
    );

    expect(providerState?.providerId).toBe("buffer");
    expect(providerState?.providerPostId).toBe("buffer-post-123");
    expect(providerState?.simulated).toBe(false);
    expect(providerState?.status).toBe("submitted");
    expect(attempt?.providerId).toBe("buffer");
    expect(attempt?.sanitizedResponse?.accessToken).toBe("[redacted]");
    expect(audits.some((event) => event.action === "provider.buffer_submit")).toBe(true);
  });

  it("requires re-approval after a first-comment edit and detects changes during submission", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "linkedin", title: "Companion", content: "Approved article copy", scheduledDate: "2030-10-06",
    });
    await asUser.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
    const firstComment = "https://corvolabs.com/blog/approved-article";
    await asUser.mutation(api.publishing.updateContent, { postId, expectedSaveVersion: (await asUser.query(api.publishing.getCalendarItem, { postId }))!.saveVersion, acknowledgeApprovalReset: true, linkedinFirstComment: firstComment });
    const blocked = await asUser.mutation(internal.publishing.claimBufferSubmission, { postId, userId });
    expect(blocked).toMatchObject({ eligible: false, reason: "Post is not approved." });

    await asUser.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
    await reviewFixtureDestination(t,asUser,userId,postId);
    const claimed = await asUser.mutation(internal.publishing.claimBufferSubmission, { postId, userId });
    if (!claimed.eligible) throw new Error("expected approved comment to be eligible");
    expect(claimed.submission.firstComment).toBe(firstComment);
    const storedAttempt = await t.run((ctx) => ctx.db.get(claimed.attemptId));
    expect(storedAttempt?.submissionSnapshot.firstComment).toBe(firstComment);

    await expect(asUser.mutation(api.publishing.updateContent, { postId, expectedSaveVersion: (await asUser.query(api.publishing.getCalendarItem, { postId }))!.saveVersion, acknowledgeApprovalReset: true, linkedinFirstComment: firstComment + "-changed" })).rejects.toThrow("SAVE_REFUSED_SENT");
    // Reproduce out-of-band drift to exercise the independent downstream check.
    await t.run(ctx => ctx.db.patch(postId, { linkedinFirstComment: firstComment + "-changed" }));
    await asUser.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
    const { idempotencyKey, expectedDestination, ...submissionSnapshot } = claimed.submission;
    expect(expectedDestination.channelId).toBe("fixture-channel");
    const recorded = await asUser.mutation(internal.publishing.recordBufferSubmitResult, {
      postId, userId, intentId: claimed.intentId, brandId: claimed.brandId,
      attemptId: claimed.attemptId, idempotencyKey, retryCount: claimed.retryCount,
      submissionSnapshot, ok: true, status: "success", providerStateStatus: "submitted", providerPostId: "buffer-test", sanitizedResponse: {},
    });
    expect(recorded).toMatchObject({ submitted: false, stale: true });
  });

  it("allows correction and rescheduling after a proven pre-dispatch refusal", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "linkedin",
      title: "Cancel me",
      content: "Queued then cancelled",
      scheduledDate: "2030-06-21",
    });
    await asUser.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });

    await reviewFixtureDestination(t,asUser,userId,postId);
    const claimed = await asUser.mutation(internal.publishing.claimBufferSubmission, {
      postId,
      userId,
    });
    if (!claimed.eligible) throw new Error("expected eligible");

    await asUser.mutation(internal.publishing.recordBufferSubmitResult, {
      postId,
      userId,
      intentId: claimed.intentId,
      brandId: claimed.brandId,
      attemptId: claimed.attemptId,
      idempotencyKey: claimed.idempotencyKey,
      retryCount: 0,
      submissionSnapshot: {
        postId: claimed.submission.postId,
        brandId: claimed.submission.brandId,
        channelId: claimed.submission.channelId,
        title: claimed.submission.title,
        content: claimed.submission.content,
        scheduledDate: claimed.submission.scheduledDate,
        scheduledTime: claimed.submission.scheduledTime,
        timezone: claimed.submission.timezone,
      },
      ok: false,
      status: "permanent-failure",
      providerStateStatus: "needs-review",
      sanitizedResponse: {providerId:"buffer",phase:"preflight",dispatched:false},
    });
    const version = async () => (await asUser.query(api.publishing.getCalendarItem, {postId}))!.saveVersion;
    await asUser.mutation(api.publishing.updateContent, {
      postId, content:"Corrected", expectedSaveVersion:await version(), acknowledgeApprovalReset:true,
    });
    await asUser.mutation(api.publishing.reschedule, {
      postId, scheduledDate:"2030-06-25", expectedSaveVersion:await version(),
    });
    expect((await t.run(ctx => ctx.db.get(postId)))).toMatchObject({content:"Corrected",scheduledDate:"2030-06-25"});
  });

  it("records Buffer cancel round-trip against provider state", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "linkedin",
      title: "Cancel me",
      content: "Queued then cancelled",
      scheduledDate: "2030-06-21",
    });
    await asUser.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });

    await reviewFixtureDestination(t,asUser,userId,postId);
    const claimed = await asUser.mutation(internal.publishing.claimBufferSubmission, {
      postId,
      userId,
    });
    if (!claimed.eligible) throw new Error("expected eligible");

    await asUser.mutation(internal.publishing.recordBufferSubmitResult, {
      postId,
      userId,
      intentId: claimed.intentId,
      brandId: claimed.brandId,
      attemptId: claimed.attemptId,
      idempotencyKey: claimed.idempotencyKey,
      retryCount: 0,
      submissionSnapshot: {
        postId: claimed.submission.postId,
        brandId: claimed.submission.brandId,
        channelId: claimed.submission.channelId,
        title: claimed.submission.title,
        content: claimed.submission.content,
        scheduledDate: claimed.submission.scheduledDate,
        scheduledTime: claimed.submission.scheduledTime,
        timezone: claimed.submission.timezone,
      },
      ok: true,
      status: "success",
      providerStateStatus: "submitted",
      providerPostId: "buffer-cancel-1",
      sanitizedResponse: { providerId: "buffer", deletionConfirmed:true },
    });

    const cancelContext = await asUser.query(internal.publishing.getBufferCancelContext, {
      postId,
      userId,
    });
    expect(cancelContext.eligible).toBe(true);
    if (!cancelContext.eligible) throw new Error("expected cancel eligible");
    expect(cancelContext.providerPostId).toBe("buffer-cancel-1");

    await asUser.mutation(internal.publishing.recordBufferCancelResult, {
      postId,
      userId,
      intentId: cancelContext.intentId,
      brandId: cancelContext.brandId,
      intentType: "cancel",
      ok: true,
      providerStateStatus: "cancel-intent-recorded",
      providerPostId: cancelContext.providerPostId,
      sanitizedResponse: { providerId: "buffer", deletionConfirmed: true },
    });

    const providerState = await t.run(async (ctx) => {
      const intent = await ctx.db
        .query("v2PublishingIntents")
        .withIndex("by_post", (q) => q.eq("postId", postId))
        .first();
      return intent
        ? await ctx.db
            .query("v2ProviderStates")
            .withIndex("by_intent", (q) => q.eq("intentId", intent._id))
            .first()
        : null;
    });
    expect(providerState?.status).toBe("cancelled");
    expect(providerState?.simulated).toBe(false);
  });
  it("rejects Buffer claim for unapproved LinkedIn and leaves no attempts", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "linkedin",
      title: "Unapproved LinkedIn action path",
      content: "Must not hit Buffer",
      scheduledDate: "2030-06-20",
    });

    await reviewFixtureDestination(t,asUser,userId,postId);
    const claimed = await asUser.mutation(internal.publishing.claimBufferSubmission, {
      postId,
      userId,
    });
    expect(claimed.eligible).toBe(false);
    if (!claimed.eligible) {
      expect(claimed.reason).toBe("Post is not approved.");
    }

    const attempts = await t.run(async (ctx) =>
      ctx.db
        .query("v2PublishAttempts")
        .withIndex("by_post", (q) => q.eq("postId", postId))
        .collect()
    );
    expect(attempts).toHaveLength(0);
  });

  it("rejects Buffer live context for unmapped brands", async () => {
    const t = createTestHarness();
    const asUser = t.withIdentity({ subject: "user-personal", name: "Personal" });
    const userId = "user-personal";
    const now = Date.now();
    await asUser.run(async (ctx) => {
      await ctx.db.insert("v2Brands", {
        brandId: "personal",
        name: "Personal",
        description: "Test",
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("v2BrandMemberships", {
        userId,
        brandId: "personal",
        role: "owner",
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("v2Channels", {
        brandId: "personal",
        channelId: "linkedin",
        platformId: "linkedin",
        label: "linkedin",
        providerId: "buffer",
        routable: true,
        createdAt: now,
        updatedAt: now,
      });
    });
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "personal",
      channelId: "linkedin",
      title: "Personal LinkedIn",
      content: "No mapping",
      scheduledDate: "2030-06-20",
    });
    await asUser.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });
    const context = await asUser.query(internal.publishing.getBufferSubmissionContext, {
      postId,
      userId,
    });
    expect(context.eligible).toBe(false);
    if (!context.eligible) {
      expect(context.reason).toMatch(/No Buffer LinkedIn channel mapping/);
    }
  });

  it("rejects cancel context without a live Buffer provider post", async () => {
    const t = createTestHarness();
    const { asUser, userId } = await setupCorvoOnlyMember(t);
    const { postId } = await asUser.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "linkedin",
      title: "Simulated only",
      content: "No live cancel",
      scheduledDate: "2030-06-23",
    });
    await asUser.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });
    await asUser.mutation(api.publishing.submitMockProvider, {
      postId,
      mode: "success",
    });
    const cancel = await asUser.query(internal.publishing.getBufferCancelContext, {
      postId,
      userId,
    });
    expect(cancel.eligible).toBe(false);
  });

});

describe("seedPreviewWorkspace", () => {
  const originalAllow = process.env.ALLOW_PREVIEW_SEED;
  const originalCloudUrl = process.env.CONVEX_CLOUD_URL;

  beforeEach(() => {
    process.env.ALLOW_PREVIEW_SEED = "1";
    delete process.env.CONVEX_CLOUD_URL;
  });

  afterEach(() => {
    if (originalAllow === undefined) {
      delete process.env.ALLOW_PREVIEW_SEED;
    } else {
      process.env.ALLOW_PREVIEW_SEED = originalAllow;
    }
    if (originalCloudUrl === undefined) {
      delete process.env.CONVEX_CLOUD_URL;
    } else {
      process.env.CONVEX_CLOUD_URL = originalCloudUrl;
    }
  });

  it("seeds preview fixtures idempotently", async () => {
    const t = createTestHarness();
    const asUser = t.withIdentity(CORVO_ONLY_USER);

    const first = await asUser.mutation(api.publishing.seedPreviewWorkspace, {});
    expect(first.ideasCreated).toBe(1);
    expect(first.postsCreated).toBe(3);

    const second = await asUser.mutation(api.publishing.seedPreviewWorkspace, {});
    expect(second.skipped).toBeGreaterThanOrEqual(4);
    expect(second.ideasCreated).toBe(0);
    expect(second.postsCreated).toBe(0);
  });

  it("refuses the production deployment outright", async () => {
    const t = createTestHarness();
    process.env.CONVEX_CLOUD_URL = "https://healthy-platypus-553.convex.cloud";
    await expect(
      t.run((ctx) => ctx.runMutation(api.publishing.seedPreviewWorkspace, {}))
    ).rejects.toThrow(/production/i);
  });

  it("refuses the production deployment under a renamed host", async () => {
    // Structural deployment-name compare: a Convex host-suffix rename must
    // not silently disarm the refusal.
    const t = createTestHarness();
    process.env.CONVEX_CLOUD_URL = "https://healthy-platypus-553.convex.site";
    await expect(
      t.run((ctx) => ctx.runMutation(api.publishing.seedPreviewWorkspace, {}))
    ).rejects.toThrow(/production/i);
  });
});
