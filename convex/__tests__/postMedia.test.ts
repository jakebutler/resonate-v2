import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import sharp from "sharp";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { socialReleaseVersion } from "../../lib/socialPayload";
import { postMediaVersion } from "../../lib/postMedia";
const modules = import.meta.glob("../**/*.ts");
async function fixture(channelId: "linkedin" | "corvo-blog" = "linkedin") {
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
    },
  );
  const version = async () =>
    (await user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion;
  const image = await sharp({
    create: { width: 24, height: 16, channels: 3, background: "green" },
  })
    .png()
    .toBuffer();
  const upload = async (bytes: Uint8Array = image) => {
    const ticket = await user.mutation(api.postMedia.generateUploadUrl, {
      postId,
    });
    const storageId = await t.run((ctx) =>
      ctx.storage.store(new Blob([new Uint8Array(bytes)])),
    );
    return { ...ticket, storageId };
  };
  const add = async (bytes?: Uint8Array) => {
    const { uploadId, storageId } = await upload(bytes);
    return user.action(api.postMediaActions.add, {
      postId,
      uploadId,
      storageId,
      fileName: "garden.png",
      expectedSaveVersion: await version(),
      acknowledgeApprovalReset: true,
    });
  };
  return { t, user, postId, intentId, version, image, upload, add };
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
it.each(["anonymous", "other", "viewer"])(
  "denies %s every media operation and file access",
  async (actor) => {
    const f = await fixture();
    await f.add();
    const pending = await f.upload();
    const row = (
      await f.user.query(api.postMedia.list, { postId: f.postId })
    )[0];
    if (actor === "viewer")
      await f.t.run(async (ctx) => {
        const member = await ctx.db
          .query("v2BrandMemberships")
          .withIndex("by_user", (q) => q.eq("userId", "media-editor"))
          .filter((q) => q.eq(q.field("brandId"), "corvo"))
          .first();
        await ctx.db.patch(member!._id, { role: "viewer" });
      });
    const user =
      actor === "anonymous"
        ? f.t
        : actor === "other"
          ? f.t.withIdentity({ subject: "stranger" })
          : f.user;
    const save = { postId: f.postId, expectedSaveVersion: "stale" };
    await expect(
      user.query(api.postMedia.list, { postId: f.postId }),
    ).rejects.toThrow();
    await expect(
      user.query(api.v2Storage.getFileUrl, {
        fileId: row.storageId,
        postId: f.postId,
      }),
    ).rejects.toThrow();
    await expect(
      user.mutation(api.postMedia.generateUploadUrl, { postId: f.postId }),
    ).rejects.toThrow();
    await expect(
      user.mutation(api.postMedia.remove, { ...save, mediaId: row._id }),
    ).rejects.toThrow();
    await expect(
      user.mutation(api.postMedia.reorder, { ...save, mediaIds: [row._id] }),
    ).rejects.toThrow();
    await expect(
      user.mutation(api.postMedia.setAltText, {
        ...save,
        mediaId: row._id,
        altText: "Other",
      }),
    ).rejects.toThrow();
    await expect(
      user.mutation(api.postMedia.setDecorative, {
        ...save,
        mediaId: row._id,
        decorative: true,
      }),
    ).rejects.toThrow();
    await expect(
      user.action(api.postMediaActions.add, {
        ...save,
        uploadId: pending.uploadId,
        storageId: row.storageId,
        fileName: "garden.png",
      }),
    ).rejects.toThrow();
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
it.each([
  "media",
  "upload",
  "hero",
  "legacy-hero",
  "legacy-files",
  "reference",
  "version",
  "export",
])("refuses hostile %s IDs before reading or deleting bytes", async (kind) => {
  const f = await fixture();
  await f.add();
  const row = (await f.user.query(api.postMedia.list, { postId: f.postId }))[0];
  const { uploadId, storageId } = await f.upload();
  await f.t.run(async (ctx) => {
    if (kind === "media") {
      const { _id, _creationTime, ...fields } = row;
      void _id;
      void _creationTime;
      const { url, ...saved } = fields;
      void url;
      await ctx.db.insert("postMedia", {
        ...saved,
        storageId,
        userId: "someone-else",
      });
    }
    if (kind === "upload")
      await ctx.db.insert("v2StorageUploads", {
        storageId,
        userId: "someone-else",
        brandId: "corvo",
        sha256: "invented",
        bytes: 1,
        contentType: "image/png",
        fileName: "garden.png",
        createdAt: 1,
      });
    if (kind === "hero")
      await ctx.db.patch(f.postId, { heroImageStorageId: storageId });
    if (kind.startsWith("legacy"))
      await ctx.db.insert("posts", {
        userId: "someone-else",
        type: "blog",
        content: "Invented legacy garden",
        status: "draft",
        createdAt: 1,
        updatedAt: 1,
        ...(kind === "legacy-hero"
          ? { heroImageId: storageId }
          : { fileIds: [storageId] }),
      });
    if (kind === "reference")
      await ctx.db.insert("v2VisualReferences", {
        brandId: "corvo",
        storageId,
        sha256: "invented",
        byteLength: 1,
        contentType: "image/png",
        fileName: "garden.png",
        kind: "upload",
        seedAssetKey: null,
        article: null,
        approvalProvenance: null,
        sourceDocumentSha256: null,
        sourceRecord: "Invented",
        historicalProvider: null,
        historicalModelId: null,
        uploadedBy: "someone-else",
        createdAt: 1,
      });
    if (kind === "version" || kind === "export") {
      const profileId = await ctx.db.insert("v2VisualProfiles", {
        brandId: "corvo",
        createdBy: "someone-else",
        createdAt: 1,
        updatedAt: 1,
      });
      const profileRevisionId = await ctx.db.insert(
        "v2VisualProfileRevisions",
        {
          profileId,
          brandId: "corvo",
          revision: 1,
          artDirection: "Garden",
          palette: [],
          mascotGuidance: "None",
          compositionGuidance: "Garden",
          textPolicy: "None",
          heroChartPolicy: "None",
          referenceBindings: [],
          defaultRoute: null,
          seedId: null,
          createdBy: "someone-else",
          createdAt: 1,
        },
      );
      // Invented visual ownership with a complete stored input snapshot.
      const input = {
        article: { title: "Garden", content: "Garden", signature: "invented" },
        pins: {
          profileRevisionId,
          referenceIds: [],
          lessonIds: [],
          postExceptionId: null,
        },
        references: [],
        scene: null,
        planId: null,
        parentVersionId: null,
        parentStorageId: null,
        prompt: "Invented garden",
        feedback: null,
        provider: null,
        model: null,
        size: "small",
        outputFormat: "png" as const,
      };
      const attemptId = await ctx.db.insert("v2VisualAttempts", {
        userId: "someone-else",
        brandId: "corvo",
        postId: f.postId,
        stage: "generation",
        operationKey: "invented",
        inputSignature: "invented",
        input,
        status: "completed",
        createdAt: 1,
        updatedAt: 1,
      });
      const planId = await ctx.db.insert("v2VisualPlans", {
        userId: "someone-else",
        brandId: "corvo",
        postId: f.postId,
        attemptId,
        input,
        scenes: [],
        status: "complete",
        reasons: [],
        createdAt: 1,
      });
      await ctx.db.insert("v2VisualVersions", {
        userId: "someone-else",
        brandId: "corvo",
        postId: f.postId,
        attemptId,
        planId,
        parentVersionId: null,
        feedback: null,
        input,
        storageId: kind === "version" ? storageId : row.storageId,
        ...(kind === "export" ? { exportStorageId: storageId } : {}),
        sha256: "invented",
        contentType: "image/png",
        width: 24,
        height: 16,
        bytes: 1,
        provider: "invented",
        model: "invented",
        createdAt: 1,
      });
    }
  });
  const before = await f.t.run((ctx) => ctx.db.query("postMedia").collect());
  await expect(
    f.user.action(api.postMediaActions.add, {
      postId: f.postId,
      uploadId,
      storageId,
      fileName: "garden.png",
      expectedSaveVersion: await f.version(),
    }),
  ).rejects.toThrow(/owned/);
  await f.t.run(async (ctx) => {
    expect(await ctx.db.query("postMedia").collect()).toEqual(before);
    expect(await ctx.storage.get(storageId)).not.toBeNull();
    expect((await ctx.db.get(uploadId))!.storageId).toBeUndefined();
  });
});
it("claims a storage ID once across concurrent attachment and replay, even after removal", async () => {
  const f = await fixture();
  const ticket = await f.user.mutation(api.postMedia.generateUploadUrl, {
    postId: f.postId,
  });
  const second = await f.user.mutation(api.postMedia.generateUploadUrl, {
    postId: f.postId,
  });
  const storageId = await f.t.run((ctx) =>
    ctx.storage.store(new Blob([new Uint8Array(f.image)])),
  );
  const first = { ...ticket, storageId };
  const args = {
    postId: f.postId,
    storageId: first.storageId,
    fileName: "garden.png",
    expectedSaveVersion: await f.version(),
  };
  const results = await Promise.allSettled([
    f.user.action(api.postMediaActions.add, {
      ...args,
      uploadId: first.uploadId,
    }),
    f.user.action(api.postMediaActions.add, {
      ...args,
      uploadId: second.uploadId,
    }),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const row = (await f.user.query(api.postMedia.list, { postId: f.postId }))[0];
  await expect(
    f.user.action(api.postMediaActions.add, {
      ...args,
      uploadId: first.uploadId,
      expectedSaveVersion: await f.version(),
    }),
  ).rejects.toThrow();
  await f.user.mutation(api.postMedia.remove, {
    postId: f.postId,
    mediaId: row._id,
    expectedSaveVersion: await f.version(),
  });
  await expect(
    f.user.action(api.postMediaActions.add, {
      ...args,
      uploadId: first.uploadId,
      expectedSaveVersion: await f.version(),
    }),
  ).rejects.toThrow();
});
it.each(["claim", "queued"])(
  "uses the text save refusal for %s media changes",
  async (kind) => {
    const f = await fixture();
    await f.add();
    const row = (
      await f.user.query(api.postMedia.list, { postId: f.postId })
    )[0];
    const pending = await f.upload();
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
        f.user.mutation(api.postMedia.generateUploadUrl, { postId: f.postId }),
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
      () =>
        f.user.action(api.postMediaActions.add, {
          ...save,
          uploadId: pending.uploadId,
          storageId: pending.storageId,
          fileName: "garden.png",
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
it("requires the current save version and explicit approval reset before attachment", async () => {
  const f = await fixture();
  const upload = await f.upload();
  await f.t.run(async (ctx) => {
    await ctx.db.patch(f.postId, { approvalState: "approved" });
    await ctx.db.patch(f.intentId, { approvalState: "approved" });
  });
  const args = {
    postId: f.postId,
    uploadId: upload.uploadId,
    storageId: upload.storageId,
    fileName: "garden.png",
  };
  await expect(
    f.user.action(api.postMediaActions.add, {
      ...args,
      expectedSaveVersion: "stale",
      acknowledgeApprovalReset: true,
    }),
  ).rejects.toThrow(/SAVE_REFUSED_STALE/);
  await expect(
    f.user.action(api.postMediaActions.add, {
      ...args,
      expectedSaveVersion: await f.version(),
    }),
  ).rejects.toThrow(/SAVE_NEEDS_ACKNOWLEDGEMENT/);
  await f.t.run(async (ctx) => {
    expect(await ctx.db.query("postMedia").collect()).toEqual([]);
    expect((await ctx.db.get(upload.uploadId))!.storageId).toBeUndefined();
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
    await f.add(bytes);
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
