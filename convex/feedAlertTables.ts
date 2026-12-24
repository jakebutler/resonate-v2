import { defineTable } from "convex/server";
import { v } from "convex/values";

export const mailPart = v.object({
  title: v.string(),
  text: v.array(v.string()),
  lists: v.array(v.object({ title: v.string(), lines: v.array(v.string()) })),
});
export const mail = v.object({ subject: v.string(), parts: v.array(mailPart), button: v.string(), path: v.string() });

export const feedAlertTables = {
  /** Where one person gets emails about their queue. */
  feedAlerts: defineTable({
    userId: v.string(),
    on: v.boolean(),
    address: v.string(),
    timezone: v.string(),
    /** The Monday of the last week that needs no weekly email any more. */
    week: v.string(),
    sentAt: v.optional(v.number()),
    /** Why the last email did not arrive. */
    problem: v.optional(v.string()),
  }).index("by_user", ["userId"]),

  /** What the last look at one linked account found. */
  feedLooks: defineTable({
    accountId: v.id("linkedInAccounts"),
    at: v.number(),
    /** Posts that need the owner. Shown beside Queue in the menu. */
    waiting: v.number(),
    /** The problems it saw. Only new ones are emailed. */
    problems: v.array(v.string()),
    /** This account's part of Monday's email. */
    week: v.union(mailPart, v.null()),
  }).index("by_account", ["accountId"]),

  /**
   * Emails that still have to go out. Each is saved in the same step as what
   * it tells about, so nothing is lost when sending stops halfway.
   */
  feedEmails: defineTable({ userId: v.string(), mail, tries: v.number() }).index("by_user", ["userId"]),
};
