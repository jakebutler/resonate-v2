import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { loadDispatchEvidence } from "../postDispatchEvidence";
import schema from "../schema";

vi.mock("../postDispatchEvidence", async (load) => {
  const real = await load<typeof import("../postDispatchEvidence")>();
  return { ...real, loadDispatchEvidence: vi.fn(real.loadDispatchEvidence) };
});
const modules = import.meta.glob("../**/*.ts");
const NOW = Date.parse("2026-02-02T16:00:00Z");
const DAY = 86_400_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubEnv("RESONATE_ACCESS_GRANTS", JSON.stringify([{ subject: "owner", capability: "voice:edit", scope: "corvo" }]));
  vi.stubEnv("OPENAI_API_KEY", "test-only");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

it("reads the records of the posts about this article only, however they are known to be about it", async () => {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "owner" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  await t.mutation(internal.linkedInHistory.bind, { userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", channelName: "fixture", kind: "page" });
  const parts = ["Keel", "Sail", "Rope", "Lamp", "Bell", "Flag"];
  const words = (part: string) => Array.from({ length: 12 }, (_, i) => `The ${part.toLowerCase()} held in week ${i + 1} of winter.`).join(" ");
  let count = 0;
  const add = async (content: string, blog = false) => (await user.mutation(api.publishing.createPostWithIntent, {
    brandId: "corvo", channelId: blog ? "corvo-blog" : "linkedin", title: `Post ${++count}`, content, timezone: "UTC", ...(blog ? { scheduledDate: "2026-01-05", scheduledTime: "09:00" } : {}),
  })).postId as Id<"v2Posts">;
  const article = async (slug: string) => {
    const postId = await add(`Intro.\n\n${parts.map((part) => `## ${part}\n${words(part)}`).join("\n\n")}`, true);
    await t.run(async (ctx) => {
      await ctx.db.patch(postId, { status: "published", blogArtifact: { repository: "fixture/blog", prNumber: 1, branchName: "fixture", mdxPath: "a.mdx", canonicalUrl: `https://example.com/${slug}` } } as never);
      await ctx.db.insert("articlePublications", { postId, userId: "owner", key: slug, evidence: {
        checkedAt: NOW - DAY, editorialVersion: "e", artifactVersion: "a", prState: "merged", mergeSha: "m", deploymentState: "success",
        deploymentContainsArticle: true, deploymentSha: "d", articleBlobSha: "b", availability: "verified",
      } } as never);
    });
    return postId;
  };
  const [tide, other] = [await article("tide"), await article("other")];
  const publish = (over: Record<string, unknown>) => t.run((ctx) => ctx.db.insert("linkedInPosts", {
    userId: "owner", brandId: "corvo", organizationId: "org", channelId: "page", providerPostId: `hand-${++count}`, origin: "linkedin",
    sentAt: NOW - DAY, links: [], linksPending: false, ...over,
  } as never));

  // Written for it, linked in the text, linked in the comment, in its series, and only on LinkedIn: joined, and marked by hand.
  const written = await add(words("Keel"));
  await t.run((ctx) => ctx.db.patch(written, { companionLink: { articlePostId: tide, placement: "body", canonicalUrl: "https://example.com/tide", resolvedPlacement: "body" } } as never));
  const linked = await add(`${words("Sail")} https://www.example.com/tide/`);
  const commented = await add(words("Rope"));
  await t.run((ctx) => ctx.db.patch(commented, { linkedinFirstComment: "More: https://example.com/tide" }));
  const inSeries = await add(words("Lamp"));
  const seriesId = await user.mutation(api.series.create, { brandId: "corvo", title: "Articles", kind: "article" }) as Id<"postSeries">;
  await user.mutation(api.series.attach, { seriesId, key: "one", articlePostId: tide, companionPostIds: [inSeries] });
  const joined = await add("A short draft.");
  await publish({ text: `${words("Bell")} https://example.com/tide`, postId: joined });
  const marked = await add("Another short draft.");
  const publishedId = await publish({ text: "", links: [{ url: "https://lnkd.in/x", target: "https://example.com/tide", tries: 1 }] });
  await t.run((ctx) => ctx.db.insert("manualPublications", { userId: "owner", brandId: "corvo", postId: marked, publishedId, text: words("Flag"), at: NOW - DAY, previousStatus: "draft" } as never));
  // And what has nothing to do with it.
  for (let n = 0; n < 5; n++) await add(`${words("Keel")} https://example.com/other`);

  vi.mocked(loadDispatchEvidence).mockClear();
  const options = await user.query(api.articlePosts.options, { brandId: "corvo", articleId: tide, timezone: "UTC" });
  const read = vi.mocked(loadDispatchEvidence).mock.calls.map(([, post]) => post._id);
  expect(new Set(read)).toEqual(new Set([written, linked, commented, inSeries, joined, marked]));
  expect(options.sections.filter(({ told }) => told).map(({ heading }) => heading).sort()).toEqual(["Bell", "Keel", "Lamp", "Rope", "Sail"]);

  vi.mocked(loadDispatchEvidence).mockClear();
  expect((await user.query(api.articlePosts.options, { brandId: "corvo", articleId: other, timezone: "UTC" })).sections.filter(({ told }) => told).map(({ heading }) => heading)).toEqual(["Keel"]);
  expect(vi.mocked(loadDispatchEvidence)).toHaveBeenCalledTimes(5);
});
