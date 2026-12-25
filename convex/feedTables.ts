import { defineTable } from "convex/server";
import { v } from "convex/values";
import { brandIdValidator } from "./campaignAccess";

export const feedCadenceValidator = v.object({
  perWeek: v.number(),
  /** 1 (Monday) to 7 (Sunday). */
  weekdays: v.array(v.number()),
  time: v.string(),
  timezone: v.string(),
});

/** A post that is out: found on LinkedIn, marked by the owner, or sent by Resonate. */
export const publishedIdValidator = v.union(v.id("linkedInPosts"), v.id("manualPublications"), v.id("v2PublishAttempts"));

/** What a new post about an article is built on. */
export const startValidator = v.union(
  v.object({ kind: v.literal("section"), key: v.string() }),
  v.object({ kind: v.literal("article"), articleId: v.id("v2Posts") }),
  v.object({ kind: v.literal("idea"), ideaId: v.id("capturedIdeas") }),
);

export const feedTables = {
  /** Each time a draft about an article was written, or was meant to be. It is there before anything is paid for. */
  articlePostRuns: defineTable({
    userId: v.string(),
    brandId: brandIdValidator,
    articleId: v.id("v2Posts"),
    start: startValidator,
    note: v.string(),
    day: v.optional(v.string()),
    /** The posts on the owner's other account that it goes out together with. */
    goesWith: v.optional(v.array(v.string())),
    timezone: v.optional(v.string()),
    requestId: v.string(),
    /** Everything it is written from. */
    snapshot: v.string(),
    status: v.union(v.literal("running"), v.literal("stored"), v.literal("failed")),
    startedAt: v.number(),
    leaseUntil: v.number(),
    spentCents: v.number(),
    calls: v.number(),
    problem: v.optional(v.string()),
    postId: v.optional(v.id("v2Posts")),
    dated: v.optional(v.boolean()),
    /** The owner has seen what came of it. */
    closed: v.optional(v.boolean()),
  }).index("by_user_and_start", ["userId", "startedAt"]).index("by_user_and_request", ["userId", "requestId"]),

  /** Each time a saved voice was compared with published posts. What came of it belongs to that one version. */
  voiceComparisons: defineTable({
    userId: v.string(),
    brandId: brandIdValidator,
    profileId: v.id("voiceProfiles"),
    version: v.number(),
    requestId: v.string(),
    /** What it was compared with, in the order the posts were numbered. */
    posts: v.array(v.id("linkedInPosts")),
    /** These posts and what they said then: a post can be edited on LinkedIn. */
    sample: v.string(),
    status: v.union(v.literal("running"), v.literal("ready"), v.literal("failed")),
    startedAt: v.number(),
    leaseUntil: v.number(),
    spentCents: v.number(),
    problem: v.optional(v.string()),
    /** Only for the person who asked: these are their posts. */
    suggestions: v.optional(v.array(v.object({
      id: v.string(),
      /** What stands in the voice now. Empty for something that is added. */
      find: v.string(),
      text: v.string(),
      why: v.string(),
      quotes: v.array(v.object({ postId: v.id("linkedInPosts"), text: v.string() })),
    }))),
    /** The owner wants none of it, or a newer one took its place. */
    closed: v.optional(v.boolean()),
  })
    .index("by_user_and_start", ["userId", "startedAt"])
    .index("by_user_and_request", ["userId", "requestId"])
    .index("by_user_and_profile", ["userId", "profileId", "startedAt"]),

  /** How often one LinkedIn account should post. */
  feedCadences: defineTable({
    userId: v.string(),
    brandId: brandIdValidator,
    cadence: feedCadenceValidator,
    updatedAt: v.number(),
  }).index("by_user_and_brand", ["userId", "brandId"]),

  /** Articles the owner finds good enough for their personal profile. No others are suggested there. */
  articleMarks: defineTable({
    userId: v.string(),
    brandId: brandIdValidator,
    articleId: v.id("v2Posts"),
  }).index("by_user_and_brand", ["userId", "brandId", "articleId"]),

  /** A Resonate post that went out by hand. While this exists, Resonate never sends the post. */
  manualPublications: defineTable({
    userId: v.string(),
    brandId: brandIdValidator,
    postId: v.id("v2Posts"),
    /** What the post said when it was marked. */
    text: v.string(),
    at: v.number(),
    url: v.optional(v.string()),
    /** What the owner said it is, or what was found at the address they gave. Never a guess. */
    publishedId: v.optional(publishedIdValidator),
    /** Put back when the owner says it was a mistake. */
    previousStatus: v.string(),
  })
    .index("by_post", ["postId"])
    .index("by_published", ["publishedId"])
    .index("by_user_brand_and_published", ["userId", "brandId", "publishedId"])
    .index("by_user_brand_and_time", ["userId", "brandId", "at"]),

  /** The owner read exactly this post and wants it sent as soon as Buffer has a place for it. */
  sendConfirmations: defineTable({
    userId: v.string(),
    brandId: brandIdValidator,
    postId: v.id("v2Posts"),
    /** What was confirmed. Any later change ends it, also one that is undone again. */
    post: v.string(),
    parts: v.string(),
    dueAt: v.number(),
    confirmedAt: v.number(),
    /** When the owner should see something else. Looking again and finding the same is no change. */
    updatedAt: v.number(),
    /** The one send it was used for, whatever came of that. */
    attemptId: v.optional(v.id("v2PublishAttempts")),
    takenBackAt: v.optional(v.number()),
    /** Why it cannot go out now, though there may be a place. */
    held: v.optional(v.object({ check: v.string(), sentence: v.string(), at: v.number() })),
  })
    .index("by_post", ["postId"])
    .index("by_account_and_time", ["userId", "brandId", "dueAt"])
    .index("by_account_and_change", ["userId", "brandId", "updatedAt"]),

  /** The owner looked at a similar published post and said it is a different one. */
  postedAnswers: defineTable({
    userId: v.string(),
    postId: v.id("v2Posts"),
    publishedId: publishedIdValidator,
    /** Both texts at the time. An edit asks again. */
    texts: v.array(v.string()),
  }).index("by_post", ["postId"]),
};
