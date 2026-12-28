import { describe, it, expect } from "vitest";
import { convexTest } from "convex-test";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { dispatchCapacity } from "../queueDispatch";
import { destinationIdentity } from "../../lib/bufferContracts";
import { blogEditorialFingerprint } from "../../lib/blogContract";
import {
  companionReviewVersion,
  articleArtifactVersion,
} from "../../lib/articleContracts";
import { socialReleaseVersion } from "../../lib/socialPayload";
import { queueCapacity } from "../queuePlanning";
import { reservePlace } from "../../test-support/queueCapacityFixture";
const modules = import.meta.glob("../**/*.ts");
async function fixture() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "editor" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const seriesId = await user.mutation(api.series.create, {
    brandId: "corvo",
    title: "Fixture launch",
  });
  const article = await user.mutation(api.publishing.createPostWithIntent, {
    brandId: "corvo",
    channelId: "corvo-blog",
    title: "Article",
    content: "Original article",
    timezone: "UTC",
  });
  const destination = {
    channelId: "page",
    organizationId: "org",
    displayName: "Fixture Page",
    handle: "corvo-labs-us",
    accountType: "page",
    disconnected: false,
    locked: false,
    queuePaused: false,
    flagsVerified: true,
    checkedAt: Date.now(),
    firstComment: {
      value: "unknown" as const,
      source: "unknown" as const,
      checkedAt: Date.now(),
      evidence: "Fixture",
    },
  };
  await t.mutation(internal.bufferDestinations.record, {
    userId: "editor",
    brandId: "corvo",
    destination,
  });
  const identity = destinationIdentity(destination);
  await user.mutation(api.queuePlanning.confirmConstraint, {
    brandId: "corvo",
    identity,
    channelLimit: 10,
    dailyLimit: 5,
    evidence: "Sanitized account plan",
  });
  await t.mutation(internal.queuePlanning.record, {
    userId: "editor",
    brandId: "corvo",
    observation: {
      identity,
      channelId: "page",
      organizationId: "org",
      checkedAt: Date.now(),
      complete: true,
      organizationLimit: 100,
      providerPosts: [],
    },
  });
  const posts = [];
  for (let n = 0; n < 10; n++) {
    const item = await user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "linkedin",
      title: `Post ${n}`,
      content: `Exact copy ${n}`,
      scheduledDate: "2030-10-07",
      scheduledTime: "09:00",
      timezone: "America/Los_Angeles",
    });
    await user.mutation(api.publishing.setApproval, {
      postId: item.postId,
      approvalState: "approved",
    });
    posts.push(item);
  }
  await user.mutation(api.series.attach, {
    seriesId,
    key: "launch",
    articlePostId: article.postId,
    companionPostIds: posts.slice(0, 2).map((p) => p.postId),
  });
  const reservations = [];
  for (const p of posts.slice(0, 2))
    reservations.push(await reservePlace(t, { userId: "editor", brandId: "corvo", seriesId, postId: p.postId, destination }));
  const places = () => t.run(async (ctx) => (await queueCapacity(ctx, { userId: "editor", brandId: "corvo", channelId: "linkedin" })).projection);
  /** Why a post cannot have a place now, or null. */
  const hold = (postId: (typeof posts)[number]["postId"]) =>
    t.run(async (ctx) => (await dispatchCapacity(ctx, (await ctx.db.get(postId))!)).reason);
  return { t, user, seriesId, posts, reservations, identity, destination, places, hold };
}
describe("places in the queue", () => {
  it("gives the last place to a post that has a reservation, also when more are reserved, and to no other", async () => {
    const { t, posts, identity } = await fixture();
    const reasons = async (used: number) => {
      await t.mutation(internal.queuePlanning.record, { userId: "editor", brandId: "corvo", observation: {
        identity, channelId: "page", organizationId: "org", checkedAt: Date.now(), complete: true, organizationLimit: 10,
        providerPosts: Array.from({ length: used }, (_, n) => ({ id: `in-buffer-${n}`, channelId: "page", status: "scheduled", dueAt: `2030-11-${String(n + 10)}T17:00:00Z` })),
      } });
      return t.run(async (ctx) => Promise.all(posts.slice(0, 3).map(async ({ postId }) => (await dispatchCapacity(ctx, (await ctx.db.get(postId as never))!)).reason)));
    };
    const full = "Queue capacity is full or retained for launch reservations.";
    expect(await reasons(9)).toEqual([null, null, full]);
    expect(await reasons(10)).toEqual([full, full, full]);
  });
  it("keeps two of ten places for the posts that have a reservation, until one is given back", async () => {
    const { t, reservations, posts, places, hold } = await fixture();
    expect(await places()).toMatchObject({ availableForBacklog: 8, channelReserved: 2 });
    for (const { postId } of posts) expect(await hold(postId)).toBeNull();
    await t.run((ctx) => ctx.db.patch(reservations[0], { status: "released" }));
    expect(await places()).toMatchObject({ availableForBacklog: 9, channelReserved: 1 });
  });
  it("consumes only a confirmed reservation outcome without counting the provider item twice", async () => {
    const { t, user, posts, identity, places, reservations } = await fixture();
    const original = (await t.run((ctx) => ctx.db.get(posts[0].postId)))!;
    const articleId = (await t.run((ctx) =>
      ctx.db.query("seriesEntries").first(),
    ))!.articlePostId;
    await t.run(async (ctx) => {
      await ctx.db.patch(articleId, {
        blogArtifact: {
          repository: "fixture/site",
          prNumber: 7,
          branchName: "fixture",
          mdxPath: "content/blog/2030-10-07-fixture.mdx",
          canonicalUrl: "https://corvolabs.com/blog/2030-10-07-fixture",
        },
      });
      const article = (await ctx.db.get(articleId))!;
      await ctx.db.insert("articlePublications", {
        userId: "editor",
        postId: articleId,
        key: "fixture",
        evidence: {
          checkedAt: Date.now(),
          editorialVersion: blogEditorialFingerprint(article),
          artifactVersion: articleArtifactVersion(article.blogArtifact),
          prState: "merged",
          mergeSha: "fixture-merge",
          deploymentSha: "fixture-merge",
          deploymentState: "success",
          deploymentContainsArticle: true,
          articleBlobSha: "fixture-blob",
          availability: "verified",
        },
      });
    });
    await user.mutation(api.articleDependencies.link, {
      postId: original._id,
      articlePostId: articleId,
      placement: "body",
      expectedVersion: companionReviewVersion(original),
    });
    const reviewed = (await t.run((ctx) => ctx.db.get(original._id)))!;
    await user.mutation(api.articleDependencies.applyLink, {
      postId: original._id,
      expectedVersion: companionReviewVersion(reviewed),
      canonicalUrl: "https://corvolabs.com/blog/2030-10-07-fixture",
    });
    await user.mutation(api.publishing.setApproval, {
      postId: original._id,
      approvalState: "approved",
    });
    const post = (await t.run((ctx) => ctx.db.get(original._id)))!;
    await user.mutation(api.bufferDestinations.pin, {
      postId: post._id,
      identity,
      expectedVersion: socialReleaseVersion(post),
    });
    const claimed = await t.mutation(
      internal.publishing.claimBufferSubmission,
      { postId: post._id, userId: "editor" },
    );
    expect(claimed.eligible).toBe(true);
    if (!claimed.eligible) throw new Error("Fixture claim");
    await t.mutation(internal.publishing.recordBufferSubmitResult, {
      postId: post._id,
      userId: "editor",
      brandId: "corvo",
      intentId: claimed.intentId,
      attemptId: claimed.attemptId,
      idempotencyKey: claimed.idempotencyKey,
      retryCount: claimed.retryCount,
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
      providerStateStatus: "queued",
      providerPostId: "confirmed",
      sanitizedResponse: { dueAt: "2030-10-07T16:00:00Z" },
    });
    await t.mutation(internal.queuePlanning.record, {
      userId: "editor",
      brandId: "corvo",
      observation: {
        identity,
        channelId: "page",
        organizationId: "org",
        checkedAt: Date.now(),
        complete: true,
        organizationLimit: 100,
        providerPosts: [
          { id: "confirmed", channelId: "page", status: "scheduled" },
        ],
      },
    });
    expect(await places()).toMatchObject({
      channelUsed: 1,
      channelReserved: 1,
      availableForBacklog: 8,
    });
    expect((await t.run((ctx) => ctx.db.get(reservations[0])))!.status).toBe("consumed");
  });
  it("holds expired dates and incomplete counts without changing copy or schedules", async () => {
    const { t, user, posts, identity, hold } = await fixture();
    await user.mutation(api.publishing.reschedule, {
      postId: posts[5].postId,
      expectedSaveVersion: (await user.query(api.publishing.getCalendarItem, { postId: posts[5].postId }))!.saveVersion,
      scheduledDate: "2000-01-01",
      scheduledTime: "09:00",
    });
    expect([await hold(posts[5].postId), await hold(posts[6].postId)]).toEqual([expect.stringMatching(/passed/), null]);
    await t.mutation(internal.queuePlanning.record, {
      userId: "editor",
      brandId: "corvo",
      observation: {
        identity,
        channelId: "page",
        organizationId: "org",
        checkedAt: Date.now(),
        complete: false,
        organizationLimit: 100,
        providerPosts: [],
      },
    });
    for (const { postId } of posts) expect(await hold(postId)).toEqual(expect.any(String));
    expect(
      (await t.run((ctx) => ctx.db.get(posts[5].postId)))!.scheduledDate,
    ).toBe("2000-01-01");
  });
});

it("rejects mismatched observation channel or organization even with a matching identity", async () => {
  const f = await fixture();
  for (const mismatch of [{ channelId: "other" }, { organizationId: "other" }])
    await expect(
      f.t.mutation(internal.queuePlanning.record, {
        userId: "editor",
        brandId: "corvo",
        observation: {
          identity: f.identity,
          channelId: "page",
          organizationId: "org",
          checkedAt: Date.now(),
          complete: true,
          organizationLimit: 100,
          providerPosts: [],
          ...mismatch,
        },
      }),
    ).rejects.toThrow(/Destination/);
});
it("preserves destination capability facts after a transient failed refresh and holds dispatch", async () => {
  const f = await fixture();
  await f.t.mutation(internal.bufferDestinations.record, {
    userId: "editor",
    brandId: "corvo",
    error: "Transient fixture error",
  });
  const row = await f.user.query(api.bufferDestinations.get, {
    brandId: "corvo",
  });
  expect(row.destination).toEqual(f.destination);
  expect(row.error).toContain("Transient");
  expect((await f.places()).unknown).toMatch(/refresh|failed/i);
  expect(await f.hold(f.posts[2].postId)).toMatch(/refresh|failed/i);
});
