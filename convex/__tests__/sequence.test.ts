import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "../schema";
import { api } from "../_generated/api";
import { attachSequencePart } from "../series";
import { companionSubmissionHold } from "../articleDependencies";
const modules = import.meta.glob("../**/*.ts");
const repair =
  "This post's place in its series could not be confirmed. Open the series to repair it.";
const parent =
  "Link the series companion's parent article and review its canonical URL.";
const refusal =
  "This series is a sequence of posts. It has no lead article and no supporting posts.";
async function fixture() {
  const t = convexTest(schema, modules),
    user = t.withIdentity({ subject: "editor" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const seriesId = await user.mutation(api.series.create, {
    brandId: "corvo",
    title: "Sequence",
    kind: "sequence",
  });
  const legacy = await user.mutation(api.series.create, {
    brandId: "corvo",
    title: "Legacy",
  });
  const make = async (
    channelId: "linkedin" | "corvo-blog" = "linkedin",
    brandId: "corvo" | "lower-db" = "corvo",
  ) =>
    (
      await user.mutation(api.publishing.createPostWithIntent, {
        brandId,
        channelId,
        title: "Post",
        content: "Sample",
        scheduledDate: "2030-10-07",
        scheduledTime: "09:00",
        timezone: "UTC",
      })
    ).postId;
  const postId = await make(),
    articlePostId = await make("corvo-blog");
  const add = (key = "one", id = postId, target = seriesId) =>
    t.run((ctx) => attachSequencePart(ctx, "editor", target, key, id));
  const hold = () =>
    t.run(async (ctx) =>
      companionSubmissionHold(ctx, (await ctx.db.get(postId))!),
    );
  const entries = (id = seriesId) =>
    user.query(api.series.entries, {
      seriesId: id,
      paginationOpts: { numItems: 25, cursor: null },
    });
  const snapshot = () =>
    t.run(async (ctx) => [
      await ctx.db.query("seriesEntries").collect(),
      await ctx.db.query("seriesPostLinks").collect(),
      await ctx.db.query("postSeries").collect(),
      await ctx.db.query("v2AuditEvents").collect(),
    ]);
  return {
    t,
    user,
    seriesId,
    legacy,
    make,
    postId,
    articlePostId,
    add,
    hold,
    entries,
    snapshot,
  };
}
describe("sequence membership", () => {
  it.each([
    "owner",
    "brand",
    "foreign entry",
    "missing",
    "kind",
    "article",
    "two",
    "different",
    "blog",
    "overflow",
    "blank",
    "key",
  ] as const)("holds malformed %s", async (problem) => {
    const { t, seriesId, legacy, postId, articlePostId, add, hold } =
      await fixture();
    const entryId = await add();
    await t.run(async (ctx) => {
      switch (problem) {
        case "owner":
          return ctx.db.patch(seriesId, { userId: "someone" });
        case "brand":
          return ctx.db.patch(seriesId, { brandId: "lower-db" });
        case "foreign entry":
          return ctx.db.patch(entryId, { seriesId: legacy });
        case "missing":
          return ctx.db.delete(entryId);
        case "kind":
          return ctx.db.patch(entryId, { kind: "article" });
        case "article":
          return ctx.db.patch(entryId, { articlePostId });
        case "two":
          return ctx.db.patch(entryId, {
            companionPostIds: [postId, articlePostId],
          });
        case "different":
          return ctx.db.patch(entryId, { companionPostIds: [articlePostId] });
        case "blog":
          return ctx.db.patch(postId, { channelId: "corvo-blog" });
        case "blank":
          return ctx.db.patch(entryId, { key: " ", partId: " " });
        case "key":
          return ctx.db.patch(entryId, { partId: "wrong" });
        case "overflow":
          for (let i = 0; i < 20; i++)
            await ctx.db.insert("seriesPostLinks", {
              seriesId,
              entryId,
              postId,
            });
      }
    });
    expect(await hold()).toBe(repair);
  });
  it.each(["article", "sequence", "mixed"] as const)(
    "checks all links for %s",
    async (mode) => {
      const { user, legacy, postId, articlePostId, add, hold, entries } =
        await fixture();
      expect(await hold()).toBeNull();
      if (mode !== "article") await add();
      if (mode !== "sequence") {
        await user.mutation(api.series.attach, {
          seriesId: legacy,
          key: "legacy",
          articlePostId,
          companionPostIds: [postId],
        });
        expect((await entries(legacy)).page[0].kind).toBe("article");
      }
      expect(await hold()).toBe(mode === "sequence" ? null : parent);
    },
  );
  it.each([true, false])(
    "counts, filters, protects and detaches the entire part (post supplied %s)",
    async (supplied) => {
      const { t, user, seriesId, postId, add, hold, entries, make } =
        await fixture();
      const entryId = await add();
      expect(await user.query(api.series.get, { seriesId })).toMatchObject({
        revision: 1,
      });
      expect(
        await user.query(api.publishing.listCalendarItems, { seriesId }),
      ).toMatchObject([{ post: { _id: postId } }]);
      await expect(
        user.mutation(api.publishing.deletePost, { postId }),
      ).rejects.toThrow(/Detach/);
      const bad = await add("second", await make());
      await t.run((ctx) => ctx.db.patch(bad, { partId: undefined }));
      expect((await entries()).page).toMatchObject([
        { kind: "sequence", posts: [{ post: { _id: postId } }] },
        { kind: "malformed", reason: expect.any(String), posts: [] },
      ]);
      await t.run((ctx) => ctx.db.patch(postId, { scheduledDate: undefined }));
      expect(await hold()).toBe("Save an exact local date and time.");
      await user.mutation(api.series.detach, {
        seriesId,
        entryId,
        ...(supplied ? { postId } : {}),
      });
      expect(await t.run((ctx) => ctx.db.get(entryId))).toBeNull();
      expect(
        await t.run((ctx) =>
          ctx.db
            .query("seriesPostLinks")
            .withIndex("by_post", (q) => q.eq("postId", postId))
            .collect(),
        ),
      ).toEqual([]);
      expect(await t.run((ctx) => ctx.db.get(postId))).toBeTruthy();
    },
  );
  it("refuses invalid writes atomically", async () => {
    const { user, seriesId, legacy, make, articlePostId, add, snapshot } =
      await fixture();
    const entryId = await add(),
      other = await make(),
      foreign = await make("linkedin", "lower-db");
    const before = await snapshot();
    await expect(
      user.mutation(api.series.attach, {
        seriesId,
        key: "new",
        articlePostId,
        companionPostIds: [],
      }),
    ).rejects.toThrow(refusal);
    await expect(
      user.mutation(api.series.move, { seriesId, entryId, direction: "up" }),
    ).rejects.toThrow(refusal);
    await expect(
      user.mutation(api.series.addCompanions, {
        seriesId,
        entryId,
        postIds: [other],
      }),
    ).rejects.toThrow(refusal);
    for (const attempt of [
      () => add("new", other, legacy),
      () => add("one", other),
      () => add("new"),
      () => add("new", articlePostId),
      () => add("new", foreign),
      () => add(" ", other),
    ])
      await expect(attempt()).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
  });
});

it("accepts twenty verified memberships and catches a broken last link", async () => {
  const { t, user, add, postId, hold } = await fixture();
  await add();
  for (let n = 1; n < 20; n++) {
    const seriesId = await user.mutation(api.series.create, {
      brandId: "corvo",
      kind: "sequence",
      title: "Sequence " + n,
    });
    await add("one", postId, seriesId);
    if (n === 19) {
      expect(await hold()).toBeNull();
      await t.run((ctx) => ctx.db.delete(seriesId));
      expect(await hold()).toBe(repair);
    }
  }
});

it("normalizes legacy rows without writes and isolates damaged article entries", async () => {
  const { t, user, legacy, articlePostId, postId, entries, hold, snapshot } =
    await fixture();
  const entryId = await user.mutation(api.series.attach, {
    seriesId: legacy,
    key: "old",
    articlePostId,
    companionPostIds: [postId],
  });
  const before = await snapshot();
  expect((await user.query(api.series.get, { seriesId: legacy })).kind).toBe(
    "article",
  );
  expect((await entries(legacy)).page[0].kind).toBe("article");
  expect(await snapshot()).toEqual(before);
  await t.run((ctx) => ctx.db.patch(entryId, { articlePostId: undefined }));
  expect((await entries(legacy)).page[0]).toMatchObject({
    kind: "malformed",
    posts: [],
  });
  expect(await hold()).toBe(repair);
});
