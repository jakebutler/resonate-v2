import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const marker = "[EVIDENCE: corpus://ink/notes#excerpt-1]";
const issues = [
  ["source-marker", marker],
  ["unfilled-placeholder", "{{ink colour}}"],
  ["local-path", "/Users/ink/notes"],
  ["private-address", "https://192.168.1.4/ink"],
  ["internal-link", "t3-thread://ink/notes"],
] as const;

async function fixture() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "ink-editor" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  async function create(channelId: "linkedin" | "corvo-blog", title: string) {
    return (await user.mutation(api.publishing.createPostWithIntent, {
      brandId: "corvo", channelId, title, content: "Dry the ink.",
      scheduledDate: "2030-11-15", scheduledTime: "12:00", timezone: "UTC",
    })).postId;
  }
  const postId = await create("linkedin", "Blue ink");
  const prepare = async () => {
    const seriesId = await user.mutation(api.series.create, { brandId: "corvo", title: "Ink" });
    const articlePostId = await create("corvo-blog", "Making ink");
    const companionPostIds = [await create("linkedin", "Red ink"), postId, await create("linkedin", "Black ink")];
    await user.mutation(api.series.attach, { seriesId, key: "ink", articlePostId, companionPostIds });
    await user.mutation(api.seriesReview.select, { seriesId, postIds: companionPostIds, expectedRevision: 0 });
    return user.mutation(api.seriesReview.prepare, { seriesId, expectedRevision: 1 });
  };
  const snapshot = () => t.run(async ({ db }) => ({
    posts: await db.query("v2Posts").collect(),
    intents: await db.query("v2PublishingIntents").collect(),
    packets: await db.query("seriesReviewPackets").collect(),
    rows: await db.query("seriesReviewRows").collect(),
    audit: await db.query("v2AuditEvents").collect(),
    states: await db.query("v2ProviderStates").collect(),
    attempts: await db.query("v2PublishAttempts").collect(),
  }));
  return { t, user, create, postId, prepare, snapshot };
}

describe.each(["title", "content", "linkedinFirstComment"] as const)("approval checks %s", (field) => {
  it.each(issues)("refuses %s without changing the post, variant or any of three reviewed rows", async (kind, value) => {
    const { t, user, postId, prepare, snapshot } = await fixture();
    await t.run(({ db }) => db.patch(postId, { [field]: value }));
    const refusal = { data: { code: "UNPUBLISHABLE_TEXT", findings: [{ field, kind, preview: "[redacted]" }] } };
    const before = await snapshot();
    await expect(user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" }))
      .rejects.toMatchObject(refusal);
    expect(await snapshot()).toEqual(before);

    const packetId = await prepare();
    const reviewed = await snapshot();
    const result = await user.mutation(api.seriesReview.approve, {
      packetId, expectedSelectionRevision: 1, markerConfirmations: [postId],
    });
    expect(result).toMatchObject({ approved: false, errors: [{ postId, reason: expect.stringContaining(kind) }] });
    expect(result.errors[0].reason).toContain(field);
    expect(result.errors[0].reason).not.toContain(value);
    expect(await snapshot()).toEqual(reviewed);

    await t.run(({ db }) => db.patch(postId, { variantReviewStatus: "pending" }));
    const pending = await snapshot();
    await expect(user.mutation(api.publishing.acceptVariantPost, { postId })).rejects.toMatchObject(refusal);
    expect(await snapshot()).toEqual(pending);
  });
});

it("checks article export fields including each tag without echoing the values", async () => {
  const { t, user, create, snapshot } = await fixture();
  const postId = await create("corvo-blog", "A recipe");
  const fields = ["blogExcerpt", "blogAuthor", "blogCategory", "coverImageAlt", "blogSlug", "timezone"];
  await t.run(({ db }) => db.patch(postId, {
    ...Object.fromEntries(fields.map(field => [field, marker])), blogTags: ["ink", marker],
  }));
  const before = await snapshot();
  await expect(user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" }))
    .rejects.toMatchObject({ data: {
      code: "UNPUBLISHABLE_TEXT",
      findings: expect.arrayContaining([...fields, "blogTags[1]"].map(field =>
        expect.objectContaining({ field, kind: "source-marker" }))),
    } });
  expect(await snapshot()).toEqual(before);
});

it("allows removing approval from marked text before dispatch", async () => {
  const { t, user, postId } = await fixture();
  await user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
  await t.run(({ db }) => db.patch(postId, { content: marker }));
  await user.mutation(api.publishing.setApproval, { postId, approvalState: "unapproved" });
  expect(await t.run(({ db }) => db.get(postId))).toMatchObject({ content: marker, approvalState: "unapproved" });
});

it.each(["title", "content", "linkedinFirstComment"])("blocks Corvo hype in %s before approval and review without altering the saved draft", async field => {
  const { t, user, postId, snapshot } = await fixture();
  await t.run(({ db }) => db.patch(postId, { [field]: "Game-changing news" }));
  const before = await snapshot();
  await expect(user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" }))
    .rejects.toMatchObject({ data: { code: "UNPUBLISHABLE_TEXT", findings: [{ field, kind: "brand-language" }] } });
  const review = await user.query(api.publishReadiness.getPublishReadiness, { postId });
  expect(review.checks).toContainEqual(expect.objectContaining({ id: "text", result: "fail", fix: expect.objectContaining({ target: field }) }));
  expect(await snapshot()).toEqual(before);
});
