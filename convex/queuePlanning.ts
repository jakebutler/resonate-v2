import { destinationValidator } from "./bufferValidators";
import { v } from "convex/values";
import {
  mutation,
  internalMutation,
  type QueryCtx,
  type MutationCtx,
} from "./_generated/server";
import {
  audit,
  brandIdValidator,
  requireBrandAccess,
  requireUserId,
} from "./campaignAccess";
import { OTHER_ACCOUNT } from "./linkedInLink";
import { brandTarget, readPublishRoute, refreshContext } from "./bufferDestinations";
import { routeRefusal, type RoutePost } from "../lib/publishRoute";
import { queueObservationValidator } from "./queueValidators";
import { capacityProjection } from "../lib/queueCapacity";
import { destinationHold, destinationIdentity } from "../lib/bufferContracts";
import type { Id, Doc } from "./_generated/dataModel";
export async function queueCapacity(
  ctx: QueryCtx | MutationCtx,
  target: RoutePost & { userId: string },
) {
  const { userId, brandId } = target;
  const { route, row: destinationRecord, foreign } = await readPublishRoute(ctx, target);
  const destination = destinationRecord?.destination;
  if (!destination || route.kind !== "brand-route" || !route.destinationIdentity) {
    const projection = capacityProjection(null, undefined, [], []);
    if (route.kind !== "brand-route") projection.unknown = routeRefusal(route);
    else if (foreign) projection.unknown = OTHER_ACCOUNT;
    return {
      projection,
      snapshot: null,
      constraint: null,
      reservations: [],
      claims: [],
      destination: null,
    };
  }
  const identity = route.destinationIdentity;
  const snapshot = await ctx.db
    .query("queueObservations")
    .withIndex("by_user_and_brand", (q) =>
      q.eq("userId", userId).eq("brandId", brandId),
    )
    .order("desc")
    .first();
  const constraint = await ctx.db
    .query("queueConstraints")
    .withIndex("by_user_and_identity", (q) =>
      q.eq("userId", userId).eq("identity", identity),
    )
    .first();
  const reservations = await ctx.db
    .query("queueReservations")
    .withIndex("by_org_and_status", (q) =>
      q.eq("organizationId", destination.organizationId).eq("status","reserved"),
    )
    .take(1001);
  const claims:Doc<"queueDispatchClaims">[]=[];
  for(const status of ["active","uncertain","confirmed"] as const)claims.push(...await ctx.db.query("queueDispatchClaims").withIndex("by_org_and_status",q=>q.eq("organizationId",destination.organizationId).eq("status",status)).take(1001));

  const legacy = [];
  let legacyComplete = true;
  for (const status of ["pending", "ambiguous"] as const) {
    const attempts = await ctx.db
      .query("v2PublishAttempts")
      .withIndex("by_provider_and_status", (q) =>
        q.eq("providerId", "buffer").eq("status", status),
      )
      .take(201);
    if (attempts.length > 200) legacyComplete = false;
    for (const attempt of attempts) {
      if (claims.some((c) => c.attemptId === attempt._id)) continue;
      const attributed = await ctx.db.query("queueDispatchClaims")
        .withIndex("by_attempt", (q) => q.eq("attemptId", attempt._id)).first();
      if (attributed && attributed.organizationId !== destination.organizationId) continue;
      // Only unattributed legacy uncertainty can affect every organization.
      // A pending same-organization attempt without an active claim also holds.
      legacyComplete = false;
      if (
        attempt.userId === userId &&
        attempt.submissionSnapshot.brandId === brandId &&
        !claims.some((c) => c.attemptId === attempt._id)
      )
        legacy.push({
          providerPostId: attempt.providerPostId,
          status: "uncertain" as const,
          channelId: destination.channelId,
          organizationId: destination.organizationId,
          postId: attempt.postId,
        });
    }
  }
  const observation =
    snapshot?.identity === identity
      ? {
          ...snapshot.observation,
          complete:
            snapshot.observation.complete &&
            reservations.length <= 1000 &&
            claims.length <= 1000 &&
            legacyComplete,
        }
      : null;
  const projection = capacityProjection(
    observation,
    constraint?.channelLimit,
    reservations,
    [...claims, ...legacy],
  );
  const hold = destinationRecord?.error ? "Destination refresh failed; refresh Connections." : destinationHold(destination, false);
  if (hold) {
    projection.unknown = hold;
    projection.availableForBacklog = null;
  }
  // What the posts in Buffer say is only for comparing them with one that is about to be sent.
  const shown = snapshot?.identity === identity ? { ...snapshot, observation: {
    ...snapshot.observation, providerPosts: snapshot.observation.providerPosts.map(({ id, channelId, status, dueAt }) => ({ id, channelId, status, dueAt })),
  } } : null;
  return {
    projection,
    snapshot: shown,
    constraint,
    reservations,
    claims: [...claims, ...legacy],
    destination,
  };
}
export async function consumeReservation(
  ctx: MutationCtx,
  postId: Id<"v2Posts">,
  providerPostId: string,
  identity?: string,
) {
  const post = await ctx.db.get(postId);
  if (!post) return;
  // A receipt owns its original allocation even after a mapping change.
  if (!identity) {
    const { route } = await readPublishRoute(ctx, post);
    if (route.kind !== "brand-route" || !route.destinationIdentity) return;
    identity = route.destinationIdentity;
  }
  const reservedIdentity = identity;
  const row = await ctx.db
    .query("queueReservations")
    .withIndex("by_post_and_identity", (q) =>
      q.eq("postId", postId).eq("identity", reservedIdentity),
    )
    .first();
  if (row?.status === "reserved") {
    await ctx.db.patch(row._id, {
      status: "consumed",
      providerPostId,
      updatedAt: Date.now(),
    });
    await audit(ctx, {
      userId: post.userId,
      brandId: post.brandId,
      postId,
      action: "queue.reservation_consumed",
      summary: "Confirmed provider receipt consumed this local reservation.",
      metadata: { reservationId: row._id, providerPostId },
    });
  }
}
export const record = internalMutation({
  args: {
    userId: v.string(),
    brandId: brandIdValidator,
    postId: v.optional(v.id("v2Posts")),
    observation: queueObservationValidator,
    refreshId: v.optional(v.string()),
    pendingId: v.optional(v.id("queueObservations")),
    identityMismatch: v.optional(v.boolean()),
    blockedAccount: v.optional(destinationValidator),
  },
  returns: v.id("queueObservations"),
  handler: async (ctx, args) => {
    const { route, row } = await refreshContext(ctx, args);
    if (route.kind !== "brand-route") throw new Error(routeRefusal(route));
    const d = row?.destination;
    if (!row || !d || route.destinationIdentity !== args.observation.identity || d.channelId !== args.observation.channelId || d.organizationId !== args.observation.organizationId)
      throw new Error("Destination changed during capacity refresh.");
    if (args.observation.providerPosts.length > 1000)
      throw new Error("Queue observation exceeds bounded storage.");
    if (row.error || row.refreshId !== args.refreshId)
      throw new Error("Account changed during capacity refresh.");
    if (args.pendingId) {
      // Finish in place. Appending the result would let an older lookup
      // overtake a later failure, even with the same physical account.
      const latest = await ctx.db.query("queueObservations")
        .withIndex("by_user_and_brand", q => q.eq("userId", args.userId).eq("brandId", args.brandId))
        .order("desc").first();
      if (latest?._id !== args.pendingId || latest.identity !== args.observation.identity || latest.observation.complete)
        throw new Error("A newer capacity check has started.");
      if (args.blockedAccount) {
        if (destinationIdentity(args.blockedAccount) !== args.observation.identity || !destinationHold(args.blockedAccount, false))
          throw new Error("Account check no longer matches.");
        await ctx.db.patch(row._id, {
          destination: { ...args.blockedAccount, firstComment: d.firstComment }, updatedAt: Date.now(),
        });
      } else if (args.identityMismatch) {
        await ctx.db.patch(row._id, { error: "identity-mismatch", updatedAt: Date.now() });
      } else {
        await ctx.db.patch(latest._id, { observation: args.observation, checkedAt: args.observation.checkedAt });
      }
      return latest._id;
    }
    return ctx.db.insert("queueObservations", {
      brandId: args.brandId,
      userId: args.userId,
      observation: args.observation,
      identity: args.observation.identity,
      checkedAt: args.observation.checkedAt,
    });
  },
});
export const confirmConstraint = mutation({
  args: {
    brandId: brandIdValidator,
    identity: v.string(),
    channelLimit: v.number(),
    organizationLimit: v.optional(v.number()),
    dailyLimit: v.optional(v.number()),
    evidence: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const role = await requireBrandAccess(ctx, userId, args.brandId);
    const { route, row: saved } = await readPublishRoute(ctx, brandTarget(userId, args.brandId));
    const d = saved?.destination;
    if (
      role.role === "viewer" ||
      !d ||
      route.kind !== "brand-route" || route.destinationIdentity !== args.identity ||
      !Number.isSafeInteger(args.channelLimit) ||
      args.channelLimit < 0 ||
      args.channelLimit > 100000 ||
      (args.organizationLimit !== undefined &&
        (!Number.isSafeInteger(args.organizationLimit) ||
          args.organizationLimit < 0)) ||
      (args.dailyLimit !== undefined &&
        (!Number.isSafeInteger(args.dailyLimit) || args.dailyLimit < 0)) ||
      !args.evidence.trim() ||
      args.evidence.length > 500
    )
      throw new Error(
        "Confirm the displayed account's actual plan ceiling and evidence.",
      );
    const old = await ctx.db
      .query("queueConstraints")
      .withIndex("by_user_and_identity", (q) =>
        q.eq("userId", userId).eq("identity", args.identity),
      )
      .first();
    const row = {
      ...args,
      userId,
      channelId: d.channelId,
      organizationId: d.organizationId,
      actor: userId,
      checkedAt: Date.now(),
      revision: (old?.revision ?? 0) + 1,
    };
    if (old) await ctx.db.patch(old._id, row);
    else await ctx.db.insert("queueConstraints", row);
    await audit(ctx, {
      userId,
      brandId: args.brandId,
      action: "queue.constraint_confirmed",
      summary:
        "Operator confirmed a local planning constraint for the displayed account.",
      metadata: {
        identity: args.identity,
        channelLimit: args.channelLimit,
        dailyLimit: args.dailyLimit,
      },
    });
    return null;
  },
});
