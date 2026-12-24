"use node";

import { v } from "convex/values";
import type { BufferRequestBudget } from "../lib/bufferContracts";
import { historyChannelFor, type HistoryChannel } from "../lib/historyChannels";
import { resolveShortLink } from "../lib/linkedInLinks";
import { listBufferLinkedInChannels } from "../lib/providerAdapters";
import { readBufferHistory, type HistoryRead } from "../lib/readBufferHistory";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { bufferAdapterContext } from "./bufferContext";
import { bufferLiveChecks } from "./bufferLiveChecks";
import { brandIdValidator, requireUserId, type BrandId } from "./campaignAccess";

type Outcome = { ok: boolean; added: number; reason?: string };
type Problem = NonNullable<HistoryRead["error"]> | "disconnected" | "request-limit";

const REQUESTS_PER_RUN = 60;
const LINKS_PER_RUN = 60;
/** Leave this many monthly requests for sending and checking posts. */
const MONTHLY_RESERVE = 300;

const reasons: Record<Problem, string> = {
  provider: "Buffer did not answer completely. Posts found so far were kept.",
  "too-many": "There are more posts than one check can read. Posts found so far were kept.",
  "unreadable-rows": "Some posts could not be read. The others were kept.",
  disconnected: "This LinkedIn account is no longer connected in Buffer.",
  "request-limit": "Buffer’s monthly request limit is nearly used up. This check waits until it resets.",
};

function lowOnRequests(budget: BufferRequestBudget) {
  const monthly = budget.observedWindows?.filter((w) => w.resetsAt - Date.now() > 2 * 86_400_000) ?? [];
  return monthly.some((w) => w.remaining < MONTHLY_RESERVE);
}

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

async function resolveLinks(ctx: ActionCtx, accountId: Id<"linkedInAccounts">) {
  const urls = await ctx.runQuery(internal.linkedInHistory.unresolvedLinks, { accountId, limit: LINKS_PER_RUN });
  for (let start = 0; start < urls.length; start += 5) {
    const links = await Promise.all(
      urls.slice(start, start + 5).map(async (url) => ({ url, target: await resolveShortLink(url) })),
    );
    await ctx.runMutation(internal.linkedInHistory.saveLinks, { accountId, links });
    // LinkedIn is refusing us. Leave the rest for tomorrow instead of insisting.
    if (links.every((link) => !link.target)) break;
  }
}

async function importFor(ctx: ActionCtx, userId: string, brandId?: BrandId): Promise<Outcome> {
  const checks = bufferLiveChecks();
  if (!checks.validation || !checks.credentials)
    return { ok: false, added: 0, reason: "Buffer is not set up on the server." };
  if (!(await ctx.runMutation(internal.bufferDelivery.claimPoll, {})))
    return { ok: false, added: 0, reason: "Buffer is busy with another check. Try again in a few minutes." };

  const budget: BufferRequestBudget = { remaining: REQUESTS_PER_RUN };
  const context = bufferAdapterContext(budget);
  const runId = crypto.randomUUID();
  let accounts: { accountId: Id<"linkedInAccounts">; organizationId: string; channelId: string }[] = [];
  const problems = new Map<Id<"linkedInAccounts">, Problem | undefined>();
  let added = 0;
  try {
    accounts = await ctx.runMutation(internal.linkedInHistory.begin, { userId, brandId, runId });
    if (!accounts.length)
      return { ok: false, added: 0, reason: "No LinkedIn account is linked, or a check is already running." };
    // Until an account is read to the end, assume the read failed.
    for (const { accountId } of accounts) problems.set(accountId, "provider");
    const connected = await channels(context).catch(() => null);
    if (connected && lowOnRequests(budget))
      for (const { accountId } of accounts) problems.set(accountId, "request-limit");
    else if (connected)
      for (const { accountId, organizationId, channelId } of accounts) {
        const channel = connected.find((c) => c.id === channelId && c.organizationId === organizationId);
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
  } finally {
    await ctx.runMutation(internal.bufferDelivery.finishPoll, { backoffUntil: budget.backoffUntil });
    for (const { accountId } of accounts)
      await ctx.runMutation(internal.linkedInHistory.finish, { accountId, runId, problem: problems.get(accountId) });
  }
  // Links are a bonus: a refusal here never turns a good import into a failed one.
  for (const { accountId } of accounts) await resolveLinks(ctx, accountId).catch(() => null);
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
      await importFor(ctx, userId);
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
