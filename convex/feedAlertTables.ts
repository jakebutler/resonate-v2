import { defineTable } from "convex/server";
import { v } from "convex/values";

export const mailPart = v.object({
  title: v.string(),
  text: v.array(v.string()),
  lists: v.array(v.object({ title: v.string(), lines: v.array(v.string()) })),
});
export const mailProblem = v.union(v.literal("setup"), v.literal("refused"), v.literal("limit"), v.literal("unavailable"));

/**
 * No email is ever stored. What still has to be told is, and each email is
 * written from that just before it goes out. So a retry cannot give advice
 * that is out of date, or reach an address or a person that should not get it.
 */
export const feedAlertTables = {
  /** Where one person gets emails about their queue. */
  feedAlerts: defineTable({
    userId: v.string(),
    on: v.boolean(),
    address: v.string(),
    timezone: v.string(),
    /** When emails were turned on. What went wrong before that is on the page, not in an email. */
    since: v.number(),
    /** When this address was given. It gets one greeting for that. */
    givenAt: v.optional(v.number()),
    /** The address that was told that emails are on. */
    greeted: v.optional(v.string()),
    /** The Monday of the last week that needs no weekly email any more. */
    week: v.string(),
    sentAt: v.optional(v.number()),
    /** The address that got that last email. */
    sentTo: v.optional(v.string()),
    /** Why an email that was due did not go out. */
    problem: v.optional(mailProblem),
    /** While someone is writing to this person, nobody else does. */
    busyUntil: v.optional(v.number()),
  }).index("by_user", ["userId"]),

  /** What the last look at one linked account found. */
  feedLooks: defineTable({
    accountId: v.id("linkedInAccounts"),
    at: v.number(),
    name: v.string(),
    /** Posts that need the owner. Shown beside Queue in the menu. */
    waiting: v.number(),
    /** The last change that is in that number. After a later one, it may be wrong. */
    changedAt: v.optional(v.number()),
    /** When time alone can change it. */
    turnsAt: v.optional(v.union(v.number(), v.null())),
    /** Where the owner's browser is. It counts the days of an account without a saved rhythm. */
    timezone: v.optional(v.string()),
    /** Part of `turnsAt` now. */
    lateAt: v.optional(v.union(v.number(), v.null())),
    /** What Buffer said about the posts it has. Something else means it is time to look again. */
    watched: v.array(v.object({ id: v.id("v2ProviderStates"), seen: v.string() })),
    /** What is wrong now, and whether the owner was told or never has to be. */
    problems: v.array(v.object({
      key: v.string(), title: v.string(), line: v.string(), told: v.boolean(),
      status: v.union(v.literal("failed"), v.literal("needs-check"), v.literal("missed"), v.literal("confirmed")),
    })),
    /** What the owner was told about posts that are in the archive now. Restoring one is no news. */
    putAway: v.optional(v.array(v.string())),
    /** This account's part of Monday's email, while that one is due. */
    week: v.union(v.null(), v.object({ monday: v.string(), part: v.union(mailPart, v.null()) })),
  }).index("by_account", ["accountId"]),
};
