import { awaysAfter, cameBack, archiveVisibility, assertArchivable, requireActiveSeries, requireActivePost } from "./seriesArchive";
import { latestIntent, refuseUnplaced } from "./intentPlacement";
import { postedByHand } from "./markedByHand";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import {
  mutation,
  query,
  type QueryCtx,
  type MutationCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  audit,
  brandIdValidator,
  requireBrandAccess,
  requireUserId,
} from "./campaignAccess";

export function requireArticleSeries(series: Doc<"postSeries">) {
  if (series.kind === "sequence")
    throw new Error(
      "This series is a sequence of posts. It has no lead article and no supporting posts.",
    );
}

export function readEntry(
  series: Doc<"postSeries">,
  entry: Doc<"seriesEntries">,
) {
  const malformed = (reason: string) => ({
    kind: "malformed" as const,
    reason,
  });
  const kind = entry.kind ?? "article";
  if (entry.seriesId !== series._id || kind !== (series.kind ?? "article"))
    return malformed("The entry does not match this series.");
  if (kind === "article") {
    if (!entry.articlePostId || entry.partId !== undefined)
      return malformed(
        "The article entry needs a lead article and no part ID.",
      );
    return {
      kind,
      articlePostId: entry.articlePostId,
      postIds: [entry.articlePostId, ...entry.companionPostIds],
    };
  }
  if (
    entry.articlePostId !== undefined ||
    !entry.partId?.trim() ||
    entry.partId !== entry.key
  )
    return malformed("The part needs a matching part ID and no lead article.");
  if (entry.companionPostIds.length !== 1)
    return malformed("A sequence part needs exactly one post.");
  return {
    kind,
    postId: entry.companionPostIds[0],
    postIds: entry.companionPostIds,
  };
}

export async function attachSequencePart(
  ctx: MutationCtx,
  userId: string,
  seriesId: Id<"postSeries">,
  partId: string,
  postId: Id<"v2Posts">,
  // Placement writes the one audit event for all parts in this transaction.
  placement?: { sequence: number },
) {
  const series = await ownedSeries(ctx, userId, seriesId, true);
  if (series.kind !== "sequence") throw new Error("A sequence is required.");
  if (!partId.trim()) throw new Error("A part ID is required.");
  const post = await seriesPost(ctx, userId, series.brandId, postId);
  refuseUnplaced(await latestIntent(ctx, postId));
  if (post.channelId === "corvo-blog" && !(placement && series.setupStep && series.campaignId && series.campaignId === post.sourceCampaignId))
    throw new Error("A sequence part cannot be a blog article.");
  if (
    await ctx.db
      .query("seriesEntries")
      .withIndex("by_series_and_key", (q) =>
        q.eq("seriesId", seriesId).eq("key", partId),
      )
      .first()
  )
    throw new Error("Part ID already exists.");
  if (
    await ctx.db
      .query("seriesPostLinks")
      .withIndex("by_series_and_post", (q) =>
        q.eq("seriesId", seriesId).eq("postId", postId),
      )
      .first()
  )
    throw new Error("Duplicate series membership");
  const last = placement ? null : await ctx.db
    .query("seriesEntries")
    .withIndex("by_series_and_sequence", (q) => q.eq("seriesId", seriesId))
    .order("desc")
    .first();
  const entryId = await ctx.db.insert("seriesEntries", {
    seriesId,
    kind: "sequence",
    partId,
    key: partId,
    sequence: placement?.sequence ?? (last?.sequence ?? 0) + 1,
    companionPostIds: [postId],
  });
  await ctx.db.insert("seriesPostLinks", { seriesId, entryId, postId });
  await ctx.db.patch(seriesId, {
    revision: series.revision + 1,
    updatedAt: Date.now(),
  });
  if (!placement) await audit(ctx, {
    userId,
    brandId: series.brandId,
    action: "series.attach",
    summary: "Linked a sequence part.",
    metadata: { seriesId, entryId, postIds: [postId] },
  });
  return entryId;
}

export async function ownedSeries(
  ctx: QueryCtx | MutationCtx,
  userId: string,
  seriesId: Id<"postSeries">,
  edit = false,
  options?: { allowArchived: boolean },
) {
  const series = await ctx.db.get(seriesId);
  if (!series || series.userId !== userId) throw new Error("Series not found");
  const membership = await requireBrandAccess(ctx, userId, series.brandId);
  if (edit && membership.role === "viewer")
    throw new Error("Series editing requires an editor");
  if (edit && !options?.allowArchived) requireActiveSeries(series);
  return series;
}
export async function seriesPost(
  ctx: QueryCtx | MutationCtx,
  userId: string,
  brandId: string,
  postId: Id<"v2Posts">,
  options?: { allowArchived: boolean },
) {
  const post = await ctx.db.get(postId);
  if (!post || post.userId !== userId || post.brandId !== brandId)
    throw new Error("Post ownership or brand mismatch");
  await requireBrandAccess(ctx, userId, post.brandId);
  if (!options?.allowArchived) await requireActivePost(ctx, post);
  return post;
}
export async function attachEntry(
  ctx: MutationCtx,
  userId: string,
  seriesId: Id<"postSeries">,
  key: string,
  articlePostId: Id<"v2Posts">,
  companionPostIds: Id<"v2Posts">[],
) {
  const series = await ownedSeries(ctx, userId, seriesId, true);
  requireArticleSeries(series);
  if (!key.trim() || key.length > 160 || companionPostIds.length > 100)
    throw new Error("Invalid entry key or companion count");
  const ids = [articlePostId, ...companionPostIds];
  if (new Set(ids).size !== ids.length)
    throw new Error("Duplicate membership or cycle");
  const existing = await ctx.db
    .query("seriesEntries")
    .withIndex("by_series_and_key", (q) =>
      q.eq("seriesId", seriesId).eq("key", key),
    )
    .first();
  if (existing) throw new Error("Entry key already exists");
  for (const id of ids) {
    const post = await seriesPost(ctx, userId, series.brandId, id);
    refuseUnplaced(await latestIntent(ctx, id));
    if ((id === articlePostId) !== (post.channelId === "corvo-blog"))
      throw new Error(
        "Article must be a blog; companions must use social channels",
      );
    if (
      await ctx.db
        .query("seriesPostLinks")
        .withIndex("by_series_and_post", (q) =>
          q.eq("seriesId", seriesId).eq("postId", id),
        )
        .first()
    )
      throw new Error("Duplicate series membership");
  }
  const last = await ctx.db
    .query("seriesEntries")
    .withIndex("by_series_and_sequence", (q) => q.eq("seriesId", seriesId))
    .order("desc")
    .first();
  const entryId = await ctx.db.insert("seriesEntries", {
    seriesId,
    key,
    sequence: (last?.sequence ?? 0) + 1,
    articlePostId,
    companionPostIds,
  });
  for (const postId of ids)
    await ctx.db.insert("seriesPostLinks", { seriesId, entryId, postId });
  await ctx.db.patch(seriesId, {
    revision: series.revision + 1,
    updatedAt: Date.now(),
  });
  await audit(ctx, {
    userId,
    brandId: series.brandId,
    action: "series.attach",
    summary: "Linked existing posts without editing publication records.",
    metadata: { seriesId, entryId, postIds: ids },
  });
  return entryId;
}
export const create = mutation({
  args: {
    brandId: brandIdValidator,
    title: v.string(),
    kind: v.optional(v.union(v.literal("article"), v.literal("sequence"))),
  },
  returns: v.id("postSeries"),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const membership = await requireBrandAccess(ctx, userId, args.brandId);
    if (
      membership.role === "viewer" ||
      !args.title.trim() ||
      args.title.length > 300
    )
      throw new Error("Valid title and editor access required");
    const now = Date.now();
    return await ctx.db.insert("postSeries", {
      ...args,
      title: args.title.trim(),
      userId,
      revision: 0,
      createdAt: now,
      updatedAt: now,
    });
  },
});
function changeArchive(archive: boolean) {
  return mutation({
    args: { seriesId: v.id("postSeries") },
    returns: v.null(),
    handler: async (ctx, { seriesId }) => {
      const userId = await requireUserId(ctx);
      const series = await ownedSeries(ctx, userId, seriesId, true, { allowArchived: true });
      if ((series.archivedAt !== undefined) === archive) return null;
      if (archive) await assertArchivable(ctx, series);
      const now = Date.now();
      // Never reactivate a review packet prepared before an archive.
      await ctx.db.patch(seriesId, {
        ...(archive ? { archivedAt: now } : cameBack(series, now)),
        updatedAt: now,
        revision: series.revision + 1,
      });
      await audit(ctx, {
        userId, brandId: series.brandId, action: archive ? "series.archive" : "series.restore",
        summary: archive ? "Archived the series and retained its drafts." : "Restored the series.",
        metadata: { seriesId },
      });
      return null;
    },
  });
}

export const archive = changeArchive(true);
export const restore = changeArchive(false);

export const list = query({
  args: { brandId: v.optional(brandIdValidator), archived: v.optional(v.boolean()) },
  returns: v.any(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const rows = args.archived
      ? await ctx.db.query("postSeries").withIndex("by_user_archive", q =>
          q.eq("userId", userId).gt("archivedAt", undefined)).order("desc").take(500)
      : args.brandId
      ? await ctx.db
          .query("postSeries")
          .withIndex("by_user_and_brand", (q) =>
            q.eq("userId", userId).eq("brandId", args.brandId!),
          )
          .filter(q => q.eq(q.field("archivedAt"), undefined)).take(200)
      : await ctx.db
          .query("postSeries")
          .withIndex("by_user_archive", (q) => q.eq("userId", userId).eq("archivedAt", undefined))
          .take(200);
    const visible = [];
    for (const row of rows) {
      try {
        if (args.brandId && row.brandId !== args.brandId) continue;
        const access = await requireBrandAccess(ctx, userId, row.brandId);
        visible.push({ ...row, kind: row.kind ?? "article", ...(args.archived && {canEdit: access.role !== "viewer"}) });
      } catch {
        /* revoked brands are omitted */
      }
    }
    return visible;
  },
});
export const get = query({
  args: { seriesId: v.id("postSeries") },
  returns: v.any(),
  handler: async (ctx, args) => {
    const series = await ownedSeries(
      ctx,
      await requireUserId(ctx),
      args.seriesId,
    );
    const access = await requireBrandAccess(ctx, series.userId, series.brandId);
    return { ...series, kind: series.kind ?? "article", canEdit: access.role !== "viewer" };
  },
});
export const entries = query({
  args: {
    seriesId: v.id("postSeries"),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const series = await ownedSeries(ctx, userId, args.seriesId);
    const result = await ctx.db
      .query("seriesEntries")
      .withIndex("by_series_and_sequence", (q) =>
        q.eq("seriesId", args.seriesId),
      )
      .paginate({
        ...args.paginationOpts,
        numItems: Math.min(args.paginationOpts.numItems, 50),
      });
    const page = [];
    for (const entry of result.page) {
      const parsed = readEntry(series, entry);
      if (parsed.kind === "malformed") {
        page.push({ ...entry, ...parsed, posts: [] });
        continue;
      }
      const posts = [];
      const archived = new Set<string>();
      for (const id of parsed.postIds) {
        const post = await ctx.db.get(id);
        if (
          !post ||
          post.userId !== userId ||
          post.brandId !== series.brandId ||
          (parsed.kind === "sequence" && post.channelId === "corvo-blog" &&
            !(series.setupStep && series.campaignId && series.campaignId === post.sourceCampaignId))
        )
          break;
        // Keeps its place for when it is restored, but the series goes on without it.
        if (post.archivedAt !== undefined) {
          archived.add(id);
          continue;
        }
        const providerState = await ctx.db
          .query("v2ProviderStates")
          .withIndex("by_post", (q) => q.eq("postId", id))
          .order("desc")
          .first();
        const articlePublication =
          post.channelId === "corvo-blog"
            ? await ctx.db
                .query("articlePublications")
                .withIndex("by_post_and_time", (q) => q.eq("postId", id))
                .order("desc")
                .first()
            : null;
        posts.push({ post, providerState, articlePublication, ...(await postedByHand(ctx, post)) });
      }
      page.push(
        posts.length + archived.size === parsed.postIds.length
          ? { ...entry, companionPostIds: entry.companionPostIds.filter((id) => !archived.has(id)), kind: parsed.kind, posts }
          : {
              ...entry,
              kind: "malformed",
              reason: "A post is unavailable or does not belong in this entry.",
              posts: [],
            },
      );
    }
    return { ...result, page };
  },
});
export const picker = query({
  args: {
    seriesId: v.id("postSeries"),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const series = await ownedSeries(ctx, userId, args.seriesId);
    const result = await ctx.db
      .query("v2Posts")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .order("desc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.min(args.paginationOpts.numItems, 100),
      });
    const page = [];
    const { blocked } = await archiveVisibility(ctx, userId, result.page);
    for (const post of result.page) {
      if (blocked.has(post._id)) continue;
      if (post.brandId !== series.brandId) continue;
      const linked = await ctx.db
        .query("seriesPostLinks")
        .withIndex("by_series_and_post", (q) =>
          q.eq("seriesId", args.seriesId).eq("postId", post._id),
        )
        .first();
      if (!linked && (await latestIntent(ctx, post._id))?.placement !== "unplaced") page.push(post);
    }
    return { ...result, page };
  },
});
export const attach = mutation({
  args: {
    seriesId: v.id("postSeries"),
    key: v.string(),
    articlePostId: v.id("v2Posts"),
    companionPostIds: v.array(v.id("v2Posts")),
  },
  returns: v.id("seriesEntries"),
  handler: async (ctx, args) =>
    attachEntry(
      ctx,
      await requireUserId(ctx),
      args.seriesId,
      args.key,
      args.articlePostId,
      args.companionPostIds,
    ),
});
export const detach = mutation({
  args: {
    seriesId: v.id("postSeries"),
    entryId: v.id("seriesEntries"),
    postId: v.optional(v.id("v2Posts")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const series = await ownedSeries(ctx, userId, args.seriesId, true);
    const entry = await ctx.db.get(args.entryId);
    if (!entry || entry.seriesId !== series._id)
      throw new Error("Entry not found");
    const parsed = readEntry(series, entry);
    if (parsed.kind === "malformed") throw new Error(parsed.reason);
    if (args.postId && !parsed.postIds.includes(args.postId))
      throw new Error("Link not found");
    const ids = args.postId ? [args.postId] : parsed.postIds;
    if (parsed.kind === "article" && args.postId === parsed.articlePostId)
      throw new Error("Detach the article entry with its links");
    for (const id of ids) {
      const link = await ctx.db
        .query("seriesPostLinks")
        .withIndex("by_series_and_post", (q) =>
          q.eq("seriesId", series._id).eq("postId", id),
        )
        .first();
      if (!link || link.entryId !== entry._id)
        throw new Error("Link not found");
      await ctx.db.delete(link._id);
      const post = series.aways && await ctx.db.get(id);
      if (post) await ctx.db.patch(id, awaysAfter(post, series, link));
    }
    if (parsed.kind === "article" && args.postId)
      await ctx.db.patch(entry._id, {
        companionPostIds: entry.companionPostIds.filter(
          (id) => id !== args.postId,
        ),
      });
    else await ctx.db.delete(entry._id);
    await ctx.db.patch(series._id, {
      revision: series.revision + 1,
      updatedAt: Date.now(),
    });
    await audit(ctx, {
      userId,
      brandId: series.brandId,
      action: "series.detach",
      summary: "Detached grouping links; original posts and receipts retained.",
      metadata: args,
    });
    return null;
  },
});
export const move = mutation({
  args: {
    seriesId: v.id("postSeries"),
    entryId: v.id("seriesEntries"),
    direction: v.union(v.literal("up"), v.literal("down")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const series = await ownedSeries(ctx, userId, args.seriesId, true);
    requireArticleSeries(series);
    const entry = await ctx.db.get(args.entryId);
    if (!entry || entry.seriesId !== series._id)
      throw new Error("Entry not found");
    if (readEntry(series, entry).kind !== "article")
      throw new Error("Invalid article entry");
    const neighbor =
      args.direction === "up"
        ? await ctx.db
            .query("seriesEntries")
            .withIndex("by_series_and_sequence", (q) =>
              q.eq("seriesId", series._id).lt("sequence", entry.sequence),
            )
            .order("desc")
            .first()
        : await ctx.db
            .query("seriesEntries")
            .withIndex("by_series_and_sequence", (q) =>
              q.eq("seriesId", series._id).gt("sequence", entry.sequence),
            )
            .first();
    if (neighbor && readEntry(series, neighbor).kind !== "article")
      throw new Error("Invalid article entry");
    if (neighbor) {
      await ctx.db.patch(entry._id, { sequence: neighbor.sequence });
      await ctx.db.patch(neighbor._id, { sequence: entry.sequence });
      await ctx.db.patch(series._id, {
        revision: series.revision + 1,
        updatedAt: Date.now(),
      });
    }
    return null;
  },
});
export const addCompanions = mutation({
  args: {
    seriesId: v.id("postSeries"),
    entryId: v.id("seriesEntries"),
    postIds: v.array(v.id("v2Posts")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const series = await ownedSeries(ctx, userId, args.seriesId, true);
    requireArticleSeries(series);
    const entry = await ctx.db.get(args.entryId);
    if (
      !entry ||
      readEntry(series, entry).kind !== "article" ||
      !args.postIds.length ||
      entry.companionPostIds.length + args.postIds.length > 100 ||
      new Set(args.postIds).size !== args.postIds.length
    )
      throw new Error("Invalid companion selection");
    for (const postId of args.postIds) {
      const post = await seriesPost(ctx, userId, series.brandId, postId);
      refuseUnplaced(await latestIntent(ctx, postId));
      if (
        post.channelId === "corvo-blog" ||
        (await ctx.db
          .query("seriesPostLinks")
          .withIndex("by_series_and_post", (q) =>
            q.eq("seriesId", series._id).eq("postId", postId),
          )
          .first())
      )
        throw new Error("Duplicate membership or invalid companion channel");
    }
    for (const postId of args.postIds) {
      await ctx.db.insert("seriesPostLinks", {
        seriesId: series._id,
        entryId: entry._id,
        postId,
      });
    }
    await ctx.db.patch(entry._id, {
      companionPostIds: [...entry.companionPostIds, ...args.postIds],
    });
    await ctx.db.patch(series._id, {
      revision: series.revision + 1,
      updatedAt: Date.now(),
    });
    await audit(ctx, {
      userId,
      brandId: series.brandId,
      action: "series.attach_companions",
      summary: "Linked existing companions without editing payloads.",
      metadata: args,
    });
    return null;
  },
});
