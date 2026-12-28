import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import sharp from "sharp";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { socialReleaseVersion } from "../../lib/socialPayload";
import { postMediaVersion } from "../../lib/postMedia";
const modules = import.meta.glob("../**/*.ts");
async function fixture(channelId: "linkedin" | "corvo-blog" = "linkedin", scheduled = false) {
  const t = convexTest(schema, modules),
    user = t.withIdentity({ subject: "media-editor" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const { postId, intentId } = await user.mutation(
    api.publishing.createPostWithIntent,
    {
      brandId: "corvo",
      channelId,
      title: "Garden",
      content: "Invented garden notes.",
      ...(scheduled ? { scheduledDate: "2030-10-07", scheduledTime: "09:00", timezone: "UTC" } : {}),
    },
  );
  const version = async () =>
    (await user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion;
  const image = await sharp({
    create: { width: 24, height: 16, channels: 3, background: "green" },
  })
    .png()
    .toBuffer();
  const request = (bytes: Uint8Array = image, headers: Record<string, string> = {}) => ({
    method: "POST", headers: { Authorization: "Bearer invented", "Content-Type": "image/png", ...headers },
    body: new Uint8Array(bytes),
  });
  const path = (acknowledge = true) => `/post-media?${new URLSearchParams({ postId, fileName: "garden.png", acknowledgeApprovalReset: String(acknowledge) })}`;
  const add = async (bytes?: Uint8Array, contentType = "image/png") => {
    const response = await user.fetch(path(), request(bytes, { "Content-Type": contentType }));
    const result = await response.json();
    if (!response.ok) throw new Error(`${result.code}: ${result.message}`);
    return result;
  };
  return { t, user, postId, intentId, version, image, request, path, add };
}
it("preserves the golden text-only approval and derives ordered media identity", () => {
  expect(socialReleaseVersion({ title: "Garden", content: "Notes" })).toBe(
    '["Garden","Notes",null,null,null]',
  );
  const rows = [
    { order: 0, sha256: "abc", decorative: false, altText: "Garden" },
  ];
  expect(
    socialReleaseVersion({
      title: "Garden",
      content: "Notes",
      mediaVersion: postMediaVersion(rows),
    }),
  ).not.toBe(socialReleaseVersion({ title: "Garden", content: "Notes" }));
  expect(postMediaVersion([])).toBeUndefined();
});
it("stores, lists, reorders, describes and removes files, clearing approvals and preserving Buffer cache", async () => {
  const f = await fixture();
  await f.add();
  await f.add();
  let rows = await f.user.query(api.postMedia.list, { postId: f.postId });
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    width: 24,
    height: 16,
    contentType: "image/png",
    fileName: "garden.png",
    decorative: false,
  });
  expect(rows[0].url).toBeTruthy();
  for (const operation of ["reorder", "alt", "decorative", "remove"]) {
    await f.t.run(async (ctx) => {
      await ctx.db.patch(f.postId, { approvalState: "approved" });
      await ctx.db.patch(f.intentId, { approvalState: "approved" });
      await ctx.db.patch(rows[0]._id, {
        bufferAssetId: "invented-asset",
        bufferUploadedAt: 1,
      });
    });
    const save = {
      postId: f.postId,
      expectedSaveVersion: await f.version(),
      acknowledgeApprovalReset: true,
    };
    if (operation === "reorder")
      await f.user.mutation(api.postMedia.reorder, {
        ...save,
        mediaIds: rows.map((r) => r._id).reverse(),
      });
    if (operation === "alt")
      await f.user.mutation(api.postMedia.setAltText, {
        ...save,
        mediaId: rows[0]._id,
        altText: "Green garden",
        altTextSource: "author",
      });
    if (operation === "decorative")
      await f.user.mutation(api.postMedia.setDecorative, {
        ...save,
        mediaId: rows[0]._id,
        decorative: true,
      });
    if (operation === "remove")
      await f.user.mutation(api.postMedia.remove, {
        ...save,
        mediaId: rows[0]._id,
      });
    await f.t.run(async (ctx) => {
      expect((await ctx.db.get(f.postId))!.approvalState).toBe("unapproved");
      expect((await ctx.db.get(f.intentId))!.approvalState).toBe("unapproved");
      if (operation !== "remove")
        expect(await ctx.db.get(rows[0]._id)).toMatchObject({
          bufferAssetId: "invented-asset",
          bufferUploadedAt: 1,
        });
    });
  }
  rows = await f.user.query(api.postMedia.list, { postId: f.postId });
  await f.user.mutation(api.postMedia.remove, {
    postId: f.postId,
    mediaId: rows[0]._id,
    expectedSaveVersion: await f.version(),
  });
  await f.t.run(async (ctx) => {
    expect((await ctx.db.get(f.postId))!.mediaVersion).toBeUndefined();
  });
});
it.each(["anonymous", "other", "viewer"].flatMap(actor => ["list", "open", "remove", "reorder", "alt", "decorative", "http"].map(operation => [actor, operation])))(
  "access denial: %s %s",
  async (actor, operation) => {
    const f = await fixture();
    await f.add();
    const row = (await f.user.query(api.postMedia.list, { postId: f.postId }))[0];
    const save = { postId: f.postId, expectedSaveVersion: await f.version() };
    if (actor === "viewer") await f.t.run(async ctx => {
      const member = await ctx.db.query("v2BrandMemberships").withIndex("by_user_and_brand", q => q.eq("userId", "media-editor").eq("brandId", "corvo")).unique();
      await ctx.db.patch(member!._id, { role: "viewer" });
    });
    const user = actor === "anonymous" ? f.t : actor === "other" ? f.t.withIdentity({ subject: "stranger" }) : f.user;
    const error = actor === "anonymous" ? /UNAUTHORIZED/ : actor === "other" ? /POST_ACCESS_DENIED/ : /POST_EDITOR_REQUIRED/;
    if (operation === "http") {
      const response = await user.fetch(f.path(), f.request());
      expect(response.status).toBe(actor === "anonymous" ? 401 : 403);
      expect((await response.json()).code).toMatch(error);
    } else {
      const call = operation === "list" ? user.query(api.postMedia.list, { postId: f.postId })
        : operation === "open" ? user.query(api.v2Storage.getFileUrl, { fileId: row.storageId, postId: f.postId })
        : operation === "remove" ? user.mutation(api.postMedia.remove, { ...save, mediaId: row._id })
        : operation === "reorder" ? user.mutation(api.postMedia.reorder, { ...save, mediaIds: [row._id] })
        : operation === "alt" ? user.mutation(api.postMedia.setAltText, { ...save, mediaId: row._id, altText: "Invented garden" })
        : user.mutation(api.postMedia.setDecorative, { ...save, mediaId: row._id, decorative: true });
      await expect(call).rejects.toThrow(error);
    }
  },
);
it("refuses wrong and partial reorder lists without changes", async () => {
  const f = await fixture();
  await f.add();
  await f.add();
  const rows = await f.user.query(api.postMedia.list, { postId: f.postId });
  for (const mediaIds of [[], [rows[0]._id], [rows[0]._id, rows[0]._id]])
    await expect(
      f.user.mutation(api.postMedia.reorder, {
        postId: f.postId,
        mediaIds,
        expectedSaveVersion: await f.version(),
      }),
    ).rejects.toThrow();
  expect(await f.user.query(api.postMedia.list, { postId: f.postId })).toEqual(
    rows,
  );
});
it.each(["nonimage", "truncated", "oversize"])(
  "rejects %s without a row",
  async (kind) => {
    const f = await fixture();
    const bytes =
      kind === "nonimage"
        ? new TextEncoder().encode("not an image")
        : kind === "oversize"
          ? new Uint8Array(11_000_000)
          : f.image.subarray(0, f.image.length - 20);
    await expect(f.add(bytes)).rejects.toThrow();
    expect(
      await f.user.query(api.postMedia.list, { postId: f.postId }),
    ).toEqual([]);
  },
);
it("rejects image 21 and blog media", async () => {
  const f = await fixture();
  for (let i = 0; i < 20; i++) await f.add();
  await expect(f.add()).rejects.toThrow(/20/);
  expect(
    await f.user.query(api.postMedia.list, { postId: f.postId }),
  ).toHaveLength(20);
  const blog = await fixture("corvo-blog");
  await expect(blog.add()).rejects.toThrow(/LinkedIn/);
});
it("clears approval on add and deletes media with its post", async () => {
  const f = await fixture();
  await f.t.run(async (ctx) => {
    await ctx.db.patch(f.postId, { approvalState: "approved" });
    await ctx.db.patch(f.intentId, { approvalState: "approved" });
  });
  await f.add();
  const row = (await f.user.query(api.postMedia.list, { postId: f.postId }))[0];
  await f.t.run(async (ctx) => {
    expect((await ctx.db.get(f.postId))!.approvalState).toBe("unapproved");
  });
  await f.user.mutation(api.publishing.deletePost, { postId: f.postId });
  await f.t.run(async (ctx) => {
    expect(await ctx.db.get(row._id)).toBeNull();
    expect(await ctx.storage.get(row.storageId)).toBeNull();
  });
});
it("refuses media at the shared Buffer claim before an attempt exists", async () => {
  const f = await fixture();
  await f.add();
  const result = await f.t.mutation(internal.publishing.claimBufferSubmission, {
    postId: f.postId,
    userId: "media-editor",
  });
  expect(result).toMatchObject({
    eligible: false,
    reason: expect.stringMatching(/media/i),
  });
  await f.t.run(async (ctx) => {
    expect(await ctx.db.query("v2PublishAttempts").collect()).toEqual([]);
  });
});
it.each(["claim", "queued"])(
  "uses the text save refusal for %s media changes",
  async (kind) => {
    const f = await fixture();
    await f.add();
    const row = (
      await f.user.query(api.postMedia.list, { postId: f.postId })
    )[0];
    await f.t.run(async (ctx) => {
      if (kind === "claim")
        await ctx.db.patch(f.intentId, {
          activeBufferClaimKey: "invented-claim",
        });
      else
        await ctx.db.insert("v2ProviderStates", {
          postId: f.postId,
          intentId: f.intentId,
          providerId: "buffer",
          status: "queued",
          providerPostId: "invented-receipt",
          createdAt: 1,
          updatedAt: 1,
        });
    });
    const save = { postId: f.postId, expectedSaveVersion: await f.version() };
    const before = await f.t.run(async (ctx) => ({
      post: await ctx.db.get(f.postId),
      media: await ctx.db.query("postMedia").collect(),
      intent: await ctx.db.get(f.intentId),
    }));
    for (const call of [
      () =>
        f.user.mutation(api.publishing.updateContent, {
          ...save,
          content: "Changed garden",
        }),
      () =>
        f.user.mutation(api.postMedia.remove, { ...save, mediaId: row._id }),
      () =>
        f.user.mutation(api.postMedia.reorder, {
          ...save,
          mediaIds: [row._id],
        }),
      () =>
        f.user.mutation(api.postMedia.setAltText, {
          ...save,
          mediaId: row._id,
          altText: "Garden",
        }),
      () =>
        f.user.mutation(api.postMedia.setDecorative, {
          ...save,
          mediaId: row._id,
          decorative: true,
        }),

    ])
      await expect(call()).rejects.toThrow(/SAVE_REFUSED_SENT/);
    expect(
      await f.t.run(async (ctx) => ({
        post: await ctx.db.get(f.postId),
        media: await ctx.db.query("postMedia").collect(),
        intent: await ctx.db.get(f.intentId),
      })),
    ).toEqual(before);
  },
);
it("does not allow media to become a blog hero through generic storage access", async () => {
  const f = await fixture();
  await f.add();
  const row = (await f.user.query(api.postMedia.list, { postId: f.postId }))[0];
  const blog = await f.user.mutation(api.publishing.createPostWithIntent, {
    brandId: "corvo",
    channelId: "corvo-blog",
    title: "Invented garden",
    content: "Invented garden article",
  });
  const expectedSaveVersion = (await f.user.query(
    api.publishing.getCalendarItem,
    { postId: blog.postId },
  ))!.saveVersion;
  await expect(
    f.user.mutation(api.publishing.updateBlogMetadata, {
      postId: blog.postId,
      expectedSaveVersion,
      metadata: { heroImageStorageId: row.storageId },
    }),
  ).rejects.toThrow(/media/i);
});
it("requires approval acknowledgement for upload but no save version", async () => {
  const f = await fixture();
  await f.t.run(async ctx => {
    await ctx.db.patch(f.postId, { approvalState: "approved" });
    await ctx.db.patch(f.intentId, { approvalState: "approved" });
  });
  const response = await f.user.fetch(f.path(false), f.request());
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: "SAVE_NEEDS_ACKNOWLEDGEMENT" });
  await f.add();
  await f.t.run(async ctx => {
    expect((await ctx.db.get(f.postId))!.approvalState).toBe("unapproved");
    expect((await ctx.db.get(f.intentId))!.approvalState).toBe("unapproved");
  });
});
it.each(["jpeg", "webp"] as const)(
  "detects actual %s bytes and oriented dimensions despite the file name",
  async (format) => {
    const f = await fixture();
    const image = sharp({
      create: { width: 24, height: 16, channels: 3, background: "green" },
    });
    const bytes = await (
      format === "jpeg"
        ? image.jpeg().withMetadata({ orientation: 6 })
        : image.webp()
    ).toBuffer();
    await f.add(bytes, `image/${format}`);
    const row = (
      await f.user.query(api.postMedia.list, { postId: f.postId })
    )[0];
    expect(row).toMatchObject({
      contentType: `image/${format}`,
      width: format === "jpeg" ? 16 : 24,
      height: format === "jpeg" ? 24 : 16,
    });
  },
);
it("serves readable CORS preflight and authentication failures", async () => {
  const f = await fixture();
  const preflight = await f.t.fetch("/post-media", { method: "OPTIONS", headers: { Origin: "https://invented.invalid", "Access-Control-Request-Headers": "authorization,content-type" } });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("Access-Control-Allow-Headers")).toBe("Authorization, Content-Type");
  for (const headers of [{}, { Authorization: "Bearer invalid" }]) {
    const response = await f.t.fetch(f.path(), { method: "POST", headers, body: new Uint8Array(f.image) });
    expect(response.status).toBe(401);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await response.json()).toMatchObject({ code: "UNAUTHORIZED" });
  }
});
it.each(["declared", "actual", "renamed", "truncated"])("cleans up %s HTTP refusals and preserves successful storage", async kind => {
  const f = await fixture();
  const bytes = kind === "actual" ? new Uint8Array(10_000_001) : kind === "renamed" ? new TextEncoder().encode("Invented non-image") : kind === "truncated" ? f.image.subarray(0, f.image.length - 20) : f.image;
  const headers = kind === "declared" ? { "Content-Length": "10000001" } : {};
  const response = await f.user.fetch(f.path(), f.request(bytes, headers));
  expect(response.status).toBe(kind === "declared" || kind === "actual" ? 413 : 400);
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  await f.t.run(async ctx => {
    expect(await ctx.db.query("postMedia").collect()).toEqual([]);
    expect(await ctx.db.system.query("_storage").collect()).toEqual([]);
  });
  await f.add();
  await f.t.run(async ctx => {
    const rows = await ctx.db.query("postMedia").collect();
    expect(rows).toHaveLength(1);
    expect((await ctx.storage.get(rows[0].storageId))!.type).toBe("image/png");
  });
});
it("serializes concurrent image 20 and 21 without a stale append or orphan", async () => {
  const f = await fixture();
  for (let i = 0; i < 19; i++) await f.add();
  const results = await Promise.all([f.user.fetch(f.path(), f.request()), f.user.fetch(f.path(), f.request())]);
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  await f.t.run(async ctx => {
    expect(await ctx.db.query("postMedia").collect()).toHaveLength(20);
    expect(await ctx.db.system.query("_storage").collect()).toHaveLength(20);
  });
});
it("refuses HTTP upload while a post is being sent", async () => {
  const f = await fixture();
  await f.t.run(ctx => ctx.db.patch(f.intentId, { activeBufferClaimKey: "invented" }));
  const response = await f.user.fetch(f.path(), f.request());
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: "SAVE_REFUSED_SENT" });
  await f.t.run(async ctx => { expect(await ctx.db.system.query("_storage").collect()).toEqual([]); });
});
it("rejects APNG with acTL before IDAT even when sharp reports no pages", async () => {
  const { inspectPostImage } = await import("../postMediaActions");
  const f = await fixture();
  const bytes = Buffer.concat([f.image.subarray(0, 33), Buffer.from([0,0,0,8,97,99,84,76,0,0,0,2,0,0,0,0,0,0,0,0]), f.image.subarray(33)]);
  await expect(inspectPostImage(bytes)).rejects.toThrow(/MEDIA_ANIMATED/);
});
it("refuses an animated WebP and says why", async () => {
  const { inspectPostImage } = await import("../postMediaActions");
  const bytes = await sharp(Buffer.alloc(8 * 16 * 3, 90).fill(200, 0, 8 * 8 * 3), { raw: { width: 8, height: 16, channels: 3, pageHeight: 8 } }).webp({ loop: 0, delay: [100, 100] }).toBuffer();
  expect((await sharp(bytes).metadata()).pages).toBe(2);
  await expect(inspectPostImage(bytes)).rejects.toMatchObject({ data: { code: "MEDIA_ANIMATED" } });
});
it.each(["", "application/octet-stream", "text/html"])("stores the detected type when the browser reports %j", async type => {
  const f = await fixture();
  await f.add(undefined, type);
  await f.t.run(async ctx => {
    const [row] = await ctx.db.query("postMedia").collect();
    expect(row.contentType).toBe("image/png");
    expect((await ctx.storage.get(row.storageId))!.type).toBe("image/png");
  });
});
it("checks access before it looks at the file", async () => {
  const f = await fixture();
  const response = await f.t.withIdentity({ subject: "someone-else" }).fetch(f.path(), f.request(new TextEncoder().encode("Invented non-image")));
  expect(response.status).toBe(403);
  expect((await response.json()).code).not.toBe("MEDIA_UNREADABLE");
});
it("revalidateBufferClaim refuses media rows even with the cached version missing", async () => {
  const f = await fixture();
  await f.add();
  const attemptId = await f.t.run(async ctx => {
    await ctx.db.patch(f.postId, { mediaVersion: undefined });
    return ctx.db.insert("v2PublishAttempts", { userId: "media-editor", postId: f.postId, intentId: f.intentId, providerId: "buffer", status: "pending", retryCount: 0, sanitizedResponse: null, submissionSnapshot: { postId: f.postId, brandId: "corvo", channelId: "linkedin", title: "Invented", content: "Invented", timezone: "UTC" }, idempotencyKey: "invented", createdAt: 1, updatedAt: 1 });
  });
  expect(await f.t.mutation(internal.publishing.revalidateBufferClaim, { attemptId, userId: "media-editor" })).toMatch(/media/);
});
it("invalidates a stored destination review, persisted queue pin and series packet through real functions", async () => {
  const { destinationIdentity } = await import("../../lib/bufferContracts");
  const { accountReviewCurrent } = await import("../bufferSubmissionChecks");
  const { releasePin } = await import("../queueDispatch");
  const { queueCapacity } = await import("../queuePlanning");
  const { buildReviewed } = await import("../publishReview");
  const f = await fixture();
  const destination = { channelId: "invented-page", organizationId: "invented-org", displayName: "Corvo Labs", handle: "corvo-labs-us", accountType: "page", disconnected: false, locked: false, queuePaused: false, flagsVerified: true, firstComment: { value: "supported" as const, source: "operator-confirmed" as const, checkedAt: Date.now(), evidence: "Invented capability" }, checkedAt: Date.now() };
  await f.t.mutation(internal.bufferDestinations.record, { userId: "media-editor", brandId: "corvo", destination });
  const post = (await f.t.run(ctx => ctx.db.get(f.postId)))!;
  await f.user.mutation(api.bufferDestinations.pin, { postId: f.postId, expectedVersion: socialReleaseVersion(post), identity: destinationIdentity(destination) });
  const original = await f.t.run(async ctx => {
    const p = (await ctx.db.get(f.postId))!;
    expect(accountReviewCurrent(p, destination)).toBe(true);
    return { pin: await releasePin(ctx, p, await queueCapacity(ctx, p)), reviewed: await buildReviewed(ctx, p) };
  });
  const article = await f.user.mutation(api.publishing.createPostWithIntent, { brandId: "corvo", channelId: "corvo-blog", title: "Invented article", content: "Invented gardening notes." });
  const seriesId = await f.user.mutation(api.series.create, { brandId: "corvo", title: "Invented garden series" });
  await f.user.mutation(api.series.attach, { seriesId, key: "garden", articlePostId: article.postId, companionPostIds: [f.postId] });
  await f.user.mutation(api.seriesReview.select, { seriesId, postIds: [f.postId], expectedRevision: 0 });
  await f.user.mutation(api.seriesReview.prepare, { seriesId, expectedRevision: 1 });
  expect((await f.user.query(api.seriesReview.packet, { seriesId })).stale).toBe(false);
  await f.add();
  await f.t.run(async ctx => {
    const p = (await ctx.db.get(f.postId))!;
    expect(p.destinationReview).toBeDefined();
    expect(accountReviewCurrent(p, destination)).toBe(false);
    expect((await releasePin(ctx, p, await queueCapacity(ctx, p))).version).not.toBe(original.pin.version);
    expect(await buildReviewed(ctx, p)).not.toBe(original.reviewed);
  });
  const packet = await f.user.query(api.seriesReview.packet, { seriesId });
  expect(packet.stale).toBe(true);
  expect(packet.rows[0].staleReason).toMatch(/Content or editorial metadata changed/);
});
it("makes a review of a ready post out of date after an image upload", async () => {
  const { seedCapacity } = await import("../../test-support/queueCapacityFixture");
  const { destinationIdentity } = await import("../../lib/bufferContracts");
  const { buildReviewed } = await import("../publishReview");
  const f = await fixture("linkedin", true);
  const destination = { channelId: "invented-page", organizationId: "invented-org", displayName: "Corvo Labs", handle: "corvo-labs-us", accountType: "page", disconnected: false, locked: false, queuePaused: false, flagsVerified: true, firstComment: { value: "supported" as const, source: "operator-confirmed" as const, checkedAt: Date.now(), evidence: "Invented" }, checkedAt: Date.now() };
  await f.t.mutation(internal.bufferDestinations.record, { userId: "media-editor", brandId: "corvo", destination });
  await seedCapacity(f.t, "media-editor", "corvo", destination);
  await f.user.mutation(api.publishing.setApproval, { postId: f.postId, approvalState: "approved" });
  const post = (await f.t.run(ctx => ctx.db.get(f.postId)))!;
  await f.user.mutation(api.bufferDestinations.pin, { postId: f.postId, expectedVersion: socialReleaseVersion(post), identity: destinationIdentity(destination) });
  const send = () => f.t.query(internal.publishing.getBufferSubmissionContext, { postId: f.postId, userId: "media-editor" });
  const review = () => f.t.run(async (ctx) => buildReviewed(ctx, (await ctx.db.get(f.postId))!));
  expect(await send()).toMatchObject({ eligible: true });
  const before = await review();
  await f.add();
  expect(await send()).toMatchObject({ eligible: false, reason: expect.stringMatching(/Schedule review/) });
  const after = await review();
  expect(Object.keys(JSON.parse(after)).filter((part) => JSON.parse(before)[part] !== JSON.parse(after)[part])).toContain("media");
});
it("names the archive as the reason when an archived post gets an image", async () => {
  const f = await fixture();
  await f.user.mutation(api.postArchive.archive, { postId: f.postId });
  const response = await f.user.fetch(f.path(false), f.request());
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ code: "POST_ARCHIVED", message: "This post is archived. Restore it before continuing." });
});
it.each(["access", "sending", "approval", "uncertain"])("handles %s changes between validation and attach safely", async kind => {
  const { uploadPostMedia } = await import("../http");
  const f = await fixture();
  await f.user.action(async ctx => {
    const runAction = ctx.runAction;
    const runMutation = ctx.runMutation;
    const response = await uploadPostMedia._handler({ ...ctx,
      runAction: async (...args: Parameters<typeof runAction>) => {
        const result = await runAction(...args);
        await f.t.run(async dbctx => {
          if (kind === "access") await dbctx.db.patch(f.postId, { userId: "stranger" });
          if (kind === "sending") await dbctx.db.patch(f.intentId, { activeBufferClaimKey: "invented" });
          if (kind === "approval") await dbctx.db.patch(f.intentId, { approvalState: "approved" });
        });
        return result;
      },
      runMutation: async (...args: Parameters<typeof runMutation>) => {
        const result = await runMutation(...args);
        if (kind === "uncertain" && result && "mediaId" in result) throw new Error("Invented lost response");
        return result;
      },
    }, new Request(`https://invented.invalid${f.path(false)}`, f.request()));
    expect(response.status).toBe(kind === "access" ? 403 : kind === "uncertain" ? 500 : 409);
    return null;
  });
  await f.t.run(async ctx => {
    expect(await ctx.db.query("postMedia").collect()).toHaveLength(kind === "uncertain" ? 1 : 0);
    expect(await ctx.db.system.query("_storage").collect()).toHaveLength(kind === "uncertain" ? 1 : 0);
  });
});
it("refuses a truncated JPEG", async () => {
  const { inspectPostImage } = await import("../postMediaActions");
  const bytes = await sharp({ create: { width: 24, height: 16, channels: 3, background: "green" } }).jpeg().toBuffer();
  await expect(inspectPostImage(bytes.subarray(0, bytes.length - 50))).rejects.toThrow(/MEDIA_UNREADABLE/);
});

test.each([
  ["jpeg", 4000, 3000], ["png", 4000, 3000], ["webp", 4032, 3024], ["jpeg", 6000, 6000],
] as const)("accepts a phone-sized %s of %i by %i pixels", async (format, width, height) => {
  const { inspectPostImage } = await import("../postMediaActions");
  const bytes = new Uint8Array(await sharp({ create: { width, height, channels: 3, background: "#345" } }).toFormat(format).toBuffer());
  await expect(inspectPostImage(bytes)).resolves.toMatchObject({ width, height });
});
test.each([
  ["jpeg", 6100, 6000, /6100 × 6000 pixels.*36 megapixels/], ["png", 6000, 4100, /24 megapixels/], ["webp", 4200, 3100, /12 megapixels/], ["png", 20_001, 10, /20,000 pixels a side/],
] as const)("refuses an oversized %s of %i by %i pixels and says why", async (format, width, height, message) => {
  const { inspectPostImage } = await import("../postMediaActions");
  const bytes = new Uint8Array(await sharp({ create: { width, height, channels: 3, background: "#345" } }).toFormat(format).toBuffer());
  await expect(inspectPostImage(bytes)).rejects.toMatchObject({ data: { code: "MEDIA_TOO_MANY_PIXELS", message: expect.stringMatching(message) } });
});

it("reports the version each upload started from, so an editor can tell someone else changed the post", async () => {
  const f = await fixture();
  const shown = await f.version();
  const first = await f.add();
  expect(first.previousSaveVersion).toBe(shown);
  expect(first.saveVersion).toBe(await f.version());
  // Another tab describes the image while this editor still holds first.saveVersion.
  await f.user.mutation(api.postMedia.setAltText, { postId: f.postId, mediaId: first.mediaId, altText: "Other tab", expectedSaveVersion: first.saveVersion });
  const second = await f.add();
  expect(second.previousSaveVersion).not.toBe(first.saveVersion);
  await expect(f.user.mutation(api.postMedia.setAltText, { postId: f.postId, mediaId: first.mediaId, altText: "Mine", expectedSaveVersion: first.saveVersion })).rejects.toThrow("This post has changed");
});
