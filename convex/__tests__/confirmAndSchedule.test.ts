import { attachSequencePart } from "../series";
import { confirmAndSchedule, queueSelected, submit } from "../bufferLive";
import { afterEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { lastingParts } from "../publishReview";
import { destinationIdentity } from "../../lib/bufferContracts";
import { postScheduleVersion, socialReleaseVersion } from "../../lib/socialPayload";
import { seedCapacity } from "../../test-support/queueCapacityFixture";
import { confirmFixture, receipt } from "./helpers/confirm.fixture";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  "text",
  "hashtags",
  "firstComment",
  "time",
  "timezone",
  "account",
  "evidence",
  "post",
  "attempt",
  "approval",
])(
  "rejects a stale %s without changing approval, review, schedule, attempts, claims or audit",
  async (field) => {
    const f = await confirmFixture();
    const { t, postId, userId, brandId, destination } = f;
    let reviewed = f.reviewed;
    switch (field) {
      case "text":
        await t.run(({ db }) => db.patch(postId, { content: "Edited" }));
        break;
      case "hashtags":
        await t.run(({ db }) => db.patch(postId, { platformSettings: { hashtags: ["New"] } }));
        break;
      case "firstComment":
        await t.run(({ db }) => db.patch(postId, { linkedinFirstComment: "Edited" }));
        break;
      case "time":
        await t.run(({ db }) => db.patch(postId, { scheduledTime: "15:30" }));
        break;
      case "timezone":
        await t.run(({ db }) => db.patch(postId, { timezone: "UTC" }));
        break;
      case "account":
        await t.mutation(internal.bufferDestinations.record, {
          userId,
          brandId,
          destination: { ...destination, organizationId: "wrong" },
        });
        break;
      case "evidence":
        await seedCapacity(t, userId, brandId, destination);
        break;
      case "post":
        reviewed = "invalid";
        break;
      case "attempt":
        await t.mutation(internal.publishing.claimBufferSubmission, { userId, postId, reviewed });
        break;
      case "approval":
        // Read while it was approved, and unapproved in another tab after that.
        await f.user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
        reviewed = (await f.read()).reviewed!;
        await f.user.mutation(api.publishing.setApproval, { postId, approvalState: "unapproved" });
        break;
    }
    const before = await f.state();
    const result = await f.confirm(reviewed);
    expect(result).toMatchObject({
      outcome: "stale-review",
      changed: expect.arrayContaining([field]),
    });
    expect(result.sentence.toLowerCase()).toContain(
      field === "firstComment" ? "first comment" : field,
    );
    const after = await f.state();
    expect(after).toStrictEqual(before);
    expect(f.fetch).not.toHaveBeenCalled();
  },
);

it("sends one that was unapproved once it is reviewed again, and one that was only approved in the meantime", async () => {
  const f = await confirmFixture();
  const approval = (approvalState: "approved" | "unapproved") => f.user.mutation(api.publishing.setApproval, { postId: f.postId, approvalState });
  await approval("approved");
  // Approving is no reason to ask again: it is what the button does as well.
  expect((await f.read()).reviewed).toBe(f.reviewed);
  await approval("unapproved");
  expect((await f.confirm()).outcome).toBe("stale-review");
  // Approving it again does not bring back a review from before.
  await approval("approved");
  expect((await f.confirm()).outcome).toBe("stale-review");
  await approval("unapproved");
  expect((await f.confirm((await f.read()).reviewed!)).outcome).toBe("scheduled");
  expect((await f.state()).post.approvalState).toBe("approved");
  expect(f.service.creates).toHaveLength(1);
});

it.each(["text", "hashtags"])("does not send from a review of before an edit of the %s that ended the approval, also when it is undone", async (field) => {
  const f = await confirmFixture();
  const { postId, destination } = f;
  const post = async () => (await f.state()).post;
  const approve = () => f.user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
  await approve();
  await f.user.mutation(api.bufferDestinations.pin, { postId, expectedVersion: socialReleaseVersion(await post()), identity: destinationIdentity(destination) });
  const reviewed = (await f.read()).reviewed!;
  const { content, platformSettings } = await post();
  for (const back of [false, true]) {
    const { saveVersion } = (await f.user.query(api.publishing.getCalendarItem, { postId }))!;
    const save = { postId, expectedSaveVersion: saveVersion, acknowledgeApprovalReset: true };
    if (field === "text") await f.user.mutation(api.publishing.updateContent, { ...save, content: back ? content : "Other words" });
    else await f.user.mutation(api.publishing.updatePlatformSettings, { ...save, platformSettings: back ? platformSettings! : { hashtags: ["Other"] } });
  }
  expect(await post()).toMatchObject({ content, platformSettings, approvalState: "unapproved" });
  expect(await f.confirm(reviewed)).toMatchObject({ outcome: "stale-review", changed: ["approval"] });
  // Nor from the older review of the account alone.
  await approve();
  expect(await f.user.action(internal.bufferLive.submit, { postId })).toMatchObject({ submitted: false, reason: expect.stringMatching(/review/i) });
  expect(f.service.creates).toEqual([]);
  expect((await f.confirm((await f.read()).reviewed!)).outcome).toBe("scheduled");
});

it("lets nobody from outside send a post that was not reviewed as a whole", () => {
  for (const old of [submit, queueSelected]) expect(Reflect.get(old, "isInternal")).toBe(true);
  expect(Reflect.get(confirmAndSchedule, "isInternal")).toBeUndefined();
});

it("does not send from an account review of before an approval was withdrawn", async () => {
  const f = await confirmFixture();
  const { postId, destination } = f;
  const approval = (approvalState: "approved" | "unapproved") => f.user.mutation(api.publishing.setApproval, { postId, approvalState });
  await approval("approved");
  await f.user.mutation(api.bufferDestinations.pin, { postId, expectedVersion: socialReleaseVersion((await f.state()).post), identity: destinationIdentity(destination) });
  await approval("unapproved");
  await approval("approved");
  expect(await f.user.action(internal.bufferLive.submit, { postId })).toMatchObject({ submitted: false, reason: expect.stringMatching(/review/i) });
  expect(f.service.creates).toEqual([]);
});

it("asks again for a review from before withdrawn approvals were kept, but keeps what was confirmed then", async () => {
  const f = await confirmFixture();
  const { approval, ...before } = JSON.parse(f.reviewed);
  expect(approval).toBeTruthy();
  const reviewed = JSON.stringify(before);
  expect(await f.confirm(reviewed)).toMatchObject({ outcome: "stale-review", changed: ["approval"] });
  expect(f.fetch).not.toHaveBeenCalled();
  // A standing confirmation is about the post itself, and ends with the approval in another way.
  expect(lastingParts(reviewed)).toBe(lastingParts(f.reviewed));
  expect((await f.confirm()).outcome).toBe("scheduled");
});

it.each(["viewer", "capacity", "wait", "switch", "key", "validation"])(
  "refuses %s before writing anything",
  async (blocker) => {
    const f = await confirmFixture();
    switch (blocker) {
      case "viewer":
        await f.t.run(({ db }) => db.patch(f.membership._id, { role: "viewer" }));
        break;
      case "capacity":
        await f.t.run(async ({ db }) => {
          const row = (await db.query("queueObservations").unique())!;
          await db.patch(row._id, {
            observation: { ...row.observation, providerPosts: [receipt] },
          });
        });
        break;
      case "wait":
        await f.t.mutation(internal.bufferDelivery.recordBackoff, {
          backoffUntil: Date.now() + 60_000,
        });
        break;
      case "switch":
        vi.stubEnv("BUFFER_LIVE_SUBMISSION", "off");
        break;
      case "key":
        vi.stubEnv("BUFFER_API_KEY", "");
        break;
      case "validation":
        vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", "off");
        break;
    }
    const before = await f.state();
    expect(before.post.approvalState).toBe("unapproved");
    expect(await f.confirm()).toMatchObject({ outcome: "refused", sentence: expect.any(String) });
    expect(await f.state()).toStrictEqual(before);
    expect(f.fetch).not.toHaveBeenCalled();
  },
);

it("approves and pins the exact review, then makes one claim and create across two confirmations", async () => {
  const f = await confirmFixture();
  let pending: Awaited<ReturnType<typeof f.state>> | undefined;
  f.service.beforeCreate = async () => {
    pending = await f.state();
  };
  const outcomes = await Promise.all([f.confirm(), f.confirm()]);
  expect(outcomes.map((r) => r.outcome).sort()).toEqual(["scheduled", "stale-review"]);
  expect(pending!.post.approvalState).toBe("approved");
  expect(pending!.post.destinationReview).toMatchObject({
    actor: f.userId,
    identity: destinationIdentity(f.destination),
    schedule: postScheduleVersion(pending!.post),
    fingerprint: socialReleaseVersion(pending!.post),
  });
  expect(pending!.intent.activeBufferClaimKey).toBe(pending!.attempts[0].idempotencyKey);
  expect(pending!.attempts[0]).toMatchObject({ status: "pending", reviewed: f.reviewed });
  expect(pending!.claims[0]).toMatchObject({
    status: "active",
    attemptId: pending!.attempts[0]._id,
  });
  const final = await f.state();
  expect(final.attempts).toHaveLength(1);
  expect(final.claims).toHaveLength(1);
  for (const action of ["post.approval", "buffer.destination_review"])
    expect(final.audits.filter((a) => a.action === action)).toHaveLength(1);
  expect(f.service.creates).toHaveLength(1);
  expect(f.service.creates[0]).toMatchObject({
    text: "An update\n\n#Tag",
    metadata: { linkedin: { firstComment: "More here" } },
    dueAt: receipt.dueAt,
    channelId: "page",
  });
});

it.each([
  ["scheduled", "scheduled", "success", "confirmed", "queued"],
  ["sending", "scheduled", "success", "confirmed", "publishing"],
  ["sent", "scheduled", "success", "released", "published"],
  ["draft", "held-as-draft", "success", "uncertain", "provider-draft"],
  ["needs_approval", "held-as-draft", "success", "uncertain", "provider-draft"],
  ["reject", "rejected", "permanent-failure", "released", "failed"],
  ["preflight", "cancelled-before-send", "permanent-failure", "released", "failed"],
  ["org", "cancelled-before-send", "permanent-failure", "released", "failed"],
  ...[
    "timeout",
    "missing",
    "error-id",
    "mock",
    "channel",
    "time",
    "lookup-id",
    "lookup-error",
    "partial",
    "budget",
    "record-error",
  ].map((name) => [name, "unknown", "ambiguous", "uncertain", "needs-review"]),
])(
  "records %s as %s with durable evidence, key and capacity",
  async (name, outcome, status, allocation, postStatus) => {
    const f = await confirmFixture();
    const { t, service, membership } = f;
    service.create = { post: { ...receipt, status: name } };
    switch (name) {
      case "preflight":
        service.beforeCreate = () =>
          t.run(({ db }) => db.patch(membership._id, { role: "viewer" }));
        break;
      case "org":
        service.organizationId = "other";
        break;
      case "reject":
        service.create = { message: "Rejected" };
        break;
      case "error-id":
        service.create = { message: "Error", post: receipt };
        break;
      case "missing":
        service.create = { post: { ...receipt, id: null } };
        break;
      case "timeout":
        service.create = new Error("lost response");
        break;
      case "mock":
        service.create = { post: { ...receipt, id: "mock-123" } };
        break;
      case "channel":
        service.create = { post: { ...receipt, channelId: "wrong" } };
        break;
      case "time":
        service.create = { post: { ...receipt, dueAt: "2035-09-03T20:30:00Z" } };
        break;
      case "lookup-id":
        service.create = { post: { id: "real" } };
        service.lookup = { ...receipt, id: "other" };
        break;
      case "lookup-error":
        service.create = { post: { id: "real" } };
        service.lookup = new Error("unavailable");
        break;
      case "partial":
        service.create = { post: { id: "real" } };
        service.lookup = { id: "real", status: "scheduled" };
        break;
      case "budget":
        service.create = { post: { id: "real" } };
        service.headers = { ratelimit: '"minute";r=0;t=30' };
        break;
      case "record-error":
        service.create = { post: receipt };
        service.afterCreate = () => t.run(({ db }) => db.delete(membership._id));
        break;
    }
    const answer = await f.confirm();
    expect(answer).toMatchObject({ outcome, sentence: expect.any(String) });
    const { post, intent, attempts, claims } = await f.state();
    expect(attempts).toHaveLength(1);
    expect(claims).toHaveLength(1);
    const [attempt] = attempts;
    expect(attempt).toMatchObject({ outcome, status, reviewed: f.reviewed });
    expect(claims[0]).toMatchObject({ attemptId: attempt._id, status: allocation });
    expect(intent.activeBufferClaimKey).toBe(
      outcome === "unknown" ? attempt.idempotencyKey : undefined,
    );
    expect(attempt.dispatchProof).toBe(
      outcome === "cancelled-before-send"
        ? "preflight"
        : outcome === "rejected"
          ? "definitive-rejection"
          : undefined,
    );
    expect(post.approvalState).toBe("approved");
    expect(post.destinationReview).toBeDefined();
    expect(post.status).toBe(postStatus);
    const noId = ["org", "preflight", "reject", "missing", "timeout"].includes(name);
    expect(attempt.providerPostId).toBe(noId ? undefined : name === "mock" ? "mock-123" : "real");
    if (outcome === "scheduled" || outcome === "held-as-draft")
      expect(attempt.bufferReceipt).toEqual({ ...receipt, status: name });
    if (name === "channel") expect(attempt.bufferReceipt?.channelId).toBe("wrong");
    if (name === "budget") expect(attempt.bufferReceipt?.dueAt).toBeUndefined();
    expect(service.creates).toHaveLength(outcome === "cancelled-before-send" ? 0 : 1);
    expect(service.lookups).toBe(["lookup-id", "lookup-error", "partial"].includes(name) ? 1 : 0);
  },
);

it("prevents status refresh from promoting a mismatched or incomplete receipt", async () => {
  const f = await confirmFixture();
  f.service.create = { message: "Error", post: receipt };
  expect((await f.confirm()).outcome).toBe("unknown");
  for (const patch of [
    { channelId: "wrong" },
    { id: "wrong" },
    { dueAt: null },
    { dueAt: "2030-01-01T09:00Z" },
    { status: "unexpected" },
  ]) {
    f.service.lookup = { ...receipt, ...patch };
    expect(await f.user.action(api.bufferLive.refreshStatus, { postId: f.postId })).toMatchObject({
      updated: false,
    });
    const state = await f.state();
    expect(state.post.status).toBe("needs-review");
    expect(state.attempts[0].status).toBe("ambiguous");
    expect(state.claims[0].status).toBe("uncertain");
    expect(state.intent.activeBufferClaimKey).toBe(state.attempts[0].idempotencyKey);
  }
  expect(f.service.creates).toHaveLength(1);
});

it("confirms one allocation from a matching lookup in another UTC offset", async () => {
  const f = await confirmFixture();
  f.service.create = { post: { id: receipt.id } };
  f.service.lookup = { ...receipt, dueAt: "2035-09-03T14:30:00-07:00" };
  expect((await f.confirm()).outcome).toBe("scheduled");
  const { attempts, claims, post, intent } = await f.state();
  expect(attempts[0].bufferReceipt).toEqual(f.service.lookup);
  expect(claims).toMatchObject([{ status: "confirmed", dueAt: receipt.dueAt }]);
  expect(post.status).toBe("queued");
  expect(intent.activeBufferClaimKey).toBeUndefined();
  expect(f.service.creates).toHaveLength(1);
  expect(f.service.lookups).toBe(1);
});

it("never promotes request data or a bare success flag to a reviewed result", async () => {
  const f = await confirmFixture();
  const { userId, postId, reviewed, brandId, intentId } = f;
  const claim = await f.t.mutation(internal.publishing.claimBufferSubmission, {
    userId,
    postId,
    reviewed,
  });
  if (!claim.eligible) throw new Error(claim.reason);
  const [attempt] = (await f.state()).attempts;
  const result = await f.t.mutation(internal.publishing.recordBufferSubmitResult, {
    userId,
    postId,
    brandId,
    intentId,
    attemptId: attempt._id,
    retryCount: attempt.retryCount,
    idempotencyKey: attempt.idempotencyKey,
    submissionSnapshot: attempt.submissionSnapshot,
    ok: true,
    status: "success",
    providerStateStatus: "queued",
    providerPostId: receipt.id,
    sanitizedResponse: { ...receipt, destination: f.destination },
  });
  expect(result).toMatchObject({ outcome: "unknown", submitted: false });
  const { claims, attempts, intent, post } = await f.state();
  expect(claims[0].status).toBe("uncertain");
  expect(attempts[0].status).toBe("ambiguous");
  expect(intent.activeBufferClaimKey).toBe(attempt.idempotencyKey);
  expect(post.status).toBe("needs-review");
});

it("refuses archived posts before a provider call and allows a fresh review after restore", async () => {
  const f = await confirmFixture();
  const { t, user, brandId, postId, userId } = f;
  const seriesId = await user.mutation(api.series.create, {brandId, title:"Wind notes", kind:"sequence"});
  await t.run(async ctx => {
    await ctx.db.patch(postId, {status:"draft"});
    await attachSequencePart(ctx, userId, seriesId, "gust", postId);
  });
  await user.mutation(api.series.archive, {seriesId});
  const before = await f.state();
  expect(await f.confirm()).toMatchObject({outcome:"refused", sentence:expect.stringMatching(/series is archived/i)});
  expect(await user.action(internal.bufferLive.submit, {postId})).toMatchObject({submitted:false, reason:expect.stringMatching(/series is archived/i)});
  expect((await f.read()).ready).toBe(false);
  expect(f.fetch).not.toHaveBeenCalled();
  expect(await f.state()).toStrictEqual(before);
  await user.mutation(api.series.restore, {seriesId});
  const reservationId = await user.mutation(api.queuePlanning.reserve, {seriesId,postId});
  await user.mutation(api.queuePlanning.release, {reservationId});
  expect((await f.read()).ready).toBe(true);
  expect((await f.confirm((await f.read()).reviewed)).outcome).toBe("scheduled");
  expect(f.service.creates).toHaveLength(1);
});
