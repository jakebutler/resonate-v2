"use node";
import { v } from "convex/values";
import type { BufferRequestBudget } from "../lib/bufferContracts";
import { sameWriting } from "../lib/feed/alreadyPosted";
import { readBufferQueue } from "../lib/readBufferQueue";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { refreshArticle } from "./articlePublication";
import { bufferAdapterContext } from "./bufferContext";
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

/** What waited in Buffer when it was counted, and how many requests one send needs. */
type Count = NonNullable<Awaited<ReturnType<typeof refreshCapacityFor>>["counted"]> & { leastRequests: number };

/** Asks Buffer about the account and what waits there. Undefined when nothing can be sent now. */
async function count(ctx: ActionCtx, { userId, brandId }: Account, budget: BufferRequestBudget, learn: () => void): Promise<Count | undefined> {
  if (!(await refreshDestinationFor(ctx, { brandId }, userId, budget)).verified) return undefined;
  // Sending looks the account up once more.
  const leastRequests = budget.requests! + SEND_REQUESTS;
  learn();
  const { counted } = await refreshCapacityFor(ctx, { brandId }, userId, budget, true);
  return counted && { ...counted, leastRequests };
}

/** What this run did so far. */
type Progress = {
  /** Articles that were checked, and posts whose images were brought to Buffer, or could not be. */
  refreshed: Id<"v2Posts">[]; uploaded: Id<"sendConfirmations">[];
  /** The posts that are on their way, by the name Buffer gave them, and what they say. */
  sent: Map<string, string>;
  /** Buffer's queue was not what had been counted. */
  moved?: true;
};

/** Sends in the order of their times, for as long as there is a place. True when Buffer has to be read again before it can go on. */
async function send(ctx: ActionCtx, { accountId, userId }: Account, progress: Progress, { destination, queue, leastRequests }: Count, budget: BufferRequestBudget) {
  const { refreshed, uploaded, sent } = progress;
  const done: Id<"sendConfirmations">[] = [];
  const enough = () => budget.remaining >= leastRequests && (budget.backoffUntil ?? 0) <= Date.now();
  const print = ({ dueAt, text }: Count["queue"][number]) => JSON.stringify([dueAt, text]);
  const known = new Map(queue.map((post) => [post.id, print(post)]));
  while (enough()) {
    const next = await ctx.runMutation(internal.topUp.next, { accountId, refreshed, done });
    if (next.step === "stop") break;
    if (next.step === "article") {
      await checkArticles(ctx, userId, [next.articleId], refreshed);
      continue;
    }
    const { postId, confirmationId, reviewed, text } = next;
    let moved = false, stopped = false;
    const beforeClaim = async () => {
      // The import and other posts came after the count. Whatever the owner did in Buffer meanwhile counts too.
      const now = await readBufferQueue(destination, bufferAdapterContext(budget), true);
      // What this run sent is no surprise, as long as it still says the same.
      for (const post of now.providerPosts)
        if (!known.has(post.id) && sent.has(post.id) && sameWriting(post.text, sent.get(post.id))) known.set(post.id, print(post));
      moved = now.complete && (now.providerPosts.length !== known.size || now.providerPosts.some((post) => known.get(post.id) !== print(post)));
      // The claim uses the confirmation up, so what follows must not fail for want of requests.
      stopped = !now.complete || moved || !enough();
      return !stopped;
    };
    const result = await executeBufferSubmit(ctx, { postId, confirmationId, reviewed, beforeClaim }, userId, budget);
    if (moved) {
      // Twice in one run is for the next run.
      const again = !progress.moved;
      progress.moved = true;
      return again;
    }
    if (stopped) break;
    if (result.outcome === "scheduled") sent.set(result.providerPostId!, text);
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
  const progress: Progress = { refreshed: [], uploaded: [], sent: new Map() };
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
    // Another round follows when images were brought to Buffer, or when something changed there.
    for (let again: boolean | null = true; again;) {
      // First what waits in Buffer, then what is out. A post that goes out in between is in the second answer.
      const counted = await alone(ctx, (budget, learn) => count(ctx, account, budget, learn));
      if (counted === null) return;
      if (!counted) break;
      // There may be no place after all. This count says when it is worth asking again.
      if (!(await look()).ask) return;
      const imported = await importFor(ctx, userId, brandId);
      if (imported.refused === "busy" || imported.refused === "running") return;
      // Without a complete answer about what is out, `next` finds nothing to send.
      again = await alone(ctx, (budget) => send(ctx, account, progress, counted, budget));
      if (again === null) return;
    }
  } catch (error) {
    // The account's own state says what is wrong with it. No post is blamed.
    console.error("Waiting posts could not be sent.", error instanceof Error ? error.message : "");
  }
  await ctx.runMutation(internal.topUp.noteRun, { accountId, sent: progress.sent.size > 0 });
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
