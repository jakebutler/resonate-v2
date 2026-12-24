"use node";
import { v } from "convex/values";
import type { BufferRequestBudget } from "../lib/bufferContracts";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { refreshArticle } from "./articlePublication";
import { executeBufferSubmit, refreshCapacityFor, refreshDestinationFor } from "./bufferLive";
import { importFor, withBuffer } from "./linkedInImport";

type Account = Pick<Doc<"linkedInAccounts">, "userId" | "brandId"> & { accountId: Id<"linkedInAccounts"> };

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

/** Has Buffer for one piece of work. Null when something else is using it. The next run is within the hour. */
async function alone<T>(ctx: ActionCtx, work: (budget: BufferRequestBudget, learn: () => void) => Promise<T>): Promise<T | null> {
  const token = crypto.randomUUID();
  const claim = await ctx.runMutation(internal.linkedInHistory.beginLinking, { runId: token });
  if (!("refused" in claim)) return withBuffer(ctx, token, claim, work);
  if (claim.refused === "busy") return null;
  throw new Error("Few requests are left this month.");
}

/** Asks Buffer about the account and what waits there. Says how many requests one send needs, or 0 when nothing can be sent now. */
async function count(ctx: ActionCtx, { userId, brandId }: Account, budget: BufferRequestBudget, learn: () => void) {
  if (!(await refreshDestinationFor(ctx, { brandId }, userId, budget)).verified) return 0;
  // Sending looks the account up once more.
  const leastRequests = budget.requests! + SEND_REQUESTS;
  learn();
  return (await refreshCapacityFor(ctx, { brandId }, userId, budget, true)).complete ? leastRequests : 0;
}

/** What this run did so far. */
type Progress = {
  /** Articles that were checked, and posts whose images were brought to Buffer, or could not be. */
  refreshed: Id<"v2Posts">[]; uploaded: Id<"sendConfirmations">[];
  /** One is on its way. */
  sent: boolean;
};

/** Sends in the order of their times, for as long as there is a place. True when Buffer has to be read again before it can go on. */
async function send(ctx: ActionCtx, { accountId, userId }: Account, progress: Progress, leastRequests: number, budget: BufferRequestBudget) {
  const { refreshed, uploaded } = progress;
  const done: Id<"sendConfirmations">[] = [];
  while (budget.remaining >= leastRequests && (budget.backoffUntil ?? 0) <= Date.now()) {
    const next = await ctx.runMutation(internal.topUp.next, { accountId, refreshed, done });
    if (next.step === "stop") break;
    if (next.step === "article") {
      await checkArticles(ctx, userId, [next.articleId], refreshed);
      continue;
    }
    const { postId, confirmationId, reviewed } = next;
    const result = await executeBufferSubmit(ctx, { postId, confirmationId, reviewed, leastRequests }, userId, budget);
    if (result.outcome === "scheduled") progress.sent = true;
    // Buffer was asked to create it and did not clearly do so. Somebody has to look before more is sent.
    else if (result.attemptId || result.outcome === "unknown") break;
    else if (result.uploaded || result.safeReason) {
      if ((budget.backoffUntil ?? 0) > Date.now()) break;
      if (result.safeReason) await ctx.runMutation(internal.topUp.holdImage, { confirmationId, sentence: result.safeReason });
      // Images take minutes, also when Buffer does not take them. The owner can have used a place meanwhile.
      if (uploaded.includes(confirmationId)) break;
      uploaded.push(confirmationId);
      return true;
    }
    done.push(confirmationId);
  }
  return false;
}

async function topUp(ctx: ActionCtx, account: Account) {
  const { accountId, userId, brandId } = account;
  const progress: Progress = { refreshed: [], uploaded: [], sent: false };
  const { refreshed } = progress;
  const look = () => ctx.runMutation(internal.topUp.look, { accountId, refreshed });
  let found = await look();
  // Every round checks at least one article that was not checked yet.
  while (found.articles.length) {
    await checkArticles(ctx, userId, found.articles, refreshed);
    found = await look();
  }
  if (!found.ask) return;

  try {
    // Each round but the last brought the images of one more post to Buffer.
    for (let again: boolean | null = true; again;) {
      // First what waits in Buffer, then what is out. A post that goes out in between is in the second answer.
      const leastRequests = await alone(ctx, (budget, learn) => count(ctx, account, budget, learn));
      if (leastRequests === null) return;
      if (!leastRequests) break;
      // There may be no place after all. This count says when it is worth asking again.
      if (!(await look()).ask) return;
      const imported = await importFor(ctx, userId, brandId);
      if (imported.refused === "busy" || imported.refused === "running") return;
      // Without a complete answer about what is out, `next` finds nothing to send.
      again = await alone(ctx, (budget) => send(ctx, account, progress, leastRequests, budget));
      if (again === null) return;
    }
  } catch (error) {
    // The account's own state says what is wrong with it. No post is blamed.
    console.error("Waiting posts could not be sent.", error instanceof Error ? error.message : "");
  }
  await ctx.runMutation(internal.topUp.noteRun, { accountId, sent: progress.sent });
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
