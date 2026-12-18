import { convexTest } from "convex-test";
import { defineSchema } from "convex/server";
import { afterEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import schema from "../schema";
import { articleArtifactVersion } from "../../lib/articleContracts";
import { blogEditorialFingerprint } from "../../lib/blogContract";
import { destinationIdentity } from "../../lib/bufferContracts";
import { fingerprintPostContent } from "../../lib/domain";
import { socialReleaseVersion } from "../../lib/socialPayload";
import { seedCapacity } from "../../test-support/queueCapacityFixture";
import { buildReviewed, changedReviewFields } from "../publishReview";
import { UNPLACED_MESSAGE } from "../intentPlacement";
import { readPublishReadiness, type PublishReadiness } from "../publishReadiness";

const modules = import.meta.glob("../**/*.ts");
const brandId = "corvo",
  userId = "writer";
const schedule = {
  scheduledDate: "2035-09-03",
  scheduledTime: "14:30",
  timezone: "America/Los_Angeles",
};
const comment = "Read more here.";
const link = "https://example.com/article";
const identity = destinationIdentity({ channelId: "page", organizationId: "org" });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function fixture({ approved = true, future = false, firstComment = true } = {}) {
  vi.stubEnv("BUFFER_LIVE_SUBMISSION", "approved");
  vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", "true");
  vi.stubEnv("BUFFER_API_KEY", "private-test-value");
  vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected request")));
  const t = convexTest(
    future ? defineSchema(schema.tables, { schemaValidation: false }) : schema,
    modules,
  );
  const user = t.withIdentity({ subject: userId });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const { postId, intentId } = await user.mutation(api.publishing.createPostWithIntent, {
    brandId,
    channelId: "linkedin",
    title: "A post",
    content: "An update",
    ...schedule,
  });
  const destination = {
    channelId: "page",
    organizationId: "org",
    displayName: "Company",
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
      evidence: "Plan",
    },
  };
  await t.mutation(internal.bufferDestinations.record, { userId, brandId, destination });
  await seedCapacity(t, userId, brandId, destination);
  const { account, observation, plan, membership, channel } = await t.run(async ({ db }) => ({
    account: (await db.query("bufferDestinations").unique())!,
    observation: (await db.query("queueObservations").unique())!,
    plan: (await db.query("queueConstraints").unique())!,
    membership: (await db
      .query("v2BrandMemberships")
      .withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId))
      .unique())!,
    channel: (await db
      .query("v2Channels")
      .withIndex("by_brand_and_channel", (q) => q.eq("brandId", brandId).eq("channelId", "linkedin"))
      .unique())!,
  }));
  const postPatch = (patch: Partial<Doc<"v2Posts">>) => t.run(({ db }) => db.patch(postId, patch));
  const intentPatch = (patch: Partial<Doc<"v2PublishingIntents">>) =>
    t.run(({ db }) => db.patch(intentId, patch));
  const accountPatch = (patch: Partial<typeof account>) =>
    t.run(({ db }) => db.patch(account._id, patch));
  const flags = (patch: Partial<NonNullable<typeof account.destination>>) =>
    accountPatch({ destination: { ...destination, ...patch } });
  const queue = (patch: Partial<typeof observation.observation>) =>
    t.run(({ db }) =>
      db.patch(observation._id, { observation: { ...observation.observation, ...patch } }),
    );
  const limit = (patch: Partial<typeof plan>) => t.run(({ db }) => db.patch(plan._id, patch));
  const date = async (patch: Partial<typeof schedule>) => {
    await postPatch(patch);
    await intentPatch(patch);
  };
  async function copy(patch: Partial<Doc<"v2Posts">>) {
    const post = { ...(await t.run(({ db }) => db.get(postId)))!, ...patch };
    const contentFingerprint = fingerprintPostContent(post);
    await postPatch({
      ...patch,
      contentFingerprint,
      ...(post.destinationReview
        ? { destinationReview: { ...post.destinationReview, fingerprint: socialReleaseVersion(post) } }
        : {}),
    });
    await intentPatch({ contentFingerprint });
  }
  await copy({
    linkedinFirstComment: firstComment ? "  " + comment + " " : undefined,
    platformSettings: { hashtags: [" Test ", "#space"] },
  });
  async function confirm() {
    await user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
    const post = (await t.run(({ db }) => db.get(postId)))!;
    await user.mutation(api.bufferDestinations.pin, {
      postId,
      identity,
      expectedVersion: socialReleaseVersion(post),
    });
  }
  if (approved) await confirm();
  async function attempt(status: Doc<"v2PublishAttempts">["status"], oldKey = false) {
    return t.run(async ({ db }) => {
      const intent = (await db.get(intentId))!;
      return db.insert("v2PublishAttempts", {
        userId,
        postId,
        intentId,
        providerId: "buffer",
        retryCount: 0,
        status,
        idempotencyKey: intentId + ":" + (oldKey ? "old" : intent.contentFingerprint),
        submissionSnapshot: {
          postId,
          brandId,
          channelId: "linkedin",
          title: "A post",
          content: "An update",
          ...schedule,
        },
        sanitizedResponse: {},
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    });
  }
  const read = (): Promise<PublishReadiness> =>
    user.query(api.publishReadiness.getPublishReadiness, { postId });
  const send = (retry = false) => user.action(api.bufferLive.submit, { postId, retry });
  const state = () =>
    t.run(async ({ db }) => ({
      post: await db.get(postId),
      intent: await db.get(intentId),
      attempts: await db.query("v2PublishAttempts").collect(),
      claims: await db.query("queueDispatchClaims").collect(),
      audits: await db.query("v2AuditEvents").collect(),
      accounts: await db.query("bufferDestinations").collect(),
      capacity: await db.query("queueObservations").collect(),
    }));
  return {
    t,
    user,
    read,
    send,
    state,
    confirm,
    postId,
    intentId,
    copy,
    postPatch,
    intentPatch,
    attempt,
    accountPatch,
    flags,
    queue,
    limit,
    date,
    observation,
    account,
    membership,
    channel,
    destination,
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
const row = (r: PublishReadiness, id: string) => r.checks.find((c) => c.id === id);
const stale = () => Date.now() - 16 * 60_000;
const noTime = ({ date }: Fixture) => date({ scheduledTime: undefined });
const noCapacity = ({ t, observation }: Fixture) => t.run(({ db }) => db.delete(observation._id));
const staleAccount = ({ flags }: Fixture) => flags({ checkedAt: stale() });

it("reports time, account and capacity together, each with its own fix", async () => {
  const f = await fixture({ approved: false });
  await noTime(f);
  await staleAccount(f);
  await noCapacity(f);
  const result = await f.read();
  expect(result.ready).toBe(false);
  expect(row(result, "time")).toMatchObject({ result: "fail", fix: { kind: "field" } });
  expect(row(result, "account")).toMatchObject({
    result: "fail",
    fix: { target: "bufferLive.refreshPostDestination" },
  });
  expect(row(result, "capacity")).toMatchObject({
    result: "unknown",
    fix: { target: "bufferLive.refreshPostCapacity" },
  });
  expect(new Set(["time", "account", "capacity"].map((id) => row(result, id)?.sentence)).size).toBe(3);
  expect(result.preview).toBeUndefined();
  expect(result.reviewed).toBeUndefined();
});

it("reads without writes or service calls, then matches the exact eligible send after both confirmations", async () => {
  const f = await fixture({ approved: false });
  const before = await f.state();
  const r = await f.read();
  expect(r.ready).toBe(true);
  expect(r.checks.filter((c) => c.result !== "pass").map((c) => [c.id, c.result])).toEqual([
    ["approval", "confirmed-by-review"],
    ["account-review", "confirmed-by-review"],
  ]);
  expect(r.preview).toEqual({
    text: "An update\n\n#Test #space",
    firstComment: comment,
    accountLabel: "Company",
    date: schedule.scheduledDate,
    time: schedule.scheduledTime,
    timezone: schedule.timezone,
  });
  expect(r.route).toMatchObject({ kind: "brand-route", destinationIdentity: identity });
  expect(r.reviewed).toBeTruthy();
  const rebuilt = await f.t.run(async (ctx) => buildReviewed(ctx, (await ctx.db.get(f.postId))!));
  expect(rebuilt).toBe(r.reviewed);
  expect(JSON.stringify(r)).not.toContain("private-test-value");
  expect(await f.read()).toEqual(r);
  expect(await f.state()).toEqual(before);
  expect(fetch).not.toHaveBeenCalled();
  await f.confirm();
  expect((await f.read()).checks.every((c) => c.result === "pass")).toBe(true);
  const send = await f.t.query(internal.publishing.getBufferSubmissionContext, {
    userId,
    postId: f.postId,
  });
  expect(send).toMatchObject({
    eligible: true,
    submission: { content: r.preview!.text, firstComment: r.preview!.firstComment },
  });
});

it("omits inapplicable checks and directs a draft with no route to Connections", async () => {
  const f = await fixture({ approved: false, firstComment: false });
  vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "personal:me");
  const r = await f.read();
  expect(row(r, "first-comment")).toBeUndefined();
  expect(row(r, "article")).toBeUndefined();
  expect(row(r, "route")).toMatchObject({ result: "fail", fix: { kind: "connections" } });
  expect(r.ready).toBe(false);
});

it("binds the review to the post, attempt identity and state, text, account, schedule and evidence", async () => {
  const f = await fixture({ approved: false });
  const seen = new Set<string>();
  async function changed() {
    const r = await f.read();
    const digest = await f.t.run(async ctx => buildReviewed(ctx, (await ctx.db.get(f.postId))!));
    // After the first legacy attempt, identity still changes but a fresh
    // scheduling token is withheld until earlier history can be verified.
    expect(r.ready).toBe(seen.size === 0);
    expect(r.reviewed).toBe(seen.size === 0 ? digest : undefined);
    expect(seen.has(digest)).toBe(false);
    seen.add(digest);
  }
  await changed();
  const id = await f.attempt("unavailable", true);
  await changed();
  await f.t.run(({ db }) => db.patch(id, { status: "permanent-failure" }));
  await changed();
  await f.attempt("permanent-failure", true);
  await changed();
  await f.copy({ platformSettings: { hashtags: ["Different"] } });
  await changed();
  await f.copy({ linkedinFirstComment: "A different comment" });
  await changed();
  await f.date({ timezone: "UTC" });
  await changed();
  await f.limit({ revision: 2 });
  await changed();
  await seedCapacity(f.t, userId, brandId, f.destination);
  await changed();
  const other = { ...f.destination, channelId: "another" };
  await f.flags(other);
  await seedCapacity(f.t, userId, brandId, other);
  await changed();
});

it("identifies each disabled setting without exposing server values or names in sentences", async () => {
  const f = await fixture();
  vi.stubEnv("BUFFER_LIVE_SUBMISSION", "1");
  vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", "no");
  vi.stubEnv("BUFFER_API_KEY", " ");
  const r = await f.read();
  expect(row(r, "live-switches")?.sentence).toMatch(/turned off.*not been approved/);
  expect(row(r, "credentials")?.result).toBe("fail");
  expect(JSON.stringify(r.checks.map((c) => c.sentence))).not.toMatch(/BUFFER_|LIVE_PROVIDER/);
});

it("compares each field even when the new version is blocked", async () => {
  const f = await fixture({ approved: false });
  const before = (await f.read()).reviewed!;
  expect(changedReviewFields(before, before)).toEqual([]);
  expect(changedReviewFields("invalid", before).length).toBeGreaterThan(0);
  await f.copy({
    content: "{{articleUrl}}",
    platformSettings: { hashtags: ["new"] },
    linkedinFirstComment: "Changed",
  });
  await f.date({ scheduledTime: "12:00", timezone: "UTC" });
  await f.flags({ channelId: "other" });
  await f.attempt("pending");
  expect((await f.read()).reviewed).toBeUndefined();
  const current = await f.t.run(async (ctx) => buildReviewed(ctx, (await ctx.db.get(f.postId))!));
  expect(changedReviewFields(before, current)).toEqual([
    "text",
    "hashtags",
    "firstComment",
    "time",
    "timezone",
    "account",
    "evidence",
    "attempt",
  ]);
});

async function article(
  f: Fixture,
  evidence?: Partial<Doc<"articlePublications">["evidence"]>,
  issue?: "url" | "placement" | "series" | "malformed",
) {
  const { postId: articlePostId } = await f.user.mutation(api.publishing.createPostWithIntent, {
    brandId,
    channelId: "corvo-blog",
    title: "Article",
    content: "An article",
  });
  const artifact = {
    repository: "example/site",
    prNumber: 1,
    branchName: "post",
    mdxPath: "blog/post.mdx",
    canonicalUrl: link,
  };
  if (issue === "series" || issue === "malformed") {
    return f.t.run(async ({ db }) => {
      const seriesId = await db.insert("postSeries", {
        userId,
        brandId,
        title: "A series",
        revision: 1,
        createdAt: 1,
        updatedAt: 1,
      });
      const entryId = await db.insert("seriesEntries", {
        seriesId,
        key: "one",
        sequence: 1,
        articlePostId: issue === "series" ? articlePostId : undefined,
        companionPostIds: [f.postId],
      });
      await db.insert("seriesPostLinks", { postId: f.postId, seriesId, entryId });
    });
  }
  await f.copy({
    content: link,
    companionLink: {
      placement: "body",
      articlePostId,
      canonicalUrl: issue === "url" ? "https://example.com/old" : link,
      resolvedPlacement: issue === "placement" ? undefined : "body",
    },
  });
  await f.t.run(async ({ db }) => {
    await db.patch(articlePostId, { blogArtifact: artifact });
    const parent = (await db.get(articlePostId))!;
    if (evidence)
      await db.insert("articlePublications", {
        userId,
        postId: articlePostId,
        key: "one",
        evidence: {
          checkedAt: Date.now(),
          editorialVersion: blogEditorialFingerprint(parent),
          artifactVersion: articleArtifactVersion(artifact),
          prState: "merged",
          deploymentState: "success",
          mergeSha: "merge",
          deploymentSha: "merge",
          articleBlobSha: "blob",
          deploymentContainsArticle: true,
          availability: "verified",
          ...evidence,
        },
      });
  });
}

async function reservations(f: Fixture, count: number) {
  await f.limit({ channelLimit: 200, organizationLimit: 200, dailyLimit: 2 });
  await f.queue({ organizationLimit: 200 });
  const { postId } = await f.user.mutation(api.publishing.createPostWithIntent, {
    brandId,
    channelId: "linkedin",
    title: "No date",
    content: "Reserved",
  });
  await f.t.run(async ({ db }) => {
    const seriesId = await db.insert("postSeries", {
      userId,
      brandId,
      title: "Reserved",
      revision: 1,
      createdAt: 1,
      updatedAt: 1,
    });
    const { _id, _creationTime, ...data } = (await db.get(postId))!;
    for (let i = 0; i < count; i++)
      await db.insert("queueReservations", {
        userId,
        brandId,
        seriesId,
        postId: i === 0 ? _id : await db.insert("v2Posts", { ...data, createdAt: _creationTime + i }),
        identity,
        channelId: "page",
        organizationId: "org",
        actor: userId,
        status: "reserved",
        updatedAt: 1,
      });
  });
}

it("checks the article, comment and plan independently of time, account and queue errors", async () => {
  const f = await fixture();
  await article(f, { checkedAt: 0 });
  await noTime(f);
  await f.flags({
    flagsVerified: false,
    firstComment: { ...f.destination.firstComment, value: "unsupported" },
  });
  await f.queue({ complete: false });
  await f.limit({ checkedAt: 0 });
  const result = await f.read();
  for (const id of ["time", "article", "first-comment"]) expect(row(result, id)?.result).toBe("fail");
  for (const id of ["account", "capacity", "plan-limit"])
    expect(row(result, id)?.result).toBe("unknown");
});

it("binds the review to current article evidence without leaking service errors", async () => {
  const f = await fixture();
  await article(f, {});
  const first = await f.read();
  expect(row(first, "article")?.result).toBe("pass");
  expect(first.ready).toBe(true);
  await f.t.run(async ({ db }) => {
    const record = (await db.query("articlePublications").unique())!;
    await db.patch(record._id, {
      evidence: { ...record.evidence, checkedAt: record.evidence.checkedAt + 1 },
    });
  });
  expect(changedReviewFields(first.reviewed!, (await f.read()).reviewed!)).toEqual(["evidence"]);
  await f.t.run(async ({ db }) => {
    const record = (await db.query("articlePublications").unique())!;
    await db.patch(record._id, {
      evidence: { ...record.evidence, availability: "unverified", reason: "private-test-value" },
    });
  });
  const result = await f.read();
  expect(row(result, "article")?.result).toBe("unknown");
  expect(JSON.stringify(result)).not.toContain("private-test-value");
});

it("reports unpublishable title text that would prevent approval", async () => {
  const f = await fixture({ approved: false });
  await f.copy({ title: "{{unfinished}}" });
  expect(row(await f.read(), "text")).toMatchObject({ result: "fail", fix: { target: "title" } });
  await expect(f.confirm()).rejects.toThrow();
});

it("never shows a verified account after a refresh reported an identity mismatch", async () => {
  const f = await fixture();
  await f.accountPatch({ error: "identity-mismatch" });
  const result = await f.read();
  expect(row(result, "account")).toMatchObject({ result: "fail" });
  expect(row(result, "capacity")?.result).toBe("unknown");
  expect(result.ready).toBe(false);
});

const duplicate = "Duplicate submission prevented.";
const denied = "Post not found";
const missingComment =
  "First-comment entitlement is unknown; explicitly review a body-link alternative or confirm entitlement.";
const refusals: [string, string, string, (f: Fixture) => unknown, string?][] = [
  [
    "Live sending is turned off.",
    "live-switches",
    "fail",
    () => vi.stubEnv("BUFFER_LIVE_SUBMISSION", "off"),
  ],
  [
    "Live sending has not been approved.",
    "live-switches",
    "fail",
    () => vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", ""),
  ],
  ["The Buffer key is missing.", "credentials", "fail", () => vi.stubEnv("BUFFER_API_KEY", " ")],
  [
    "Buffer API backoff is active; wait and prepare a fresh review.",
    "service-wait",
    "fail",
    ({ t }) => t.mutation(internal.bufferDelivery.recordBackoff, { backoffUntil: Date.now() + 60000 }),
  ],
  [denied, "access", "hidden", ({ postPatch }) => postPatch({ userId: "someone-else" })],
  [
    "Brand access denied",
    "access",
    "hidden",
    ({ t, membership }) => t.run(({ db }) => db.delete(membership._id)),
  ],
  [
    "Editor access required for Buffer dispatch.",
    "access",
    "fail",
    ({ t, membership }) => t.run(({ db }) => db.patch(membership._id, { role: "viewer" })),
  ],
  [UNPLACED_MESSAGE, "time", "fail", ({ intentPatch }) => intentPatch({ placement: "unplaced" })],
  [
    "Buffer live submission is only available for LinkedIn posts.",
    "channel",
    "fail",
    ({ postPatch }) => postPatch({ channelId: "x" }),
  ],
  [
    "No Buffer LinkedIn channel mapping exists for brand corvo.",
    "route",
    "fail",
    () => vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "personal:mine"),
  ],
  [
    "Publishing accounts are not ready.",
    "route",
    "fail",
    ({ t, postId }) =>
      t.run(({ db }) => {
        const patch = { accountId: "future", updatedAt: Date.now() };
        return db.patch(postId, patch);
      }),
    "future",
  ],
  [
    "Channel is not routable.",
    "route",
    "fail",
    ({ t, channel }) => t.run(({ db }) => db.patch(channel._id, { routable: false })),
  ],
  [
    "Publishing intent not found",
    "saved-version",
    "fail",
    ({ t, intentId }) => t.run(({ db }) => db.delete(intentId)),
  ],
  [
    "Post is not approved.",
    "approval",
    "confirmed-by-review",
    ({ intentPatch }) => intentPatch({ approvalState: "unapproved" }),
  ],
  ["Scheduled date is required.", "time", "fail", ({ date }) => date({ scheduledDate: undefined })],
  [
    "Content changed after approval.",
    "approval",
    "confirmed-by-review",
    ({ intentPatch }) => intentPatch({ contentFingerprint: "old" }),
  ],
  [
    "Saved post and publishing intent schedules differ; review the exact date again.",
    "saved-version",
    "fail",
    ({ intentPatch }) => intentPatch({ timezone: "UTC" }),
  ],
  ["Save an exact local date and time.", "time", "fail", noTime],
  [
    "Scheduled time has passed; explicitly review a new date.",
    "time",
    "fail",
    ({ date }) => date({ scheduledDate: "2000-01-01" }),
  ],
  [
    "Invalid calendar date, IANA timezone or DST local time.",
    "time",
    "fail",
    ({ date }) => date({ timezone: "invalid" }),
  ],
  [
    "This post's place in its series could not be confirmed. Open the series to repair it.",
    "article",
    "unknown",
    (f) => article(f, undefined, "malformed"),
  ],
  [
    "Link the series companion's parent article and review its canonical URL.",
    "article",
    "fail",
    (f) => article(f, undefined, "series"),
  ],
  ["Review the current canonical article URL.", "article", "fail", (f) => article(f, undefined, "url")],
  [
    "Resolve the final article link in the reviewed body/comment.",
    "article",
    "fail",
    (f) => article(f, undefined, "placement"),
  ],
  ["Article publication has not been verified.", "article", "unknown", (f) => article(f)],
  [
    "Article version changed; verify the current article.",
    "article",
    "fail",
    (f) => article(f, { editorialVersion: "old" }),
  ],
  [
    "Article publication evidence is stale; check it again.",
    "article",
    "fail",
    (f) => article(f, { checkedAt: 0 }),
  ],
  ["Article PR is open.", "article", "fail", (f) => article(f, { prState: "open" })],
  ["Article PR is draft.", "article", "fail", (f) => article(f, { prState: "draft" })],
  ["Article PR is closed.", "article", "fail", (f) => article(f, { prState: "closed" })],
  ["Article PR is unknown.", "article", "unknown", (f) => article(f, { prState: "unknown" })],
  [
    "Exact Production deployment is unverified.",
    "article",
    "unknown",
    (f) => article(f, { deploymentState: "unknown" }),
  ],
  [
    "Canonical article availability is unverified.",
    "article",
    "unknown",
    (f) => article(f, { availability: "unverified" }),
  ],
  [
    "Parent article is inaccessible or has changed.",
    "article",
    "fail",
    ({ postPatch, postId }) =>
      postPatch({ companionLink: { articlePostId: postId, placement: "body" } }),
  ],
  [
    "Destination refresh failed; refresh Connections before dispatch.",
    "account",
    "unknown",
    ({ accountPatch }) => accountPatch({ error: "private-test-value" }),
  ],
  [
    "Destination is unverified; refresh Connections.",
    "account",
    "unknown",
    ({ accountPatch }) => accountPatch({ destination: undefined }),
  ],
  ["Destination verification is stale; refresh Connections.", "account", "fail", staleAccount],
  [
    "Destination connection flags are unknown.",
    "account",
    "unknown",
    ({ flags }) => flags({ flagsVerified: false }),
  ],
  [
    "Reconnect the destination in Buffer.",
    "account",
    "fail",
    ({ flags }) => flags({ disconnected: true }),
  ],
  ["Destination is locked in Buffer.", "account", "fail", ({ flags }) => flags({ locked: true })],
  [
    "Destination queue is paused in Buffer.",
    "account",
    "fail",
    ({ flags }) => flags({ queuePaused: true }),
  ],
  [
    missingComment,
    "first-comment",
    "unknown",
    ({ flags, destination }) =>
      flags({ firstComment: { ...destination.firstComment, value: "unknown" } }),
  ],
  [
    missingComment.replace("unknown", "unsupported"),
    "first-comment",
    "fail",
    ({ flags, destination }) =>
      flags({ firstComment: { ...destination.firstComment, value: "unsupported" } }),
  ],
  [
    missingComment.replace("unknown", "supported"),
    "first-comment",
    "fail",
    ({ flags, destination }) => flags({ firstComment: { ...destination.firstComment, checkedAt: 0 } }),
  ],
  [
    "Review the current destination, final payload and schedule before queueing.",
    "account-review",
    "confirmed-by-review",
    ({ postPatch }) => postPatch({ destinationReview: undefined }),
  ],
  [
    "This text still has 1 unfinished article link. Remove it, then schedule again.",
    "text",
    "fail",
    ({ copy }) => copy({ content: "{{articleUrl}}" }),
  ],
  [
    "Post content is required for Buffer submission.",
    "text",
    "fail",
    ({ copy }) => copy({ content: " ", platformSettings: {} }),
  ],
  ["Capacity has not been checked.", "capacity", "unknown", noCapacity],
  [
    "Provider pagination is incomplete; capacity is unknown.",
    "capacity",
    "unknown",
    ({ queue }) => queue({ complete: false }),
  ],
  [
    "Capacity observation is stale; refresh before review.",
    "capacity",
    "unknown",
    ({ queue }) => queue({ checkedAt: 0 }),
  ],
  [
    "Confirm the destination's per-channel queue ceiling.",
    "plan-limit",
    "unknown",
    ({ limit }) => limit({ checkedAt: 0 }),
  ],
  [
    "Verify the organization queue ceiling.",
    "capacity",
    "unknown",
    async ({ limit, queue }) => {
      await limit({ organizationLimit: undefined });
      await queue({ organizationLimit: undefined });
    },
  ],
  [
    "Queue capacity is full or retained for launch reservations.",
    "capacity",
    "fail",
    ({ limit }) => limit({ channelLimit: 0 }),
  ],
  [
    "Confirmed daily posting ceiling requires complete dated queue/claim evidence.",
    "capacity",
    "unknown",
    async ({ limit, queue }) => {
      await limit({ dailyLimit: 1 });
      await queue({ providerPosts: [{ id: "1", channelId: "page", status: "scheduled" }] });
    },
  ],
  [
    "Confirmed daily posting ceiling is full or reserved for this exact date.",
    "capacity",
    "fail",
    ({ limit }) => limit({ dailyLimit: 0 }),
  ],
  [
    "Daily reservation inspection exceeds the bounded review; reconcile first.",
    "capacity",
    "unknown",
    (f) => reservations(f, 101),
  ],
  [
    "Reserved post dates are unknown for the confirmed daily posting ceiling.",
    "capacity",
    "unknown",
    (f) => reservations(f, 1),
  ],
  [
    "Attempt history exceeds this bounded dispatch review; reconcile first.",
    "earlier-send",
    "unknown",
    async ({ attempt }) => {
      for (let i = 0; i < 101; i++) await attempt("unavailable", true);
    },
  ],
  [
    "A prior attempt is pending or uncertain; reconcile before retrying.",
    "earlier-send",
    "fail",
    ({ attempt }) => attempt("pending"),
  ],
  [
    "An accepted provider receipt already exists for this post; inspect delivery history instead of resubmitting.",
    "earlier-send",
    "fail",
    ({ attempt }) => attempt("success"),
  ],
  [duplicate, "earlier-send", "fail", ({ attempt }) => attempt("retryable-failure")],
  [
    duplicate,
    "earlier-send",
    "fail",
    ({ intentPatch }) => intentPatch({ activeBufferClaimKey: "another-send" }),
  ],
  [
    "Previous attempt is not retryable.",
    "earlier-send",
    "fail",
    ({ attempt }) => attempt("permanent-failure"),
    "retry",
  ],
  ["No previous attempt exists to retry.", "earlier-send", "fail", () => {}, "retry"],
];
it.each(refusals)("%s → %s (%s)", async (reason, id, result, change, mode) => {
  const f = await fixture({ future: mode === "future" });
  await change(f);
  const retry = mode === "retry";
  if (result === "hidden") await expect(f.read()).rejects.toThrow("Post not found");
  else {
    // The public query is for a new send. Exercise the same evaluator in retry mode for retry-only refusals.
    const r = retry
      ? await f.user.run(async (ctx) => readPublishReadiness(ctx, f.postId, true))
      : await f.read();
    const check = row(r, id);
    expect(check).toMatchObject({ result, sentence: expect.any(String) });
    if (result !== "confirmed-by-review") {
      expect(check?.fix).toBeDefined();
      expect(r.ready).toBe(false);
    }
    if (id === "service-wait") expect(check?.fix?.until).toBeGreaterThan(Date.now());
    expect(JSON.stringify(r)).not.toContain("private-test-value");
  }
  expect(await f.send(retry)).toMatchObject({ submitted: false, reason });
  expect(fetch).not.toHaveBeenCalled();
});
