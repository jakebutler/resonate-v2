import { ConvexError, v } from "convex/values";
import { localDay } from "../lib/cadence";
import { helloMail, problemsMail, problemsOf, renderMail, unreadPart, weekMail, weekPart } from "../lib/feed/email";
import { addDays, weekdayOf } from "../lib/feed/schedule";
import { dayAt, dueAt } from "../lib/schedules";
import { sendEmail } from "../lib/sendEmail";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  internalAction, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx,
} from "./_generated/server";
import { brandIdValidator, requireUserId } from "./campaignAccess";
import { readOverview } from "./feed";
import { mail } from "./feedAlertTables";
import { linkedInAccountFor, stillLinked } from "./linkedInLink";

type Reader = QueryCtx | MutationCtx;
type Account = Doc<"linkedInAccounts">;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** The weekly email goes out on Monday from this hour on, where the person lives. */
const WEEKLY_HOUR = 7;
const MOST_TRIES = 5;

const lookAt = (ctx: Reader, account: Account) =>
  ctx.db.query("feedLooks").withIndex("by_account", (q) => q.eq("accountId", account._id)).unique();
const alertsFor = (ctx: Reader, userId: string) =>
  ctx.db.query("feedAlerts").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
async function linkedAccounts(ctx: Reader, userId?: string) {
  const rows = userId === undefined
    ? await ctx.db.query("linkedInAccounts").take(100)
    : await ctx.db.query("linkedInAccounts").withIndex("by_user_and_brand", (q) => q.eq("userId", userId)).take(100);
  const linked = await Promise.all(rows.map((account) => stillLinked(ctx, account)));
  return rows.filter((_, index) => linked[index]);
}

/** The Monday whose email should be out by now. */
function weekOf(now: number, timezone: string) {
  const day = localDay(now - WEEKLY_HOUR * HOUR, timezone);
  return addDays(day, 1 - weekdayOf(day));
}
const weeklyDue = (alerts: Doc<"feedAlerts"> | null, now: number) =>
  Boolean(alerts?.on && alerts.week < weekOf(now, alerts.timezone));

/**
 * True when a post may have changed since the last look: one was sent, or its
 * time came. A look reads everything this person ever wrote, so it is not
 * worth one every hour. The daily look finds whatever this misses.
 */
async function worthALook(ctx: Reader, { userId, brandId }: Account, since: number, now: number) {
  if (now - since >= DAY - HOUR / 2) return true;
  const sent = await ctx.db.query("v2PublishAttempts").withIndex("by_owner_and_time", (q) =>
    // An hour earlier too: a send that never got an answer only shows as a problem later.
    q.eq("userId", userId).eq("providerId", "buffer").eq("submissionSnapshot.brandId", brandId).gt("createdAt", since - HOUR)).first();
  if (sent) return true;
  const day = (at: number) => new Date(at).toISOString().slice(0, 10);
  const near = await ctx.db.query("v2Posts").withIndex("by_user_and_scheduled_date", (q) =>
    q.eq("userId", userId).gte("scheduledDate", day(since - 2 * DAY)).lte("scheduledDate", day(now + DAY))).collect();
  return near.some((post) => {
    if (post.brandId !== brandId || post.channelId !== "linkedin") return false;
    const due = dueAt(post);
    const noon = dayAt(post);
    // Buffer gets an hour before a post counts as late. Without a time, the whole day has to pass.
    const moments = due !== null ? [due, due + HOUR] : noon !== null ? [noon + DAY / 2] : [];
    return moments.some((at) => at >= since && at <= now);
  });
}

/** The accounts to look at now, and the people whose weekly email is due. */
export const due = internalQuery({
  args: {},
  returns: v.object({ accounts: v.array(v.id("linkedInAccounts")), weekly: v.array(v.string()) }),
  handler: async (ctx) => {
    const now = Date.now();
    const linked = await linkedAccounts(ctx);
    const weekly = new Set<string>();
    for (const userId of new Set(linked.map((account) => account.userId)))
      if (weeklyDue(await alertsFor(ctx, userId), now)) weekly.add(userId);
    const accounts = [];
    for (const account of linked) {
      const last = await lookAt(ctx, account);
      if (!last || weekly.has(account.userId) || (await worthALook(ctx, account, last.at, now))) accounts.push(account._id);
    }
    return { accounts, weekly: [...weekly] };
  },
});

/** Looks at one account the way its page does, and saves an email about what went wrong since the last look. */
export const look = internalMutation({
  args: { accountId: v.id("linkedInAccounts") },
  returns: v.null(),
  handler: async (ctx, { accountId }) => {
    const account = await ctx.db.get(accountId);
    if (!account || !(await stillLinked(ctx, account))) return null;
    const { userId, brandId } = account;
    const [alerts, last] = await Promise.all([alertsFor(ctx, userId), lookAt(ctx, account)]);
    const page = await readOverview(ctx, userId, { brandId, timezone: alerts?.timezone });
    const problems = problemsOf(page);
    const name = page.accountName ?? account.channelName;
    const found = {
      at: page.now, waiting: page.answer.counts.waiting, problems: problems.map(({ key }) => key), week: weekPart(page, name),
    };
    if (last) await ctx.db.patch(last._id, found);
    else await ctx.db.insert("feedLooks", { accountId, ...found });
    // The first look only learns what is already there. The page shows those.
    const fresh = last ? problems.filter(({ key }) => !last.problems.includes(key)) : [];
    if (alerts?.on && fresh.length)
      await ctx.db.insert("feedEmails", { userId, mail: problemsMail(fresh, { name, brandId }), tries: 0 });
    return null;
  },
});

/** Monday's email: one for all accounts of a person. */
export const weekly = internalMutation({
  args: { userId: v.string() },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const now = Date.now();
    const alerts = await alertsFor(ctx, userId);
    if (!alerts || !weeklyDue(alerts, now)) return null;
    await ctx.db.patch(alerts._id, { week: weekOf(now, alerts.timezone) });
    const parts = (await Promise.all((await linkedAccounts(ctx, userId)).map(async (account) => {
      const last = await lookAt(ctx, account);
      // An old look tells about last week. Saying nothing would look like nothing is planned.
      if (!last || now - last.at > HOUR / 2) return [unreadPart(account.channelName)];
      return last.week ? [last.week] : [];
    }))).flat();
    if (parts.length) await ctx.db.insert("feedEmails", { userId, mail: weekMail(parts), tries: 0 });
    return null;
  },
});

export const pending = internalQuery({
  args: {},
  returns: v.array(v.object({ id: v.id("feedEmails"), to: v.string(), mail })),
  handler: async (ctx) => {
    const rows = await ctx.db.query("feedEmails").take(20);
    return (await Promise.all(rows.map(async ({ _id, userId, mail }) => {
      const alerts = await alertsFor(ctx, userId);
      return alerts?.on ? [{ id: _id, to: alerts.address, mail }] : [];
    }))).flat();
  },
});

export const settle = internalMutation({
  args: { id: v.id("feedEmails"), problem: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { id, problem }) => {
    const row = await ctx.db.get(id);
    if (!row) return null;
    const alerts = await alertsFor(ctx, row.userId);
    if (alerts) await ctx.db.patch(alerts._id, problem ? { problem } : { problem: undefined, sentAt: Date.now() });
    if (problem && row.tries + 1 < MOST_TRIES) await ctx.db.patch(id, { tries: row.tries + 1 });
    else await ctx.db.delete(id);
    return null;
  },
});

const setup = () => {
  const [apiKey, from, site] = [process.env.RESEND_API_KEY, process.env.FEED_EMAIL_FROM, process.env.APP_URL].map((value) => value?.trim());
  return apiKey && from && site ? { apiKey, from, site } : null;
};

export const deliver = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const settings = setup();
    for (const { id, to, mail } of await ctx.runQuery(internal.feedWatch.pending, {})) {
      const result = settings
        ? await sendEmail({ key: `feed-${id}`, to, ...renderMail(mail, settings.site) }, settings)
        : { ok: false as const, problem: "not set up" };
      await ctx.runMutation(internal.feedWatch.settle, { id, ...(result.ok ? {} : { problem: result.problem }) });
    }
    return null;
  },
});

/** Every hour, just after the check of what Buffer sent. */
export const run = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const { accounts, weekly } = await ctx.runQuery(internal.feedWatch.due, {});
    for (const accountId of accounts)
      try {
        await ctx.runMutation(internal.feedWatch.look, { accountId });
      } catch (error) {
        // One account that cannot be read must not keep the others from being told.
        console.error("Could not look at a queue", accountId, error);
      }
    for (const userId of weekly) await ctx.runMutation(internal.feedWatch.weekly, { userId });
    await ctx.runAction(internal.feedWatch.deliver, {});
    return null;
  },
});

/** How many posts wait for this person, per linked account. */
export const waiting = query({
  args: {},
  returns: v.array(v.object({ brandId: brandIdValidator, waiting: v.number() })),
  handler: async (ctx) => {
    const accounts = await linkedAccounts(ctx, await requireUserId(ctx));
    return Promise.all(accounts.map(async (account) => ({
      brandId: account.brandId, waiting: (await lookAt(ctx, account))?.waiting ?? 0,
    })));
  },
});

/** The page just counted again, so the menu does not have to wait for the next look. Only this person sees the number. */
export const recount = mutation({
  args: { brandId: brandIdValidator, waiting: v.number() },
  returns: v.null(),
  handler: async (ctx, { brandId, waiting }) => {
    const account = await linkedInAccountFor(ctx, await requireUserId(ctx), brandId);
    const last = account && (await lookAt(ctx, account));
    if (last && Number.isSafeInteger(waiting) && waiting >= 0) await ctx.db.patch(last._id, { waiting });
    return null;
  },
});

/** Null for someone without a linked account: there is nothing to tell them. */
export const settings = query({
  args: {},
  returns: v.union(v.null(), v.object({
    ready: v.boolean(), on: v.boolean(), address: v.union(v.string(), v.null()),
    sentAt: v.union(v.number(), v.null()), problem: v.union(v.string(), v.null()),
  })),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    if (!(await linkedAccounts(ctx, userId)).length) return null;
    const alerts = await alertsFor(ctx, userId);
    return {
      ready: setup() !== null, on: alerts?.on ?? false, address: alerts?.address ?? null,
      sentAt: alerts?.sentAt ?? null, problem: alerts?.problem ?? null,
    };
  },
});

export const saveSettings = mutation({
  args: { on: v.boolean(), address: v.string(), timezone: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const refuse = (message: string) => new ConvexError({ code: "FEED_REFUSED", message });
    const userId = await requireUserId(ctx);
    const old = await alertsFor(ctx, userId);
    if (!args.on) {
      if (old) await ctx.db.patch(old._id, { on: false });
      // By the time emails are turned on again, these would be old news.
      const unsent = await ctx.db.query("feedEmails").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
      for (const row of unsent) await ctx.db.delete(row._id);
      return null;
    }
    if (!(await linkedAccounts(ctx, userId)).length) throw refuse("No LinkedIn account is linked, so there is nothing to email about.");
    if (!setup()) throw refuse("Email is not set up yet.");
    const address = args.address.trim();
    if (address.length > 254 || !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(address)) throw refuse("Enter one valid email address.");
    let week;
    try {
      // The first weekly email comes next Monday. This week is on the page they are looking at.
      week = old?.on ? old.week : weekOf(Date.now(), args.timezone);
      localDay(0, args.timezone);
    } catch {
      throw refuse("Choose a valid time zone.");
    }
    const value = { on: true, address, timezone: args.timezone, week, problem: undefined };
    if (old) await ctx.db.patch(old._id, value);
    else await ctx.db.insert("feedAlerts", { userId, ...value });
    if (old?.on && old.address === address) return null;
    await ctx.db.insert("feedEmails", { userId, mail: helloMail(), tries: 0 });
    await ctx.scheduler.runAfter(0, internal.feedWatch.deliver, {});
    return null;
  },
});
