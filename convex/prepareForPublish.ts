import { v } from "convex/values";
import { api, internal } from "./_generated/api";
import { action, type ActionCtx } from "./_generated/server";
import { bufferWaitUntil } from "./bufferLiveChecks";
import type { Id } from "./_generated/dataModel";
import type { PublishReadiness } from "./publishReadiness";

/**
 * What is known about an article is only good for a few minutes, so the one a
 * post links to is looked at again while its owner opens the review. Whatever
 * goes wrong here, the check itself then says what is not known.
 */
async function checkArticle(ctx: ActionCtx, args: { postId: Id<"v2Posts"> }, { checks }: PublishReadiness) {
  const check = checks.find(({ id }) => id === "article");
  if (!check || check.result === "pass" || check.fix?.target !== "articlePublication.refresh") return;
  try {
    const { post } = await ctx.runQuery(api.articleDependencies.details, args);
    const postId = post.companionLink?.articlePostId as Id<"v2Posts"> | undefined;
    if (postId) await ctx.runAction(api.articlePublication.refresh, { postId });
  } catch (error) {
    console.error("The article could not be checked.", error instanceof Error ? error.name : "");
  }
}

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

    // GitHub and the site are asked at the same time as Buffer.
    const article = checkArticle(ctx, args, before);
    try {
      const account = await ctx.runAction(api.bufferLive.refreshPostDestination, args);
      if (account.verified && !bufferWaitUntil(await ctx.runQuery(internal.bufferDelivery.control, {}))) {
        await ctx.runAction(api.bufferLive.refreshPostCapacity, args);
      }
    } catch (error) {
      await article;
      // A route or grant may change while a read is in progress. Never
      // present a cached pass if the failed read left no persisted blocker.
      const latest = await read();
      if (latest.ready) throw error;
      return latest;
    }
    await article;
    return read();
  },
});
