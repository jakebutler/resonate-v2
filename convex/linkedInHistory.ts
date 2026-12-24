import { v } from "convex/values";
import { linkKey, plainLinks, shortLinks } from "../lib/linkedInLinks";
import type { Doc } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { audit, brandIdValidator, requireBrandAccess, requireUserId, type BrandId } from "./campaignAccess";
import { historyMetricsValidator, historyOrigin, importProblem } from "./linkedInHistoryTables";

type Reader = QueryCtx | MutationCtx;
const RUN_MS = 10 * 60_000;
const LINK_TRIES = 3;

/** The one real account this person is bound to for a brand, or null. Membership alone never binds. */
export async function linkedInAccountFor(ctx: Reader, userId: string, brandId: BrandId) {
  await requireBrandAccess(ctx, userId, brandId);
  const rows = await ctx.db
    .query("linkedInAccounts")
    .withIndex("by_user_and_brand", (q) => q.eq("userId", userId).eq("brandId", brandId))
    .take(2);
  if (rows.length > 1) throw new Error("More than one LinkedIn account is linked to this brand.");
  return rows[0] ?? null;
}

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
      linkedInAccountFor(ctx, args.userId, args.brandId),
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
      await ctx.db.patch(existing._id, { importEnabled: true, channelName: args.channelName });
      return existing._id;
    }
    const id = await ctx.db.insert("linkedInAccounts", { ...args, importEnabled: true });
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

export const begin = internalMutation({
  args: { userId: v.string(), brandId: v.optional(brandIdValidator), runId: v.string() },
  returns: v.array(
    v.object({
      accountId: v.id("linkedInAccounts"),
      brandId: brandIdValidator,
      organizationId: v.string(),
      channelId: v.string(),
    }),
  ),
  handler: async (ctx, { userId, brandId, runId }) => {
    const now = Date.now();
    const rows = await ctx.db
      .query("linkedInAccounts")
      .withIndex("by_user_and_brand", (q) =>
        brandId ? q.eq("userId", userId).eq("brandId", brandId) : q.eq("userId", userId))
      .take(20);
    const started = [];
    for (const row of rows) {
      if (!row.importEnabled || running(row, now)) continue;
      // A removed member stops importing at once, even on the daily run.
      const access = await requireBrandAccess(ctx, userId, row.brandId).catch(() => null);
      if (!access || access.role === "viewer") continue;
      await ctx.db.patch(row._id, { runId, startedAt: now });
      started.push({
        accountId: row._id,
        brandId: row.brandId,
        organizationId: row.organizationId,
        channelId: row.channelId,
      });
    }
    return started;
  },
});

/** The Resonate post this went out from, by Buffer's own id. Similar wording never links two posts. */
async function sentPost(ctx: MutationCtx, account: Doc<"linkedInAccounts">, providerPostId: string) {
  const states = await ctx.db
    .query("v2ProviderStates")
    .withIndex("by_provider_post", (q) => q.eq("providerId", "buffer").eq("providerPostId", providerPostId))
    .take(5);
  for (const state of states) {
    if (state.simulated) continue;
    const post = await ctx.db.get(state.postId);
    if (post?.userId === account.userId && post.brandId === account.brandId) return post._id;
  }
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
        text: v.string(),
        sentAt: v.number(),
        url: v.optional(v.string()),
        metrics: v.optional(historyMetricsValidator),
      }),
    ),
  },
  returns: v.object({ added: v.number() }),
  handler: async (ctx, { accountId, runId, posts }) => {
    const account = await ctx.db.get(accountId);
    if (!account || account.runId !== runId) throw new Error("This import was replaced by a newer one.");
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
      const next = {
        text: post.text,
        sentAt: post.sentAt,
        // Numbers and links can be missing from a later answer. Keep the last ones we saw.
        url: post.url ?? old?.url,
        metrics: post.metrics ?? old?.metrics,
        links: shortLinks(post.text).map((url) => known.get(url) ?? { url, tries: 0 }),
        postId: old?.postId ?? (await sentPost(ctx, account, post.providerPostId)),
      };
      if (!old) {
        added++;
        await ctx.db.insert("linkedInPosts", {
          userId: account.userId,
          brandId: account.brandId,
          organizationId: account.organizationId,
          channelId: account.channelId,
          providerPostId: post.providerPostId,
          origin: post.origin,
          ...next,
        });
      } else if (JSON.stringify(next) !== JSON.stringify({
        text: old.text, sentAt: old.sentAt, url: old.url, metrics: old.metrics, links: old.links, postId: old.postId,
      }))
        await ctx.db.patch(old._id, next);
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

export const unresolvedLinks = internalQuery({
  args: { accountId: v.id("linkedInAccounts"), limit: v.number() },
  returns: v.array(v.string()),
  handler: async (ctx, { accountId, limit }) => {
    const account = await ctx.db.get(accountId);
    if (!account) return [];
    const urls = new Set<string>();
    for await (const row of historyRows(ctx, account)) {
      for (const link of row.links)
        if (!link.target && link.tries < LINK_TRIES) urls.add(link.url);
      if (urls.size >= limit) break;
    }
    return [...urls].slice(0, limit);
  },
});

export const saveLinks = internalMutation({
  args: {
    accountId: v.id("linkedInAccounts"),
    links: v.array(v.object({ url: v.string(), target: v.union(v.string(), v.null()) })),
  },
  returns: v.null(),
  handler: async (ctx, { accountId, links }) => {
    const account = await ctx.db.get(accountId);
    if (!account) return null;
    const found = new Map(links.map((link) => [link.url, link.target]));
    for await (const row of historyRows(ctx, account)) {
      if (!row.links.some((link) => !link.target && found.has(link.url))) continue;
      await ctx.db.patch(row._id, {
        links: row.links.map((link) => {
          if (link.target || !found.has(link.url)) return link;
          const target = found.get(link.url);
          return { url: link.url, tries: link.tries + 1, ...(target ? { target } : {}) };
        }),
      });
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
  returns: v.array(
    v.object({
      id: v.id("linkedInPosts"),
      brandId: brandIdValidator,
      text: v.string(),
      sentAt: v.number(),
      url: v.union(v.string(), v.null()),
      impressions: v.union(v.number(), v.null()),
    }),
  ),
  handler: async (ctx, { from, to, brandIds }) => {
    const userId = await requireUserId(ctx);
    if (!(to > from) || to - from > 100 * 86_400_000) throw new Error("Choose a range of up to 100 days.");
    const accounts = await ctx.db
      .query("linkedInAccounts")
      .withIndex("by_user_and_brand", (q) => q.eq("userId", userId))
      .take(20);
    const rows = [];
    for (const account of accounts) {
      if (brandIds?.length && !brandIds.includes(account.brandId)) continue;
      if (!(await requireBrandAccess(ctx, userId, account.brandId).catch(() => null))) continue;
      rows.push(...(await historyRows(ctx, account, from, to).take(300)));
    }
    return rows
      .filter((row) => !row.postId)
      .sort((a, b) => a.sentAt - b.sentAt)
      .map((row) => ({
        id: row._id,
        brandId: row.brandId,
        text: row.text,
        sentAt: row.sentAt,
        url: row.url ?? null,
        impressions: row.metrics?.impressions ?? null,
      }));
  },
});
