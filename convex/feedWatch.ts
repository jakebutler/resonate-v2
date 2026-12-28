import { ConvexError, v } from "convex/values";
import { localDay } from "../lib/cadence";
import { HELD_MS, nextTurn, WAITING_MS } from "../lib/feed/answer";
import { LATE_MS, SENDING_MS } from "../lib/feed/classify";
import { topUpsOn } from "./bufferLiveChecks";
import { helloMail, problemsMail, problemsOf, renderMail, unreadPart, weekMail, weekPart, type Mail } from "../lib/feed/email";
import { addDays, weekdayOf } from "../lib/feed/schedule";
import { dayAt, dueAt } from "../lib/schedules";
import { sendEmail, type MailProblem } from "../lib/sendEmail";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalAction, internalMutation, internalQuery, mutation, query, type ActionCtx, type MutationCtx, type QueryCtx,
} from "./_generated/server";
import { brandIdValidator, requireUserId } from "./campaignAccess";
import { overviewOf } from "./feed";
import { mailPart, mailProblem } from "./feedAlertTables";
import { loadFeed, readCadence, type FeedEntry } from "./feedModel";
import { linkedInAccountFor, stillLinked } from "./linkedInLink";
import { sha256 } from "./queueDispatch";
import { awaysWith } from "./seriesArchive";

type Reader = QueryCtx | MutationCtx;
type Account = Doc<"linkedInAccounts">;
type Alerts = Doc<"feedAlerts"> | null;
type Look = Doc<"feedLooks"> | null;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** The weekly email goes out on Monday from this hour on, where the person lives. */
const WEEKLY_HOUR = 7;
/** Longer than a run can take. After this, one that broke off no longer keeps others out. */
const LONGEST_RUN = 11 * 60_000;
/** Buffer holds far fewer posts than this for one account. */
const MOST_WATCHED = 200;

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

const helloKey = ({ givenAt }: Doc<"feedAlerts">) => `hello:${givenAt}`;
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
/** What Buffer last said about a post. Another answer can change what is true of it, on any day. */
const seenOf = ({ status, dueAt, publishedAt }: Doc<"v2ProviderStates">) => JSON.stringify([status, dueAt, publishedAt]);

/**
 * True when a look may find something new. A look reads every post of an
 * account, so it is not worth one every hour. A daily one finds whatever this misses.
 */
async function worthALook(ctx: Reader, { userId, brandId }: Account, last: Look, alerts: Alerts, now: number, dated: Doc<"v2Posts">[]) {
  if (!last || now - last.at >= DAY - HOUR / 2) return true;
  // What still has to be told, may have changed since. That goes for a whole week too.
  if (alerts?.on && (last.at < alerts.since || last.problems.some(({ told }) => !told) || mondayDue(alerts, now))) return true;
  if (now >= (last.turnsAt ?? Infinity)) return true;
  if (((await lastConfirmation(ctx, { userId, brandId }))?.updatedAt ?? 0) >= last.at) return true;
  if (dated.some((post) => {
    // Without a time, the whole day has to pass.
    const noon = dayAt(post);
    const over = dueAt(post) ?? (noon === null ? null : noon + DAY / 2);
    return post.brandId === brandId && post.channelId === "linkedin" && over !== null && over >= last.at && over <= now;
  })) return true;
  const states = await Promise.all(last.watched.map(({ id }) => ctx.db.get(id)));
  if (states.some((state, index) => !state || seenOf(state) !== last.watched[index].seen)) return true;
  return (await ctx.db.query("v2PublishAttempts").withIndex("by_owner_and_time", (q) =>
    // An hour earlier too: a send that never got an answer only shows as a problem later.
    q.eq("userId", userId).eq("providerId", "buffer").eq("submissionSnapshot.brandId", brandId).gt("createdAt", last.at - HOUR)).first()) !== null;
}

/**
 * The accounts to look at now, and the people who get emails. From here until
 * `finish`, nobody else writes to them: two runs could tell the same thing twice.
 */
export const start = internalMutation({
  args: { userId: v.optional(v.string()) },
  returns: v.object({ accounts: v.array(v.id("linkedInAccounts")), people: v.array(v.string()), busy: v.boolean() }),
  handler: async (ctx, { userId }) => {
    const now = Date.now();
    const day = (at: number) => new Date(at).toISOString().slice(0, 10);
    const linked = await linkedAccounts(ctx, userId);
    const accounts = [];
    const people = [];
    let busy = false;
    for (const person of new Set(linked.map((account) => account.userId))) {
      const [alerts, dated, mine] = await Promise.all([
        alertsFor(ctx, person),
        ctx.db.query("v2Posts").withIndex("by_user_and_scheduled_date", (q) =>
          q.eq("userId", person).gte("scheduledDate", day(now - 3 * DAY)).lte("scheduledDate", day(now + DAY))).collect(),
        withLooks(ctx, linked.filter((account) => account.userId === person)),
      ]);
      if (alerts?.on) {
        if (alerts.busyUntil !== undefined && alerts.busyUntil > now) { busy = true; continue; }
        await ctx.db.patch(alerts._id, { busyUntil: now + LONGEST_RUN });
        people.push(person);
      }
      for (const { account, last } of mine) if (await worthALook(ctx, account, last, alerts, now, dated)) accounts.push(account._id);
    }
    return { accounts, people, busy };
  },
});

/** When a post went wrong, as well as its records tell. */
function wentWrongAt({ place, evidence, confirmation }: FeedEntry) {
  if (place.status === "confirmed") return Math.max(confirmation!.row.updatedAt, place.at! - (place.need ? HELD_MS : WAITING_MS));
  if (place.status === "missed") return place.at! + (place.noTime ? DAY / 2 : 0);
  const state = evidence.providerStates[0];
  if (state && ["queued", "publishing"].includes(state.status)) return place.at! + LATE_MS;
  const last = evidence.attempts.at(-1);
  return Math.max(state?.updatedAt ?? 0, last ? last.updatedAt + (last.status === "pending" ? SENDING_MS : 0) : 0);
}

/** Whether a post was in the archive at that moment, by itself or with one of its series. */
async function wasAway(ctx: Reader, { post }: FeedEntry, at: number) {
  const { userId, sourceCampaignId } = post;
  const links = await ctx.db.query("seriesPostLinks").withIndex("by_post", (q) => q.eq("postId", post._id)).collect();
  const [linked, drafted] = await Promise.all([
    Promise.all(links.map(async (link) => awaysWith(await ctx.db.get(link.seriesId), link))),
    sourceCampaignId ? ctx.db.query("postSeries").withIndex("by_user_campaign_archive", (q) => q.eq("userId", userId).eq("campaignId", sourceCampaignId)).take(20) : [],
  ]);
  return [...linked.flat(), ...[post, ...drafted].flatMap(({ aways }) => aways ?? [])].some(({ from, until }) => from <= at && at <= until);
}

/** The last change of what the owner confirmed, or of what keeps it from going out. */
const lastConfirmation = (ctx: Reader, { userId, brandId }: Pick<Account, "userId" | "brandId">) =>
  ctx.db.query("sendConfirmations").withIndex("by_account_and_change", (q) => q.eq("userId", userId).eq("brandId", brandId)).order("desc").first();

/** When something last changed that can change how many posts of this account wait. */
async function lastChange(ctx: Reader, { userId, brandId, finishedAt }: Account) {
  const [rhythm, destination, post, series, confirmation] = await Promise.all([
    readCadence(ctx, userId, brandId),
    // Whether Resonate can send there decides what waits.
    ctx.db.query("bufferDestinations").withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId)).first(),
    ctx.db.query("v2Posts").withIndex("by_user_channel_and_change", (q) =>
      q.eq("userId", userId).eq("brandId", brandId).eq("channelId", "linkedin")).order("desc").first(),
    // Archiving a series changes none of its posts.
    ctx.db.query("postSeries").withIndex("by_user_brand_and_change", (q) => q.eq("userId", userId).eq("brandId", brandId)).order("desc").first(),
    lastConfirmation(ctx, { userId, brandId }),
  ]);
  // An import can find a post that went out after all.
  return Math.max(finishedAt ?? 0, rhythm?.updatedAt ?? 0, destination?.updatedAt ?? 0, post?.updatedAt ?? 0, series?.updatedAt ?? 0, confirmation?.updatedAt ?? 0);
}

/** Looks at one account the way its page does, and remembers what its owner should hear about. */
async function lookNow(ctx: MutationCtx, account: Account, browser?: string) {
  const { _id: accountId, userId, brandId } = account;
  const [alerts, last] = await Promise.all([alertsFor(ctx, userId), lookAt(ctx, account)]);
  const timezone = browser ?? last?.timezone ?? alerts?.timezone;
  const feed = await loadFeed(ctx, userId, brandId, timezone);
  const page = await overviewOf(ctx, feed);
  const name = page.accountName ?? account.channelName;
  const entries = new Map(feed.entries.map((entry) => [entry.post._id as string, entry]));
  const sends = new Map([...entries].map(([id, { evidence: { attempts, providerStates: [state] } }]) => {
    const last = attempts.at(-1);
    // Only what Buffer says about this very try, and only once that try has an answer. Until then it may be out.
    const settled = last && last._id === state?.lastAttemptId && !["pending", "ambiguous"].includes(last.status);
    return [id, { id: last?._id, ...(settled && (state.status === "failed" || state.status === "provider-draft") ? { ended: state.status } : {}) }];
  }));
  // What was wrong before emails were turned on, or before this account was linked, is on the page and no news.
  const from = Math.max(alerts?.since ?? 0, account._creationTime);
  const told = new Set([...(last?.putAway ?? []), ...(last?.problems.flatMap((problem) => (problem.told ? [problem.key] : [])) ?? [])]);
  const archived = new Set<string>([...feed.archived.map(({ _id }) => _id), ...feed.entries.flatMap(({ post, archived }) => (archived ? [post._id] : []))]);
  // Once there was a look after that moment, a doubt that it did not have is new. What had missed its date
  // or failed by then never is, wherever it was.
  const known = ({ id, status }: { id: string; status: string }) =>
    (status !== "needs-check" || !(last && last.at > from)) && wentWrongAt(entries.get(id)!) < from;
  // A date that passed in the archive was put away by the owner, so coming back does not make it news.
  const passedAway = async ({ id, status }: { id: string; status: string }) =>
    status === "missed" && (await wasAway(ctx, entries.get(id)!, wentWrongAt(entries.get(id)!)));
  const problems = await Promise.all(problemsOf(page, sends).map(async ({ id, ...problem }) =>
    ({ ...problem, told: told.has(problem.key) || known({ id, ...problem }) || await passedAway({ id, ...problem }) })));
  const monday = mondayDue(alerts, page.now);
  const found = {
    at: page.now, name, waiting: page.answer.counts.waiting, // Without a rhythm, only the browser knows which day it is there.
    changedAt: page.cadence.saved || timezone ? await lastChange(ctx, account) : undefined,
    turnsAt: nextTurn({ now: page.now, items: page.items, timezone: page.cadence.timezone }), lateAt: undefined, timezone,
    watched: feed.entries.filter(({ place }) => ["in-buffer", "sending", "needs-check", "failed"].includes(place.status))
      .flatMap(({ evidence }) => evidence.providerStates.map((state) => ({ id: state._id, seen: seenOf(state) }))).slice(0, MOST_WATCHED),
    problems, putAway: [...told].filter((key) => archived.has(key.slice(0, key.indexOf(":")))),
    week: monday ? { monday, part: weekPart(page, name, monday) } : null,
  };
  if (last) await ctx.db.patch(last._id, found);
  else await ctx.db.insert("feedLooks", { accountId, ...found });
}
export const look = internalMutation({
  args: { accountId: v.id("linkedInAccounts") },
  returns: v.null(),
  handler: async (ctx, { accountId }) => {
    const account = await ctx.db.get(accountId);
    if (account) await lookNow(ctx, account);
    return null;
  },
});

const mailKind = v.union(v.literal("hello"), v.literal("problems"), v.literal("week"));
const mail = v.object({ subject: v.string(), parts: v.array(mailPart), button: v.string(), path: v.string() });

/** One email that has to go out now, written from what is true and allowed at this moment. */
export const next = internalQuery({
  args: {
    userId: v.string(), kind: mailKind,
    /** The accounts that this run could look at. An older look may tell about something that is long solved. */
    looked: v.array(v.id("linkedInAccounts")),
  },
  returns: v.union(v.null(), v.object({
    to: v.string(),
    /** Null when Monday has nothing to tell. */
    mail: v.union(v.null(), mail),
    told: v.array(v.string()), week: v.optional(v.string()),
  })),
  handler: async (ctx, { userId, kind, looked }) => {
    const now = Date.now();
    const alerts = await alertsFor(ctx, userId);
    if (!alerts?.on) return null;
    const accounts = (await withLooks(ctx, await linkedAccounts(ctx, userId))).map(({ account, last }) =>
      ({ account, last: last && looked.includes(account._id) && last.at >= alerts.since ? last : null }));
    if (!accounts.length) return null;
    const to = alerts.address;
    switch (kind) {
      case "hello":
        return alerts.greeted === to ? null : { to, mail: helloMail(topUpsOn()), told: [helloKey(alerts)] };
      case "problems": {
        const parts = accounts.flatMap(({ account, last }) => {
          const problems = last?.problems.filter(({ told }) => !told) ?? [];
          return problems.length ? [{ name: last!.name, brandId: account.brandId, problems }] : [];
        });
        return parts.length ? { to, mail: problemsMail(parts), told: parts.flatMap(({ problems }) => problems.map(({ key }) => key)) } : null;
      }
      case "week": {
        const monday = mondayDue(alerts, now);
        if (!monday) return null;
        const parts = accounts.flatMap(({ account, last }) =>
          // Saying nothing would look like nothing is planned.
          last?.week?.monday === monday ? last.week.part ?? [] : unreadPart(account.channelName));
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
    if (kind === "problems") for (const { last } of await withLooks(ctx, await linkedAccounts(ctx, userId)))
      if (last) await ctx.db.patch(last._id, {
        problems: last.problems.map((problem) => (keys.has(problem.key) ? { ...problem, told: true } : problem)),
        // A post can have been put away while the email was on its way. The next look drops what does not belong here.
        putAway: [...(last.putAway ?? []), ...told],
      });
    await ctx.db.patch(alerts._id, {
      ...(sent ? { sentAt: Date.now(), sentTo: to } : {}), // Turned off and on again meanwhile: that asks for another greeting.
      ...(kind === "hello" && told.includes(helloKey(alerts)) ? { greeted: to } : {}), ...(week && week > alerts.week ? { week } : {}),
    });
    return null;
  },
});

/**
 * Lets the next run in, and keeps how the emails of this one went. A run tries
 * everything that still has to go out, so one that went well leaves nothing behind.
 */
export const finish = internalMutation({
  args: { userId: v.string(), outcome: v.union(v.object({ problem: v.union(mailProblem, v.null()) }), v.null()) },
  returns: v.null(),
  handler: async (ctx, { userId, outcome }) => {
    const alerts = await alertsFor(ctx, userId);
    if (alerts) await ctx.db.patch(alerts._id, { busyUntil: undefined, ...(outcome && alerts.on ? { problem: outcome.problem ?? undefined } : {}) });
    return null;
  },
});

const setup = () => {
  const [apiKey, from, site] = [process.env.RESEND_API_KEY, process.env.FEED_EMAIL_FROM, process.env.APP_URL].map((value) => value?.trim());
  return apiKey && from && site ? { apiKey, from, site } : null;
};

/** Sends what is due, and says how that went. Null when there was nothing to send. */
async function tell(ctx: ActionCtx, userId: string, looked: Id<"linkedInAccounts">[]) {
  const settings = setup();
  let tried = false;
  let problem: MailProblem | null = null;
  for (const kind of ["hello", "problems", "week"] as const) {
    // Asked again for each email: a moment ago they may have been turned off, or have got another address.
    const next: { to: string; mail: Mail | null; told: string[]; week?: string } | null = await ctx.runQuery(internal.feedWatch.next, { userId, kind, looked });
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
  return tried ? { problem } : null;
}

/** Every hour, just after the check of what Buffer sent. For one person right after they turned emails on. */
export const run = internalAction({
  args: { userId: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { accounts, people, busy } = await ctx.runMutation(internal.feedWatch.start, args);
    // Someone who just saved their settings should not have to wait an hour for the first email.
    if (busy && args.userId) await ctx.scheduler.runAfter(60_000, internal.feedWatch.run, args);
    const looked: Id<"linkedInAccounts">[] = [];
    for (const accountId of accounts)
      try {
        await ctx.runMutation(internal.feedWatch.look, { accountId });
        looked.push(accountId);
      } catch (error) {
        // One account that cannot be read must not keep the others from being told.
        console.error("Could not look at a queue", accountId, error);
      }
    for (const userId of people) {
      const outcome = await tell(ctx, userId, looked).catch((error) => {
        console.error("Could not email about a queue", error);
        return null;
      });
      await ctx.runMutation(internal.feedWatch.finish, { userId, outcome });
    }
    return null;
  },
});

/** How many posts wait for this person, per linked account. */
export const waiting = query({
  args: {},
  returns: v.array(v.object({
    brandId: brandIdValidator, waiting: v.number(),
    /** Something changed since they were counted. */
    old: v.boolean(),
  })),
  handler: async (ctx) => {
    const accounts = await withLooks(ctx, await linkedAccounts(ctx, await requireUserId(ctx)));
    return Promise.all(accounts.map(async ({ account, last }) => ({
      brandId: account.brandId, waiting: last?.waiting ?? 0, old: last?.changedAt !== (await lastChange(ctx, account)),
    })));
  },
});

/**
 * Counts what waits again, so the menu does not have to wait for the next look.
 * It is counted here: a page that is open for long can be behind, and two of them would keep correcting each other.
 */
export const count = mutation({
  args: {
    brandId: brandIdValidator, timezone: v.string(),
    /** Leave a number alone that nothing has changed since. */
    onlyIfOld: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, { brandId, timezone, onlyIfOld }) => {
    const account = await linkedInAccountFor(ctx, await requireUserId(ctx), brandId);
    if (account && !(onlyIfOld && (await lookAt(ctx, account))?.changedAt === (await lastChange(ctx, account)))) await lookNow(ctx, account, timezone);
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
      // An email to an earlier address says nothing about this one.
      sentAt: (alerts?.sentTo === alerts?.address && alerts?.sentAt) || null, problem: alerts?.problem ?? null,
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
      ...(old?.on ? {} : { since: Date.now() }),
      // Another address is always greeted, also one that got emails before.
      ...(old?.on && old.address === address ? {} : { greeted: undefined, givenAt: Date.now() }),
    };
    if (old) await ctx.db.patch(old._id, value);
    else await ctx.db.insert("feedAlerts", { userId, since: Date.now(), ...value });
    // Looks at once, so that only what goes wrong from now on is news.
    await ctx.scheduler.runAfter(0, internal.feedWatch.run, { userId });
    return null;
  },
});
