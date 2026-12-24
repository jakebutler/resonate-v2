import { v } from "convex/values";
import { samePost, textPrint, type TextPrint } from "../lib/feed/alreadyPosted";
import { linkKey, plainLinks, shortLinks } from "../lib/linkedInLinks";
import { linkedInPayload } from "../lib/socialPayload";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { claimPollLock, readBufferControl } from "./bufferDelivery";
import { audit, brandIdValidator, requireBrandAccess, requireUserId, type BrandId } from "./campaignAccess";
import { historyMetricsValidator, historyOrigin, importProblem } from "./linkedInHistoryTables";

type Reader = QueryCtx | MutationCtx;
const RUN_MS = 10 * 60_000;
const LINK_TRIES = 3;
/** Leave this many of Buffer's monthly requests for sending and checking posts. */
export const MONTHLY_RESERVE = 300;
const REQUESTS_PER_RUN = 60;
const CALENDAR_ROWS = 300;

/**
 * True while the person still holds the membership the account was linked with.
 * Anyone can join a brand again, so a new membership needs a new link.
 */
async function stillLinked(ctx: Reader, account: Doc<"linkedInAccounts">, edit = false) {
  const access = await requireBrandAccess(ctx, account.userId, account.brandId).catch(() => null);
  return access?._id === account.membershipId && !(edit && access.role === "viewer");
}

/**
 * The one real account this person is linked to for a brand. Membership alone
 * never links. A link made with an earlier membership has lapsed: that is not
 * the same as never having linked one, so sending has to stop for it.
 */
export async function linkedInLink(ctx: Reader, userId: string, brandId: BrandId) {
  await requireBrandAccess(ctx, userId, brandId);
  const rows = await ctx.db
    .query("linkedInAccounts")
    .withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId))
    .take(2);
  if (rows.length > 1) throw new Error("More than one LinkedIn account is linked to this brand.");
  if (!rows[0]) return { account: null, lapsed: false };
  return (await stillLinked(ctx, rows[0])) ? { account: rows[0], lapsed: false } : { account: null, lapsed: true };
}
export const linkedInAccountFor = async (ctx: Reader, userId: string, brandId: BrandId) =>
  (await linkedInLink(ctx, userId, brandId)).account;

export function historyRows(ctx: Reader, account: Doc<"linkedInAccounts">, from = 0, to = Infinity) {
  return ctx.db
    .query("linkedInPosts")
    .withIndex("by_account_and_sent", (q) => {
      const start = q
        .eq("userId", account.userId)
        .eq("organizationId", account.organizationId)
        .eq("channelId", account.channelId)
        .gte("sentAt", from);
      return Number.isFinite(to) ? start.lt("sentAt", to) : start;
    })
    .order("desc");
}

/** Page addresses this published post links to, comparable with an article's address. */
export function historyLinkKeys(row: Pick<Doc<"linkedInPosts">, "links" | "text">) {
  return [...row.links.map((link) => link.target), ...plainLinks(row.text)]
    .map((url) => linkKey(url))
    .filter((key) => key !== null);
}

const unresolved = (link: Doc<"linkedInPosts">["links"][number]) => !link.target && link.tries < LINK_TRIES;
const running = (account: Doc<"linkedInAccounts">, now: number) =>
  Boolean(account.runId && now - (account.startedAt ?? 0) < RUN_MS);

/** Run by the operator with the deployment key. There is no public way to bind an account. */
export const bind = internalMutation({
  args: {
    userId: v.string(),
    brandId: brandIdValidator,
    organizationId: v.string(),
    channelId: v.string(),
    channelName: v.string(),
    kind: v.union(v.literal("page"), v.literal("profile")),
  },
  returns: v.id("linkedInAccounts"),
  handler: async (ctx, args) => {
    const access = await requireBrandAccess(ctx, args.userId, args.brandId);
    if (access.role === "viewer") throw new Error("Editor access required");
    const [existing, taken] = await Promise.all([
      // Not linkedInAccountFor: linking again is how an old membership is replaced.
      ctx.db
        .query("linkedInAccounts")
        .withIndex("by_user_and_brand", (q) => q.eq("userId", args.userId).eq("brandId", args.brandId))
        .unique(),
      ctx.db
        .query("linkedInAccounts")
        .withIndex("by_channel", (q) =>
          q.eq("organizationId", args.organizationId).eq("channelId", args.channelId))
        .first(),
    ]);
    if (taken && taken._id !== existing?._id)
      throw new Error("This LinkedIn account is already linked elsewhere.");
    if (existing) {
      if (!taken) throw new Error("A different LinkedIn account is already linked to this brand.");
      await ctx.db.patch(existing._id, {
        importEnabled: true, channelName: args.channelName, membershipId: access._id,
      });
      return existing._id;
    }
    const id = await ctx.db.insert("linkedInAccounts", { ...args, membershipId: access._id, importEnabled: true });
    await audit(ctx, {
      userId: args.userId,
      brandId: args.brandId,
      action: "linkedin.account_linked",
      summary: "Linked a LinkedIn account for reading published posts.",
    });
    return id;
  },
});

export const importUsers = internalQuery({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("linkedInAccounts")
      .withIndex("by_import_enabled", (q) => q.eq("importEnabled", true))
      .take(100);
    return [...new Set(rows.map((row) => row.userId))];
  },
});

const started = v.object({
  accountId: v.id("linkedInAccounts"),
  organizationId: v.string(),
  channelId: v.string(),
});

const claimed = { requests: v.number(), known: v.boolean() };

/** Take the shared Buffer lock, with only the requests left above the reserve. */
async function claimRequests(ctx: MutationCtx, runId: string) {
  const now = Date.now();
  const monthly = (await readBufferControl(ctx))?.monthly;
  const known = Boolean(monthly && monthly.resetsAt > now);
  const requests = known ? Math.min(REQUESTS_PER_RUN, monthly!.remaining - MONTHLY_RESERVE) : REQUESTS_PER_RUN;
  if (requests <= 0) return { refused: "request-limit" as const };
  if (!(await claimPollLock(ctx, runId))) return { refused: "busy" as const };
  return { requests, known };
}

/** For the operator's account lookup, which has no linked account to check yet. */
export const beginLinking = internalMutation({
  args: { runId: v.string() },
  returns: v.union(
    v.object(claimed),
    v.object({ refused: v.union(v.literal("request-limit"), v.literal("busy")) }),
  ),
  handler: (ctx, { runId }) => claimRequests(ctx, runId),
});

/**
 * Checks who is asking, then takes the shared Buffer lock, in one step. Someone
 * without a linked account never touches the lock.
 */
export const begin = internalMutation({
  args: { userId: v.string(), brandId: v.optional(brandIdValidator), runId: v.string() },
  returns: v.union(
    v.object({ accounts: v.array(started), ...claimed }),
    v.object({
      refused: v.union(
        v.literal("not-linked"), v.literal("running"), v.literal("request-limit"), v.literal("busy")),
    }),
  ),
  handler: async (ctx, { userId, brandId, runId }) => {
    const now = Date.now();
    const rows = await ctx.db
      .query("linkedInAccounts")
      .withIndex("by_user_and_brand", (q) =>
        brandId ? q.eq("userId", userId).eq("brandId", brandId) : q.eq("userId", userId))
      .take(20);
    const linked = [];
    for (const row of rows) if (row.importEnabled && (await stillLinked(ctx, row, true))) linked.push(row);
    if (!linked.length) return { refused: "not-linked" as const };
    const free = linked.filter((row) => !running(row, now));
    if (!free.length) return { refused: "running" as const };
    const claim = await claimRequests(ctx, runId);
    if (claim.refused) return { refused: claim.refused };
    for (const row of free) await ctx.db.patch(row._id, { runId, startedAt: now });
    return {
      requests: claim.requests,
      known: claim.known,
      accounts: free.map((row) => ({
        accountId: row._id, organizationId: row.organizationId, channelId: row.channelId,
      })),
    };
  },
});

/** The account, only while this run still owns it and the person still may import. */
async function runAccount(ctx: MutationCtx, accountId: Id<"linkedInAccounts">, runId: string) {
  const account = await ctx.db.get(accountId);
  if (!account || account.runId !== runId) throw new Error("This import was replaced by a newer one.");
  if (!(await stillLinked(ctx, account, true))) throw new Error("Access to this LinkedIn account was removed.");
  return account;
}

/**
 * The Resonate post this went out from, by Buffer's own id. Similar wording
 * never links two posts, and neither do records that contradict each other.
 * Checked on every import, so a link that turns out to be wrong is undone.
 */
async function sentPost(
  ctx: MutationCtx, account: Doc<"linkedInAccounts">, providerPostId: string, known?: Id<"v2Posts">,
) {
  const states = await ctx.db
    .query("v2ProviderStates")
    .withIndex("by_provider_post", (q) => q.eq("providerId", "buffer").eq("providerPostId", providerPostId))
    .take(21);
  if (states.length > 20) return undefined;
  const ours = async (postId: Id<"v2Posts">) => {
    const post = await ctx.db.get(postId);
    return post?.userId === account.userId && post.brandId === account.brandId;
  };
  const found = new Set<Id<"v2Posts">>();
  for (const { simulated, destination, postId } of states) {
    if (simulated) continue;
    if (destination && (destination.channelId !== account.channelId || destination.organizationId !== account.organizationId))
      continue;
    if (await ours(postId)) found.add(postId);
  }
  if (found.size) return found.size === 1 ? [...found][0] : undefined;
  // Sending a post again replaces its record. The first one still went out from it.
  return known && !states.length && (await ours(known)) ? known : undefined;
}

/** How far the day the owner typed can be from the real one. */
const TYPED_DAY_MS = 7 * 86_400_000;

/**
 * Posts the owner marked as published by hand before the import had seen them.
 * The owner already said this post is out, so its address, or its own words
 * close to that day, are enough to join the two. Two possible matches join nothing.
 */
async function markedByHand(ctx: MutationCtx, account: Doc<"linkedInAccounts">) {
  const rows = await ctx.db
    .query("manualPublications")
    .withIndex("by_user_and_import", (q) => q.eq("userId", account.userId).eq("linkedInPostId", undefined))
    .order("desc")
    .take(200);
  const open: { manual: Doc<"manualPublications">; key: string | null; print: TextPrint }[] = [];
  for (const manual of rows) {
    const post = await ctx.db.get(manual.postId);
    if (post?.brandId !== account.brandId || post.userId !== account.userId || post.channelId !== "linkedin") continue;
    open.push({ manual, key: linkKey(manual.url), print: textPrint(linkedInPayload(post.content, post.platformSettings)) });
  }
  return {
    find(row: { url?: string; text: string; sentAt: number }) {
      if (!open.length) return null;
      const key = linkKey(row.url);
      const print = textPrint(row.text);
      const exact = open.filter((o) => key && o.key === key);
      const found = exact.length ? exact
        : open.filter((o) => Math.abs(o.manual.at - row.sentAt) < TYPED_DAY_MS && samePost(o.print, print));
      return found.length === 1 ? found[0].manual : null;
    },
    taken: (id: Id<"manualPublications">) => void open.splice(open.findIndex((o) => o.manual._id === id), 1),
  };
}

export const save = internalMutation({
  args: {
    accountId: v.id("linkedInAccounts"),
    runId: v.string(),
    posts: v.array(
      v.object({
        providerPostId: v.string(),
        channelId: v.string(),
        origin: historyOrigin,
        text: v.optional(v.string()),
        sentAt: v.number(),
        url: v.optional(v.string()),
        metrics: v.optional(historyMetricsValidator),
      }),
    ),
  },
  returns: v.object({ added: v.number() }),
  handler: async (ctx, { accountId, runId, posts }) => {
    const account = await runAccount(ctx, accountId, runId);
    const marked = await markedByHand(ctx, account);
    let added = 0;
    for (const post of posts) {
      if (post.channelId !== account.channelId) throw new Error("The post belongs to another account.");
      const old = await ctx.db
        .query("linkedInPosts")
        .withIndex("by_provider_post", (q) =>
          q
            .eq("organizationId", account.organizationId)
            .eq("channelId", account.channelId)
            .eq("providerPostId", post.providerPostId))
        .first();
      const known = new Map(old?.links.map((link) => [link.url, link]));
      // Anything can be missing from a later answer. Keep the last value we saw.
      const text = post.text ?? old?.text ?? "";
      const links = shortLinks(text).map((url) => known.get(url) ?? { url, tries: 0 });
      const url = post.url ?? old?.url;
      const sent = await sentPost(ctx, account, post.providerPostId, old?.postId);
      const manual = sent ? null : marked.find({ url, text, sentAt: post.sentAt });
      const next = {
        text,
        sentAt: post.sentAt,
        url,
        metrics: post.metrics || old?.metrics ? { ...old?.metrics, ...post.metrics } : undefined,
        links,
        linksPending: links.some(unresolved),
        postId: sent ?? manual?.postId,
      };
      let rowId = old?._id;
      if (!old) {
        added++;
        rowId = await ctx.db.insert("linkedInPosts", {
          userId: account.userId,
          brandId: account.brandId,
          organizationId: account.organizationId,
          channelId: account.channelId,
          providerPostId: post.providerPostId,
          origin: post.origin,
          ...next,
        });
      } else if (JSON.stringify(next) !== JSON.stringify({
        text: old.text, sentAt: old.sentAt, url: old.url, metrics: old.metrics, links: old.links,
        linksPending: old.linksPending, postId: old.postId,
      }))
        await ctx.db.patch(old._id, next);
      if (manual) {
        // From now on the imported record says when and where it went out.
        await ctx.db.patch(manual._id, { linkedInPostId: rowId, at: next.sentAt, url: next.url ?? manual.url });
        marked.taken(manual._id);
      }
    }
    return { added };
  },
});

export const finish = internalMutation({
  args: { accountId: v.id("linkedInAccounts"), runId: v.string(), problem: v.optional(importProblem) },
  returns: v.null(),
  handler: async (ctx, { accountId, runId, problem }) => {
    const account = await ctx.db.get(accountId);
    if (!account || account.runId !== runId) return null;
    const now = Date.now();
    await ctx.db.patch(accountId, {
      runId: undefined,
      finishedAt: now,
      problem,
      ...(problem ? {} : { completeAt: now }),
    });
    return null;
  },
});

/** Posts whose links are looked up in one run. The rest follow the next day. */
const PENDING_ROWS = 40;

export const pendingLinks = internalQuery({
  args: { accountId: v.id("linkedInAccounts") },
  returns: v.array(v.object({ rowId: v.id("linkedInPosts"), urls: v.array(v.string()) })),
  handler: async (ctx, { accountId }) => {
    const account = await ctx.db.get(accountId);
    if (!account) return [];
    const rows = await ctx.db
      .query("linkedInPosts")
      .withIndex("by_links_pending", (q) =>
        q.eq("organizationId", account.organizationId).eq("channelId", account.channelId).eq("linksPending", true))
      .take(PENDING_ROWS);
    return rows.map((row) => ({ rowId: row._id, urls: row.links.filter(unresolved).map((link) => link.url) }));
  },
});

export const saveLinks = internalMutation({
  args: {
    accountId: v.id("linkedInAccounts"),
    runId: v.string(),
    rowIds: v.array(v.id("linkedInPosts")),
    links: v.array(v.object({ url: v.string(), target: v.union(v.string(), v.null()) })),
  },
  returns: v.null(),
  handler: async (ctx, { accountId, runId, rowIds, links }) => {
    const account = await runAccount(ctx, accountId, runId);
    const found = new Map(links.map((link) => [link.url, link.target]));
    for (const rowId of rowIds) {
      const row = await ctx.db.get(rowId);
      if (!row || row.organizationId !== account.organizationId || row.channelId !== account.channelId) continue;
      const next = row.links.map((link) => {
        if (!unresolved(link) || !found.has(link.url)) return link;
        const target = found.get(link.url);
        return { url: link.url, tries: link.tries + 1, ...(target ? { target } : {}) };
      });
      await ctx.db.patch(rowId, { links: next, linksPending: next.some(unresolved) });
    }
    return null;
  },
});

/** What the last look at LinkedIn found, for one brand. Null when no account is linked. */
export const status = query({
  args: { brandId: brandIdValidator },
  returns: v.union(
    v.null(),
    v.object({
      channelName: v.string(),
      kind: v.union(v.literal("page"), v.literal("profile")),
      running: v.boolean(),
      completeAt: v.union(v.number(), v.null()),
      problem: v.union(importProblem, v.null()),
    }),
  ),
  handler: async (ctx, { brandId }) => {
    const account = await linkedInAccountFor(ctx, await requireUserId(ctx), brandId);
    if (!account) return null;
    const now = Date.now();
    const active = running(account, now);
    return {
      channelName: account.channelName,
      kind: account.kind,
      running: active,
      completeAt: account.completeAt ?? null,
      problem: account.runId && !active ? "interrupted" as const : (account.problem ?? null),
    };
  },
});

/** Published posts between two moments, for the calendar. Posts Resonate already shows are left out. */
export const published = query({
  args: { from: v.number(), to: v.number(), brandIds: v.optional(v.array(brandIdValidator)) },
  returns: v.object({
    posts: v.array(
      v.object({
        id: v.id("linkedInPosts"),
        brandId: brandIdValidator,
        text: v.string(),
        sentAt: v.number(),
        url: v.union(v.string(), v.null()),
        impressions: v.union(v.number(), v.null()),
      }),
    ),
    /** True when an account has more posts in this range than are listed. */
    partial: v.boolean(),
  }),
  handler: async (ctx, { from, to, brandIds }) => {
    const userId = await requireUserId(ctx);
    if (!(to > from) || to - from > 100 * 86_400_000) throw new Error("Choose a range of up to 100 days.");
    const accounts = await ctx.db
      .query("linkedInAccounts")
      .withIndex("by_user_and_brand", (q) => q.eq("userId", userId))
      .take(20);
    const rows = [];
    let partial = false;
    for (const account of accounts) {
      if (brandIds?.length && !brandIds.includes(account.brandId)) continue;
      if (!(await stillLinked(ctx, account))) continue;
      const list = await historyRows(ctx, account, from, to)
        .filter((q) => q.eq(q.field("postId"), undefined))
        .take(CALENDAR_ROWS + 1);
      partial ||= list.length > CALENDAR_ROWS;
      rows.push(...list.slice(0, CALENDAR_ROWS));
    }
    return {
      partial,
      posts: rows
        .sort((a, b) => a.sentAt - b.sentAt)
        .map((row) => ({
          id: row._id,
          brandId: row.brandId,
          text: row.text,
          sentAt: row.sentAt,
          url: row.url ?? null,
          impressions: row.metrics?.impressions ?? null,
        })),
    };
  },
});
