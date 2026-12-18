import { v } from "convex/values";
import { api, internal } from "./_generated/api";
import { action } from "./_generated/server";
import { bufferWaitUntil } from "./bufferLiveChecks";
import type { PublishReadiness } from "./publishReadiness";

// Both refreshes re-authorize the post and resolve its current route. A changed
// route, lost access or a service wait can therefore stop the second read too.
export const prepareForPublish = action({
  args: { postId: v.id("v2Posts") },
  handler: async (ctx, args): Promise<PublishReadiness> => {
    const read = (): Promise<PublishReadiness> =>
      ctx.runQuery(api.publishReadiness.getPublishReadiness, args);
    const before = await read();
    if (before.checks.some(check =>
      ["route", "access", "service-wait", "live-switches", "credentials"].includes(check.id) && check.result !== "pass"
    )) return before;

    try {
      const account = await ctx.runAction(api.bufferLive.refreshPostDestination, args);
      if (account.verified && !bufferWaitUntil(await ctx.runQuery(internal.bufferDelivery.control, {}))) {
        await ctx.runAction(api.bufferLive.refreshPostCapacity, args);
      }
    } catch (error) {
      // A route or grant may change while a read is in progress. Never
      // present a cached pass if the failed read left no persisted blocker.
      const latest = await read();
      if (latest.ready) throw error;
      return latest;
    }
    return read();
  },
});
