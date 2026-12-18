import { afterEach, expect, it, vi } from "vitest";
import { queueCapacity } from "../queuePlanning";
import { api, internal } from "../_generated/api";
import { confirmFixture, receipt } from "./helpers/confirm.fixture";
import type { Id } from "../_generated/dataModel";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
function fields<T extends { _id: unknown; _creationTime: number }>({ _id, _creationTime, ...value }: T) {
  void _id;
  void _creationTime;
  return value;
}
type Fixture = Awaited<ReturnType<typeof confirmFixture>>;
function reload(f: Fixture) {
  return f.t
    .withIdentity({ subject: f.userId })
    .query(api.publishReadiness.getPublishReadiness, { postId: f.postId });
}
async function pending() {
  const f = await confirmFixture();
  const { userId, postId, reviewed } = f;
  const claim = await f.t.mutation(internal.publishing.claimBufferSubmission, { postId, userId, reviewed });
  if (!claim.eligible) throw new Error("Expected a pending claim");
  const { attemptId } = claim;
  const settle = () => f.user.mutation(api.publishing.settleUnknownSend, { postId, attemptId });
  return { ...f, attemptId, settle };
}
async function uncertain() {
  const f = await pending();
  await f.t.mutation(internal.publishing.markDispatchUncertain, { attemptId: f.attemptId, userId: f.userId });
  return f;
}
it("recovers a lost response just before and at the deadline without writes or sends", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const f = await pending();
  const before = await f.state();
  const deadline = before.attempts[0].createdAt + 600_000;
  vi.setSystemTime(deadline - 1);
  expect(await reload(f)).toMatchObject({
    ready: false,
    recovery: {
      attemptId: f.attemptId,
      outcome: "pending",
      nextAction: "wait",
      serverTime: deadline - 1,
      deadline,
    },
  });
  await expect(f.settle()).rejects.toThrow();
  vi.setSystemTime(deadline);
  expect(await reload(f)).toMatchObject({
    ready: false,
    recovery: {
      outcome: "unknown",
      nextAction: "settle",
      serverTime: deadline,
      accountLabel: "Company",
      channelId: "page",
      organizationId: "org",
      date: "2035-09-03",
      time: "14:30",
      timezone: "America/Los_Angeles",
    },
  });
  expect((await f.confirm()).outcome).toBe("stale-review");
  expect(await f.state()).toStrictEqual(before);
  expect(f.fetch).not.toHaveBeenCalled();
  await f.settle();
  expect((await reload(f)).recovery?.nextAction).toBe("hold");
});
it.each(["scheduled", "draft", "timeout"])("restores persisted %s without replay", async (kind) => {
  const f = await confirmFixture();
  f.service.create = kind === "timeout" ? new Error("lost") : { post: { ...receipt, status: kind } };
  await f.confirm();
  const before = await f.state();
  expect(await reload(f)).toMatchObject({
    ready: false,
    recovery: {
      outcome: kind === "timeout" ? "unknown" : kind === "draft" ? "held-as-draft" : "scheduled",
      nextAction: kind === "timeout" ? "settle" : "inspect",
      attemptId: before.attempts[0]._id,
    },
  });
  expect((await f.confirm()).outcome).toBe("stale-review");
  expect(await f.state()).toStrictEqual(before);
  expect(f.service.creates).toHaveLength(1);
});
it.each(["cancelled-before-send", "rejected"])(
  "requires a fresh review for exactly one retry of %s",
  async (outcome) => {
    const f = await confirmFixture();
    if (outcome === "rejected") f.service.create = { message: "Rejected" };
    else f.service.organizationId = "wrong";
    expect((await f.confirm()).outcome).toBe(outcome);
    f.service.organizationId = "org";
    f.service.create = { post: receipt };
    const review = await reload(f);
    expect(review).toMatchObject({ ready: true, recovery: { outcome, nextAction: "review" } });
    expect(review.reviewed).not.toBe(f.reviewed);
    expect((await f.confirm()).outcome).toBe("stale-review");
    for (const retry of [false, true])
      expect(
        await f.t.mutation(internal.publishing.claimBufferSubmission, {
          userId: f.userId,
          postId: f.postId,
          retry,
        }),
      ).toMatchObject({ eligible: false });
    const results = await Promise.all([f.confirm(review.reviewed!), f.confirm(review.reviewed!)]);
    expect(results.map((r) => r.outcome).sort()).toEqual(["scheduled", "stale-review"]);
    const { attempts, claims } = await f.state();
    expect(attempts).toHaveLength(2);
    expect(attempts[1].idempotencyKey).not.toBe(attempts[0].idempotencyKey);
    expect(claims.map((c) => c.status)).toEqual(["released", "confirmed"]);
    expect(f.service.creates).toHaveLength(outcome === "rejected" ? 2 : 1);
  },
);
it("refuses generic failure across edits and checks earlier evidence again before create", async () => {
  const f = await confirmFixture();
  f.service.create = { message: "Rejected" };
  await f.confirm();
  const {
    attempts: [prior],
  } = await f.state();
  const review = await reload(f);
  expect(review.ready).toBe(true);
  f.service.beforeCreate = () => f.t.run(({ db }) => db.patch(prior._id, { dispatchProof: undefined }));
  f.service.create = { post: receipt };
  expect((await f.confirm(review.reviewed!)).outcome).toBe("cancelled-before-send");
  expect(f.service.creates).toHaveLength(1);
  await f.t.run(({ db }) => db.patch(f.postId, { content: "Edited" }));
  expect((await reload(f)).checks.find((c) => c.id === "earlier-send")?.result).toBe("fail");
});
it("only refreshes a known id against the original claim, retaining holds on failed or partial reads", async () => {
  const f = await confirmFixture();
  f.service.create = { message: "Error", post: receipt };
  await f.confirm();
  const { postId } = f;
  const {
    attempts: [attempt],
  } = await f.state();
  const args = { postId, attemptId: attempt._id };
  const refresh = () => f.user.action(api.bufferLive.refreshStatus, args);
  expect(await reload(f)).toMatchObject({
    ready: false,
    recovery: { nextAction: "refresh", providerPostId: receipt.id },
  });
  const before = await f.state();
  await expect(f.user.mutation(api.publishing.settleUnknownSend, args)).rejects.toThrow();
  expect(await f.state()).toStrictEqual(before);
  await f.t.mutation(internal.bufferDestinations.record, {
    userId: f.userId,
    brandId: f.brandId,
    destination: { ...f.destination, channelId: "another", displayName: "New account" },
  });
  for (const lookup of [
    null,
    new Error("lost"),
    { id: receipt.id },
    { ...receipt, id: "other" },
    { ...receipt, channelId: "another" },
    { ...receipt, dueAt: "2035-09-03T21:31:00Z" },
  ]) {
    f.service.lookup = lookup;
    expect((await refresh()).updated).toBe(false);
    expect((await f.state()).claims).toStrictEqual(before.claims);
    expect((await reload(f)).recovery).toMatchObject({ nextAction: "refresh", accountLabel: "Company" });
  }
  f.service.lookup = receipt;
  expect((await refresh()).updated).toBe(true);
  expect((await reload(f)).recovery).toMatchObject({ nextAction: "inspect", outcome: "scheduled" });
  expect((await f.state()).claims.map((c) => c.status)).toEqual(["confirmed"]);
  expect((await f.state()).intent.activeBufferClaimKey).toBeUndefined();
  f.service.lookup = { ...receipt, status: "sent" };
  await refresh();
  expect((await f.state()).claims.map((c) => c.status)).toEqual(["released"]);
  expect(await reload(f)).toMatchObject({
    ready: false,
    recovery: { providerPostId: "real", nextAction: "inspect" },
  });
  expect(f.service.creates).toHaveLength(1);
});
it.each([
  "viewer",
  "revoked",
  "other owner",
  "wrong post",
  "stale attempt",
  "legacy",
  "key",
  "intent",
  "snapshot",
  "allocation",
  "missing",
  "duplicate",
  "batch",
  "reservation",
  "wrong service",
  "wrong service attempt",
  "id on receipt",
  "live post",
  "linked state",
  "live state",
  "earlier delivery",
  "truncated",
])("settlement refuses %s without writing", async (kind) => {
  const f = await uncertain();
  const {
    attempts: [a],
    claims: [c],
  } = await f.state();
  const args = { postId: f.postId, attemptId: f.attemptId };
  await f.t.run(async ({ db }) => {
    const attempt = fields(a);
    const claim = fields(c);
    switch (kind) {
      case "viewer":
        return db.patch(f.membership._id, { role: "viewer" });
      case "revoked":
        return db.delete(f.membership._id);
      case "wrong post": {
        const post = (await db.get(f.postId))!;
        args.postId = await db.insert("v2Posts", fields(post));
        return;
      }
      case "stale attempt":
        await db.insert("v2PublishAttempts", { ...attempt, idempotencyKey: "new" });
        return;
      case "legacy":
        return db.patch(a._id, { reviewed: undefined });
      case "key":
        return db.patch(f.intentId, { activeBufferClaimKey: "other" });
      case "intent":
        return db.patch(f.intentId, { brandId: "personal" });
      case "snapshot":
        return db.patch(a._id, { submissionSnapshot: { ...a.submissionSnapshot, content: "Changed" } });
      case "allocation":
        return db.patch(c._id, { channelId: "other" });
      case "missing":
        return db.delete(c._id);
      case "duplicate":
        await db.insert("queueDispatchClaims", claim);
        return;
      case "batch":
        return db.patch(c._id, { reviewRowId: "10001queueReleaseRows" as Id<"queueReleaseRows"> });
      case "reservation":
        await db.insert("queueReservations", {
          userId: f.userId,
          brandId: f.brandId,
          postId: f.postId,
          seriesId: "10001postSeries" as Id<"postSeries">,
          identity: c.identity,
          organizationId: c.organizationId,
          channelId: c.channelId,
          status: "reserved",
          actor: f.userId,
          updatedAt: Date.now(),
        });
        return;
      case "wrong service":
        return db.patch((await db.query("v2ProviderStates").unique())!._id, { providerId: "mock" });
      case "wrong service attempt":
        return db.patch((await db.query("v2ProviderStates").unique())!._id, {
          lastAttemptId: "123v2PublishAttempts" as Id<"v2PublishAttempts">,
        });
      case "id on receipt":
        return db.patch(a._id, { bufferReceipt: receipt });
      case "live post":
        return db.patch(f.postId, { status: "published" });
      case "linked state":
        return db.patch((await db.query("v2ProviderStates").unique())!._id, {
          publishedUrl: "https://www.linkedin.com/feed/update/1",
        });
      case "earlier delivery":
        return db.patch(a._id, { observedDeliveryStatus: "queued" });
      case "live state":
        await db.insert("v2ProviderStates", {
          postId: f.postId,
          intentId: f.intentId,
          providerId: "buffer",
          providerPostId: "exists",
          status: "queued",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
        return;
      case "truncated":
        for (let i = 0; i < 100; i++)
          await db.insert("v2PublishAttempts", {
            ...attempt,
            createdAt: 0,
            idempotencyKey: String(i),
            status: "permanent-failure",
          });
        return;
    }
  });
  const before = await f.state();
  const user = kind === "other owner" ? f.t.withIdentity({ subject: "another" }) : f.user;
  await expect(user.mutation(api.publishing.settleUnknownSend, args)).rejects.toThrow();
  expect(await f.state()).toStrictEqual(before);
});
it("serializes two checks, records absence once, protects another allocation and keeps replay blocked", async () => {
  const f = await uncertain();
  const before = await f.state();
  const other = await f.t.run(async ({ db }) => {
    const postId = await db.insert("v2Posts", fields(before.post));
    const attemptId = await db.insert("v2PublishAttempts", { ...fields(before.attempts[0]), postId });
    return db.insert("queueDispatchClaims", { ...fields(before.claims[0]), postId, attemptId });
  });
  const unrelated = await f.t.run(({ db }) => db.get(other));
  const settled = await Promise.allSettled([f.settle(), f.settle()]);
  expect(settled.map((s) => s.status).sort()).toEqual(["fulfilled", "rejected"]);
  const after = await f.state();
  expect(after.claims.find((c) => c._id === other)).toStrictEqual(unrelated);
  expect(after.claims[0].status).toBe("released");
  expect(after.intent.activeBufferClaimKey).toBeUndefined();
  expect(after.audits.slice(before.audits.length)).toMatchObject([
    { userId: f.userId, metadata: { attemptId: f.attemptId } },
  ]);
  expect(after.attempts[0]).toMatchObject({
    reviewed: f.reviewed,
    manualCheck: { userId: f.userId, checkedAt: expect.any(Number) },
  });
  expect(after.attempts[0].dispatchProof).toBeUndefined();
  expect(await reload(f)).toMatchObject({
    ready: false,
    recovery: { nextAction: "hold", checkedAt: expect.any(Number) },
  });
  await expect(f.settle()).rejects.toThrow();
  expect((await f.confirm()).outcome).toBe("stale-review");
  expect(await f.state()).toStrictEqual(after);
});
it.each(["first", "last"])("keeps late success when settlement is %s", async (order) => {
  const f = await confirmFixture();
  vi.useFakeTimers({ toFake: ["Date"] });
  const settle = async () => {
    const {
      attempts: [a],
    } = await f.state();
    vi.setSystemTime(a.createdAt + 600_000);
    await f.user.mutation(api.publishing.settleUnknownSend, { postId: f.postId, attemptId: a._id });
  };
  if (order === "first") f.service.afterCreate = settle;
  await f.confirm();
  if (order === "last") await expect(settle()).rejects.toThrow();
  const after = await f.state();
  expect(after.attempts[0]).toMatchObject({ providerPostId: "real", outcome: "scheduled" });
  expect(Boolean(after.attempts[0].manualCheck)).toBe(order === "first");
  expect(after.claims.map((c) => c.status)).toEqual(["confirmed"]);
  expect(after.intent.activeBufferClaimKey).toBeUndefined();
  expect((await reload(f)).ready).toBe(false);
  expect(
    (await f.t.run(async (ctx) => (await queueCapacity(ctx, after.post)).projection)).channelClaims,
  ).toBe(1);
  expect((await f.confirm()).outcome).toBe("stale-review");
  expect(f.service.creates).toHaveLength(1);
});
it.each(["preflight", "definitive-rejection"] as const)(
  "retains the manual check when late %s establishes non-dispatch",
  async (dispatchProof) => {
    const f = await uncertain();
    await f.settle();
    const {
      attempts: [a],
    } = await f.state();
    await f.t.mutation(internal.publishing.recordBufferSubmitResult, {
      userId: f.userId,
      postId: f.postId,
      attemptId: a._id,
      intentId: f.intentId,
      brandId: f.brandId,
      idempotencyKey: a.idempotencyKey,
      retryCount: a.retryCount,
      submissionSnapshot: a.submissionSnapshot,
      status: "permanent-failure",
      providerStateStatus: "failed",
      ok: false,
      dispatchProof,
      sanitizedResponse: {},
    });
    expect((await f.state()).attempts[0]).toMatchObject({ dispatchProof, manualCheck: a.manualCheck });
    expect(await reload(f)).toMatchObject({ ready: true, recovery: { nextAction: "review" } });
  },
);
it("records late acceptance once, invalidates a fresh review and leaves a newer claim untouched", async () => {
  const f = await confirmFixture();
  f.service.create = { message: "Rejected" };
  await f.confirm();
  const review = await reload(f);
  expect(review.ready).toBe(true);
  const newer = await f.t.mutation(internal.publishing.claimBufferSubmission, {
    postId: f.postId,
    userId: f.userId,
    reviewed: review.reviewed!,
  });
  if (!newer.eligible) throw new Error("Expected a new claim");
  const before = await f.state();
  const [a] = before.attempts;
  const late = () =>
    f.t.mutation(internal.publishing.recordBufferSubmitResult, {
      userId: f.userId,
      postId: f.postId,
      attemptId: a._id,
      intentId: f.intentId,
      brandId: f.brandId,
      idempotencyKey: a.idempotencyKey,
      retryCount: a.retryCount,
      submissionSnapshot: a.submissionSnapshot,
      status: "success",
      providerStateStatus: "queued",
      ok: true,
      providerPostId: receipt.id,
      bufferReceipt: receipt,
      sanitizedResponse: {},
    });
  await late();
  const after = await f.state();
  expect(after.attempts[0]).toMatchObject({
    providerPostId: receipt.id,
    status: "success",
    outcome: "scheduled",
  });
  expect(after.claims[0]).toMatchObject({ providerPostId: receipt.id, status: "confirmed" });
  expect(after.attempts[1]).toStrictEqual(before.attempts[1]);
  expect(after.claims[1]).toStrictEqual(before.claims[1]);
  expect(after.intent).toStrictEqual(before.intent);
  expect(after.states).toStrictEqual(before.states);
  expect(after.post).toStrictEqual(before.post);
  expect(
    await f.t.mutation(internal.publishing.revalidateBufferClaim, {
      attemptId: newer.attemptId,
      userId: f.userId,
    }),
  ).toBeTruthy();
  await late();
  expect(await f.state()).toStrictEqual(after);
  expect((await f.confirm(review.reviewed!)).outcome).toBe("stale-review");
  expect(f.service.creates).toHaveLength(1);
});
it("reinstates uncertain capacity and the original key on late inconclusive id evidence", async () => {
  const f = await uncertain();
  await f.settle();
  const {
    attempts: [a],
    post,
  } = await f.state();
  expect(await f.t.run(async (ctx) => (await queueCapacity(ctx, post)).projection.availableForBacklog)).toBe(
    1,
  );
  await f.t.mutation(internal.publishing.recordBufferSubmitResult, {
    userId: f.userId,
    postId: f.postId,
    attemptId: a._id,
    intentId: f.intentId,
    brandId: f.brandId,
    idempotencyKey: a.idempotencyKey,
    retryCount: a.retryCount,
    submissionSnapshot: a.submissionSnapshot,
    status: "ambiguous",
    providerStateStatus: "needs-review",
    ok: false,
    providerPostId: "real",
    bufferReceipt: { id: "real" },
    sanitizedResponse: {},
  });
  const after = await f.state();
  expect(after.attempts[0]).toMatchObject({
    status: "ambiguous",
    manualCheck: a.manualCheck,
    providerPostId: "real",
  });
  expect(after.intent.activeBufferClaimKey).toBe(a.idempotencyKey);
  expect(after.claims.map((c) => c.status)).toEqual(["uncertain"]);
  expect(await reload(f)).toMatchObject({ ready: false, recovery: { nextAction: "refresh" } });
  await expect(f.settle()).rejects.toThrow();
  expect(await f.state()).toStrictEqual(after);
});
it.each(["draft", "error", "sent"])("preserves the replay guard on a verified %s status", async (status) => {
  const f = await confirmFixture();
  f.service.create = { message: "Error", post: receipt };
  await f.confirm();
  const {
    attempts: [a],
  } = await f.state();
  const args = { postId: f.postId, attemptId: a._id };
  f.service.lookup = { ...receipt, status };
  expect(await f.user.action(api.bufferLive.refreshStatus, args)).toMatchObject({ updated: true });
  const after = await f.state();
  expect(after.claims.map((c) => c.status)).toEqual([status === "draft" ? "uncertain" : "released"]);
  expect(after.intent.activeBufferClaimKey).toBeUndefined();
  expect(after.attempts[0].providerPostId).toBe(receipt.id);
  expect(await reload(f)).toMatchObject({
    ready: false,
    recovery: { nextAction: "inspect", providerPostId: "real" },
  });
  await expect(f.user.mutation(api.publishing.settleUnknownSend, args)).rejects.toThrow();
  expect(await f.state()).toStrictEqual(after);
});
it("retains late fallback id evidence after the editor has checked", async () => {
  const f = await uncertain();
  await f.settle();
  await f.t.mutation(internal.publishing.markDispatchUncertain, {
    attemptId: f.attemptId,
    userId: f.userId,
    providerPostId: receipt.id,
    bufferReceipt: receipt,
  });
  const after = await f.state();
  expect(after.attempts[0]).toMatchObject({
    status: "ambiguous",
    providerPostId: receipt.id,
    manualCheck: { userId: f.userId },
  });
  expect(after.claims.map((c) => c.status)).toEqual(["uncertain"]);
  expect(after.intent.activeBufferClaimKey).toBe(after.attempts[0].idempotencyKey);
  expect(await reload(f)).toMatchObject({ ready: false, recovery: { nextAction: "refresh" } });
});
it("rejects stale and viewer refreshes before looking up a post", async () => {
  const f = await confirmFixture();
  f.service.create = { message: "Error", post: receipt };
  await f.confirm();
  const {
    attempts: [a],
  } = await f.state();
  const args = { postId: f.postId, attemptId: a._id };
  await expect(
    f.user.action(api.bufferLive.refreshStatus, {
      ...args,
      attemptId: "123v2PublishAttempts" as Id<"v2PublishAttempts">,
    }),
  ).rejects.toThrow();
  await f.t.run(({ db }) => db.patch(f.membership._id, { role: "viewer" }));
  await expect(f.user.action(api.bufferLive.refreshStatus, args)).rejects.toThrow();
  expect(f.service.lookups).toBe(0);
  expect((await f.state()).claims[0].status).toBe("uncertain");
});
it("binds the retry review to the exact resolution even at the same clock time", async () => {
  const f = await confirmFixture();
  f.service.create = { message: "Rejected" };
  await f.confirm();
  const review = await reload(f);
  const {
    attempts: [a],
  } = await f.state();
  await f.t.run(({ db }) =>
    db.patch(a._id, { outcome: "cancelled-before-send", dispatchProof: "preflight" }),
  );
  const before = await f.state();
  expect(await f.confirm(review.reviewed!)).toMatchObject({ outcome: "stale-review", changed: ["attempt"] });
  expect(await f.state()).toStrictEqual(before);
  expect(f.service.creates).toHaveLength(1);
});
it("invalidates an outstanding retry review when the original answer later proves acceptance", async () => {
  const f = await confirmFixture();
  f.service.create = { message: "Rejected" };
  await f.confirm();
  const review = await reload(f);
  const {
    attempts: [a],
  } = await f.state();
  await f.t.mutation(internal.publishing.recordBufferSubmitResult, {
    userId: f.userId,
    postId: f.postId,
    attemptId: a._id,
    intentId: f.intentId,
    brandId: f.brandId,
    idempotencyKey: a.idempotencyKey,
    retryCount: a.retryCount,
    submissionSnapshot: a.submissionSnapshot,
    status: "success",
    providerStateStatus: "queued",
    ok: true,
    providerPostId: receipt.id,
    bufferReceipt: receipt,
    sanitizedResponse: {},
  });
  const before = await f.state();
  expect(before.claims[0]).toMatchObject({ status: "confirmed", providerPostId: receipt.id });
  expect(await f.confirm(review.reviewed!)).toMatchObject({ outcome: "stale-review" });
  expect(await f.state()).toStrictEqual(before);
  expect(f.service.creates).toHaveLength(1);
});
it.each([false, true])(
  "rejects a status read completed after access was revoked (success %s)",
  async (ok) => {
    const f = await confirmFixture();
    f.service.create = { message: "Error", post: receipt };
    await f.confirm();
    const {
      attempts: [a],
      states: [s],
    } = await f.state();
    await f.t.run(({ db }) => db.delete(f.membership._id));
    const before = await f.state();
    const result = await f.t.mutation(internal.publishing.recordBufferStatusRefresh, {
      postId: f.postId,
      providerStateId: s._id,
      expectedAttemptId: a._id,
      providerPostId: receipt.id,
      providerStateStatus: "queued",
      bufferReceipt: receipt,
      ok,
    });
    expect(result.updated).toBe(false);
    expect(await f.state()).toStrictEqual(before);
  },
);

it("rotates a blocked background poll without changing its receipt or allocation", async () => {
  const f = await confirmFixture();
  f.service.create = { message: "Error", post: receipt };
  await f.confirm();
  await f.t.run(({ db }) => db.delete(f.membership._id));
  const before = await f.state();
  const [state] = before.states;
  const checkedAt = Date.now() + 1000;
  const result = await f.t.mutation(internal.publishing.recordBufferStatusRefresh, {
    postId: f.postId, providerStateId: state._id, expectedAttemptId: state.lastAttemptId,
    providerPostId: receipt.id, providerStateStatus: "queued", bufferReceipt: receipt,
    ok: true, poll: true, checkedAt,
  });
  expect(result.updated).toBe(false);
  expect(await f.state()).toStrictEqual({...before, states: [{...state, lastCheckedAt: checkedAt,
    lastReadError: "Access or send history could not be verified. The receipt was retained."}]});
});

it("refuses mixed history before approval, account pinning or a new claim", async () => {
  const f = await confirmFixture();
  const {postId,userId,intentId} = f;
  await f.t.run(({db}) => db.insert("v2PublishAttempts", {
    userId, postId, intentId, providerId:"buffer", status:"permanent-failure", retryCount:0,
    idempotencyKey: intentId + ":old-version", sanitizedResponse:{}, createdAt:1, updatedAt:1,
    submissionSnapshot:{postId, brandId:"corvo", channelId:"linkedin", title:"Earlier", content:"Earlier", timezone:"UTC"},
  }));
  const before = await f.state();
  const review = await reload(f);
  expect(review.ready).toBe(false);
  expect(review.checks.find(c=>c.id==="earlier-send")).toMatchObject({result:"fail",sentence:expect.stringMatching(/earlier.*details/i)});
  expect((await f.confirm()).outcome).not.toBe("scheduled");
  expect(await f.state()).toEqual(before);
  expect(f.service.creates).toHaveLength(0);
});

it("saves a safe actionable first-comment refusal across reloads", async () => {
  const f = await confirmFixture();
  f.service.create = {message:"First comment not supported by this plan. Private diagnostics."};
  const result = await f.confirm();
  expect(result.outcome).toBe("rejected");
  expect(result.sentence).toMatch(/first comment/i);
  const recovery = (await reload(f)).recovery;
  expect(recovery?.sentence).toMatch(/first comment/i);
  expect(JSON.stringify([result,recovery])).not.toMatch(/private diagnostics/i);
});
