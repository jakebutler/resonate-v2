"use node";

import { v } from "convex/values";
import { BufferRequestBudgetError, pollResult, type BufferRequestBudget } from "../lib/bufferContracts";
import { historyChannelFor, type HistoryChannel } from "../lib/historyChannels";
import { resolveShortLink } from "../lib/linkedInShortLink";
import { listBufferLinkedInChannels } from "../lib/providerAdapters";
import { readBufferHistory, type HistoryRead } from "../lib/readBufferHistory";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { bufferAdapterContext } from "./bufferContext";
import { bufferLiveChecks } from "./bufferLiveChecks";
import { brandIdValidator, requireUserId, type BrandId } from "./campaignAccess";
import { MONTHLY_RESERVE } from "./linkedInHistory";

type Outcome = { ok: boolean; added: number; reason?: string };
type Problem = NonNullable<HistoryRead["error"]> | "disconnected";
type Account = { accountId: Id<"linkedInAccounts">; organizationId: string; channelId: string };

const REQUESTS_PER_RUN = 60;

const reasons: Record<Problem, string> = {
  provider: "Buffer did not answer completely. Posts found so far were kept.",
  "too-many": "There are more posts than one check can read. Posts found so far were kept.",
  "unreadable-rows": "Some posts could not be read. The others were kept.",
  disconnected: "This LinkedIn account is no longer connected in Buffer.",
  "request-limit": "Buffer’s monthly request limit is nearly used up. Checks start again when it resets.",
};
const refusals = {
  "not-linked": "No LinkedIn account is linked to this brand.",
  running: "A check is already running.",
  busy: "Buffer is busy with another check. Try again in a few minutes.",
  "request-limit": reasons["request-limit"],
};

async function channels(context: ReturnType<typeof bufferAdapterContext>) {
  const result = await listBufferLinkedInChannels(context);
  if (!result.ok) return null;
  return result.linkedinChannels.map((row): HistoryChannel & { disconnected: boolean } => ({
    id: String(row.id ?? ""),
    organizationId: String(row.organizationId ?? ""),
    name: String(row.name ?? ""),
    type: String(row.type ?? ""),
    disconnected: row.isDisconnected === true,
  }));
}

/** Runs inside the import's own claim, so two runs never look up the same link. */
async function resolveLinks(ctx: ActionCtx, accountId: Id<"linkedInAccounts">, runId: string) {
  const rows = await ctx.runQuery(internal.linkedInHistory.pendingLinks, { accountId });
  const urls = [...new Set(rows.flatMap((row) => row.urls))];
  for (let start = 0; start < urls.length; start += 5) {
    const batch = urls.slice(start, start + 5);
    const links = await Promise.all(batch.map(async (url) => ({ url, target: await resolveShortLink(url) })));
    const rowIds = rows.filter((row) => row.urls.some((url) => batch.includes(url))).map((row) => row.rowId);
    await ctx.runMutation(internal.linkedInHistory.saveLinks, { accountId, runId, rowIds, links });
    // LinkedIn is refusing us. Leave the rest for tomorrow instead of insisting.
    if (links.every((link) => !link.target)) break;
  }
}

async function importFor(ctx: ActionCtx, userId: string, brandId?: BrandId): Promise<Outcome> {
  const checks = bufferLiveChecks();
  if (!checks.validation || !checks.credentials)
    return { ok: false, added: 0, reason: "Buffer is not set up on the server." };
  const runId = crypto.randomUUID();
  const begun = await ctx.runMutation(internal.linkedInHistory.begin, { userId, brandId, runId });
  if (!begun.accounts) return { ok: false, added: 0, reason: refusals[begun.refused] };

  const accounts: Account[] = begun.accounts;
  const budget: BufferRequestBudget = { remaining: REQUESTS_PER_RUN, monthlyReserve: MONTHLY_RESERVE };
  const context = bufferAdapterContext(budget);
  // Until an account is read to the end, assume the read failed.
  const problems = new Map<Id<"linkedInAccounts">, Problem | undefined>(
    accounts.map(({ accountId }) => [accountId, "provider"]));
  let added = 0;
  try {
    try {
      const connected = await channels(context);
      for (const { accountId, organizationId, channelId } of connected ? accounts : []) {
        const channel = connected!.find((c) => c.id === channelId && c.organizationId === organizationId);
        if (!channel || channel.disconnected) {
          problems.set(accountId, "disconnected");
          continue;
        }
        const history = await readBufferHistory({ organizationId, channelIds: [channelId] }, context);
        for (let start = 0; start < history.posts.length; start += 50)
          added += (
            await ctx.runMutation(internal.linkedInHistory.save, {
              accountId, runId, posts: history.posts.slice(start, start + 50),
            })
          ).added;
        problems.set(accountId, history.error);
      }
    } catch (error) {
      if (!(error instanceof BufferRequestBudgetError)) throw error;
      for (const [accountId, problem] of problems)
        if (problem === "provider") problems.set(accountId, "request-limit");
    } finally {
      await ctx.runMutation(internal.bufferDelivery.finishPoll, pollResult(runId, budget));
    }
    // Links are a bonus: a refusal here never turns a good import into a failed one.
    for (const { accountId } of accounts) await resolveLinks(ctx, accountId, runId).catch(() => null);
  } finally {
    for (const { accountId } of accounts)
      await ctx.runMutation(internal.linkedInHistory.finish, { accountId, runId, problem: problems.get(accountId) });
  }
  const problem = [...problems.values()].find((value) => value !== undefined);
  return problem ? { ok: false, added, reason: reasons[problem] } : { ok: true, added };
}

const outcome = v.object({ ok: v.boolean(), added: v.number(), reason: v.optional(v.string()) });

export const importNow = action({
  args: { brandId: brandIdValidator },
  returns: outcome,
  handler: async (ctx, { brandId }): Promise<Outcome> => importFor(ctx, await requireUserId(ctx), brandId),
});

export const runDaily = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    for (const userId of await ctx.runQuery(internal.linkedInHistory.importUsers, {}))
      // One person's failed run is on their own page. It never stops the next person's.
      await importFor(ctx, userId).catch((error) => console.error("LinkedIn import stopped.", error));
    return null;
  },
});

/** Operator only: find each brand's account in Buffer and link it to this person. */
export const linkAccounts = internalAction({
  args: { userId: v.string(), brandIds: v.array(brandIdValidator) },
  returns: v.array(v.object({ brandId: brandIdValidator, result: v.string() })),
  handler: async (ctx, { userId, brandIds }): Promise<{ brandId: BrandId; result: string }[]> => {
    const connected = await channels(bufferAdapterContext({ remaining: 10 }));
    if (!connected) throw new Error("Buffer did not return the connected accounts.");
    const results: { brandId: BrandId; result: string }[] = [];
    for (const brandId of brandIds) {
      const match = historyChannelFor(brandId, connected);
      if (!match.ok) {
        results.push({ brandId, result: match.reason });
        continue;
      }
      await ctx.runMutation(internal.linkedInHistory.bind, {
        userId,
        brandId,
        organizationId: match.channel.organizationId,
        channelId: match.channel.id,
        channelName: match.channel.name,
        kind: match.channel.type === "profile" ? "profile" : "page",
      });
      results.push({ brandId, result: "linked" });
    }
    return results;
  },
});
