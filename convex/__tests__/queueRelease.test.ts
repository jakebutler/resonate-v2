import { describe, it, expect, vi, afterEach } from "vitest";
import { convexTest } from "convex-test";
import { getFunctionName } from "convex/server";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { executeBufferSubmit } from "../bufferLive";
import { seedCapacity } from "../../test-support/queueCapacityFixture";
import { destinationIdentity } from "../../lib/bufferContracts";
import { socialReleaseVersion } from "../../lib/socialPayload";
import { blogEditorialFingerprint } from "../../lib/blogContract";
import {
  articleArtifactVersion,
  articlePublicationSourceVersion,
  companionReviewVersion,
} from "../../lib/articleContracts";
const modules = import.meta.glob("../**/*.ts");
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function fixture(count = 10, limit = 10, transactionLimits = false) {
  const t = convexTest({ schema, modules, transactionLimits });
  const user = t.withIdentity({ subject: "editor" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const destination = {
    channelId: "fixture-page",
    organizationId: "fixture-org",
    displayName: "Corvo Labs",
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
      evidence: "Sanitized fixture plan",
    },
  };
  await t.mutation(internal.bufferDestinations.record, {
    userId: "editor",
    brandId: "corvo",
    destination,
  });
  await seedCapacity(t, "editor", "corvo", destination, limit);
  const seriesId = await user.mutation(api.series.create, {
    brandId: "corvo",
    title: "8 backlog / 2 launch",
  });
  const article = (
    await user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo",
      channelId: "corvo-blog",
      title: "Published fixture parent",
      content: "Expected 42% article",
      timezone: "UTC",
    })
  ).postId;
  const artifact = {
    repository: "fixture/site",
    prNumber: 1,
    branchName: "fixture",
    mdxPath: "content/blog/2000-01-01-fixture.mdx",
    canonicalUrl: "https://corvolabs.com/blog/2000-01-01-fixture",
  };
  await t.run((ctx) =>
    ctx.db.patch(article, {
      blogArtifact: artifact,
      blogPublicationIntent: "published",
    }),
  );
  const articlePost = (await t.run((ctx) => ctx.db.get(article)))!;
  await t.mutation(internal.articleDependencies.record, {
    postId: article,
    userId: "editor",
    expectedArtifactVersion: articleArtifactVersion(artifact),
    expectedSourceVersion: articlePublicationSourceVersion(articlePost),
    key: "fixture-publication",
    evidence: {
      checkedAt: Date.now(),
      editorialVersion: blogEditorialFingerprint(articlePost),
      artifactVersion: articleArtifactVersion(artifact),
      prState: "merged",
      mergeSha: "fixture-merge",
      deploymentSha: "fixture-merge",
      deploymentState: "success",
      deploymentContainsArticle: true,
      articleBlobSha: "fixture-blob",
      availability: "verified",
    },
  });
  const posts = [];
  for (let n = 0; n < count; n++)
    posts.push(
      (
        await user.mutation(api.publishing.createPostWithIntent, {
          brandId: "corvo",
          channelId: "linkedin",
          title: `${n < 2 ? "Launch" : "Backlog"} ${n}`,
          content: `Exact 42% body ${n}. Lesson ${n} of the fixture.\n${artifact.canonicalUrl}`,
          scheduledDate: "2030-10-07",
          scheduledTime: `${String(9 + Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`,
          timezone: "America/Los_Angeles",
        })
      ).postId,
    );
  await user.mutation(api.series.attach, {
    seriesId,
    key: "entry",
    articlePostId: article,
    companionPostIds: posts,
  });
  for (const postId of posts) {
    const post = (await t.run((ctx) => ctx.db.get(postId)))!;
    await user.mutation(api.articleDependencies.link, {
      postId,
      articlePostId: article,
      placement: "body",
      expectedVersion: companionReviewVersion(post),
    });
    await user.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });
    await user.mutation(api.bufferDestinations.pin, {
      postId,
      expectedVersion: socialReleaseVersion(
        (await t.run((ctx) => ctx.db.get(postId)))!,
      ),
      identity: destinationIdentity(destination),
    });
  }
  const reservations = [];
  for (const postId of posts.slice(0, Math.min(2, count)))
    reservations.push(
      await user.mutation(api.queuePlanning.reserve, { postId, seriesId }),
    );
  return { t, user, destination, seriesId, article, posts, reservations };
}
function gates() {
  vi.stubEnv("BUFFER_LIVE_SUBMISSION", "approved");
  vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", "approved");
  vi.stubEnv("BUFFER_API_KEY", "sanitized-fixture-secret");
}
function provider(
  options: {
    otherOrganization?: boolean;
    fullAt?: number;
    ambiguousAt?: number;
    beforeChannels?: () => Promise<void>;
    mockId?: boolean;
    draft?: boolean;
  } = {},
) {
  let creates = 0;
  const payloads: Record<string, unknown>[] = [];
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    let data: unknown;
    if (body.query.includes("BufferCreatePost")) {
      creates++;
      payloads.push(body.variables.input);
      if (creates === options.ambiguousAt)
        throw new Error("sanitized network timeout");
      data = {
        createPost:
          creates === options.fullAt
            ? { message: "Scheduled posts queue capacity limit exceeded" }
            : {
                post: {
                  id: `${options.mockId ? "mock" : "external"}-fixture-${creates}`,
                  status: options.draft ? "needsApproval" : "scheduled",
                  dueAt: body.variables.input.dueAt,
                  shareMode: "customScheduled",
                },
              },
      };
    } else if (body.query.includes("BufferChannels")) {
      await options.beforeChannels?.();
      data = {
        channels: body.variables.organizationId === "other-org" ? [] : [
          {
            id: "fixture-page",
            name: "corvo-labs-us",
            displayName: "Corvo Labs",
            organizationId: "fixture-org",
            type: "page",
            service: "linkedin",
            isDisconnected: false,
            isLocked: false,
            isQueuePaused: false,
          },
        ],
      };
    } else
      data = {
        account: {
          id: "account-fixture",
          organizations: [{ id: "fixture-org", name: "Fixture organization" }, ...(options.otherOrganization ? [{id:"other-org",name:"Other fixture organization"}] : [])],
        },
      };
    return new Response(JSON.stringify({ data }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, payloads, creates: () => creates };
}
async function review(
  f: Awaited<ReturnType<typeof fixture>>,
  ids = f.posts.slice(2),
) {
  return f.user.mutation(api.queueRelease.prepare, {
    brandId: "corvo",
    seriesId: f.seriesId,
    postIds: ids,
  });
}
describe("explicit reviewed queue execution", () => {
  it("queues eight reviewed backlog posts once, retaining two launch reservations and exact payload/account/dates", async () => {
    const f = await fixture();
    gates();
    const p = provider();
    const reviewId = await review(f);
    expect(p.fetch).not.toHaveBeenCalled();
    const packet = await f.user.query(api.queueRelease.latest, {
      brandId: "corvo",
      seriesId: f.seriesId,
    });
    expect(packet.rows.every((r) => r.status === "ready")).toBe(true);
    expect(packet.rows[0].payloadHash).toMatch(/^[a-f0-9]{64}$/);
    await f.user.action(internal.bufferLive.queueSelected, { reviewId });
    expect(p.creates()).toBe(8);
    expect(
      p.payloads.every(
        (p) => p.channelId === "fixture-page" && String(p.text).includes("42%"),
      ),
    ).toBe(true);
    expect(p.payloads.map((p) => p.dueAt)).toEqual(
      f.posts
        .slice(2)
        .map(
          (_, n) => `2030-10-07T16:${String(n + 2).padStart(2, "0")}:00.000Z`,
        ),
    );
    const final = await f.user.query(api.queueRelease.latest, {
      brandId: "corvo",
      seriesId: f.seriesId,
    });
    expect(final.review.status).toBe("complete");
    expect(
      final.rows.every((r) => r.status === "queued" && r.providerPostId),
    ).toBe(true);
    expect(
      (
        await f.t.run((ctx) => ctx.db.query("queueReservations").collect())
      ).every((r) => r.status === "reserved"),
    ).toBe(true);
    await f.user.action(internal.bufferLive.queueSelected, { reviewId });
    expect(p.creates()).toBe(8);
    await expect(f.user.mutation(api.publishing.updateContent, {
      postId: f.posts[2],
      expectedSaveVersion: (await f.user.query(api.publishing.getCalendarItem, { postId: f.posts[2] }))!.saveVersion, acknowledgeApprovalReset: true,
      content: "Edited after receipt",
    })).rejects.toThrow("SAVE_REFUSED_SENT");
    // Reproduce out-of-band drift to exercise the independent downstream check.
    await f.t.run(ctx => ctx.db.patch(f.posts[2], { content: "Edited after receipt" }));
    await f.user.mutation(api.publishing.setApproval, {
      postId: f.posts[2],
      approvalState: "approved",
    });
    const changed = await review(f, [f.posts[2]]);
    await f.user.action(internal.bufferLive.queueSelected, { reviewId: changed });
    expect(p.creates()).toBe(8);
  });
  it("reviews and sends eight posts beside a long history without reading it again for each", async () => {
    const f = await fixture(10, 10, true);
    gates();
    const p = provider();
    // Two hundred sends of about ten kilobytes each, to be compared with every post.
    for (let part = 0; part < 4; part++)
      await f.t.run(async (ctx) => {
        const [intent] = await ctx.db.query("v2PublishingIntents").take(1);
        for (let n = 0; n < 50; n++)
          await ctx.db.insert("v2PublishAttempts", {
            postId: intent.postId, intentId: intent._id, userId: "editor", providerId: "buffer", status: "permanent-failure",
            idempotencyKey: `old-${part}-${n}`, retryCount: 0, createdAt: Date.now(), updatedAt: Date.now(),
            submissionSnapshot: {
              postId: intent.postId, brandId: "corvo", channelId: "linkedin", title: "Old", content: `Old ${part} ${n}`, timezone: "UTC",
            },
            sanitizedResponse: { filler: "x".repeat(10_000) },
          });
      });
    const reviewId = await review(f);
    const read = () => f.user.query(api.queueRelease.latest, { brandId: "corvo", seriesId: f.seriesId });
    expect((await read()).rows.every((r) => r.status === "ready" && !r.staleReason)).toBe(true);
    await f.user.action(internal.bufferLive.queueSelected, { reviewId });
    expect(p.creates()).toBe(8);
  });
  it.each([
    ["with both a post and an error", (created: object) => ({ ...created, errors: [{ message: "sanitized field error" }] })],
    ["with a post whose id it could not return", () => ({
      data: { createPost: { post: { id: null, status: "scheduled" } } }, errors: [{ message: "sanitized", path: ["createPost", "post", "id"] }],
    })],
    ["with only an error from inside the new post", () => ({
      data: { createPost: null }, errors: [{ message: "sanitized", path: ["createPost", "post", "id"] }],
    })],
    ["with a timeout on the change itself", () => ({
      data: { createPost: null }, errors: [{ message: "upstream timeout", path: ["createPost"] }],
    })],
    ["with a client error from inside the new post", () => ({
      data: { createPost: null }, errors: [{ message: "sanitized", path: ["createPost", "post", "id"] }],
    }), 400],
    ["with an error that says nothing about where it happened", () => ({ errors: [{ message: "Something went wrong" }] })],
  ] as [string, (created: object) => object, number?][])("asks before repeating a send that Buffer answered %s", async (_, answered, status = 200) => {
    const f = await fixture(4);
    gates();
    const p = provider();
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const response = await answer(url, init);
      return String(init.body).includes("BufferCreatePost")
        ? Response.json(answered(await response.json()), { status }) : response;
    });
    const [first, second] = f.posts.slice(2);
    await f.user.action(internal.bufferLive.submit, { postId: first });
    expect(p.creates()).toBe(1);
    // Neither the same post nor another one with the same words goes out again.
    await f.user.action(internal.bufferLive.submit, { postId: first }).catch(() => null);
    expect(p.creates()).toBe(1);
    const read = (postId: typeof first) => f.t.run(async (ctx) => (await ctx.db.get(postId))!);
    await f.t.run(async (ctx) => ctx.db.patch(second, { content: (await ctx.db.get(first))!.content }));
    await f.user.mutation(api.publishing.setApproval, { postId: second, approvalState: "approved" });
    await f.user.mutation(api.bufferDestinations.pin, {
      postId: second, expectedVersion: socialReleaseVersion(await read(second)), identity: destinationIdentity(f.destination),
    });
    expect((await f.user.query(api.feed.detail, { id: second }))!.question).toMatchObject({ coming: true });
    expect(await f.user.action(internal.bufferLive.submit, { postId: second })).toMatchObject({ submitted: false, reason: expect.stringMatching(/already out or on its way/) });
    expect(p.creates()).toBe(1);
  });
  it("gives no place in the queue to a post that was published by hand", async () => {
    const f = await fixture(3);
    const [postId] = f.posts;
    const { seen } = (await f.user.query(api.feed.detail, { id: postId }))!;
    await f.user.mutation(api.feed.markPosted, { postId, seen: seen!, at: Date.now() - 60_000 });
    await expect(f.user.mutation(api.queuePlanning.reserve, { postId, seriesId: f.seriesId })).rejects.toThrow(/already published/);
    const plan = await f.user.query(api.queuePlanning.plan, { brandId: "corvo" });
    expect(plan.reservations.filter((row: { postId: string; status: string }) => row.postId === postId && row.status === "reserved")).toEqual([]);
  });
  it("lets nobody reserve places on an account that is linked for someone else", async () => {
    const f = await fixture(3);
    const reserve = () => f.user.mutation(api.queuePlanning.reserve, { postId: f.posts[2], seriesId: f.seriesId });
    const { organizationId, channelId } = f.destination;
    const other = f.t.withIdentity({ subject: "other" });
    await other.mutation(api.publishing.seedMvpWorkspace, {});
    const bind = (userId: string) => f.t.mutation(internal.linkedInHistory.bind, {
      userId, brandId: "corvo", organizationId, channelId, channelName: "fixture", kind: "page",
    });
    await bind("other");
    await expect(reserve()).rejects.toThrow(/Verify the destination/);
    await f.t.run(async (ctx) => ctx.db.delete((await ctx.db.query("linkedInAccounts").first())!._id));
    expect(await reserve()).toBeTruthy();
  });
  it("stops on an external queue-full race and holds untouched rows without retrying successful posts", async () => {
    const f = await fixture(5, 10);
    gates();
    const p = provider({ fullAt: 2 });
    const reviewId = await review(f);
    await f.user.action(internal.bufferLive.queueSelected, { reviewId });
    expect(p.creates()).toBe(2);
    const packet = await f.user.query(api.queueRelease.latest, {
      brandId: "corvo",
      seriesId: f.seriesId,
    });
    expect(packet.rows.map((r) => r.status)).toEqual([
      "queued",
      "held",
      "held",
    ]);
    expect(packet.review.status).toBe("stopped");
    const claims = await f.t.run((ctx) =>
      ctx.db.query("queueDispatchClaims").collect(),
    );
    expect(claims.map((c) => c.status)).toEqual(["confirmed", "released"]);
    expect(
      (await f.user.query(api.queuePlanning.plan, { brandId: "corvo" }))
        .projection.unknown,
    ).toBeTruthy();
    const remainingReview = await review(f, [f.posts[4]]);
    await f.user.action(internal.bufferLive.queueSelected, {
      reviewId: remainingReview,
    });
    expect(p.creates()).toBe(2);
    await f.user.action(internal.bufferLive.queueSelected, { reviewId });
    expect(p.creates()).toBe(2);
    await seedCapacity(f.t, "editor", "corvo", f.destination, 10);
    const freshReview = await review(f, f.posts.slice(3));
    const freshPacket = await f.user.query(api.queueRelease.latest, {
      brandId: "corvo",
      seriesId: f.seriesId,
    });
    expect(freshPacket.rows.map((r) => r.retry)).toEqual([true, false]);
    expect(freshPacket.rows.every((r) => r.status === "ready")).toBe(true);
    expect(p.creates()).toBe(2); // A fresh review alone never retries.
    await f.user.action(internal.bufferLive.queueSelected, {
      reviewId: freshReview,
    });
    expect(p.creates()).toBe(4);
    expect(p.payloads.map((payload) => payload.text)).toEqual([
      expect.stringContaining("Exact 42% body 2"),
      expect.stringContaining("Exact 42% body 3"),
      expect.stringContaining("Exact 42% body 3"),
      expect.stringContaining("Exact 42% body 4"),
    ]);
    await f.user.action(internal.bufferLive.queueSelected, {
      reviewId: freshReview,
    });
    expect(p.creates()).toBe(4);
  });
  it.each([
    "content",
    "schedule",
    "destination",
    "approval",
    "article",
    "capacity",
    "age",
    "expiry",
    "reservation",
  ])("rejects %s drift before any provider call", async (kind) => {
    const f = await fixture(3, 10);
    gates();
    const p = provider();
    const reviewId = await review(f);
    const postId = f.posts[2];
    if (kind === "content")
      await f.user.mutation(api.publishing.updateContent, {
        postId,
        expectedSaveVersion: (await f.user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion, acknowledgeApprovalReset: true,
        content: "Changed material body",
      });
    if (kind === "schedule")
      await f.user.mutation(api.publishing.reschedule, {
        postId,
        expectedSaveVersion: (await f.user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion,
        scheduledDate: "2030-10-08",
        scheduledTime: "09:00",
      });
    if (kind === "destination")
      await f.t.mutation(internal.bufferDestinations.record, {
        userId: "editor",
        brandId: "corvo",
        destination: { ...f.destination, channelId: "different-page" },
      });
    if (kind === "approval")
      await f.user.mutation(api.publishing.setApproval, {
        postId,
        approvalState: "unapproved",
      });
    if (kind === "article")
      await f.t.run((ctx) =>
        ctx.db.patch(f.article, { content: "Changed source article" }),
      );
    if (kind === "capacity")
      await seedCapacity(f.t, "editor", "corvo", f.destination);
    if (kind === "age")
      await f.t.run((ctx) =>
        ctx.db.patch(reviewId, { createdAt: Date.now() - 300001 }),
      );
    if (kind === "reservation")
      await f.user.mutation(api.queuePlanning.release, {
        reservationId: f.reservations[0],
      });
    if (kind === "expiry")
      await f.user.mutation(api.publishing.reschedule, {
        postId,
        expectedSaveVersion: (await f.user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion,
        scheduledDate: "2000-01-01",
        scheduledTime: "09:00",
      });
    const displayed = await f.user.query(api.queueRelease.latest, {
      brandId: "corvo",
      seriesId: f.seriesId,
    });
    expect(displayed?.stale).toBe(true);
    await f.user.action(internal.bufferLive.queueSelected, { reviewId });
    expect(p.fetch).not.toHaveBeenCalled();
    expect(
      await f.t.run((ctx) => ctx.db.query("v2PublishAttempts").collect()),
    ).toHaveLength(0);
  });
  it("rechecks after account discovery and before createPost", async () => {
    const f = await fixture(3);
    gates();
    let changed = false;
    const p = provider({
      beforeChannels: async () => {
        if (!changed) {
          changed = true;
          await expect(f.user.mutation(api.publishing.updateContent, {
            postId: f.posts[2],
            expectedSaveVersion: (await f.user.query(api.publishing.getCalendarItem, { postId: f.posts[2] }))!.saveVersion, acknowledgeApprovalReset: true,
            content: "Drift while account query was in flight",
          })).rejects.toThrow("SAVE_REFUSED_SENT");
          // Reproduce out-of-band drift to exercise the independent downstream check.
          await f.t.run(ctx => ctx.db.patch(f.posts[2], { content: "Drift while account query was in flight" }));
        }
      },
    });
    const reviewId = await review(f);
    await f.user.action(internal.bufferLive.queueSelected, { reviewId });
    expect(p.creates()).toBe(0);
    expect(
      (await f.t.run((ctx) => ctx.db.query("queueDispatchClaims").collect()))[0]
        .status,
    ).toBe("released");
  });
  it("does not send a row whose approval was withdrawn while the batch ran, also when it was approved again", async () => {
    const f = await fixture(5);
    gates();
    const [first, second] = f.posts.slice(2);
    let done = false;
    const p = provider({
      beforeChannels: async () => {
        if (done) return;
        done = true;
        for (const approvalState of ["unapproved", "approved"] as const)
          await f.user.mutation(api.publishing.setApproval, { postId: second, approvalState });
      },
    });
    await f.user.action(internal.bufferLive.queueSelected, { reviewId: await review(f) });
    const rows = await f.t.run((ctx) => ctx.db.query("queueReleaseRows").collect());
    expect(rows.find((row) => row.postId === first)).toMatchObject({ status: "queued" });
    expect(rows.find((row) => row.postId === second)?.status).not.toBe("queued");
    expect(p.payloads.map(({ text }) => text)).not.toContainEqual(expect.stringContaining("Exact 42% body 3."));
    // Reviewed again, with its account, it goes.
    const sent = p.creates();
    await f.user.mutation(api.bufferDestinations.pin, { postId: second, expectedVersion: socialReleaseVersion((await f.t.run((ctx) => ctx.db.get(second)))!), identity: destinationIdentity(f.destination) });
    await f.user.action(internal.bufferLive.queueSelected, { reviewId: await review(f, [second]) });
    expect(p.creates()).toBe(sent + 1);
  });

  it("does not send from a review that was made before withdrawals were kept", async () => {
    const f = await fixture(3);
    gates();
    const p = provider();
    const reviewId = await review(f);
    await f.t.run(async (ctx) => {
      for (const row of await ctx.db.query("queueReleaseRows").collect())
        await ctx.db.patch(row._id, { reviewVersion: row.reviewVersion.replace(/^2:/, "") });
    });
    await f.user.action(internal.bufferLive.queueSelected, { reviewId });
    expect(p.creates()).toBe(0);
  });

  it("can release a post again after a look-alike stopped it and the owner said it is another post", async () => {
    const f = await fixture(3);
    gates();
    await f.t.mutation(internal.linkedInHistory.bind, {
      userId: "editor", brandId: "corvo", organizationId: "fixture-org", channelId: "fixture-page", channelName: "fixture", kind: "page",
    });
    const postId = f.posts[2];
    let imported = false;
    const p = provider({
      // The import lands after the claim, and before Buffer is asked to create anything.
      beforeChannels: async () => {
        if (imported) return;
        imported = true;
        const text = (await f.t.run((ctx) => ctx.db.get(postId)))!.content;
        await f.t.run((ctx) => ctx.db.insert("linkedInPosts", {
          userId: "editor", brandId: "corvo", organizationId: "fixture-org", channelId: "fixture-page", providerPostId: "hand",
          origin: "linkedin", text, sentAt: Date.now() - 86_400_000, links: [], linksPending: false,
        }));
      },
    });
    await f.user.action(internal.bufferLive.queueSelected, { reviewId: await review(f) });
    expect(p.creates()).toBe(0);
    const { question, status, need } = (await f.user.query(api.feed.detail, { id: postId }))!;
    expect([status, need]).toEqual(["failed", "answer"]);
    // Still stopped until somebody answers.
    await f.user.action(internal.bufferLive.queueSelected, { reviewId: await review(f) });
    expect(p.creates()).toBe(0);
    await f.user.mutation(api.feed.keepSeparate, { postId, publishedId: question!.id, seen: question!.seen });
    await f.user.action(internal.bufferLive.queueSelected, { reviewId: await review(f) });
    expect(p.creates()).toBe(1);
    expect(await f.user.query(api.feed.detail, { id: postId })).toMatchObject({ status: "in-buffer" });
  });
  it("serializes concurrent single/batch allocation and cannot borrow unselected reserved slots", async () => {
    const f = await fixture(4, 3);
    const reviewId = await review(f, [f.posts[2]]);
    const begin = await f.t.mutation(internal.queueRelease.begin, {
      reviewId,
      userId: "editor",
      runId: "fixture-run",
    });
    expect(begin.execute).toBe(true);
    const rowId = begin.rowIds[0];
    const results = await Promise.all([
      f.t.mutation(internal.publishing.claimBufferSubmission, {
        postId: f.posts[2],
        userId: "editor",
        reviewRowId: rowId,
        runId: "fixture-run",
      }),
      f.t.mutation(internal.publishing.claimBufferSubmission, {
        postId: f.posts[3],
        userId: "editor",
      }),
    ]);
    expect(results.filter((r) => r.eligible)).toHaveLength(1);
    expect(
      await f.t.run((ctx) => ctx.db.query("queueDispatchClaims").collect()),
    ).toHaveLength(1);
    expect(
      (await f.user.query(api.queuePlanning.plan, { brandId: "corvo" }))
        .projection.availableForBacklog,
    ).toBe(0);
  });
  it("retains ambiguous allocation, blocks edited-intent retry, and recovers read-only confirmed IDs without another create", async () => {
    const f = await fixture(4);
    gates();
    const p = provider({ ambiguousAt: 1 });
    const reviewId = await review(f);
    await f.user.action(internal.bufferLive.queueSelected, { reviewId });
    expect(p.creates()).toBe(1);
    const claims = await f.t.run((ctx) =>
      ctx.db.query("queueDispatchClaims").collect(),
    );
    expect(claims[0].status).toBe("uncertain");
    await expect(f.user.mutation(api.publishing.updateContent, {
      postId: f.posts[2],
      expectedSaveVersion: (await f.user.query(api.publishing.getCalendarItem, { postId: f.posts[2] }))!.saveVersion, acknowledgeApprovalReset: true,
      content: "Changed after uncertainty",
    })).rejects.toThrow("SAVE_REFUSED_SENT");
    // Reproduce out-of-band drift to exercise the independent downstream check.
    await f.t.run(ctx => ctx.db.patch(f.posts[2], { content: "Changed after uncertainty" }));
    await f.user.mutation(api.publishing.setApproval, {
      postId: f.posts[2],
      approvalState: "approved",
    });
    await f.user.action(internal.bufferLive.submit, {
      postId: f.posts[2],
      retry: true,
    });
    expect(p.creates()).toBe(1);
    const newReview = await review(f, [f.posts[2]]);
    expect(
      (
        await f.user.query(api.queueRelease.latest, {
          brandId: "corvo",
          seriesId: f.seriesId,
        })
      ).rows[0].status,
    ).toBe("held");
    await f.user.action(internal.bufferLive.queueSelected, { reviewId: newReview });
    expect(p.creates()).toBe(1);
  });
  it("retains accepted ID when persistence fails and never replays createPost", async () => {
    const f = await fixture(3);
    gates();
    const p = provider();
    let rejected = false;
    const ctx = {
      runQuery: (
        ref: Parameters<typeof f.t.query>[0],
        args: Record<string, unknown>,
      ) => f.t.query(ref, args),
      runMutation: async (
        ref: Parameters<typeof f.t.mutation>[0],
        args: Record<string, unknown>,
      ) => {
        if (
          getFunctionName(ref) === "publishing:recordBufferSubmitResult" &&
          !rejected
        ) {
          rejected = true;
          throw new Error("Sanitized persistence interruption");
        }
        return f.t.mutation(ref, args);
      },
    };
    const result = await executeBufferSubmit(
      ctx as never,
      { postId: f.posts[2] },
      "editor",
    );
    expect(result.submitted).toBe(false);
    expect(result.providerPostId).toBe("external-fixture-1");
    const claims = await f.t.run((ctx) =>
      ctx.db.query("queueDispatchClaims").collect(),
    );
    expect(claims[0]).toMatchObject({
      status: "uncertain",
      providerPostId: "external-fixture-1",
    });
    await f.user.action(internal.bufferLive.submit, { postId: f.posts[2] });
    expect(p.creates()).toBe(1);
    const restored = await f.t.query(internal.bufferDelivery.refreshContext, {
      postId: f.posts[2],
      userId: "editor",
    });
    expect(restored.providerPostId).toBe("external-fixture-1");
    const state = restored._id;

    await f.t.mutation(internal.publishing.recordBufferStatusRefresh, {
      providerStateId: state,
      postId: f.posts[2],
      providerPostId: "external-fixture-1",
      expectedAttemptId: claims[0].attemptId,
      ok: true,
      providerStateStatus: "queued",
      sanitizedResponse: { status: "scheduled" },
    });
    expect((await f.t.run((ctx) => ctx.db.get(claims[0]._id)))!.status).toBe(
      "confirmed",
    );
    await f.t.mutation(internal.publishing.recordBufferStatusRefresh, {
      providerStateId: state,
      postId: f.posts[2],
      providerPostId: "external-fixture-1",
      expectedAttemptId: claims[0].attemptId,
      ok: true,
      providerStateStatus: "published",
      sanitizedResponse: { publishedAt: "2030-10-07T16:02:00Z" },
    });
    expect((await f.t.run((ctx) => ctx.db.get(claims[0]._id)))!.status).toBe(
      "released",
    );
    expect(p.creates()).toBe(1);
  });
  it("uses only explicitly selected launch reservations and keeps the rest reserved", async () => {
    const f = await fixture(3, 3);
    gates();
    const p = provider();
    const id = await review(f, [...f.posts]);
    await f.user.action(internal.bufferLive.queueSelected, { reviewId: id });
    expect(p.creates()).toBe(3);
    expect(
      (
        await f.t.run((ctx) => ctx.db.query("queueReservations").collect())
      ).every((r) => r.status === "consumed"),
    ).toBe(true);
    expect(
      (
        await f.user.query(api.queueRelease.latest, {
          brandId: "corvo",
          seriesId: f.seriesId,
        })
      ).review.status,
    ).toBe("complete");
  });
  it("honors a confirmed per-day ceiling and exposes dated/unknown evidence without sends", async () => {
    const f = await fixture(3);
    gates();
    const p = provider();
    await f.user.mutation(api.queuePlanning.confirmConstraint, {
      brandId: "corvo",
      identity: destinationIdentity(f.destination),
      channelLimit: 10,
      organizationLimit: 10,
      dailyLimit: 2,
      evidence: "Sanitized confirmed daily ceiling",
    });
    const id = await review(f);
    const packet = await f.user.query(api.queueRelease.latest, {
      brandId: "corvo",
      seriesId: f.seriesId,
    });
    expect(packet.rows[0].reason).toContain("daily");
    await f.user.action(internal.bufferLive.queueSelected, { reviewId: id });
    expect(p.fetch).not.toHaveBeenCalled();
  });
  it("recovers an interrupted pending claim with no blind create, and rejects foreign release IDs", async () => {
    const f = await fixture(3);
    gates();
    const p = provider();
    const id = await review(f);
    const start = await f.t.mutation(internal.queueRelease.begin, {
      reviewId: id,
      userId: "editor",
      runId: "first-run",
    });
    const claimed = await f.t.mutation(
      internal.publishing.claimBufferSubmission,
      {
        postId: f.posts[2],
        userId: "editor",
        reviewRowId: start.rowIds[0],
        runId: "first-run",
      },
    );
    expect(claimed.eligible).toBe(true);
    await f.t.run((ctx) => ctx.db.patch(id, { claimedUntil: Date.now() - 1 }));
    await f.user.action(internal.bufferLive.queueSelected, { reviewId: id });
    expect(p.fetch).not.toHaveBeenCalled();
    const packet = await f.user.query(api.queueRelease.latest, {
      brandId: "corvo",
      seriesId: f.seriesId,
    });
    expect(packet.rows[0].status).toBe("needs-review");
    expect(
      (await f.t.run((ctx) => ctx.db.query("queueDispatchClaims").collect()))[0]
        .status,
    ).toBe("active");
    const other = f.t.withIdentity({ subject: "other" });
    await expect(
      other.action(internal.bufferLive.queueSelected, { reviewId: id }),
    ).rejects.toThrow(/not found/);
  });
  it("resumes from confirmed receipts and dispatches only untouched reviewed rows", async () => {
    const f = await fixture(4);
    gates();
    const p = provider();
    const id = await review(f);
    const begin = await f.t.mutation(internal.queueRelease.begin, {
      reviewId: id,
      userId: "editor",
      runId: "interrupted-run",
    });
    const claimed = await f.t.mutation(
      internal.publishing.claimBufferSubmission,
      {
        postId: f.posts[2],
        userId: "editor",
        reviewRowId: begin.rowIds[0],
        runId: "interrupted-run",
      },
    );
    if (!claimed.eligible) throw new Error("fixture claim held");
    const { expectedDestination, idempotencyKey, ...snapshot } =
      claimed.submission;
    void expectedDestination;
    void idempotencyKey;
    await f.t.mutation(internal.publishing.recordBufferSubmitResult, {
      postId: f.posts[2],
      userId: "editor",
      intentId: claimed.intentId,
      brandId: "corvo",
      attemptId: claimed.attemptId,
      idempotencyKey: claimed.idempotencyKey,
      retryCount: claimed.retryCount,
      submissionSnapshot: snapshot,
      ok: true,
      status: "success",
      providerStateStatus: "queued",
      providerPostId: "external-before-crash",
      sanitizedResponse: { status: "scheduled" },
    });
    await f.t.run((ctx) => ctx.db.patch(id, { claimedUntil: Date.now() - 1 }));
    await f.user.action(internal.bufferLive.queueSelected, { reviewId: id });
    expect(p.creates()).toBe(1);
    const packet = await f.user.query(api.queueRelease.latest, {
      brandId: "corvo",
      seriesId: f.seriesId,
    });
    expect(packet.rows.map((r) => r.providerPostId)).toEqual([
      "external-before-crash",
      "external-fixture-1",
    ]);
    expect(packet.review.status).toBe("complete");
  });
  it.each(["shared", "independent"])(
    "coordinates %s organization capacity across users and different channels",
    async (isolation) => {
      const f = await fixture(1, 1);
      await f.user.mutation(api.queuePlanning.release, {
        reservationId: f.reservations[0],
      });
      const other = f.t.withIdentity({ subject: "second" });
      await other.mutation(api.publishing.seedMvpWorkspace, {});
      const d = {
        ...f.destination,
        channelId: "second-channel",
        organizationId:
          isolation === "shared"
            ? f.destination.organizationId
            : "independent-org",
      };
      await f.t.mutation(internal.bufferDestinations.record, {
        userId: "second",
        brandId: "corvo",
        destination: d,
      });
      await seedCapacity(f.t, "second", "corvo", d, 1);
      const postId = (
        await other.mutation(api.publishing.createPostWithIntent, {
          brandId: "corvo",
          channelId: "linkedin",
          title: "Second channel",
          content: "Separate future copy",
          scheduledDate: "2030-10-07",
          scheduledTime: "10:00",
          timezone: "America/Los_Angeles",
        })
      ).postId;
      await other.mutation(api.publishing.setApproval, {
        postId,
        approvalState: "approved",
      });
      await other.mutation(api.bufferDestinations.pin, {
        postId,
        identity: destinationIdentity(d),
        expectedVersion: socialReleaseVersion(
          (await f.t.run((ctx) => ctx.db.get(postId)))!,
        ),
      });
      const claims = await Promise.all([
        f.t.mutation(internal.publishing.claimBufferSubmission, {
          postId: f.posts[0],
          userId: "editor",
        }),
        f.t.mutation(internal.publishing.claimBufferSubmission, {
          postId,
          userId: "second",
        }),
      ]);
      expect(claims.filter((c) => c.eligible)).toHaveLength(
        isolation === "shared" ? 1 : 2,
      );
      if (isolation === "independent") {
        for (const u of [f.user, other]) {
          const plan = await u.query(api.queuePlanning.plan, {
            brandId: "corvo",
          });
          expect(plan.projection.unknown).toBeFalsy();
          expect(plan.projection.availableForBacklog).toBe(0);
        }
      }
    },
  );
  it.each(["gate", "validation", "mock", "draft"])(
    "never reports %s as real queued delivery",
    async (kind) => {
      const f = await fixture(3);
      gates();
      if (kind === "gate") vi.stubEnv("BUFFER_LIVE_SUBMISSION", "off");
      if (kind === "validation")
        vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", "off");
      const p = provider({ mockId: kind === "mock", draft: kind === "draft" });
      const reviewId = await review(f);
      await f.user.action(internal.bufferLive.queueSelected, { reviewId });
      const packet = await f.user.query(api.queueRelease.latest, {
        brandId: "corvo",
        seriesId: f.seriesId,
      });
      expect(packet.rows[0].status).not.toBe("queued");
      if (kind === "gate" || kind === "validation")
        expect(p.fetch).not.toHaveBeenCalled();
      else expect(p.creates()).toBe(1);
    },
  );
});

it("preparing a packet never silently reviews a destination", async () => {
  const f = await fixture(1);
  await f.t.run((ctx) =>
    ctx.db.patch(f.posts[0], { destinationReview: undefined }),
  );
  await f.user.mutation(api.queueRelease.prepare, {
    brandId: "corvo",
    postIds: f.posts,
  });
  const packet = await f.user.query(api.queueRelease.latest, {
    brandId: "corvo",
  });
  expect(packet.rows[0]).toMatchObject({ status: "held" });
  expect(
    (await f.t.run((ctx) => ctx.db.get(f.posts[0])))!.destinationReview,
  ).toBeUndefined();
});
it("retains uncertain Buffer receipts even when an identifier resembles a mock", async () => {
  const f = await fixture(1);
  const claim = await f.t.mutation(internal.publishing.claimBufferSubmission, {
    postId: f.posts[0],
    userId: "editor",
  });
  await f.t.run((ctx) =>
    ctx.db.patch(claim.attemptId, {
      status: "ambiguous",
      providerPostId: "mock-untrusted-response",
    }),
  );
  expect(
    await f.t.query(internal.publishing.getBufferSubmissionContext, {
      postId: f.posts[0],
      userId: "editor",
      retry: true,
    }),
  ).toMatchObject({ eligible: false });
});
it("rejects rescheduling after a pending dispatch without changing dates or approval", async () => {
  const f = await fixture(1);
  await f.t.mutation(internal.publishing.claimBufferSubmission, {
    postId: f.posts[0],
    userId: "editor",
  });
  const before = await f.t.run((ctx) => ctx.db.get(f.posts[0]));
  await expect(
    f.user.mutation(api.publishing.reschedule, {
      postId: f.posts[0],
      expectedSaveVersion: (await f.user.query(api.publishing.getCalendarItem, { postId: f.posts[0] }))!.saveVersion,
      scheduledDate: "2031-01-01",
      scheduledTime: "10:00",
    }),
  ).rejects.toThrow(/receipt|uncertain|pending/i);
  expect(await f.t.run((ctx) => ctx.db.get(f.posts[0]))).toEqual(before);
});

it.each(["needs-review", "executing"] as const)(
  "recovers only executing receipts while preserving an explicit %s hold",
  async (status) => {
    const f = await fixture(1);
    const reviewId = await review(f, f.posts);
    const begin = await f.t.mutation(internal.queueRelease.begin, {
      reviewId,
      userId: "editor",
      runId: "interrupted",
    });
    const claim = await f.t.mutation(
      internal.publishing.claimBufferSubmission,
      {
        postId: f.posts[0],
        userId: "editor",
        reviewRowId: begin.rowIds[0],
        runId: "interrupted",
      },
    );
    if (!claim.eligible) throw new Error("Fixture held");
    await f.t.run(async (ctx) => {
      await ctx.db.patch(claim.attemptId, {
        status: "success",
        providerPostId: "accepted-before-interruption",
        observedDeliveryStatus: "queued",
      });
      await ctx.db.patch(begin.rowIds[0], {
        status,
        reason:
          status === "needs-review" ? "Changed while in flight" : undefined,
      });
      await ctx.db.patch(reviewId, { claimedUntil: 1 });
    });
    const next = await f.t.mutation(internal.queueRelease.begin, {
      reviewId,
      userId: "editor",
      runId: "resume",
    });
    const row = await f.t.run((ctx) => ctx.db.get(begin.rowIds[0]));
    expect(row!.status).toBe(
      status === "executing" ? "queued" : "needs-review",
    );
    expect(next.execute).toBe(status === "executing");
  },
);
it.each([
  { scheduledDate: "2000-01-01", scheduledTime: "09:00", timezone: "UTC" },
  { scheduledDate: "2030-02-30", scheduledTime: "09:00", timezone: "UTC" },
  { scheduledDate: "2030-10-07", scheduledTime: "09:00", timezone: "Bad/Zone" },
])(
  "holds an invalid or expired exact schedule with no daily limit (%j)",
  async (schedule) => {
    const f = await fixture(1);
    await f.t.run((ctx) => ctx.db.patch(f.posts[0], schedule));
    const packetId = await review(f, f.posts);
    const packet = await f.user.query(api.queueRelease.latest, {
      brandId: "corvo",
      seriesId: f.seriesId,
    });
    expect(packet.review._id).toBe(packetId);
    expect(packet.rows[0].status).toBe("held");
    expect(
      await f.t.run((ctx) => ctx.db.query("v2PublishAttempts").collect()),
    ).toHaveLength(0);
  },
);
it.each([1, 2, 3])(
  "releases a claim when a %s request budget runs out before create, without uncertainty or automatic retry",
  async (remaining) => {
    const f = await fixture(1);
    gates();
    const p = provider({ otherOrganization: remaining === 3 });
    const ctx = {
      runQuery: (
        ref: Parameters<typeof f.t.query>[0],
        args: Record<string, unknown>,
      ) => f.t.query(ref, args),
      runMutation: (
        ref: Parameters<typeof f.t.mutation>[0],
        args: Record<string, unknown>,
      ) => f.t.mutation(ref, args),
    };
    const result = await executeBufferSubmit(
      ctx as never,
      { postId: f.posts[0] },
      "editor",
      { remaining },
    );
    expect(result.submitted).toBe(false);
    expect(p.creates()).toBe(0);
    const attempts = await f.t.run((ctx) =>
      ctx.db.query("v2PublishAttempts").collect(),
    );
    expect(attempts[0].status).toBe("retryable-failure");
    expect(
      (await f.t.run((ctx) => ctx.db.query("queueDispatchClaims").collect()))[0]
        .status,
    ).toBe("released");
    expect(attempts[0].sanitizedResponse.dispatched).toBe(false);
  },
);

it("keeps an in-flight editorial hold during subsequent read-only receipt refresh", async () => {
  const f = await fixture(1);
  gates();
  const p = provider();
  const reviewId = await review(f, f.posts);
  await f.user.action(internal.bufferLive.queueSelected, { reviewId });
  const packet = await f.user.query(api.queueRelease.latest, {
    brandId: "corvo",
    seriesId: f.seriesId,
  });
  const row = packet.rows[0];
  await f.t.run((ctx) =>
    ctx.db.patch(row._id, {
      status: "needs-review",
      reason: "Editorial drift requires operator review",
    }),
  );
  const state = await f.t.query(internal.bufferDelivery.refreshContext, {
    postId: f.posts[0],
    userId: "editor",
  });
  await f.t.mutation(internal.publishing.recordBufferStatusRefresh, {
    providerStateId: state._id,
    postId: f.posts[0],
    providerStateStatus: "queued",
    providerPostId: row.providerPostId,
    ok: true,
  });
  expect(await f.t.run((ctx) => ctx.db.get(row._id))).toMatchObject({
    status: "needs-review",
    reason: "Editorial drift requires operator review",
    providerPostId: row.providerPostId,
  });
  expect(p.creates()).toBe(1);
});

it("reviews five independent LinkedIn parts and sends only the first to mocked Buffer", async () => {
  const { t, user, destination } = await fixture(0);
  const { attachSequencePart } = await import("../series");
  const seriesId = await user.mutation(api.series.create, {
    brandId: "corvo",
    title: "Parts",
    kind: "sequence",
  });
  const postIds = [];
  for (let n = 1; n <= 5; n++) {
    const { postId } = await user.mutation(
      api.publishing.createPostWithIntent,
      {
        brandId: "corvo",
        channelId: "linkedin",
        title: "Part " + n,
        content: "Independent post " + n,
        scheduledDate: "2030-10-0" + n,
        scheduledTime: "09:00",
        timezone: "UTC",
      },
    );
    postIds.push(postId);
    await t.run((ctx) =>
      attachSequencePart(ctx, "editor", seriesId, "part-" + n, postId),
    );
    await user.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });
    await user.mutation(api.bufferDestinations.pin, {
      postId,
      expectedVersion: socialReleaseVersion(
        (await t.run((ctx) => ctx.db.get(postId)))!,
      ),
      identity: destinationIdentity(destination),
    });
    expect(
      (await user.query(api.articleDependencies.details, { postId })).hold,
    ).toBeNull();
  }
  const plan = await user.query(api.queuePlanning.plan, {
    brandId: "corvo",
    seriesId,
  });
  expect(plan.candidates.map((row) => row.hold)).toEqual(Array(5).fill(null));
  await user.mutation(api.seriesReview.select, {
    seriesId,
    postIds,
    expectedRevision: 0,
  });
  await user.mutation(api.seriesReview.prepare, {
    seriesId,
    expectedRevision: 1,
  });
  const packet = await user.query(api.seriesReview.packet, { seriesId });
  expect(packet.rows).toHaveLength(5);
  for (const row of packet.rows) expect(row.snapshot.holds).toEqual([]);
  await user.mutation(api.queuePlanning.reserve, {
    seriesId,
    postId: postIds[4],
  });
  gates();
  const mock = provider();
  const reviewId = await user.mutation(api.queueRelease.prepare, {
    brandId: "corvo",
    seriesId,
    postIds: [postIds[0]],
  });
  await user.action(internal.bufferLive.queueSelected, { reviewId });
  expect(mock.payloads).toMatchObject([{ text: "Independent post 1" }]);
});
