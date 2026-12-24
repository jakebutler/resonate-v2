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

export const feedTables = {
  /** How often one LinkedIn account should post. */
  feedCadences: defineTable({
    userId: v.string(),
    brandId: brandIdValidator,
    cadence: feedCadenceValidator,
    updatedAt: v.number(),
  }).index("by_user_and_brand", ["userId", "brandId"]),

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

  /** The owner looked at a similar published post and said it is a different one. */
  postedAnswers: defineTable({
    userId: v.string(),
    postId: v.id("v2Posts"),
    publishedId: publishedIdValidator,
    /** Both texts at the time. An edit asks again. */
    texts: v.array(v.string()),
  }).index("by_post", ["postId"]),
};
