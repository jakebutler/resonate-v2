"use node";
import { v } from "convex/values";
import { pollResult, type BufferRequestBudget } from "../lib/bufferContracts";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { refreshArticle } from "./articlePublication";
import { executeBufferSubmit, refreshCapacityFor, refreshDestinationFor } from "./bufferLive";
import { importFor } from "./linkedInImport";

type Account = Pick<Doc<"linkedInAccounts">, "userId" | "brandId"> & { accountId: Id<"linkedInAccounts"> };

/** A count of the queue is good for five minutes. Ask again before that, so that no send fails on it. */
const COUNT_MS = 3 * 60_000;
/** The lock on Buffer lasts ten minutes, and the last post needs time as well. */
const RUN_MS = 6 * 60_000;
/** Creating the post, and one request to spare. */
const SEND_REQUESTS = 2;

/** Checks articles against their own site and GitHub. Buffer is not asked. */
async function checkArticles(ctx: ActionCtx, userId: string, articles: Id<"v2Posts">[], refreshed: Id<"v2Posts">[]) {
  for (const postId of articles) {
    // What could not be checked holds the posts that need it, and only those.
    await refreshArticle(ctx, userId, { postId }).catch(() => null);
    refreshed.push(postId);
  }
}

/** Sends in the order of their times, for as long as there is a place. True once one is on its way. */
async function sendWaiting(ctx: ActionCtx, { accountId, userId, brandId }: Account, refreshed: Id<"v2Posts">[], budget: BufferRequestBudget) {
  const started = Date.now();
  const before = budget.requests ?? 0;
  if (!(await refreshDestinationFor(ctx, { brandId }, userId, budget)).verified) return false;
  // Sending looks the account up once more.
  const leastRequests = (budget.requests ?? 0) - before + SEND_REQUESTS;
  const done: Id<"sendConfirmations">[] = [];
  let sent = false;
  let countedAt = 0;
  while (Date.now() - started < RUN_MS) {
    if (Date.now() - countedAt > COUNT_MS) {
      countedAt = Date.now();
      if (!(await refreshCapacityFor(ctx, { brandId }, userId, budget, true)).complete) break;
    }
    if (budget.remaining < leastRequests || (budget.backoffUntil ?? 0) > Date.now()) break;
    const next = await ctx.runMutation(internal.topUp.next, { accountId, refreshed, done });
    if (next.step === "stop") break;
    if (next.step === "article") {
      await checkArticles(ctx, userId, [next.articleId], refreshed);
      continue;
    }
    const { postId, confirmationId, reviewed } = next;
    const result = await executeBufferSubmit(ctx, { postId, confirmationId, reviewed, leastRequests }, userId, budget);
    if (result.outcome === "scheduled") sent = true;
    // Buffer was asked to create it and did not clearly do so. Somebody has to look before more is sent.
    else if (result.attemptId || result.outcome === "unknown") break;
    else if (result.safeReason && (budget.backoffUntil ?? 0) <= Date.now())
      await ctx.runMutation(internal.topUp.holdImage, { confirmationId, sentence: result.safeReason });
    done.push(confirmationId);
  }
  return sent;
}

async function topUp(ctx: ActionCtx, account: Account) {
  const { accountId, userId, brandId } = account;
  const refreshed: Id<"v2Posts">[] = [];
  let look = await ctx.runMutation(internal.topUp.look, { accountId, refreshed });
  // Every round checks at least one article that was not checked yet.
  while (look.articles.length) {
    await checkArticles(ctx, userId, look.articles, refreshed);
    look = await ctx.runMutation(internal.topUp.look, { accountId, refreshed });
  }
  if (!look.ask) return;

  let sent = false;
  try {
    if (!look.imported) {
      const imported = await importFor(ctx, userId, brandId);
      // Something else is using Buffer. The next run is within the hour.
      if (imported.refused === "busy" || imported.refused === "running") return;
      if (!imported.ok) throw new Error("The import did not finish.");
    }
    const token = crypto.randomUUID();
    const claim = await ctx.runMutation(internal.linkedInHistory.beginLinking, { runId: token });
    if ("refused" in claim) {
      if (claim.refused === "busy") return;
      throw new Error("Few requests are left this month.");
    }
    const budget: BufferRequestBudget = { remaining: claim.requests };
    try {
      if (claim.known) sent = await sendWaiting(ctx, account, refreshed, budget);
    } finally {
      await ctx.runMutation(internal.bufferDelivery.finishPoll, pollResult(token, budget));
    }
  } catch (error) {
    // The account's own state says what is wrong with it. No post is blamed.
    console.error("Waiting posts could not be sent.", error instanceof Error ? error.message : "");
  }
  await ctx.runMutation(internal.topUp.noteRun, { accountId, sent });
}

/** Sends what the owner confirmed while Buffer was full. Does nothing unless automatic sending is on. */
export const run = internalAction({
  args: { accountId: v.optional(v.id("linkedInAccounts")) },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const accounts: Account[] = await ctx.runQuery(internal.topUp.accounts, args);
    for (const account of accounts) await topUp(ctx, account);
    return null;
  },
});
