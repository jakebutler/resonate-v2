import { expect, it } from "vitest";
import { postSaveVersion } from "../postVersion";

const post = {
  title: "Original",
  content: "Article copy",
  channelId: "corvo-blog",
  approvalState: "approved",
  status: "scheduled",
};
const intent = {
  scheduledDate: "2030-11-02",
  scheduledTime: "09:00",
  timezone: "UTC",
  approvalState: "approved",
};
const base = { post, intent };

it("is stable for equivalent inputs, including missing schedules", () => {
  expect(postSaveVersion(base)).toBe(postSaveVersion(structuredClone(base)));
  expect(postSaveVersion({ post, intent: null })).toBe(
    postSaveVersion({ post: { ...post }, intent: null }),
  );
});

it.each(
  Object.entries({
    title: "Changed",
    content: "Revised copy",
    linkedinFirstComment: "More",
    platformSettings: { hashtags: ["news"] },
    companionLink: { placement: "body" },
    blogExcerpt: "Summary",
    blogAuthor: "Editor",
    blogCategory: "Publishing",
    blogTags: ["update"],
    blogSlug: "post",
    blogPublicationIntent: "draft",
    coverImageAlt: "Cover",
    heroImageStorageId: "image",
    heroImageUrl: "https://example.org/cover",
    preparedHero: {
      sha256: "hash",
      sourceStorageId: "source",
      storageId: "image",
      crop: "centre",
      width: 1,
      height: 1,
      byteLength: 100,
      mimeType: "image/png",
    },
    approvalState: "unapproved",
    status: "draft",
  }),
)("tracks post.%s", (key, value) => {
  expect(postSaveVersion({ post: { ...post, [key]: value }, intent })).not.toBe(
    postSaveVersion(base),
  );
});

it.each(
  Object.entries({
    scheduledDate: "2030-11-03",
    scheduledTime: "10:00",
    timezone: "America/Los_Angeles",
    approvalState: "unapproved",
    activeBufferClaimKey: "claimed",
  }),
)("tracks intent.%s", (key, value) => {
  expect(
    postSaveVersion({ post, intent: { ...intent, [key]: value } }),
  ).not.toBe(postSaveVersion(base));
});
