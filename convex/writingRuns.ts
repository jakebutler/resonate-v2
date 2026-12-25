import { ConvexError } from "convex/values";
import { campaignDraftingRunLimits } from "../lib/campaignDrafting";
import type { DraftFailureCategory } from "../lib/seriesDraftFailure";
import type { MutationCtx, QueryCtx } from "./_generated/server";

type Reader = QueryCtx | MutationCtx;
const DAY = 86_400_000;

export const refuse = (message: string, more: { running?: boolean } = {}) => new ConvexError({ code: "FEED_REFUSED", message, ...more });
/** What a refusal says. Anything else is a real error and goes on. */
export function refusalWords(error: unknown) {
  const message = error instanceof ConvexError ? (error.data as { message?: string }).message : undefined;
  if (!message) throw error;
  return message;
}

/**
 * Everything this person asked the writing service for in the last day. Drafts
 * and comparisons share one sum and one place, so that neither spends what the
 * other counted on.
 */
export async function recentRuns(ctx: Reader, userId: string) {
  const since = Date.now() - DAY;
  const [drafts, comparisons] = await Promise.all([
    ctx.db.query("articlePostRuns").withIndex("by_user_and_start", (q) => q.eq("userId", userId).gte("startedAt", since)).collect(),
    ctx.db.query("voiceComparisons").withIndex("by_user_and_start", (q) => q.eq("userId", userId).gte("startedAt", since)).collect(),
  ]);
  return { drafts, comparisons };
}
export type RecentRuns = Awaited<ReturnType<typeof recentRuns>>;

/** Refuses while another one is running. */
export function assertFree({ drafts, comparisons }: RecentRuns) {
  const now = Date.now();
  if (drafts.some((run) => run.status === "running" && run.leaseUntil > now)) throw refuse("Another draft is being written. Wait until it is done.");
  if (comparisons.some((run) => run.status === "running" && run.leaseUntil > now)) throw refuse("A voice is being compared with your posts. Wait until that is done.");
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
/** What one request is counted as. */
export const oneCall = () => campaignDraftingRunLimits(process.env).costPerDraftCents;
export function spending({ drafts, comparisons }: RecentRuns, calls: number) {
  const used = [...drafts, ...comparisons].reduce((sum, run) => sum + run.spentCents, 0);
  return { estimate: calls * oneCall(), used, limit: campaignDraftingRunLimits(process.env).runCeilingCents };
}
export const overLimit = ({ estimate, used, limit }: ReturnType<typeof spending>, costs: string) =>
  used + estimate > limit ? `${costs} ${money(estimate)}, and ${money(used)} of the ${money(limit)} for one day is used. Try again tomorrow.` : null;

/** Only this service and these models hold themselves to a given form. The answer is checked either way. */
export const modelOf = ({ baseUrl, model }: { baseUrl: string; model: string }) =>
  ({ model, structured: baseUrl === "https://api.openai.com" && model.startsWith("gpt-4o") });

const failures: Partial<Record<DraftFailureCategory, string>> = {
  auth: "The writing service refused the request. Its connection has to be checked. Nothing was saved.",
  "rate-limit": "The writing service is busy. Nothing was saved. Try again in a minute.",
};
export const failureWords = (category: DraftFailureCategory, refusal: string, other: string) =>
  category === "refusal" ? refusal : failures[category] ?? other;
