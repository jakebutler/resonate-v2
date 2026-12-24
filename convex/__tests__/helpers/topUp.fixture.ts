import { convexTest } from "convex-test";
import { vi } from "vitest";
import { articleArtifactVersion } from "../../../lib/articleContracts";
import { blogEditorialFingerprint } from "../../../lib/blogContract";
import { postMediaVersion } from "../../../lib/postMedia";
import schema from "../../schema";
import { sha256 } from "../../queueDispatch";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const modules = import.meta.glob("../../**/*.ts");
export const zone = "America/Los_Angeles";
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
/** A Monday in winter, so that the clock is eight hours behind all through the month. */
export const NOW = Date.parse("2035-01-08T08:20:00-08:00");
export const day = (n: number) => new Date(NOW + n * DAY - 8 * HOUR).toISOString().slice(0, 10);

type Row = { id: string; channelId: string; status: "scheduled" | "sending" | "sent"; dueAt: string; text?: string; via: "api" | "network" };

/** A small Buffer that holds a limited number of posts and sends each at its time. */
export function fakeBuffer() {
  let made = 0;
  const buffer = {
    limit: 10,
    monthly: 3000,
    posts: [] as Row[],
    /** Every request, by name, also the ones that fail. */
    asked: [] as string[],
    created: [] as string[],
    /** All that Buffer was given with each of them. */
    inputs: [] as { text: string; metadata?: { linkedin?: { firstComment?: string } }; assets?: unknown[] }[],
    account: { isDisconnected: false, isLocked: false, isQueuePaused: false },
    /** Answers that go wrong, by the name of the request. */
    broken: {} as Record<string, (() => Response | Promise<Response>) | undefined>,
    /** Something that happens while a request is on its way. */
    during: {} as Record<string, (() => unknown) | undefined>,
    /** Images Buffer was given, and what it says to the next one. */
    uploads: 0,
    upload: (id: string) => Response.json({ id, status: "ready", type: "image" }) as Response,
    /** How often Buffer is asked about an image before it is ready. */
    slow: 0,
    /** Emails that went out. */
    mail: [] as { subject: string; text: string }[],
    /** Scheduled by the owner in Buffer itself, or written on LinkedIn. */
    byHand(text: string | undefined, at: string, status: Row["status"] = "scheduled", channelId = "page") {
      const id = `hand-${++made}`;
      buffer.posts.push({ id, channelId, status, dueAt: new Date(at).toISOString(), text, via: status === "sent" ? "network" : "api" });
      return id;
    },
    waiting: () => {
      for (const post of buffer.posts) if (post.status === "scheduled" && Date.parse(post.dueAt) <= Date.now()) post.status = "sent";
      return buffer.posts.filter(({ status }) => status !== "sent");
    },
  };
  const names = ["BufferCreatePost", "BufferAssets", "BufferQueueLimits", "BufferQueue(", "BufferHistory", "BufferPost(", "BufferAccount", "BufferChannels", "organizations", "channels("];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "https://api.resend.com/emails") {
      buffer.mail.push(JSON.parse(String(init?.body)));
      return Response.json({ id: "mail" });
    }
    if (url === "https://uploads.buffer.com/uploads/url") {
      await buffer.during.upload?.();
      return buffer.upload(`image-${++buffer.uploads}`);
    }
    if (url !== "https://api.buffer.com") throw new Error(`Unexpected address ${url}`);
    const { query, variables } = JSON.parse(String(init?.body));
    const name = names.find((n) => query.includes(n))?.replace("(", "");
    if (!name) throw new Error(`Unexpected request ${query}`);
    buffer.asked.push(name);
    buffer.monthly--;
    const waiting = buffer.waiting();
    await buffer.during[name]?.();
    const wrong = await buffer.broken[name]?.();
    if (wrong) return wrong;
    const say = (data: unknown) => Response.json({ data }, { headers: { ratelimit: `"3000-in-30days"; r=${buffer.monthly}; t=${20 * 86_400}` } });
    const page = (rows: Row[]) => say({ posts: {
      edges: rows.map((node) => ({ node: { ...node, sentAt: node.dueAt, metrics: [] } })), pageInfo: { hasNextPage: false },
    } });
    switch (name) {
      case "BufferAccount": case "organizations": return say({ account: { organizations: [{ id: "org", name: "Org" }] } });
      case "BufferChannels": case "channels": return say({ channels: [{
        id: "page", organizationId: "org", name: "corvo-labs-us", displayName: "Fixture", type: "page", service: "linkedin", ...buffer.account,
      }] });
      case "BufferQueueLimits": return say({ account: { organizations: [{ id: "org", limits: { scheduledPosts: buffer.limit } }] } });
      case "BufferQueue": return page(/ text\b/.test(query) ? waiting : waiting.map((row) => ({ ...row, text: undefined })));
      case "BufferHistory": return page(buffer.posts.filter(({ status, channelId }) => status === "sent" && channelId === "page"));
      case "BufferAssets": return say({ assets: { edges: variables.input.ids.map((id: string) => ({ node: { id, status: buffer.slow-- > 1 ? "processing" : "ready", type: "image" } })) } });
      case "BufferPost": return say({ post: buffer.posts.find(({ id }) => id === variables.id) ?? null });
    }
    const { channelId, text, dueAt, assets } = variables.input;
    if (waiting.length >= buffer.limit) return say({ createPost: { message: "Your queue is full." } });
    const post: Row = { id: `sent-${++made}`, channelId, status: "scheduled", dueAt, text, via: "api" };
    buffer.posts.push(post);
    buffer.created.push(text);
    buffer.inputs.push(variables.input);
    return say({ createPost: { post: { ...post, shareMode: "customScheduled", ...(assets ? { assets: assets.map(() => ({ __typename: "ImageAsset" })) } : {}) } } });
  });
  return buffer;
}

export async function topUpFixture({ on = true } = {}) {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: NOW });
  vi.stubEnv("BUFFER_LIVE_SUBMISSION", "approved");
  vi.stubEnv("LIVE_PROVIDER_VALIDATION_APPROVED", "true");
  vi.stubEnv("BUFFER_LINKEDIN_CHANNELS", "");
  vi.stubEnv("BUFFER_API_KEY", "test-only");
  vi.stubEnv("BUFFER_TOP_UPS", on ? "on" : "");
  const buffer = fakeBuffer();
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "owner" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const accountId = await t.mutation(internal.linkedInHistory.bind, {
    userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", channelName: "fixture", kind: "page",
  });
  /** What "Check now" on the page does. */
  const check = async () => {
    const seen = await user.action(api.bufferLive.refreshDestination, { brandId: "corvo" });
    if (!seen.verified) throw new Error(seen.reason);
    return user.action(api.bufferLive.refreshCapacity, { brandId: "corvo" });
  };
  /** What the owner has on the screen, so that an edit goes on top of it. */
  const saveVersion = async (postId: Id<"v2Posts">) => (await user.query(api.articleDependencies.details, { postId })).saveVersion as string;
  let count = 0;
  const topics = ["harbor", "ladder", "winter", "engine", "garden", "compass", "kettle", "lantern", "meadow", "notebook", "orchard", "paddle", "quarry", "ribbon", "saddle", "timber", "umbrella", "valley"];
  const add = async (date: string, over: { title?: string; content?: string; comment?: string; time?: string } = {}) => {
    const topic = topics[count++ % topics.length];
    const { postId } = await user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "linkedin", title: over.title ?? `About the ${topic}`,
      content: over.content ?? `Number ${count}: what the ${topic} taught us, told by ${topic} people who keep a ${topic} themselves.`,
      scheduledDate: date, scheduledTime: over.time ?? "09:00", timezone: zone,
    });
    if (over.comment) {
      await user.mutation(api.publishing.updateContent, { postId, linkedinFirstComment: over.comment, expectedSaveVersion: await saveVersion(postId) });
      await user.mutation(api.bufferDestinations.confirmFirstComment, { brandId: "corvo", postId, channelId: "page", value: "supported", evidence: "Shown in Buffer" });
    }
    return postId;
  };
  const read = (postId: Id<"v2Posts">, who = user) => who.query(api.publishReadiness.getPublishReadiness, { postId });
  /** Read it on the screen, and press the button. */
  const confirm = async (postId: Id<"v2Posts">, who = user) => {
    const { reviewed, waits } = await read(postId, who);
    if (!waits || !reviewed) throw new Error("The button is not there.");
    return who.mutation(api.sendConfirmations.confirm, { postId, reviewed });
  };
  const run = async (at?: number) => {
    if (at !== undefined) vi.setSystemTime(at);
    await t.action(internal.topUpRun.run, {});
  };
  /** The hourly job, with what it starts. */
  const hour = async (at: number) => {
    vi.setSystemTime(at);
    await t.action(internal.bufferLive.refreshSubmittedStatuses, {});
    await settle();
  };
  /** Does what was planned for right now, without letting time pass. */
  const settle = () => t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(0));
  const rowOf = (postId: Id<"v2Posts">) => t.run((ctx) =>
    ctx.db.query("sendConfirmations").withIndex("by_post", (q) => q.eq("postId", postId)).unique());
  const attempts = () => t.run((ctx) => ctx.db.query("v2PublishAttempts").collect());
  const account = () => t.run(async (ctx) => (await ctx.db.get(accountId))!);
  const states = () => t.run((ctx) => ctx.db.query("v2ProviderStates").collect());
  const textOf = (postId: Id<"v2Posts">) => t.run(async (ctx) => (await ctx.db.get(postId))!.content);
  /** An article that is live, and the post links to it. */
  const promote = async (postId: Id<"v2Posts">, slug = "a") => {
    const { postId: articleId } = await user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId: "corvo-blog", title: `Article ${slug}`, content: "An article", timezone: zone,
    });
    const canonicalUrl = `https://example.com/${slug}`;
    await t.run(async (ctx) => {
      await ctx.db.patch(articleId, { blogArtifact: { repository: "fixture/blog", prNumber: 1, branchName: "post", mdxPath: "blog/post.mdx", canonicalUrl } });
      const post = (await ctx.db.get(postId))!;
      await ctx.db.patch(postId, { content: `${post.content} ${canonicalUrl}`, companionLink: {
        articlePostId: articleId, placement: "body", canonicalUrl, resolvedPlacement: "body",
      } });
    });
    await live(articleId);
    return articleId;
  };
  /** What a check of the article found just now. */
  const live = (articleId: Id<"v2Posts">, over: Record<string, unknown> = {}) => t.run(async (ctx) => {
    const article = (await ctx.db.get(articleId))!;
    await ctx.db.insert("articlePublications", { userId: "owner", postId: articleId, key: `k${++count}`, evidence: {
      checkedAt: Date.now(), editorialVersion: blogEditorialFingerprint(article), artifactVersion: articleArtifactVersion(article.blogArtifact),
      prState: "merged", deploymentState: "success", mergeSha: "m", deploymentSha: "m", articleBlobSha: "b", deploymentContainsArticle: true,
      availability: "verified", ...over,
    } } as never);
  });
  const addImage = (postId: Id<"v2Posts">, order = 0) => t.run(async (ctx) => {
    const bytes = `image ${order} of ${postId}`;
    const now = Date.now();
    await ctx.db.insert("postMedia", {
      userId: "owner", brandId: "corvo", postId, order, storageId: await ctx.storage.store(new Blob([bytes])), kind: "image",
      sha256: await sha256(bytes), bytes: bytes.length, contentType: "image/png", fileName: "a.png", width: 20, height: 10,
      decorative: false, altText: "A harbor", createdAt: now, updatedAt: now,
    });
    const images = await ctx.db.query("postMedia").withIndex("by_post", (q) => q.eq("postId", postId)).collect();
    await ctx.db.patch(postId, { mediaVersion: postMediaVersion(images) });
    return images.find((image) => image.order === order)!._id;
  });
  const overview = () => user.query(api.feed.overview, { brandId: "corvo" });
  /** The post as the page shows it. */
  const shown = async (postId: Id<"v2Posts">) => {
    const row = (await overview()).items.find(({ id }) => id === postId);
    return row && "hold" in row ? { status: row.status, need: row.need, hold: row.hold, changed: row.changed } : null;
  };
  /** Buffer is full with posts that were put there by hand, all on days far away. */
  const fill = (n = buffer.limit) => {
    for (let i = 0; i < n; i++) buffer.byHand(`Something about ${"abcdefghijklmnop"[i]}`, `2035-06-${String(i + 1).padStart(2, "0")}T17:00:00Z`);
  };
  return { t, user, buffer, accountId, check, saveVersion, add, read, confirm, run, hour, settle, rowOf, attempts, account, states, textOf, fill, promote, live, addImage, overview, shown };
}
