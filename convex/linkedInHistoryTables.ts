import { defineTable } from "convex/server";
import { v } from "convex/values";
import { brandIdValidator } from "./campaignAccess";

export const historyMetricsValidator = v.object({
  impressions: v.optional(v.number()),
  reach: v.optional(v.number()),
  views: v.optional(v.number()),
  reactions: v.optional(v.number()),
  comments: v.optional(v.number()),
  shares: v.optional(v.number()),
  engagementRate: v.optional(v.number()),
});
export const historyOrigin = v.union(v.literal("linkedin"), v.literal("buffer"));
export const importProblem = v.union(
  v.literal("provider"),
  v.literal("too-many"),
  v.literal("unreadable-rows"),
  v.literal("disconnected"),
  v.literal("request-limit"),
  v.literal("interrupted"),
);
export const historyLink = v.object({
  url: v.string(),
  target: v.optional(v.string()),
  tries: v.number(),
});

export const linkedInHistoryTables = {
  /**
   * Binds one person to one real LinkedIn account. Brand membership is not
   * enough: any signed-in user can join every brand. Only an internal function
   * run with the deployment key writes here.
   */
  linkedInAccounts: defineTable({
    userId: v.string(),
    /** The exact membership it was linked with. Leaving and joining again does not bring access back. */
    membershipId: v.id("v2BrandMemberships"),
    brandId: brandIdValidator,
    organizationId: v.string(),
    channelId: v.string(),
    channelName: v.string(),
    kind: v.union(v.literal("page"), v.literal("profile")),
    importEnabled: v.boolean(),
    runId: v.optional(v.string()),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    completeAt: v.optional(v.number()),
    problem: v.optional(importProblem),
    /** The last time a place in Buffer was asked for and nothing could be sent. */
    topUpFailedAt: v.optional(v.number()),
  })
    .index("by_user_and_brand", ["userId", "brandId"])
    .index("by_channel", ["organizationId", "channelId"])
    .index("by_import_enabled", ["importEnabled"]),

  /** What was really published. Read-only copies; never a draft and never sendable. */
  linkedInPosts: defineTable({
    userId: v.string(),
    brandId: brandIdValidator,
    organizationId: v.string(),
    channelId: v.string(),
    providerPostId: v.string(),
    origin: historyOrigin,
    text: v.string(),
    sentAt: v.number(),
    url: v.optional(v.string()),
    metrics: v.optional(historyMetricsValidator),
    links: v.array(historyLink),
    /** True while a link still has to be looked up. */
    linksPending: v.boolean(),
    postId: v.optional(v.id("v2Posts")),
  })
    .index("by_account_and_sent", ["userId", "organizationId", "channelId", "sentAt"])
    .index("by_provider_post", ["organizationId", "channelId", "providerPostId"])
    .index("by_links_pending", ["organizationId", "channelId", "linksPending"])
    .index("by_post", ["postId"]),
};
