import { describe, expect, it, vi } from "vitest";
import { historyChannelFor, type HistoryChannel } from "../historyChannels";
import { resolvePublishRoute } from "../publishRoute";
import { readBufferHistory } from "../readBufferHistory";

const channel = (over: Partial<HistoryChannel>): HistoryChannel => ({
  id: "c", organizationId: "org", name: "someone", type: "page", ...over,
});

describe("which account belongs to which brand", () => {
  const corvo = channel({ id: "1", name: "corvo-labs-us" });
  const lower = channel({ id: "2", name: "the-lower-db" });
  const person = channel({ id: "3", name: "a-person", type: "profile" });
  it("matches pages by name and the profile by kind", () => {
    const all = [corvo, lower, person];
    expect(historyChannelFor("corvo", all)).toEqual({ ok: true, channel: corvo });
    expect(historyChannelFor("lower-db", all)).toEqual({ ok: true, channel: lower });
    expect(historyChannelFor("personal", all)).toEqual({ ok: true, channel: person });
    expect(historyChannelFor("freshproof", all)).toEqual({ ok: false, reason: "not-connected" });
  });
  it("refuses to guess between two profiles or two pages of one name", () => {
    expect(historyChannelFor("personal", [person, { ...person, id: "4" }]))
      .toEqual({ ok: false, reason: "ambiguous" });
    expect(historyChannelFor("corvo", [corvo, { ...corvo, id: "5" }]))
      .toEqual({ ok: false, reason: "ambiguous" });
  });
  it("never lets a profile stand in for a page, or an imported account become sendable", () => {
    expect(historyChannelFor("corvo", [channel({ name: "corvo-labs-us", type: "profile" })]).ok).toBe(false);
    expect(resolvePublishRoute({ brandId: "personal", channelId: "linkedin" }).kind).toBe("unassigned");
  });
});

const node = (id: string, over: Record<string, unknown> = {}) => ({
  node: {
    id, channelId: "page", status: "sent", via: "network", text: `Text ${id}`,
    sentAt: "2026-05-04T16:00:00.000Z", externalLink: "https://www.linkedin.com/feed/update/urn:li:share:1",
    metrics: [{ type: "impressions", value: 12 }, { type: "surprise", value: 9 }, { type: "reach", value: null }],
    ...over,
  },
});
const page = (edges: unknown[], next?: string) =>
  Response.json({ data: { posts: { edges, pageInfo: { hasNextPage: Boolean(next), endCursor: next ?? null } } } });
const context = (...responses: Response[]) => {
  const fetchImpl = vi.fn();
  for (const response of responses) fetchImpl.mockResolvedValueOnce(response);
  return { fetchImpl, env: { BUFFER_API_KEY: "fixture" }, liveProviderValidationApproved: true };
};
const target = { organizationId: "org", channelIds: ["page"] };

describe("reading what was published", () => {
  it("pages to the end and keeps origin, link and known numbers", async () => {
    const ctx = context(page([node("a")], "next"), page([node("b", { via: "api" })]));
    const result = await readBufferHistory(target, ctx);
    expect(result.complete).toBe(true);
    expect(result.posts).toEqual([
      expect.objectContaining({ providerPostId: "a", origin: "linkedin", metrics: { impressions: 12 } }),
      expect.objectContaining({ providerPostId: "b", origin: "buffer" }),
    ]);
    expect(JSON.parse(ctx.fetchImpl.mock.calls[1][1].body).variables).toMatchObject({
      after: "next", input: { filter: { status: ["sent"], channelIds: ["page"] } },
    });
    expect(ctx.fetchImpl.mock.calls.every(([, init]) => !/mutation/i.test(init.body))).toBe(true);
  });
  it("keeps the first page when the second fails, and says it is incomplete", async () => {
    const result = await readBufferHistory(target, context(page([node("a")], "next"), new Response("no", { status: 502 })));
    expect(result).toMatchObject({ complete: false, error: "provider" });
    expect(result.posts).toHaveLength(1);
  });
  it("skips rows it cannot trust without dropping the good ones", async () => {
    const result = await readBufferHistory(target, context(page([
      node("a"), node("b", { channelId: "someone-else" }), node("c", { sentAt: null }), node("d", { status: "draft" }),
    ])));
    expect(result.posts.map((post) => post.providerPostId)).toEqual(["a"]);
    expect(result).toMatchObject({ complete: false, error: "unreadable-rows" });
  });
  it("tells an empty post from one whose text did not come back", async () => {
    expect(await readBufferHistory(target, context(page([node("a", { text: "" })])))).toMatchObject({ complete: true, posts: [{ text: "" }] });
    const missing = await readBufferHistory(target, context(page([node("a", { text: undefined })])));
    expect(missing).toMatchObject({ complete: false, error: "unreadable-rows" });
    expect(missing.posts[0]).not.toHaveProperty("text");
    // A post with only an image. What was read of it before is not replaced by nothing.
    const image = await readBufferHistory(target, context(page([node("a", { text: null })])));
    expect(image.complete).toBe(true);
    expect(image.posts[0]).not.toHaveProperty("text");
  });
  it("drops a link that is not LinkedIn", async () => {
    const result = await readBufferHistory(target, context(page([node("a", { externalLink: "https://evil.example/x" })])));
    expect(result.posts[0].url).toBeUndefined();
  });
  it("stops on a repeated cursor, a missing answer, a thrown request and the page cap", async () => {
    expect((await readBufferHistory(target, context(page([], "x"), page([], "x")))).error).toBe("provider");
    expect((await readBufferHistory(target, context(Response.json({ data: { posts: null } })))).error).toBe("provider");
    const broken = context();
    broken.fetchImpl.mockRejectedValue(new Error("offline"));
    expect((await readBufferHistory(target, broken)).error).toBe("provider");
    expect((await readBufferHistory(target, context(page([], "x"), page([], "y")), 2)).error).toBe("too-many");
  });
  it("asks nothing when no account matched", async () => {
    const ctx = context();
    expect(await readBufferHistory({ organizationId: "org", channelIds: [] }, ctx)).toEqual({ complete: true, posts: [] });
    expect(ctx.fetchImpl).not.toHaveBeenCalled();
  });
});
