import { ConvexError } from "convex/values";
import { cadenceDates, localDay, type Cadence } from "../lib/cadence";
import { routeRefusal } from "../lib/publishRoute";
import { scheduleToUtcIso } from "../lib/schedules";
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { readPublishRoute } from "./bufferDestinations";
import { getOwnedCampaign, requireBrandAccess } from "./campaignAccess";
import { readEntry } from "./series";

type Post = Doc<"v2Posts">;
type Row = { part: { seq: number }; partId: string; post: Post; placed: boolean };
type PreviewPart = {
  seq: number;
  partId: string;
  postId: Post["_id"];
  scheduledDate: string;
  scheduledTime: string;
  timezone: string;
  status: "already-placed" | "proposed" | "clash";
  clash?: { code: "cadence-clash"; message: string };
};

function channelReader(ctx: QueryCtx) {
  const cache: Parameters<typeof readPublishRoute>[2] = new Map();
  return async (post: Post) => {
    const { route } = await readPublishRoute(ctx, post, cache);
    if (route.kind === "account")
      throw new ConvexError({ code: "cadence-route", message: routeRefusal(route) });
    // Unconnected drafts can still go on the calendar. Keep their keys
    // separate from all verified physical identities.
    if (route.kind === "brand-route" && route.destinationIdentity) return route.destinationIdentity;
    return JSON.stringify(["draft", route.brandId, post.channelId]);
  };
}

async function linkedSequence(ctx: QueryCtx, post: Post) {
  const links = ctx.db.query("seriesPostLinks").withIndex("by_post", q => q.eq("postId", post._id));
  for await (const link of links) {
    const series = await ctx.db.get(link.seriesId);
    if (!series || series.archivedAt !== undefined || series.userId !== post.userId || series.brandId !== post.brandId || series.kind !== "sequence") continue;
    const entry = await ctx.db.get(link.entryId);
    if (!entry) continue;
    const parsed = readEntry(series, entry);
    if (parsed.kind === "sequence" && parsed.postId === post._id) return series;
  }
}

function instant(post: Post) {
  return Date.parse(scheduleToUtcIso({
    scheduledDate: post.scheduledDate!, scheduledTime: post.scheduledTime, timezone: post.timezone,
  }));
}

// UTC-12 and UTC+14 can be two calendar dates apart. Merge overlapping
// windows to avoid rereading candidates for adjacent days. These indexed
// reads run in the placement transaction, including when a range is empty.
function searchWindows(days: Iterable<string>) {
  const windows: { first: string; last: string }[] = [];
  for (const day of days) {
    const date = new Date(day + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() - 2);
    const first = date.toISOString().slice(0, 10);
    date.setUTCDate(date.getUTCDate() + 4);
    const last = date.getUTCFullYear() > 9999 ? "9999-12-31" : date.toISOString().slice(0, 10);
    const previous = windows.at(-1);
    if (previous && previous.last >= first) previous.last = last;
    else windows.push({ first, last });
  }
  return windows;
}

export async function cadenceParts(
  ctx: QueryCtx, userId: string, rows: Row[], cadence: Cadence, now: number,
) {
  const channel = channelReader(ctx);
  const taken = new Set<string>();
  const existing = new Map<string, number>();
  for (const row of rows) {
    if (!row.placed) continue;
    let due: number;
    try {
      due = instant(row.post);
    } catch {
      throw new ConvexError({ code: "cadence-blocked", message: `Check the date and time for part ${row.part.seq}.` });
    }
    existing.set(row.partId, due);
    taken.add(localDay(due, cadence.timezone));
  }
  // Each new part consumes a distinct day even before there is a database row.
  const dates = cadenceDates(cadence, rows.length - existing.size, { now, taken });
  const parts: PreviewPart[] = [];
  const proposed = new Map<string, { part: PreviewPart; key: string }>();
  let outOfOrder = false;
  let previous = -Infinity;
  for (const { part, partId, post, placed } of rows) {
    const key = await channel(post);
    const date: PreviewPart = {
      seq: part.seq, partId, postId: post._id,
      scheduledDate: placed ? post.scheduledDate! : dates[proposed.size],
      scheduledTime: placed ? post.scheduledTime ?? "09:00" : cadence.time,
      timezone: placed ? post.timezone : cadence.timezone,
      status: placed ? "already-placed" : "proposed",
    };
    const due = existing.get(partId) ?? Date.parse(scheduleToUtcIso(date));
    if (due < previous) outOfOrder = true;
    previous = due;
    if (!placed) proposed.set(date.scheduledDate, { part: date, key });
    parts.push(date);
  }
  const visible = new Set<Doc<"postSeries">["_id"]>();
  for (const { first, last } of searchWindows(dates)) {
    const posts = ctx.db.query("v2Posts").withIndex("by_user_and_scheduled_date", q =>
      q.eq("userId", userId).gte("scheduledDate", first).lte("scheduledDate", last));
    for await (const post of posts) {
      if (post.userId !== userId || post.status === "cancelled" || post.status === "removed" || post.archivedAt !== undefined) continue;
      const series = await linkedSequence(ctx, post);
      if (!series) continue;
      let day: string;
      try {
        day = localDay(instant(post), cadence.timezone);
      } catch {
        // A malformed time cannot prove this nearby day is free. The series
        // may be hidden, so identify the calendar date without naming it.
        throw new ConvexError({ code: "cadence-blocked",
          message: `Check the date and time of the series part dated ${post.scheduledDate} on the calendar before adding these drafts.` });
      }
      const candidate = proposed.get(day);
      if (!candidate || await channel(post) !== candidate.key || candidate.part.clash) continue;
      // Ownership can outlast brand or source access. Keep the day blocked
      // without disclosing the title of a series the caller can no longer see.
      if (!visible.has(series._id)) {
        await requireBrandAccess(ctx, userId, series.brandId);
        if (series.campaignId) await getOwnedCampaign(ctx, userId, series.campaignId);
        visible.add(series._id);
      }
      const { part } = candidate;
      part.status = "clash";
      part.clash = {
        code: "cadence-clash",
        message: `Part ${part.seq} would land on ${day}, when "${series.title}" already has a part going to the same account. Choose another day or start date.`,
      };
    }
  }
  return { parts, outOfOrder, ...(outOfOrder ? { note: "Some dates are out of part order. Parts already on the calendar will keep their dates." } : {}) };
}
