import { afterEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { postMediaVersion } from "../../lib/postMedia";
import { sha256 } from "../queueDispatch";
import { attachSequencePart } from "../series";
import { ARCHIVED_MESSAGE } from "../seriesArchive";
import { confirmFixture, receipt } from "./helpers/confirm.fixture";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function fixture(count = 2) {
  const f = await confirmFixture();
  const { t, postId, userId, brandId } = f;
  const rows = await t.run(async ({ db, storage }) => {
    for (let i = count - 1; i >= 0; i--) {
      const bytes = "image-" + i;
      const storageId = await storage.store(new Blob([bytes]));
      await db.insert("postMedia", {
        userId,
        brandId,
        postId,
        order: i,
        storageId,
        kind: "image",
        sha256: await sha256(bytes),
        bytes: bytes.length,
        contentType: "image/png",
        fileName: "Photo " + i + ".jpg",
        width: 20,
        height: 10,
        decorative: i === 1,
        altText: "Cloud " + i,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
    const images = (await db.query("postMedia").collect()).sort(
      (a, b) => a.order - b.order,
    );
    await db.patch(postId, { mediaVersion: postMediaVersion(images) });
    return images;
  });
  const media = {
    uploads: 0,
    polls: 0,
    valid: true,
    upload: async (id: string) =>
      Response.json({ id, status: "ready", type: "image" }),
    poll: (id: string) => ({ id, status: "ready", type: "image" }),
  };
  const previews = (await f.read()).preview?.media;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const headers = new Headers(init.headers);
    media.valid &&=
      init.method === "POST" &&
      init.redirect === "error" &&
      headers.has("Authorization");
    if (!body.query) {
      const index =
        previews?.findIndex((item) => item.thumbnailUrl === body.url) ?? -1;
      media.valid &&=
        new URL(url).hostname === "uploads.buffer.com" &&
        headers.get("Prefer") === "wait=30" &&
        body.metadata.organizationId === f.destination.organizationId &&
        body.metadata.filename.endsWith(".png") &&
        index >= 0;
      media.uploads++;
      return media.upload("image-" + index);
    }
    media.valid &&= new URL(url).hostname === "api.buffer.com";
    if (body.query.includes("assets(")) {
      media.polls++;
      media.valid &&=
        body.variables.input.organizationId === f.destination.organizationId;
      return Response.json({
        data: {
          assets: {
            edges: body.variables.input.ids.map((id: string) => ({
              node: media.poll(id),
            })),
          },
        },
      });
    }
    return f.fetch(url, init);
  });
  const reviewed = (await f.read()).reviewed!;
  const send = () => f.confirm(reviewed);
  const noClaim = async () => {
    const state = await f.state();
    expect(
      state.attempts.length + state.claims.length + f.service.creates.length,
    ).toBe(0);
    expect(state.intent.activeBufferClaimKey).toBeUndefined();
  };
  return { ...f, rows, media, reviewed, send, noClaim };
}

it("previews ordered images for editors, never for viewers", async () => {
  const f = await fixture();
  const read = await f.read();
  expect(read.checks.find((c) => c.id === "media")?.result).toBe("pass");
  const items = read.preview!.media!;
  expect(items.every((item) => !!item.thumbnailUrl)).toBe(true);
  expect(
    items.map(({ id, fileName, altText, decorative, width, height }) => [
      id,
      fileName,
      altText,
      decorative,
      width,
      height,
    ]),
  ).toEqual(
    f.rows.map((row) => [
      row._id,
      row.fileName,
      row.altText,
      row.decorative,
      row.width,
      row.height,
    ]),
  );
  await f.t.run(({ db }) => db.patch(f.membership._id, { role: "viewer" }));
  expect((await f.read()).preview).toBeUndefined();
  expect((await f.send()).outcome).toBe("refused");
  expect(f.media.uploads).toBe(0);
});
it.each(["missing", "size", "description", "hash", "count", "post version"])(
  "blocks invalid media at readiness and claim: %s",
  async (kind) => {
    const f = await fixture(kind === "count" ? 21 : 2);
    await f.t.run(async ({ db, storage }) => {
      const row = f.rows[0];
      if (kind === "missing") await storage.delete(row.storageId);
      if (kind === "description") await db.patch(row._id, { altText: " " });
      if (kind === "size") await db.patch(row._id, { bytes: 10_000_001 });
      if (kind === "hash")
        await db.patch(row._id, { sha256: f.rows[1].sha256 });
      await db.patch(f.postId, {
        mediaVersion:
          kind === "post version"
            ? undefined
            : postMediaVersion(await db.query("postMedia").collect()),
      });
    });
    const read = await f.read();
    expect(read.checks.find((c) => c.id === "media")?.result).toBe("fail");
    expect(read.ready).toBe(false);
    if (f.reviewed) expect((await f.send()).sentence).toMatch(/media|image/i);
    expect(f.media.uploads).toBe(0);
    await f.noClaim();
  },
);
it.each(["order", "alt", "file", "delete"])(
  "identifies changed media despite stale post field: %s",
  async (kind) => {
    const f = await fixture();
    await f.t.run(async ({ db }) => {
      const [a, b] = f.rows;
      if (kind === "order") {
        await db.patch(a._id, { order: 1 });
        await db.patch(b._id, { order: 0 });
      }
      if (kind === "alt") await db.patch(a._id, { altText: "Sky" });
      if (kind === "file") await db.patch(a._id, { storageId: b.storageId });
      if (kind === "delete") await db.delete(a._id);
    });
    expect(await f.send()).toMatchObject({
      outcome: "stale-review",
      changed: ["media"],
      sentence: expect.stringMatching(/media/),
    });
    expect(f.media.uploads).toBe(0);
    await f.noClaim();
  },
);
it("only Schedule review can upload or claim, including Queue and explicit retry", async () => {
  const f = await fixture();
  const { postId, brandId, userId } = f;
  for (const retry of [true, false]) {
    const result = await f.user.action(internal.bufferLive.submit, {
      postId,
      retry,
    });
    expect(result.reason).toMatch(/Schedule review/);
  }
  const reviewId = await f.user.mutation(api.queueRelease.prepare, {
    brandId,
    postIds: [postId],
  });
  expect(
    (await f.user.action(internal.bufferLive.queueSelected, { reviewId })).reason,
  ).toMatch(/Schedule review/);
  expect(
    (
      await f.t.mutation(internal.publishing.claimBufferSubmission, {
        postId,
        userId,
        reviewed: f.reviewed,
      })
    ).eligible,
  ).toBe(false);
  expect(f.media.uploads + f.fetch.mock.calls.length).toBe(0);
  await f.noClaim();
});

it("creates exactly one ordered twenty-image post with immutable media evidence", async () => {
  const f = await fixture(20);
  const outcomes = await Promise.all([f.send(), f.send()]);
  expect(outcomes.filter((x) => x.outcome === "scheduled")).toHaveLength(1);
  expect(f.media.valid).toBe(true);
  expect(f.service.creates).toHaveLength(1);
  const create = f.service.creates[0] as Record<string, unknown>;
  expect(create.assets).toEqual(
    f.rows.map((r, i) => ({
      image: {
        id: "image-" + i,
        ...(r.decorative ? {} : { metadata: { altText: r.altText } }),
      },
    })),
  );
  expect(create).not.toHaveProperty("linkAttachment");
  expect(create).not.toHaveProperty("metadata.linkedin.linkAttachment");
  const { attempts, post, intent, claims } = await f.state();
  expect(attempts).toHaveLength(1);
  expect(claims).toHaveLength(1);
  expect(post.approvedMediaVersion).toEqual(postMediaVersion(f.rows));
  expect(intent.approvedMediaVersion).toEqual(post.mediaVersion);
  expect(
    attempts[0].submissionSnapshot.media?.map((item) => [
      item.sha256,
      item.bufferAssetId,
    ]),
  ).toEqual(f.rows.map((r, i) => [r.sha256, "image-" + i]));
});
it("preserves the complete text-only create request byte for byte", async () => {
  const f = await confirmFixture();
  await f.t.run(async ({ db }) => {
    await db.patch(f.postId, { linkedinFirstComment: undefined });
  });
  const read = await f.read();
  expect(read.preview).not.toHaveProperty("media");
  expect((await f.confirm(read.reviewed)).outcome).toBe("scheduled");
  const body = f.fetch.mock.calls
    .map(([, init]) => String(init?.body))
    .find((b) => b.includes("BufferCreatePost"));
  expect(
    body ===
      JSON.stringify({
        query: `mutation BufferCreatePost($input: CreatePostInput!) {
        createPost(input: $input) {
          ... on PostActionSuccess {
            post { id channelId status dueAt shareMode }
          }
          ... on MutationError {
            message
          }
        }
      }`,
        variables: {
          input: {
            channelId: f.destination.channelId,
            text: "An update\n\n#Tag",
            schedulingType: "automatic",
            mode: "customScheduled",
            dueAt: receipt.dueAt,
            source: "resonate-v2",
          },
        },
      }),
  ).toBe(true);
});
it.each(["during upload", "after claim", "cache swap", "approval"])(
  "stops a media race %s",
  async (stage) => {
    const f = await fixture(1);
    const change = () =>
      f.t.run(async ({ db, storage }) => {
        const row = f.rows[0];
        if (stage === "during upload")
          await db.patch(row._id, {
            storageId: await storage.store(new Blob(["image-0"])),
          });
        if (stage === "after claim")
          await db.patch(row._id, { altText: "New" });
        if (stage === "cache swap")
          await db.patch(row._id, { bufferAssetId: "other" });
        if (stage === "approval")
          await db.patch(f.intentId, { approvedMediaVersion: undefined });
      });
    if (stage === "during upload")
      f.media.upload = async (id) => {
        await change();
        return Response.json({ id, status: "ready", type: "image" });
      };
    else f.service.beforeCreate = change;
    const result = await f.send();
    expect(result.sentence).toMatch(/media/i);
    expect(f.service.creates).toHaveLength(0);
    if (stage === "during upload") {
      await f.noClaim();
      expect(
        (await f.t.run(({ db }) => db.get(f.rows[0]._id)))?.bufferAssetId,
      ).toBeUndefined();
    } else expect(result.outcome).toBe("cancelled-before-send");
  },
);
it.each([5, 6])(
  "checks cached file identity and age at %i days",
  async (days) => {
    const f = await fixture();
    f.service.create = { message: "Rejected" };
    expect((await f.send()).outcome).toBe("rejected");
    await f.t.run(async ({ db, storage }) => {
      for (const row of f.rows)
        await db.patch(row._id, {
          bufferUploadedAt: Date.now() - days * 86400000,
        });
      await db.patch(f.rows[0]._id, {
        storageId: await storage.store(new Blob(["image-0"])),
      });
    });
    f.service.create = { post: receipt };
    const review = await f.read();
    expect((await f.confirm(review.reviewed)).outcome).toBe("scheduled");
    expect(f.media.uploads).toBe(days === 5 ? 3 : 4);
  },
);
it.each(["error", "timeout", "rate", "failed", "wrong asset", "processing"])(
  "handles upload %s before claiming",
  async (kind) => {
    const f = await fixture(1);
    vi.useFakeTimers();
    f.media.upload = async (id) => {
      if (kind === "error" || kind === "rate")
        return new Response("private diagnostics", {
          status: kind === "error" ? 422 : 429,
        });
      return Response.json({ id, status: "processing" }, { status: 202 });
    };
    f.media.poll = (id) => ({
      id: kind === "wrong asset" ? "other" : id,
      type: "image",
      status:
        kind === "failed"
          ? "failed"
          : kind === "timeout" || f.media.polls < 3
            ? "processing"
            : "ready",
    });
    const pending = f.send();
    await vi.waitFor(() => expect(f.media.uploads).toBe(1), { interval: 1 });
    await vi.advanceTimersByTimeAsync(4900);
    expect(f.media.polls).toBe(0);
    await vi.advanceTimersByTimeAsync(kind === "timeout" ? 180000 : 40000);
    const result = await pending;
    if (kind === "processing") {
      expect(f.media.polls).toBe(3);
      expect(result.outcome).toBe("scheduled");
      expect(f.media.valid).toBe(true);
    } else {
      expect(result.outcome).toBe("refused");
      expect(result.sentence).toMatch(
        kind === "rate" ? /rate|wait/i : /upload|image/i,
      );
      expect(result.sentence).not.toContain("private diagnostics");
      await f.noClaim();
      f.media.upload = async (id) =>
        Response.json({ id, status: "ready", type: "image" });
      if (kind === "rate") {
        expect((await f.send()).outcome).toBe("refused");
        expect(f.media.uploads).toBe(1);
        await vi.advanceTimersByTimeAsync(61_000);
      }
      expect((await f.send()).outcome).toBe("scheduled");
    }
  },
);
it("never repeats an uncertain create after a lost reply", async () => {
  const f = await fixture();
  f.service.create = new Error("lost");
  expect((await f.send()).outcome).toBe("unknown");
  await f.send();
  await f.user.action(internal.bufferLive.submit, { postId: f.postId, retry: true });
  expect(f.service.creates).toHaveLength(1);
  expect((await f.state()).claims[0].status).toBe("uncertain");
});
it.each(["scheduled", "uncertain", "changed"])(
  "reconciles the original %s media receipt",
  async (kind) => {
    const f = await fixture();
    if (kind === "uncertain")
      f.service.create = { message: "Partial", post: receipt };
    expect((await f.send()).outcome).toBe(
      kind === "uncertain" ? "unknown" : "scheduled",
    );
    if (kind === "changed")
      await f.t.run(({ db }) => db.patch(f.rows[0]._id, { decorative: true }));
    f.service.lookup = { ...receipt, status: "sent" };
    const attemptId = (await f.state()).attempts[0]._id;
    expect(
      (
        await f.user.action(api.bufferLive.refreshStatus, {
          postId: f.postId,
          attemptId,
        })
      ).updated,
    ).toBe(true);
    expect((await f.state()).post.status).toBe(
      kind === "changed" ? "needs-review" : "published",
    );
    await f.send();
    expect(f.service.creates).toHaveLength(1);
  },
);

it.each([
  ["Image dimensions are not supported", /could not use an image/],
  ["The queue is paused for this channel", /Resume this account/],
  ["This version is not allowed", /latest post and schedule/],
])("gives a rejected media post the same guidance as a text post: %s", async (message, guidance) => {
  const f = await fixture(1);
  f.service.create = { message };
  const result = await f.send();
  expect(result.outcome).toBe("rejected");
  expect(result.sentence).toMatch(guidance);
  expect(result.sentence).not.toContain(message);
  const [attempt] = (await f.state()).attempts;
  expect(attempt.stopGuidance).toBe(result.sentence);
  expect(JSON.stringify(attempt.sanitizedResponse)).toContain(message);
});

it.each([
  [2, "scheduled"], [undefined, "scheduled"], [1, "unknown"], [0, "unknown"],
])("does not report scheduled when Buffer confirms %s of 2 images", async (count, outcome) => {
  const f = await fixture(2);
  f.service.create = { post: { ...receipt, ...(count === undefined ? {} : { assets: Array.from({ length: count }, () => ({ __typename: "ImageAsset" })) }) } };
  expect((await f.send()).outcome).toBe(outcome);
  expect(f.service.creates).toHaveLength(1);
});

it("does not blame the images when another check went out of date", async () => {
  const f = await fixture(1);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 16 * 60_000);
  const result = await f.send();
  expect(result).toMatchObject({ outcome: "refused", sentence: "Check the blockers and review this post again." });
  expect(f.media.uploads).toBe(0);
  await f.noClaim();
});

it("keeps finished uploads when a later one fails", async () => {
  const f = await fixture(7);
  f.media.upload = async (id) => id === "image-6"
    ? new Response(null, { status: 500 })
    : Response.json({ id, status: "ready", type: "image" });
  expect((await f.send()).sentence).toMatch(/image upload failed/i);
  await f.noClaim();
  expect(f.media.uploads).toBe(7);
  f.media.upload = async (id) => Response.json({ id, status: "ready", type: "image" });
  expect((await f.send()).outcome).toBe("scheduled");
  // The first batch of five is kept. Only the unfinished batch of two goes again.
  expect(f.media.uploads).toBe(9);
});

it("keeps finished uploads when the claim is refused", async () => {
  const f = await fixture(1);
  f.media.upload = async (id) => {
    await f.t.run(({ db }) => db.patch(f.postId, { content: "A new sentence." }));
    return Response.json({ id, status: "ready", type: "image" });
  };
  expect((await f.send()).outcome).toBe("stale-review");
  await f.noClaim();
  expect((await f.confirm((await f.read()).reviewed)).outcome).toBe("scheduled");
  expect(f.media.uploads).toBe(1);
});

it.each([
  ["approved before", "", true],
  ["never approved", "", false],
  ["approved before, with automatic sending on", "on", true],
  ["never approved, with automatic sending on", "on", false],
])("does not approve a post again that was unapproved during the upload: %s", async (_, topUps, approved) => {
  const f = await fixture(1);
  vi.stubEnv("BUFFER_TOP_UPS", topUps);
  const approval = (approvalState: "approved" | "unapproved") => f.user.mutation(api.publishing.setApproval, { postId: f.postId, approvalState });
  if (approved) await approval("approved");
  const reviewed = (await f.read()).reviewed!;
  const upload = f.media.upload;
  f.media.upload = async (id) => {
    await approval("unapproved");
    return upload(id);
  };
  expect(await f.confirm(reviewed)).toMatchObject({
    outcome: "stale-review",
    changed: ["approval"],
    sentence: "Review the post again because the approval changed.",
  });
  await f.noClaim();
  const { post, intent } = await f.state();
  expect([post.approvalState, intent.approvalState]).toEqual(["unapproved", "unapproved"]);
  // The owner reads it again and wants it after all. The image is with Buffer already.
  f.media.upload = upload;
  expect((await f.confirm((await f.read()).reviewed!)).outcome).toBe("scheduled");
  expect([f.media.uploads, f.service.creates.length]).toEqual([1, 1]);
});

it("does not send from a review of before an image description was changed and changed back", async () => {
  const f = await fixture(1);
  await f.user.mutation(api.publishing.setApproval, { postId: f.postId, approvalState: "approved" });
  const reviewed = (await f.read()).reviewed!;
  const [image] = await f.t.run((ctx) => ctx.db.query("postMedia").collect());
  for (const altText of ["Something else", image.altText!]) {
    const { saveVersion } = (await f.user.query(api.publishing.getCalendarItem, { postId: f.postId }))!;
    await f.user.mutation(api.postMedia.setAltText, { postId: f.postId, mediaId: image._id, altText, expectedSaveVersion: saveVersion, acknowledgeApprovalReset: true });
  }
  expect(await f.confirm(reviewed)).toMatchObject({ outcome: "stale-review", changed: expect.arrayContaining(["approval"]) });
  await f.noClaim();
});

it("waits as long as Buffer asks after an upload rate limit", async () => {
  const f = await fixture(3);
  f.media.upload = async () => new Response(null, { status: 429, headers: { "Retry-After": "600" } });
  expect((await f.send()).sentence).toMatch(/rate limit/);
  const sent = f.media.uploads;
  expect((await f.send()).outcome).toBe("refused");
  expect(f.media.uploads).toBe(sent);
  const control = await f.t.run(({ db }) => db.query("bufferPollControl").first());
  expect(control!.backoffUntil! - Date.now()).toBeGreaterThan(590_000);
});

it.each([401, 403])("names the key when Buffer answers an upload with %i", async (status) => {
  const f = await fixture(1);
  f.media.upload = async () => new Response(null, { status });
  expect((await f.send()).sentence).toMatch(/Buffer key/);
  await f.noClaim();
});

it("stops alt text that contains a private link", async () => {
  const f = await fixture(1);
  await f.t.run(async ({ db }) => {
    await db.patch(f.rows[0]._id, { altText: "Chart from http://localhost:3000/draft" });
    await db.patch(f.postId, { mediaVersion: postMediaVersion([{ ...f.rows[0], altText: "Chart from http://localhost:3000/draft" }]) });
  });
  const check = (await f.read()).checks.find((c) => c.id === "media");
  expect(check?.result).not.toBe("pass");
  expect(JSON.stringify(check)).toMatch(/alt text/);
});

it("holds the current post if its media changes while create is in flight", async () => {
  const f = await fixture();
  f.service.afterCreate = () =>
    f.t.run(({ db }) => db.patch(f.rows[0]._id, { altText: "Edited sky" }));
  await f.send();
  const after = await f.state();
  expect(after.attempts[0].submissionSnapshot.media?.[0].altText).toBe(
    "Cloud 0",
  );
  expect(after.post.status).toBe("needs-review");
  await f.send();
  expect(f.service.creates).toHaveLength(1);
});

it("changes the payload hash and stops a reviewed image post when all images are removed", async () => {
  const f = await fixture(1);
  const before = JSON.parse(f.reviewed);
  await f.t.run(async ({ db }) => {
    await db.delete(f.rows[0]._id);
    await db.patch(f.postId, { mediaVersion: undefined });
  });
  const after = await f.read();
  expect(JSON.parse(after.reviewed!).payloadHash).not.toBe(before.payloadHash);
  expect(await f.send()).toMatchObject({
    outcome: "stale-review",
    changed: ["media"],
  });
  await f.noClaim();
});

it("binds a variant approval to its image version on both records", async () => {
  const f = await fixture(1);
  await f.t.run(({ db }) =>
    db.patch(f.postId, { variantReviewStatus: "pending" }),
  );
  await f.user.mutation(api.publishing.acceptVariantPost, { postId: f.postId });
  const { post, intent } = await f.state();
  expect(post.approvedMediaVersion).toBe(postMediaVersion(f.rows));
  expect(intent.approvedMediaVersion).toBe(post.mediaVersion);
});

async function archivableSeries(f: Awaited<ReturnType<typeof fixture>>) {
  const { t, userId, brandId, postId } = f;
  const seriesId = await t
    .withIdentity({ subject: userId })
    .mutation(api.series.create, { brandId, title: "Clouds", kind: "sequence" });
  await t.run((ctx) => attachSequencePart(ctx, userId, seriesId, "cloud", postId));
  return () => t.run((ctx) => ctx.db.patch(seriesId, { archivedAt: Date.now() }));
}

it("refuses an archived post before uploading any image, and still lists its images", async () => {
  const f = await fixture();
  const archive = await archivableSeries(f);
  const user = f.t.withIdentity({ subject: f.userId });
  await archive();
  expect(await f.send()).toMatchObject({ outcome: "refused", sentence: ARCHIVED_MESSAGE });
  expect(f.media.uploads).toBe(0);
  await f.noClaim();
  expect(await user.query(api.postMedia.list, { postId: f.postId })).toHaveLength(2);
  await expect(
    f.t.withIdentity({ subject: f.userId }).mutation(internal.postMedia.authorizeUpload, { postId: f.postId }),
  ).rejects.toThrow(/series is archived/i);
});

it("does not send when the series is archived while images upload", async () => {
  const f = await fixture();
  const archive = await archivableSeries(f);
  f.media.upload = async (id) => {
    await archive();
    return Response.json({ id, status: "ready", type: "image" });
  };
  expect(await f.send()).toMatchObject({ sentence: ARCHIVED_MESSAGE });
  expect(f.media.uploads).toBeGreaterThan(0);
  await f.noClaim();
});
