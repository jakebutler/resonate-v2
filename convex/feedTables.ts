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

/** A post that is out: found on LinkedIn, or marked by the owner and not found there yet. */
export const publishedIdValidator = v.union(v.id("linkedInPosts"), v.id("manualPublications"));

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
    /** The address the owner gave, kept beside what the import found. */
    typedUrl: v.optional(v.string()),
    /** The Resonate post that already stands for this publication. This one only repeats its text. */
    copyOf: v.optional(v.id("v2Posts")),
    /** The imported post this turned out to be. Only set when this record made the join, so undoing it can break it. */
    linkedInPostId: v.optional(v.id("linkedInPosts")),
    /** Put back when the owner says it was a mistake. */
    previousStatus: v.string(),
  })
    .index("by_post", ["postId"])
    .index("by_copy", ["copyOf"])
    .index("by_user_and_brand", ["userId", "brandId"]),

  /** The owner looked at a similar published post and said it is a different one. */
  postedAnswers: defineTable({
    userId: v.string(),
    postId: v.id("v2Posts"),
    publishedId: publishedIdValidator,
    /** Both texts at the time. An edit asks again. */
    texts: v.array(v.string()),
  }).index("by_post", ["postId"]).index("by_published", ["publishedId"]),
};
