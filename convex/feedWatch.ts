import { ConvexError, v } from "convex/values";
import { localDay } from "../lib/cadence";
import { helloMail, problemsMail, problemsOf, renderMail, unreadPart, weekMail, weekPart, type Mail } from "../lib/feed/email";
import { addDays, weekdayOf } from "../lib/feed/schedule";
import { dayAt, dueAt } from "../lib/schedules";
import { sendEmail, type MailProblem } from "../lib/sendEmail";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  internalAction, internalMutation, internalQuery, mutation, query, type ActionCtx, type MutationCtx, type QueryCtx,
} from "./_generated/server";
import { brandIdValidator, requireUserId } from "./campaignAccess";
import { overviewOf } from "./feed";
import { mailPart, mailProblem } from "./feedAlertTables";
import { loadFeed } from "./feedModel";
import { linkedInAccountFor, stillLinked } from "./linkedInLink";
import { sha256 } from "./queueDispatch";

type Reader = QueryCtx | MutationCtx;
type Account = Doc<"linkedInAccounts">;
type Alerts = Doc<"feedAlerts"> | null;
type Look = Doc<"feedLooks"> | null;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** The weekly email goes out on Monday from this hour on, where the person lives. */
const WEEKLY_HOUR = 7;

const lookAt = (ctx: Reader, account: Account): Promise<Look> =>
  ctx.db.query("feedLooks").withIndex("by_account", (q) => q.eq("accountId", account._id)).unique();
const alertsFor = (ctx: Reader, userId: string): Promise<Alerts> =>
  ctx.db.query("feedAlerts").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
/** Every account that is still this person's, or everyone's. */
async function linkedAccounts(ctx: Reader, userId?: string) {
  const rows = userId === undefined
    ? await ctx.db.query("linkedInAccounts").take(100)
    : await ctx.db.query("linkedInAccounts").withIndex("by_user_and_brand", (q) => q.eq("userId", userId)).take(100);
  const linked = await Promise.all(rows.map((account) => stillLinked(ctx, account)));
  return rows.filter((_, index) => linked[index]);
}
const withLooks = (ctx: Reader, accounts: Account[]) =>
  Promise.all(accounts.map(async (account) => ({ account, last: await lookAt(ctx, account) })));

/** The Monday whose email should be out by now. */
function weekOf(now: number, timezone: string) {
  const day = localDay(now - WEEKLY_HOUR * HOUR, timezone);
  return addDays(day, 1 - weekdayOf(day));
}
/** That Monday while its email still has to go out, otherwise null. */
function mondayDue(alerts: Alerts, now: number) {
  const monday = alerts?.on ? weekOf(now, alerts.timezone) : "";
  return alerts && alerts.week < monday ? monday : null;
}
const weekReady = (last: Look, monday: string, now: number, timezone: string) =>
  last?.week?.monday === monday && localDay(last.at, timezone) === localDay(now, timezone);

/** What may have changed for this person, in a few small reads. Every account is held against the same rows. */
async function recentChanges(ctx: Reader, userId: string, now: number) {
  const day = (at: number) => new Date(at).toISOString().slice(0, 10);
  const [dated, failed, unclear] = await Promise.all([
    ctx.db.query("v2Posts").withIndex("by_user_and_scheduled_date", (q) =>
      q.eq("userId", userId).gte("scheduledDate", day(now - 3 * DAY)).lte("scheduledDate", day(now + DAY))).collect(),
    ...(["failed", "needs-review"] as const).map((status) =>
      ctx.db.query("v2Posts").withIndex("by_user_and_status", (q) => q.eq("userId", userId).eq("status", status)).collect()),
  ]);
  return { dated, trouble: [...failed, ...unclear] };
}

/**
 * True when a look may find something new. A look reads every post of an
 * account, so it is not worth one every hour. A daily one finds whatever this misses.
 */
async function worthALook(
  ctx: Reader, { userId, brandId }: Account, last: Look, alerts: Alerts, now: number,
  { dated, trouble }: Awaited<ReturnType<typeof recentChanges>>,
) {
  if (!last || now - last.at >= DAY - HOUR / 2) return true;
  if (alerts?.on && (last.at < alerts.since || last.problems.some(({ told }) => !told))) return true;
  const monday = mondayDue(alerts, now);
  if (monday && !weekReady(last, monday, now, alerts!.timezone)) return true;
  if (last.lateAt !== null && now >= last.lateAt) return true;
  const mine = (post: Doc<"v2Posts">) => post.brandId === brandId && post.channelId === "linkedin";
  // Buffer's answer can change a post at any time, also one that is planned for much later.
  if (trouble.some((post) => mine(post) && post.updatedAt >= last.at)) return true;
  if (dated.some((post) => {
    // Without a time, the whole day has to pass.
    const noon = dayAt(post);
    const over = dueAt(post) ?? (noon === null ? null : noon + DAY / 2);
    return mine(post) && over !== null && over >= last.at && over <= now;
  })) return true;
  return (await ctx.db.query("v2PublishAttempts").withIndex("by_owner_and_time", (q) =>
    // An hour earlier too: a send that never got an answer only shows as a problem later.
    q.eq("userId", userId).eq("providerId", "buffer").eq("submissionSnapshot.brandId", brandId).gt("createdAt", last.at - HOUR)).first()) !== null;
}

/** The accounts to look at now, and the people who get emails. */
export const due = internalQuery({
  args: { userId: v.optional(v.string()) },
  returns: v.object({ accounts: v.array(v.id("linkedInAccounts")), people: v.array(v.string()) }),
  handler: async (ctx, { userId }) => {
    const now = Date.now();
    const linked = await linkedAccounts(ctx, userId);
    const accounts = [];
    const people = [];
    for (const person of new Set(linked.map((account) => account.userId))) {
      const [alerts, changes, mine] = await Promise.all([
        alertsFor(ctx, person), recentChanges(ctx, person, now), withLooks(ctx, linked.filter((account) => account.userId === person)),
      ]);
      if (alerts?.on) people.push(person);
      for (const { account, last } of mine) if (await worthALook(ctx, account, last, alerts, now, changes)) accounts.push(account._id);
    }
    return { accounts, people };
  },
});

/** Looks at one account the way its page does, and remembers what its owner should hear about. */
export const look = internalMutation({
  args: { accountId: v.id("linkedInAccounts") },
  returns: v.null(),
  handler: async (ctx, { accountId }) => {
    const account = await ctx.db.get(accountId);
    if (!account || !(await stillLinked(ctx, account))) return null;
    const { userId, brandId } = account;
    const [alerts, last] = await Promise.all([alertsFor(ctx, userId), lookAt(ctx, account)]);
    const feed = await loadFeed(ctx, userId, brandId, alerts?.timezone);
    const page = await overviewOf(ctx, feed);
    const name = page.accountName ?? account.channelName;
    const tries = new Map(feed.entries.map(({ post, evidence }) => [post._id as string, evidence.attempts.at(-1)?._id as string | undefined]));
    // What was there before emails were turned on, or before the first look, is on the page.
    const quiet = !last || !alerts?.on || last.at < alerts.since;
    const told = new Map(last?.problems.map((problem) => [problem.key, problem.told]));
    const monday = mondayDue(alerts, page.now);
    const inBuffer = page.items.flatMap(({ status, at }) => (status === "in-buffer" && at !== null ? [at + HOUR] : []));
    const found = {
      at: page.now, name, waiting: page.answer.counts.waiting,
      lateAt: inBuffer.length ? Math.min(...inBuffer) : null,
      problems: problemsOf(page, tries).map((problem) => ({ ...problem, told: quiet || (told.get(problem.key) ?? false) })),
      week: monday ? { monday, part: weekPart(page, name, monday) } : null,
    };
    if (last) await ctx.db.patch(last._id, found);
    else await ctx.db.insert("feedLooks", { accountId, ...found });
    return null;
  },
});

const mailKind = v.union(v.literal("hello"), v.literal("problems"), v.literal("week"));
const mail = v.object({ subject: v.string(), parts: v.array(mailPart), button: v.string(), path: v.string() });

/** One email that has to go out now, written from what is true and allowed at this moment. */
export const next = internalQuery({
  args: { userId: v.string(), kind: mailKind },
  returns: v.union(v.null(), v.object({
    to: v.string(),
    /** Null when Monday has nothing to tell. */
    mail: v.union(v.null(), mail),
    told: v.array(v.string()), week: v.optional(v.string()),
  })),
  handler: async (ctx, { userId, kind }) => {
    const now = Date.now();
    const alerts = await alertsFor(ctx, userId);
    if (!alerts?.on) return null;
    const accounts = await withLooks(ctx, await linkedAccounts(ctx, userId));
    if (!accounts.length) return null;
    const to = alerts.address;
    // A look that failed leaves an old one behind, and that may tell about something that is long solved.
    const fresh = (last: Look) => (last && last.at >= alerts.since && now - last.at < HOUR / 2 ? last : null);
    switch (kind) {
      case "hello":
        return alerts.greeted === to ? null : { to, mail: helloMail(), told: [] };
      case "problems": {
        const parts = accounts.flatMap(({ account, last }) => {
          const problems = fresh(last)?.problems.filter(({ told }) => !told) ?? [];
          return problems.length ? [{ name: last!.name, brandId: account.brandId, problems }] : [];
        });
        return parts.length ? { to, mail: problemsMail(parts), told: parts.flatMap(({ problems }) => problems.map(({ key }) => key)) } : null;
      }
      case "week": {
        const monday = mondayDue(alerts, now);
        if (!monday) return null;
        const parts = accounts.flatMap(({ account, last }) =>
          // An older look tells about another week. Saying nothing would look like nothing is planned.
          weekReady(last, monday, now, alerts.timezone) ? last!.week!.part ?? [] : unreadPart(account.channelName));
        return { to, mail: parts.length ? weekMail(parts) : null, told: [], week: monday };
      }
    }
  },
});

/** Remembers that an email went out, so it is not sent again. */
export const settle = internalMutation({
  args: { userId: v.string(), kind: mailKind, to: v.string(), told: v.array(v.string()), week: v.optional(v.string()), sent: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { userId, kind, to, told, week, sent }) => {
    const alerts = await alertsFor(ctx, userId);
    if (!alerts) return null;
    const keys = new Set(told);
    if (keys.size) for (const { last } of await withLooks(ctx, await linkedAccounts(ctx, userId)))
      if (last?.problems.some(({ key }) => keys.has(key)))
        await ctx.db.patch(last._id, { problems: last.problems.map((problem) => (keys.has(problem.key) ? { ...problem, told: true } : problem)) });
    await ctx.db.patch(alerts._id, {
      ...(sent ? { sentAt: Date.now() } : {}), ...(kind === "hello" ? { greeted: to } : {}), ...(week && week > alerts.week ? { week } : {}),
    });
    return null;
  },
});

/** How the last round of emails went. A round tries everything that still has to go out, so one that went well leaves nothing behind. */
export const report = internalMutation({
  args: { userId: v.string(), problem: v.union(mailProblem, v.null()) },
  returns: v.null(),
  handler: async (ctx, { userId, problem }) => {
    const alerts = await alertsFor(ctx, userId);
    if (alerts?.on) await ctx.db.patch(alerts._id, { problem: problem ?? undefined });
    return null;
  },
});

const setup = () => {
  const [apiKey, from, site] = [process.env.RESEND_API_KEY, process.env.FEED_EMAIL_FROM, process.env.APP_URL].map((value) => value?.trim());
  return apiKey && from && site ? { apiKey, from, site } : null;
};

async function tell(ctx: ActionCtx, userId: string) {
  const settings = setup();
  let tried = false;
  let problem: MailProblem | null = null;
  for (const kind of ["hello", "problems", "week"] as const) {
    // Asked again for each email: a moment ago they may have been turned off, or have got another address.
    const next: { to: string; mail: Mail | null; told: string[]; week?: string } | null = await ctx.runQuery(internal.feedWatch.next, { userId, kind });
    if (!next) continue;
    const { mail, ...rest } = next;
    if (mail) {
      if (!settings) { tried = true; problem ??= "setup"; continue; }
      const email = { to: rest.to, ...renderMail(mail, settings.site) };
      // The key stands for exactly this email, so it can be asked for again but never means another one.
      const key = `feed-${await sha256(JSON.stringify([settings.from, email, rest.told, rest.week]))}`;
      const result = await sendEmail({ key, ...email }, settings);
      if ("busy" in result) continue;
      tried = true;
      if (!result.ok) { problem ??= result.problem; continue; }
    }
    await ctx.runMutation(internal.feedWatch.settle, { userId, kind, ...rest, sent: mail !== null });
  }
  if (tried) await ctx.runMutation(internal.feedWatch.report, { userId, problem });
}

/** Every hour, just after the check of what Buffer sent. For one person right after they turned emails on. */
export const run = internalAction({
  args: { userId: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { accounts, people } = await ctx.runQuery(internal.feedWatch.due, args);
    for (const accountId of accounts)
      try {
        await ctx.runMutation(internal.feedWatch.look, { accountId });
      } catch (error) {
        // One account that cannot be read must not keep the others from being told.
        console.error("Could not look at a queue", accountId, error);
      }
    for (const userId of people) await tell(ctx, userId);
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
    sentAt: v.union(v.number(), v.null()), problem: v.union(mailProblem, v.null()),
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
    const value = {
      on: true, address, timezone: args.timezone, week, problem: undefined,
      ...(old?.on ? {} : { since: Date.now(), greeted: undefined }),
    };
    if (old) await ctx.db.patch(old._id, value);
    else await ctx.db.insert("feedAlerts", { userId, since: Date.now(), ...value });
    // Looks at once, so that only what goes wrong from now on is news.
    await ctx.scheduler.runAfter(0, internal.feedWatch.run, { userId });
    return null;
  },
});
