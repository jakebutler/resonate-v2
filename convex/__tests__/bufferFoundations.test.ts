import {seedCapacity} from "../../test-support/queueCapacityFixture";
import {describe,it,expect,afterEach,vi} from "vitest";
import {convexTest} from "convex-test";
import schema from "../schema";
import {api,internal} from "../_generated/api";
import {socialReleaseVersion} from "../../lib/socialPayload";
import {askTurn,destinationIdentity} from "../../lib/bufferContracts";
const modules=import.meta.glob("../**/*.ts");
async function fixture(){const t=convexTest(schema,modules);const user=t.withIdentity({subject:"editor"});await user.mutation(api.publishing.seedMvpWorkspace,{});const {postId,intentId}=await user.mutation(api.publishing.createPostWithIntent,{brandId:"corvo",channelId:"linkedin",title:"Fixture",content:"Exact original copy",scheduledDate:"2030-10-07",scheduledTime:"09:00",timezone:"America/Los_Angeles"});const destination={channelId:"fixture-page",organizationId:"fixture-org",displayName:"Fixture Company",handle:"corvo-labs-us",accountType:"page",disconnected:false,locked:false,queuePaused:false,flagsVerified:true,checkedAt:Date.now(),firstComment:{value:"unknown" as const,source:"unknown" as const,checkedAt:Date.now(),evidence:"Unknown fixture plan"}};await t.mutation(internal.bufferDestinations.record,{userId:"editor",brandId:"corvo",destination});await seedCapacity(t,"editor","corvo",destination);return {t,user,postId,intentId,destination};}
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe("reviewed Buffer foundations",()=>{
 it("pins exact destination/payload/schedule and rejects drift; body fallback needs reapproval",async()=>{const {t,user,postId,destination}=await fixture();await user.mutation(api.publishing.setApproval,{postId,approvalState:"approved"});expect(await t.query(internal.publishing.getBufferSubmissionContext,{postId,userId:"editor"})).toMatchObject({eligible:false,reason:expect.stringContaining("Review")});let post=(await t.run(ctx=>ctx.db.get(postId)))!;await user.mutation(api.bufferDestinations.pin,{postId,expectedVersion:socialReleaseVersion(post),identity:destinationIdentity(destination)});expect(await t.query(internal.publishing.getBufferSubmissionContext,{postId,userId:"editor"})).toMatchObject({eligible:true});await user.mutation(api.publishing.reschedule,{postId,expectedSaveVersion: (await user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion, scheduledDate:"2030-10-08",scheduledTime:"09:00"});expect(await t.query(internal.publishing.getBufferSubmissionContext,{postId,userId:"editor"})).toMatchObject({eligible:false});expect((await t.run(ctx=>ctx.db.get(postId)))!.approvalState).toBe("approved");await user.mutation(api.publishing.updateContent,{postId,expectedSaveVersion: (await user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion, acknowledgeApprovalReset: true, linkedinFirstComment:"https://corvolabs.com/blog/fixture"});post=(await t.run(ctx=>ctx.db.get(postId)))!;await user.mutation(api.publishing.setApproval,{postId,approvalState:"approved"});await expect(user.mutation(api.bufferDestinations.pin,{postId,expectedVersion:socialReleaseVersion(post),identity:destinationIdentity(destination)})).rejects.toThrow(/unknown/);await user.mutation(api.bufferDestinations.bodyLinkAlternative,{postId,expectedVersion:socialReleaseVersion(post)});expect(await t.run(ctx=>ctx.db.get(postId))).toMatchObject({content:"Exact original copy\n\nhttps://corvolabs.com/blog/fixture",approvalState:"unapproved"});});
 it("retains verified terminal receipts, approval, and attempts on stale/error/missing responses",async()=>{const {t,postId,intentId}=await fixture();await t.run(ctx=>ctx.db.patch(postId,{approvalState:"approved"}));const stateId=await t.run(ctx=>ctx.db.insert("v2ProviderStates",{postId,intentId,providerId:"buffer",status:"queued",providerPostId:"external-post",createdAt:1,updatedAt:1}));const base={providerStateId:stateId,postId,providerPostId:"external-post",ok:true,sanitizedResponse:{}};await t.mutation(internal.publishing.recordBufferStatusRefresh,{...base,providerStateStatus:"publishing",checkedAt:100});await t.mutation(internal.publishing.recordBufferStatusRefresh,{...base,providerStateStatus:"queued",checkedAt:101});expect((await t.run(ctx=>ctx.db.get(stateId)))!.status).toBe("publishing");await t.mutation(internal.publishing.recordBufferStatusRefresh,{...base,providerStateStatus:"published",checkedAt:102,sanitizedResponse:{publishedAt:"2030-10-07T16:00:00Z",publishedUrl:"https://www.linkedin.com/posts/fixture"}});await t.mutation(internal.publishing.recordBufferStatusRefresh,{...base,providerStateStatus:"unavailable",checkedAt:103,ok:false});await t.mutation(internal.publishing.recordBufferStatusRefresh,{...base,providerStateStatus:"queued",checkedAt:104});expect(await t.run(ctx=>ctx.db.get(stateId))).toMatchObject({status:"published",publishedUrl:"https://www.linkedin.com/posts/fixture"});expect((await t.run(ctx=>ctx.db.get(postId)))!.approvalState).toBe("approved");});
 it("requires matching deletion proof and represents removal after publication separately",async()=>{const {t,postId,intentId}=await fixture();const stateId=await t.run(async ctx=>{const state=(await ctx.db.query("v2ProviderStates").withIndex("by_intent",q=>q.eq("intentId",intentId)).first())!;await ctx.db.patch(state._id,{providerId:"buffer",status:"queued",providerPostId:"external-post"});return state._id;});const args={postId,intentId,userId:"editor",brandId:"corvo" as const,intentType:"cancel" as const,providerPostId:"external-post",providerStateStatus:"cancelled" as const,ok:true};await t.mutation(internal.publishing.recordBufferCancelResult,{...args,sanitizedResponse:{}});expect((await t.run(ctx=>ctx.db.get(stateId)))!.status).toBe("cancel-requested");await t.mutation(internal.publishing.recordBufferCancelResult,{...args,sanitizedResponse:{deletionConfirmed:true}});expect((await t.run(ctx=>ctx.db.get(postId)))!.status).toBe("cancelled");await t.run(ctx=>ctx.db.patch(stateId,{status:"published",publishedAt:"2030-10-07T16:00Z"}));await t.mutation(internal.publishing.recordBufferCancelResult,{...args,intentType:"unpublish",sanitizedResponse:{deletionConfirmed:true}});expect((await t.run(ctx=>ctx.db.get(stateId)))!.status).toBe("removed");});
 it("fairly rotates beyond fifty active rows without a second polling job",async()=>{const {t,postId,intentId}=await fixture();const ids=[];for(let n=0;n<75;n++)ids.push(await t.run(ctx=>ctx.db.insert("v2ProviderStates",{postId,intentId,providerId:"buffer",status:"queued",providerPostId:`external-${n}`,createdAt:n,updatedAt:n})));const observed=new Set<string>();for(let run=0;run<2;run++){const rows=await t.query(internal.bufferDelivery.oldestActive,{limit:50});for(const row of rows){observed.add(row._id);await t.mutation(internal.publishing.recordBufferStatusRefresh,{providerStateId:row._id,postId,providerStateStatus:"queued",providerPostId:row.providerPostId,ok:true,checkedAt:10000+run});}}expect(observed.size).toBe(75);expect(ids.every(id=>observed.has(id))).toBe(true);});
 it("stops the existing cron on rate exhaustion and persists Retry-After",async()=>{const {t,postId,intentId}=await fixture();vi.stubEnv("BUFFER_LIVE_SUBMISSION","approved");vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED","approved");vi.stubEnv("BUFFER_API_KEY","fixture-secret");for(let n=0;n<8;n++)await t.run(ctx=>ctx.db.insert("v2ProviderStates",{postId,intentId,providerId:"buffer",status:"queued",providerPostId:`external-${n}`,createdAt:n,updatedAt:n}));const fetch=vi.fn().mockResolvedValue(new Response(JSON.stringify({errors:[{message:"Rate limited"}]}),{status:429,headers:{"Retry-After":"3600"}}));vi.stubGlobal("fetch",fetch);expect(await t.action(internal.bufferLive.refreshSubmittedStatuses,{})).toEqual({refreshed:0});expect(fetch).toHaveBeenCalledTimes(1);await t.action(internal.bufferLive.refreshSubmittedStatuses,{});expect(fetch).toHaveBeenCalledTimes(1);const control=await t.query(internal.bufferDelivery.control,{});expect(control?.backoffUntil).toBeGreaterThan(Date.now());});
});
describe("legacy cancellation receipts",()=>{
 it.each([true,false])("reconciles only a matching historical deletion receipt (%s)",async(proof)=>{const {t,postId,intentId}=await fixture();const stateId=await t.run(async ctx=>{const state=(await ctx.db.query("v2ProviderStates").withIndex("by_intent",q=>q.eq("intentId",intentId)).first())!;await ctx.db.patch(state._id,{providerId:"buffer",status:"cancel-intent-recorded",providerPostId:"external-legacy",simulated:false});if(proof)await ctx.db.insert("v2AuditEvents",{userId:"editor",brandId:"corvo",postId,intentId,action:"provider.buffer_cancel",summary:"Buffer cancel/delete recorded.",metadata:{providerPostId:"external-legacy",sanitizedResponse:{providerId:"buffer",intentType:"cancel"}},createdAt:1});return state._id;});await t.mutation(internal.bufferDelivery.reconcileLegacyCancellation,{providerStateId:stateId});expect((await t.run(ctx=>ctx.db.get(stateId)))!.status).toBe(proof?"cancelled":"needs-review");});
});

it("selects live Buffer receipts before bounding mixed providers and mock-like Buffer receipts", async () => {
  const { t, postId, intentId } = await fixture();
  for (let n = 0; n < 10; n++)
    await t.run((ctx) =>
      ctx.db.insert("v2ProviderStates", {
        postId,
        intentId,
        providerId: n % 2 ? "buffer" : "mock",
        status: "queued",
        providerPostId: `mock-${n}`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    );
  const id = await t.run((ctx) =>
    ctx.db.insert("v2ProviderStates", {
      postId,
      intentId,
      providerId: "buffer",
      status: "queued",
      providerPostId: "live-fixture",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }),
  );
  expect(
    (await t.query(internal.bufferDelivery.oldestActive, { limit: 1 })).map(
      (s) => s._id,
    ),
  ).toEqual([id]);
});
it.each([true, false])(
  "releases a legacy cancellation allocation only with matching deletion proof (%s)",
  async (proof) => {
    const { t, user, postId, intentId, destination } = await fixture();
    await user.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });
    const post = (await t.run((ctx) => ctx.db.get(postId)))!;
    await user.mutation(api.bufferDestinations.pin, {
      postId,
      expectedVersion: socialReleaseVersion(post),
      identity: destinationIdentity(destination),
    });
    const claim = await t.mutation(internal.publishing.claimBufferSubmission, {
      postId,
      userId: "editor",
    });
    if (!claim.eligible) throw new Error("Fixture held");
    const stateId = await t.run(async (ctx) => {
      const state = (await ctx.db
        .query("v2ProviderStates")
        .withIndex("by_intent", (q) => q.eq("intentId", intentId))
        .first())!;
      await ctx.db.patch(state._id, {
        providerId: "buffer",
        status: "cancel-intent-recorded",
        providerPostId: "external-legacy",
        lastAttemptId: claim.attemptId,
      });
      if (proof)
        await ctx.db.insert("v2AuditEvents", {
          userId: "editor",
          brandId: "corvo",
          postId,
          intentId,
          action: "provider.buffer_cancel",
          summary: "Confirmed matching deletion",
          metadata: {
            providerPostId: "external-legacy",
            sanitizedResponse: {
              providerId: "buffer",
              deletionConfirmed: true,
            },
          },
          createdAt: 1,
        });
      return state._id;
    });
    await t.mutation(internal.bufferDelivery.reconcileLegacyCancellation, {
      providerStateId: stateId,
    });
    expect(
      (await t.run((ctx) => ctx.db.query("queueDispatchClaims").collect()))[0]
        .status,
    ).toBe(proof ? "released" : "active");
  },
);

it.each(["cancelled", "removed"] as const)(
  "allows planning dates after verified %s without permitting replay",
  async (status) => {
    const { t, user, postId, intentId } = await fixture();
    await user.mutation(api.publishing.setApproval, {
      postId,
      approvalState: "approved",
    });
    const post = (await t.run((ctx) => ctx.db.get(postId)))!;
    const attemptId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("v2PublishAttempts", {
        postId,
        intentId,
        userId: "editor",
        providerId: "buffer",
        status: "success",
        providerPostId: "external-post",
        retryCount: 0,
        idempotencyKey: "accepted-fixture",
        submissionSnapshot: {
          postId,
          brandId: "corvo",
          channelId: "linkedin",
          title: post.title,
          content: post.content,
          timezone: post.timezone,
        },
        sanitizedResponse: { postId: "external-post" },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      const state = (await ctx.db
        .query("v2ProviderStates")
        .withIndex("by_intent", (q) => q.eq("intentId", intentId))
        .first())!;
      await ctx.db.patch(state._id, {
        providerId: "buffer",
        providerPostId: "external-post",
        lastAttemptId: id,
        status,
      });
      return id;
    });
    const before = await t.run((ctx) => ctx.db.get(attemptId));
    await user.mutation(api.publishing.reschedule, {
      postId,
      expectedSaveVersion: (await user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion,
      scheduledDate: "2030-10-08",
      scheduledTime: "09:00",
    });
    expect(await t.run((ctx) => ctx.db.get(postId))).toMatchObject({
      scheduledDate: "2030-10-08",
      content: post.content,
      approvalState: "approved",
    });
    expect(await t.run((ctx) => ctx.db.get(attemptId))).toEqual(before);
    expect(
      (await user.query(api.articleDependencies.details, { postId }))
        .scheduleHold,
    ).toBeNull();
    expect(
      await t.query(internal.publishing.getBufferSubmissionContext, {
        postId,
        userId: "editor",
      }),
    ).toMatchObject({ eligible: false });
    await t.run((ctx) => ctx.db.patch(attemptId, { status: "ambiguous" }));
    await expect(
      user.mutation(api.publishing.reschedule, {
        postId,
        expectedSaveVersion: (await user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion,
        scheduledDate: "2030-10-09",
      }),
    ).rejects.toThrow(/pending or uncertain/);
  },
);

it.each(["mock", "buffer"] as const)(
  "bounds only Buffer attempt history when %s has over one hundred attempts",
  async (providerId) => {
    const { t, user, postId, intentId } = await fixture();
    const post = (await t.run((ctx) => ctx.db.get(postId)))!;
    const attempt = {
      postId,
      intentId,
      userId: "editor",
      providerId,
      status: "retryable-failure" as const,
      retryCount: 0,
      submissionSnapshot: {
        postId,
        brandId: "corvo" as const,
        channelId: "linkedin" as const,
        title: post.title,
        content: post.content,
        timezone: post.timezone,
      },
      sanitizedResponse: {},
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await t.run(async (ctx) => {
      for (let n = 0; n < 110; n++)
        await ctx.db.insert("v2PublishAttempts", {
          ...attempt,
          idempotencyKey: `unrelated-${n}`,
        });
    });
    if (providerId === "buffer") {
      await expect(
        user.mutation(api.publishing.reschedule, {
          postId,
          expectedSaveVersion: (await user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion,
          scheduledDate: "2030-10-08",
        }),
      ).rejects.toThrow(/history exceeds/);
    } else {
      await user.mutation(api.publishing.reschedule, {
        postId,
        expectedSaveVersion: (await user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion,
        scheduledDate: "2030-10-08",
      });
      expect((await t.run((ctx) => ctx.db.get(postId)))!.scheduledDate).toBe(
        "2030-10-08",
      );
      await t.run(async (ctx) => {
        await ctx.db.insert("v2PublishAttempts", {
          ...attempt,
          providerId: "buffer",
          status: "pending",
          idempotencyKey: "older-buffer-pending",
        });
        for (let n = 0; n < 110; n++)
          await ctx.db.insert("v2PublishAttempts", {
            ...attempt,
            idempotencyKey: `newer-unrelated-${n}`,
          });
      });
      await expect(
        user.mutation(api.publishing.reschedule, {
          postId,
          expectedSaveVersion: (await user.query(api.publishing.getCalendarItem, { postId }))!.saveVersion,
          scheduledDate: "2030-10-09",
        }),
      ).rejects.toThrow(/pending or uncertain/);
    }
  },
);
it("counts from the send, not from the draft, and asks about posts that are due before the daily looks", async () => {
  const { t, postId, intentId } = await fixture();
  const HOUR = 3_600_000;
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  try {
    const now = Date.now() + 100 * HOUR;
    const add = (providerPostId: string, status: "queued" | "needs-review", sentAt: number, over: { dueAt?: string; lastCheckedAt?: number }, planned?: number) => t.run(async (ctx) => {
      const lastAttemptId = await ctx.db.insert("v2PublishAttempts", {
        postId, intentId, userId: "editor", providerId: "buffer", status: "success", idempotencyKey: providerPostId, retryCount: 0, sanitizedResponse: {}, createdAt: sentAt, updatedAt: now,
        submissionSnapshot: { postId: String(postId), brandId: "corvo", channelId: "linkedin", title: "Fixture", content: "Words", timezone: "UTC",
          ...(planned === undefined ? {} : { scheduledDate: new Date(planned).toISOString().slice(0, 10), scheduledTime: new Date(planned).toISOString().slice(11, 16) }) },
      });
      await ctx.db.insert("v2ProviderStates", { postId, intentId, providerId: "buffer", status, providerPostId, lastAttemptId, createdAt: 1, updatedAt: now, ...over });
    });
    // All of these rows are 100 hours old, like the drafts they belong to.
    await add("daily", "queued", now - 90 * HOUR, { dueAt: new Date(now + 50 * HOUR).toISOString(), lastCheckedAt: now - 30 * HOUR });
    await add("waits", "queued", now - 90 * HOUR, { dueAt: new Date(now + 50 * HOUR).toISOString(), lastCheckedAt: now - HOUR });
    await add("just-sent", "needs-review", now - HOUR, { dueAt: new Date(now + 48 * HOUR).toISOString(), lastCheckedAt: now - HOUR });
    await add("sent-long-ago", "needs-review", now - 90 * HOUR, { dueAt: new Date(now + 48 * HOUR).toISOString(), lastCheckedAt: now - HOUR });
    await add("due", "queued", now - 90 * HOUR, { dueAt: new Date(now - HOUR).toISOString(), lastCheckedAt: now - 2 * HOUR });
    // Buffer never said when this one goes out.
    await add("no-time", "queued", now - 90 * HOUR, { lastCheckedAt: now - 90 * 60_000 }, now - HOUR);
    vi.setSystemTime(now);
    const asked = async (limit: number) => (await t.query(internal.bufferDelivery.oldestActive, { limit })).map((row: { providerPostId: string }) => row.providerPostId);
    expect(await asked(50)).toEqual(["due", "no-time", "just-sent", "daily"]);
    expect(await asked(1)).toEqual(["due"]);
  } finally {
    vi.useRealTimers();
  }
});
it("still finds out what came of the others while cancellations never settle", async () => {
  const { t, postId, intentId } = await fixture();
  const HOUR = 3_600_000;
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  try {
    const start = Date.now();
    const add = (providerPostId: string, status: "cancel-requested" | "queued", dueAt: number) => t.run((ctx) =>
      ctx.db.insert("v2ProviderStates", { postId, intentId, providerId: "buffer", status, providerPostId, dueAt: new Date(dueAt).toISOString(), createdAt: 1, updatedAt: 1, lastCheckedAt: start }));
    const stuck = [];
    for (let n = 0; n < 6; n++) stuck.push(await add(`stuck-${n}`, "queued", start + 300 * HOUR));
    const due = await add("due", "queued", start + 30 * HOUR);
    // The owner takes six back, and Buffer never says that they are gone.
    for (const id of stuck) {
      const intent = await t.run(async (ctx) => ctx.db.insert("v2PublishingIntents", (({ _id, _creationTime, ...rest }) => rest)((await ctx.db.get(intentId))!)));
      await t.run((ctx) => ctx.db.patch(id, { intentId: intent }));
      const providerPostId = (await t.run((ctx) => ctx.db.get(id)))!.providerPostId!;
      await t.mutation(internal.publishing.recordBufferCancelResult, { postId, intentId: intent, userId: "editor", brandId: "corvo", intentType: "cancel", providerPostId, providerStateStatus: "cancelled", ok: false, sanitizedResponse: {} });
      expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({ status: "cancel-requested", cancelRequestedAt: start });
    }
    const asked: string[][] = [];
    for (let hour = 1; hour <= 31; hour++) {
      vi.setSystemTime(start + hour * HOUR);
      const rows = await t.query(internal.bufferDelivery.oldestActive, { limit: 6 }) as { _id: typeof due; providerPostId: string }[];
      asked.push(rows.map((row) => row.providerPostId));
      for (const row of rows) await t.run((ctx) => ctx.db.patch(row._id, { lastCheckedAt: Date.now() }));
    }
    expect(asked[0]).toHaveLength(6);
    expect(asked[0].every((id) => id.startsWith("stuck"))).toBe(true);
    // After a day the others get their daily look, and the post is asked about as soon as its time has come.
    expect(asked.slice(23)).toEqual([["due"], [], [], [], [], [], ["due"], ["due"]]);
  } finally {
    vi.useRealTimers();
  }
});
it("starts the day of a cancellation from before it was written down with the first look", async () => {
  const { t, postId, intentId } = await fixture();
  const id = await t.run((ctx) => ctx.db.insert("v2ProviderStates", { postId, intentId, providerId: "buffer", status: "cancel-requested", providerPostId: "old", createdAt: 1, updatedAt: 1 }));
  const look = (checkedAt: number, ok: boolean) => t.mutation(internal.publishing.recordBufferStatusRefresh, { providerStateId: id, postId, providerStateStatus: "queued", providerPostId: "old", ok, checkedAt });
  const state = () => t.run((ctx) => ctx.db.get(id));
  await look(1000, false);
  expect(await state()).toMatchObject({ status: "cancel-requested", cancelRequestedAt: 1000 });
  await look(2000, false);
  expect(await state()).toMatchObject({ lastCheckedAt: 2000, cancelRequestedAt: 1000 });
  // Buffer still has it, so it was not deleted.
  await look(3000, true);
  expect(await state()).toMatchObject({ status: "queued" });
  expect(await state()).not.toHaveProperty("cancelRequestedAt");
});
it("asks again soon when Buffer's answer is older than what is saved, or goes back on it", async () => {
  const { t, postId, intentId } = await fixture();
  const HOUR = 3_600_000;
  const due = Date.UTC(2033, 4, 18);
  const saved = "2033-05-18T00:05:00.000Z", before = "2033-05-17T00:00:00.000Z";
  for (const [status, providerStateStatus, ok, providerUpdatedAt] of [
    ["queued", "queued", false, before], ["queued", "queued", true, before], ["publishing", "queued", true, saved],
  ] as const) {
    const id = await t.run((ctx) => ctx.db.insert("v2ProviderStates", {
      postId, intentId, providerId: "buffer", status, providerPostId: "p", dueAt: new Date(due).toISOString(), providerUpdatedAt: Date.parse(saved), createdAt: 1, updatedAt: 1, lastCheckedAt: due + HOUR,
    }));
    const now = due + 6.5 * HOUR;
    await t.mutation(internal.publishing.recordBufferStatusRefresh, { providerStateId: id, postId, providerStateStatus, providerPostId: "p", ok, checkedAt: now, sanitizedResponse: { providerUpdatedAt } });
    const state = (await t.run((ctx) => ctx.db.get(id)))!;
    expect(state).toMatchObject({ status, lastCheckedAt: now, lastReadError: expect.any(String) });
    expect(askTurn(state, null, now + HOUR)).toBe("first");
    // Not for ever, or it would use up the requests of the others.
    expect(askTurn({ ...state, lastCheckedAt: due + 12.5 * HOUR }, null, due + 13.5 * HOUR)).toBeNull();
  }
});
