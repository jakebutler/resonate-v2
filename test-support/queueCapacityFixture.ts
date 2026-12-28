import schema from "../convex/schema";
import type { TestConvex } from "convex-test";
import type { Id } from "../convex/_generated/dataModel";
import {
  destinationIdentity,
  type BufferDestination,
} from "../lib/bufferContracts";
export async function seedCapacity(
  t: TestConvex<typeof schema>,
  userId: string,
  brandId: "corvo" | "lower-db",
  destination: BufferDestination,
  limit = 10,
) {
  const identity = destinationIdentity(destination);
  await t.run(async (ctx) => {
    const old = await ctx.db
      .query("queueConstraints")
      .withIndex("by_user_and_identity", (q) =>
        q.eq("userId", userId).eq("identity", identity),
      )
      .first();
    if (!old)
      await ctx.db.insert("queueConstraints", {
        userId,
        brandId,
        identity,
        channelId: destination.channelId,
        organizationId: destination.organizationId,
        channelLimit: limit,
        organizationLimit: limit,
        actor: userId,
        evidence: "Sanitized fixture queue ceiling",
        checkedAt: Date.now(),
        revision: 1,
      });
    await ctx.db.insert("queueObservations", {
      userId,
      brandId,
      identity,
      checkedAt: Date.now(),
      observation: {
        identity,
        channelId: destination.channelId,
        organizationId: destination.organizationId,
        checkedAt: Date.now(),
        complete: true,
        providerPosts: [],
        organizationLimit: limit,
      },
    });
  });
}
/** A place kept for one post. No screen makes these any more, but sending still counts and uses them. */
export function reservePlace(
  t: TestConvex<typeof schema>,
  { destination, ...row }: { userId: string; brandId: "corvo" | "lower-db"; seriesId: Id<"postSeries">; postId: Id<"v2Posts">; destination: BufferDestination },
) {
  return t.run((ctx) => ctx.db.insert("queueReservations", {
    ...row, identity: destinationIdentity(destination), channelId: destination.channelId, organizationId: destination.organizationId,
    status: "reserved", actor: row.userId, updatedAt: Date.now(),
  }));
}
