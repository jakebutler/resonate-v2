import { convexTest } from "convex-test";
import { defineSchema } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { articleArtifactVersion, articlePublicationSourceVersion } from "../../lib/articleContracts";
import { blogEditorialFingerprint } from "../../lib/blogContract";
import { destinationIdentity } from "../../lib/bufferContracts";
import { socialReleaseVersion } from "../../lib/socialPayload";
import { seedCapacity } from "../../test-support/queueCapacityFixture";
import { api, internal } from "../_generated/api";
import schema from "../schema";

/** GitHub and the site. Neither is asked for real. */
const site = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("../../lib/articlePublication", async (original) => ({ ...(await original<object>()), readArticlePublication: site.read }));

const modules = import.meta.glob("../**/*.ts");
const userId = "editor";
const brandId = "corvo";
const secret = "fixture-private-token-983";
const minute = 60000;
const org = { account: { organizations: [{ id: "org", limits: { scheduledPosts: 12 } }] } };
const channel = {
  id: "page", name: "corvo-labs-us", service: "linkedin", organizationId: "org",
  isLocked: false, isDisconnected: false, isQueuePaused: false,
};
const channels = { channels: [channel] };
const queue = { posts: { edges: [], pageInfo: { hasNextPage: false } } };
const success = [org, channels, org, channels, org, queue];
const orderedReads = ["BufferAccount", "BufferChannels", "BufferAccount", "BufferChannels", "BufferQueueLimits", "BufferQueue"];
const response = (data: unknown) => Response.json({ data });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function fixture(futureAccount = false) {
  vi.stubEnv("BUFFER_LIVE_SUBMISSION", "approved");
  vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", "approved");
  vi.stubEnv("BUFFER_API_KEY", secret);
  vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "");
  const fetch = vi.fn().mockRejectedValue(new Error(secret));
  vi.stubGlobal("fetch", fetch);
  const serve = (...data: unknown[]) => data.forEach(value => fetch.mockResolvedValueOnce(response(value)));
  const calls = () => fetch.mock.calls.map(([, init]) => JSON.parse(init.body).query.match(/query (\w+)/)?.[1]);
  const t = convexTest(futureAccount ? defineSchema(schema.tables, { schemaValidation: false }) : schema, modules);
  const user = t.withIdentity({ subject: userId });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const { postId } = await user.mutation(api.publishing.createPostWithIntent, {
    brandId, channelId: "linkedin", title: "Notes", content: "News from the garden.",
    scheduledDate: "2035-10-08", scheduledTime: "09:00", timezone: "UTC",
  });
  const destination = {
    channelId: "page", organizationId: "org", displayName: "Garden", handle: channel.name,
    accountType: "page", disconnected: false, locked: false, queuePaused: false, flagsVerified: true,
    checkedAt: Date.now() - 3 * minute,
    firstComment: {
      value: "supported" as const, source: "operator-confirmed" as const,
      checkedAt: Date.now() - 25 * 60 * minute, evidence: "Old note",
    },
  };
  const identity = destinationIdentity(destination);
  await t.mutation(internal.bufferDestinations.record, { userId, brandId, destination });
  await seedCapacity(t, userId, brandId, destination);
  const age = (minutes: number) => t.run(async ({ db }) => {
    const row = (await db.query("queueObservations").order("desc").first())!;
    const checkedAt = Date.now() - minutes * minute;
    await db.patch(row._id, { checkedAt, observation: { ...row.observation, checkedAt } });
  });
  await age(2);
  await user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
  const post = (await t.run(ctx => ctx.db.get(postId)))!;
  await user.mutation(api.bufferDestinations.pin, { postId, expectedVersion: socialReleaseVersion(post), identity });
  const prepare = () => user.action(api.publishReadiness.prepareForPublish, { postId });
  const read = () => user.query(api.publishReadiness.getPublishReadiness, { postId });
  const evidence = () => t.run(async ({ db }) => ({
    account: await db.query("bufferDestinations").first(),
    capacity: await db.query("queueObservations").order("desc").first(),
    audit: await db.query("v2AuditEvents").collect(),
    attempts: await db.query("v2PublishAttempts").collect(),
  }));
  const refusedThenRecover = async () => {
    const count = fetch.mock.calls.length;
    expect(await user.action(internal.bufferLive.submit, { postId })).toMatchObject({ submitted: false });
    expect(fetch).toHaveBeenCalledTimes(count);
    expect((await evidence()).attempts).toEqual([]);
    serve(...success);
    expect(await prepare()).toMatchObject({ ready: true });
    expect(await t.query(internal.publishing.getBufferSubmissionContext, { userId, postId }))
      .toMatchObject({ eligible: true });
  };
  return { t, user, postId, fetch, serve, calls, destination, identity, age, prepare, read, evidence, refusedThenRecover };
}

function check(result: { checks: { id: string }[] }, id: string) {
  return result.checks.find(row => row.id === id);
}

it("refreshes an expired account first, then capacity including the organisation limit, with no send", async () => {
  const f = await fixture();
  await f.age(6);
  await f.t.mutation(internal.bufferDestinations.record, {
    userId, brandId, destination: { ...f.destination, checkedAt: Date.now() - 16 * minute },
  });
  const before = await f.read();
  expect(check(before, "account")).toMatchObject({ result: "fail", fix: { target: "bufferLive.refreshPostDestination" } });
  expect(check(before, "capacity")).toMatchObject({ result: "unknown", fix: { target: "bufferLive.refreshPostCapacity" } });
  f.serve(...success);
  const result = await f.prepare();
  expect(f.calls()).toEqual(orderedReads);
  expect(result.ready).toBe(true);
  expect(result).toEqual(await f.read());
  expect((await f.evidence()).capacity?.observation.organizationLimit).toBe(12);
  expect((await f.evidence()).attempts).toEqual([]);
});

it.each(["throws", "missing flags", "disconnected"])("stops when account lookup %s and invalidates a three-minute-old pass", async mode => {
  const f = await fixture();
  expect((await f.read()).ready).toBe(true);
  if (mode !== "throws") f.serve(org, { channels: [{ ...channel, isDisconnected: mode === "disconnected" ? true : undefined }] });
  const result = await f.prepare();
  expect(result.ready).toBe(false);
  expect(f.calls()).toEqual(orderedReads.slice(0, mode === "throws" ? 1 : 2));
  expect(check(result, "account")).toMatchObject({ result: mode === "disconnected" ? "fail" : "unknown" });
  expect(check(result, "capacity")).toMatchObject({
    result: "unknown", sentence: "Not checked, because the account check did not pass.",
  });
  expect(result).toEqual(await f.read());
  await f.refusedThenRecover();
});

it.each(["throws", "partial page", "missing organisation limit", "lost flags"])(
  "invalidates two-minute-old capacity when the read returns %s", async mode => {
    const f = await fixture();
    expect((await f.read()).ready).toBe(true);
    f.serve(org, channels);
    if (mode === "partial page") f.serve(org, channels, org, { posts: { edges: [], pageInfo: { hasNextPage: true } } });
    if (mode === "missing organisation limit") f.serve(org, channels, {}, queue);
    if (mode === "lost flags") f.serve(org, { channels: [{ ...channel, isLocked: undefined }] });
    const result = await f.prepare();
    expect(result.ready).toBe(false);
    if (mode === "missing organisation limit") expect(check(result, "capacity")).toMatchObject({sentence: expect.stringMatching(/did not report.*limit/i)});
    expect(check(result, "capacity")).toMatchObject({ result: "unknown", fix: { target: "bufferLive.refreshPostCapacity" } });
    expect((await f.evidence()).capacity?.observation.complete).toBe(false);
    expect(result).toEqual(await f.read());
    await f.refusedThenRecover();
  },
);

it("reports a verified identity change as an account failure and reads no queue", async () => {
  const f = await fixture();
  f.serve(org, channels, org, { channels: [{ ...channel, id: "other" }] });
  const result = await f.prepare();
  expect(result.ready).toBe(false);
  expect(check(result, "account")).toMatchObject({ result: "fail" });
  expect(check(result, "capacity")).toMatchObject({ result: "unknown" });
  expect((await f.evidence()).account?.error).toBe("identity-mismatch");
  expect(f.calls()).toEqual(orderedReads.slice(0, 4));
  await f.refusedThenRecover();
});

it.each(["existing", "first read", "last account response", "queue read"])("honours a wait on %s without retrying", async mode => {
  const f = await fixture();
  const count = { existing: 0, "first read": 1, "last account response": 2, "queue read": 5 }[mode]!;
  const until = Date.now() + 2 * minute;
  if (!count) await f.t.mutation(internal.bufferDelivery.recordBackoff, { backoffUntil: until });
  else {
    f.serve(...success.slice(0, count - 1));
    f.fetch.mockResolvedValueOnce(Response.json({ data: success[count - 1] }, { headers: { "Retry-After": "120" } }));
  }
  const result = await f.prepare();
  const control = await f.t.query(internal.bufferDelivery.control, {});
  expect(control?.backoffUntil).toBeGreaterThanOrEqual(until);
  expect(check(result, "service-wait")).toMatchObject({ result: "fail", fix: { kind: "wait", until: control.backoffUntil } });
  expect(result.ready).toBe(false);
  await f.prepare();
  expect(f.calls()).toEqual(orderedReads.slice(0, count));
});

it.each(["account", "unassigned", "unroutable"])("skips reads and writes for %s", async kind => {
  const f = await fixture(kind === "account");
  if (kind === "account") await f.t.run(ctx => ctx.db.patch(f.postId, { accountId: "future" }));
  if (kind === "unassigned") vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "personal:mine");
  if (kind === "unroutable") await f.t.run(async ({ db }) => {
    const row = await db.query("v2Channels").withIndex("by_brand_and_channel", q => q.eq("brandId", brandId).eq("channelId", "linkedin")).first();
    await db.patch(row!._id, { routable: false });
  });
  const before = await f.evidence();
  expect(check(await f.prepare(), "route")).toMatchObject({ result: "fail" });
  expect(f.calls()).toEqual([]);
  expect(await f.evidence()).toEqual(before);
});

it.each(["account", "capacity"])("an interrupted %s refresh is blocked before I/O and late success cannot undo a newer failure", async kind => {
  const f = await fixture();
  const refresh = () => kind === "account"
    ? f.user.action(api.bufferLive.refreshDestination, { brandId })
    : f.user.action(api.bufferLive.refreshCapacity, { brandId });
  let resume!: (value: Response) => void;
  const held = new Promise<Response>(resolve => { resume = resolve; });
  f.fetch.mockReturnValueOnce(held);
  const first = refresh();
  await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledOnce());
  try {
    expect((await f.read()).ready).toBe(false);
    expect((await f.user.action(internal.bufferLive.submit, { postId: f.postId })).submitted).toBe(false);
    await refresh();
    f.serve(channels, org, queue);
  } finally {
    resume(response(org));
    await first;
  }
  expect((await f.read()).ready).toBe(false);
  expect(check(await f.read(), kind)).toMatchObject({ result: "unknown" });
});

it("does not expose credentials or raw service errors in results, logs or audit", async () => {
  const logs = (["log", "info", "debug", "warn", "error"] as const).map(key => vi.spyOn(console, key).mockImplementation(() => {}));
  const f = await fixture();
  f.fetch.mockResolvedValueOnce(Response.json({ errors: [{ message: secret }] }));
  const error = await f.prepare();
  f.serve(org, channels);
  const thrown = await f.prepare();
  expect(JSON.stringify([error, thrown, await f.evidence(), logs.map(log => log.mock.calls)])).not.toContain(secret);
});

it("goes by the limit Buffer reports, however old the owner's own is, and by zero until that is taken back", async () => {
  const f = await fixture();
  const own = (patch: { checkedAt: number } | null) => f.t.run(async ({ db }) => {
    const row = (await db.query("queueConstraints").first())!;
    return patch ? db.patch(row._id, patch) : db.delete(row._id);
  });
  const set = (channelLimit: number) => f.user.mutation(api.queuePlanning.confirmConstraint, { brandId, identity: f.identity, channelLimit, evidence: "Set on the Queue page" });
  await own({ checkedAt: Date.now() - 400 * 86400000 });
  f.serve(...success);
  expect(await f.prepare()).toMatchObject({ ready: true });
  await set(0);
  const paused = await f.read();
  expect(paused.ready).toBe(false);
  expect(paused.checks.filter(({ result }) => result === "fail")).toEqual([
    expect.objectContaining({ id: "plan-limit", sentence: expect.stringMatching(/set to 0/), fix: expect.objectContaining({ target: "queuePlanning.confirmConstraint" }) }),
  ]);
  await set(8);
  expect(await f.read()).toMatchObject({ ready: true });
  await own(null);
  expect(await f.read()).toMatchObject({ ready: true });
});

it("keeps both first-comment repairs available if the service does not report support", async () => {
  const f = await fixture();
  await f.t.run(ctx => ctx.db.patch(f.postId, { linkedinFirstComment: "A link" }));
  f.serve(...success);
  expect(check(await f.prepare(), "first-comment")).toMatchObject({
    result: "fail", fix: { target: "bufferDestinations.confirmFirstComment", alternatives: ["bufferLive.refreshPostDestination", "bufferDestinations.bodyLinkAlternative"] },
  });
  await f.user.mutation(api.bufferDestinations.confirmFirstComment, {
    brandId, postId: f.postId, channelId: "page", value: "supported", evidence: "Plan page lists first comments",
  });
  expect(check(await f.read(), "first-comment")).toMatchObject({ result: "pass" });
});

it("accepts newer service evidence for first comments on the same account", async () => {
  const f = await fixture();
  await f.t.run(ctx => ctx.db.patch(f.postId, { linkedinFirstComment: "A link" }));
  await f.t.mutation(internal.bufferDestinations.record, {
    userId, brandId, destination: { ...f.destination, firstComment: {
      value: "supported", source: "provider-observation", checkedAt: Date.now(), evidence: "Observed in the account",
    } },
  });
  expect(check(await f.read(), "first-comment")).toMatchObject({ result: "pass" });
});

describe("a post that links to an article", () => {
  /** The article was seen live, `minutes` ago. `now` is what GitHub and the site say when they are asked again. */
  async function linked(minutes: number, now: Record<string, unknown> = {}) {
    const f = await fixture();
    const { postId } = await f.user.mutation(api.publishing.createPostWithIntent, {
      brandId, channelId: "corvo-blog", title: "Garden", content: "Garden notes.",
    });
    const artifact = {
      repository: "fixture/site", prNumber: 1, branchName: "fixture",
      mdxPath: "content/blog/garden.mdx", canonicalUrl: "https://corvolabs.com/blog/garden",
    };
    const article = await f.t.run(async ({ db }) => {
      await db.patch(postId, { blogArtifact: artifact, prUrl: "https://github.com/fixture/site/pull/1" });
      await db.patch(f.postId, {
        content: artifact.canonicalUrl,
        companionLink: { articlePostId: postId, canonicalUrl: artifact.canonicalUrl, placement: "body", resolvedPlacement: "body" },
      });
      return (await db.get(postId))!;
    });
    const evidence = () => ({
      checkedAt: Date.now(), editorialVersion: blogEditorialFingerprint(article),
      artifactVersion: articleArtifactVersion(artifact), prState: "merged" as const, mergeSha: "merge", deploymentSha: "merge",
      deploymentState: "success" as const, deploymentContainsArticle: true, articleBlobSha: "blob", availability: "verified" as const,
    });
    await f.t.mutation(internal.articleDependencies.record, {
      postId, userId, expectedArtifactVersion: articleArtifactVersion(artifact), key: "fixture",
      expectedSourceVersion: articlePublicationSourceVersion(article), evidence: { ...evidence(), checkedAt: Date.now() - minutes * minute },
    });
    site.read.mockReset().mockImplementation(async () => ({ evidence: { ...evidence(), ...now } }));
    return f;
  }

  it("is checked together with its article when the last look at it is too old", async () => {
    const f = await linked(16);
    expect(check(await f.read(), "article")).toMatchObject({ result: "fail", fix: { target: "articlePublication.refresh" } });
    f.serve(...success);
    const result = await f.prepare();
    expect(site.read).toHaveBeenCalledTimes(1);
    expect(check(result, "article")).toMatchObject({ result: "pass" });
    expect(result.checks.filter(({ result }) => result === "fail" || result === "unknown")).toEqual([]);
    expect(f.calls()).toEqual(orderedReads);
    expect((await f.evidence()).attempts).toEqual([]);
  });

  it("waits for a slow site, while Buffer is asked at the same time", async () => {
    const f = await linked(16);
    const answer = await site.read();
    let arrive = () => {};
    site.read.mockReset().mockReturnValue(new Promise((resolve) => { arrive = () => resolve(answer); }));
    f.serve(...success);
    let over = false;
    const prepared = f.prepare().finally(() => { over = true; });
    await vi.waitFor(() => expect(f.calls()).toEqual(orderedReads));
    expect(over).toBe(false);
    arrive();
    expect(check(await prepared, "article")).toMatchObject({ result: "pass" });
  });

  it("does not look at the article again within a few minutes", async () => {
    const f = await linked(5);
    f.serve(...success);
    expect(check(await f.prepare(), "article")).toMatchObject({ result: "pass" });
    expect(site.read).not.toHaveBeenCalled();
  });

  it("says so when the article is not live any more, or could not be checked", async () => {
    let f = await linked(16, { availability: "unverified" });
    f.serve(...success);
    expect(check(await f.prepare(), "article")).toMatchObject({ result: "unknown", sentence: "The article could not be verified as live." });

    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    f = await linked(16);
    site.read.mockRejectedValue(new Error(secret));
    f.serve(...success);
    const result = await f.prepare();
    expect(check(result, "article")).toMatchObject({ result: "fail", fix: { target: "articlePublication.refresh" } });
    // Buffer was asked all the same, and nothing private is written down.
    expect(f.calls()).toEqual(orderedReads);
    expect(check(result, "capacity")).toMatchObject({ result: "pass" });
    expect(JSON.stringify(said.mock.calls)).not.toContain(secret);
  });

  it("still tells about its article when Buffer cannot be read", async () => {
    const f = await linked(16);
    const result = await f.prepare();
    expect(check(result, "account")).toMatchObject({ result: "unknown" });
    expect(check(result, "article")).toMatchObject({ result: "pass" });
  });
});

it("does not substitute a month-old plan limit for an unreported live organisation limit", async () => {
  const f = await fixture();
  await f.t.run(async ({ db }) => {
    const row = (await db.query("queueObservations").first())!;
    const constraint = (await db.query("queueConstraints").first())!;
    await db.patch(constraint._id, { checkedAt: Date.now() - 29 * 86400000 });
    // Prior versions wrote complete page counts even when the limit was absent.
    await db.patch(row._id, { observation: { ...row.observation, organizationLimit: undefined } });
  });
  expect(check(await f.read(), "capacity")).toMatchObject({
    result: "unknown", fix: { target: "bufferLive.refreshPostCapacity" },
  });
  await f.refusedThenRecover();
});

it("refuses another user's post and makes no read or write for a viewer", async () => {
  const f = await fixture();
  await expect(f.t.withIdentity({ subject: "other" }).action(api.publishReadiness.prepareForPublish, { postId: f.postId }))
    .rejects.toThrow("Post not found");
  await f.t.run(async ({ db }) => {
    const membership = await db.query("v2BrandMemberships")
      .withIndex("by_user_and_brand", q => q.eq("userId", userId).eq("brandId", brandId)).unique();
    await db.patch(membership!._id, { role: "viewer" });
  });
  const before = await f.evidence();
  expect(check(await f.prepare(), "access")).toMatchObject({ result: "fail" });
  expect(f.calls()).toEqual([]);
  expect(await f.evidence()).toEqual(before);
});

it("discards a late queue response after another account check, even for the same identity", async () => {
  const f = await fixture();
  let resume!: (value: Response) => void;
  f.serve(org, channels, org);
  f.fetch.mockReturnValueOnce(new Promise<Response>(resolve => { resume = resolve; }));
  const first = f.user.action(api.bufferLive.refreshPostCapacity, { postId: f.postId });
  await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledTimes(4));
  try {
    f.serve(org, channels);
    expect(await f.user.action(api.bufferLive.refreshPostDestination, { postId: f.postId })).toEqual({ verified: true });
  } finally {
    resume(response(queue));
  }
  expect(await first).toMatchObject({ complete: false });
  expect(check(await f.read(), "capacity")).toMatchObject({ result: "unknown" });
  await f.refusedThenRecover();
});

it("records a newly paused queue against the account during the second check", async () => {
  const f = await fixture();
  f.serve(org, channels, org, {channels: [{...channel, isQueuePaused:true}]});
  const result = await f.prepare();
  expect(check(result,"account")).toMatchObject({result:"fail", sentence:expect.stringMatching(/paused/i)});
  expect(check(result,"capacity")).toMatchObject({result:"unknown"});
  expect(f.calls()).toHaveLength(4);
});
it.each(["BUFFER_API_KEY", "LIVE_PROVIDER_VALIDATION_APPROVED", "BUFFER_LIVE_SUBMISSION"])("does not invalidate good evidence when %s is missing", async key => {
  const f = await fixture();
  const before = await f.evidence();
  vi.stubEnv(key, "");
  expect((await f.prepare()).ready).toBe(false);
  expect(await f.evidence()).toEqual(before);
  expect(f.calls()).toEqual([]);
});
