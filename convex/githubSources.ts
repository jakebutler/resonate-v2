import { ConvexError, v } from "convex/values";
import { z } from "zod";
import { repositoryScope } from "../lib/accessGrants";
import {
  commentsPerPage, issueRequests, issueTextBudget, parseIssueUrl, renderIssue,
  type Cut, type Issue, type IssueComment,
} from "../lib/githubIssueSource";
import { internal } from "./_generated/api";
import { action, internalMutation, internalQuery } from "./_generated/server";
import { requireGrant } from "./accessGrants";
import { brandIdValidator, requireBrandAccess, requireUserId } from "./campaignAccess";
import { documentInputValidator, insertCorpusVersion, NoPassages, SourceRefusal } from "./corpora";

const messages = (repo: string) => ({
  "not-an-issue-link": "That is not a GitHub issue link. It should look like https://github.com/owner/repo/issues/42.",
  "no-access": `You don't have access to import from ${repo}.`,
  "not-set-up": "GitHub sources are not set up on this server.",
  "cannot-read": `Resonate could not read ${repo}. Check that the source token can read that repository and that the issue exists.`,
  "moved": `GitHub answered with a redirect for ${repo}. Paste the issue's current link.`,
  "pull-request": "That number is a pull request. Paste an issue link.",
  "rate-limited": "GitHub is limiting requests right now. Try again in a few minutes.",
  "timed-out": "GitHub took too long to answer. Try again.",
});
type Reason = keyof ReturnType<typeof messages>;
type Refusal = { ok: false; reason: Reason | "secret-found"; message: string };
type ImportResult = Refusal | {
  ok: true; sourceId: string; repo: string; issueNumber: number; title: string;
  commentCount: number; commentsKept: number; passageCount: number; cut: Cut | null;
};

function refuse(reason: Reason, repo = ""): Refusal {
  return { ok: false, reason, message: messages(repo)[reason] };
}
function grantRequired(error: unknown) {
  return error instanceof ConvexError && error.data?.code === "GRANT_REQUIRED";
}

export const checkBrand = internalQuery({
  args: { brandId: brandIdValidator },
  handler: async (ctx, { brandId }) => {
    await requireBrandAccess(ctx, await requireUserId(ctx), brandId);
  },
});

export const storeIssue = internalMutation({
  args: {
    brandId: brandIdValidator, repo: v.string(), issueNumber: v.number(),
    documents: v.array(documentInputValidator),
  },
  handler: async (ctx, { brandId, repo, issueNumber, documents }) => {
    const userId = await requireUserId(ctx);
    await requireBrandAccess(ctx, userId, brandId);
    try {
      await requireGrant(ctx, userId, "source:github-import", repo);
      const result = await insertCorpusVersion(ctx, {
        userId, brandId, origin: "github-issue", sourceRepo: repo.toLowerCase(),
        sourceIssueNumber: issueNumber, documents, auditAction: "corpus.github_import",
      });
      return { ok: true, sourceId: result.corpusId, passageCount: result.excerptCount } as const;
    } catch (error) {
      if (grantRequired(error)) return refuse("no-access", repo);
      if (error instanceof NoPassages) return refuse("cannot-read", repo);
      if (error instanceof SourceRefusal) {
        return { ok: false, reason: "secret-found", message: error.message } as const;
      }
      throw error;
    }
  },
});

const commentSchema = z.object({
  body: z.string().nullable(),
  user: z.object({ login: z.string().min(1).max(100) }).nullable(),
  created_at: z.string().datetime({ offset: true }),
});
const issueSchema = commentSchema.extend({
  title: z.string().max(1024), comments: z.number().int().nonnegative(),
  number: z.number().int().optional(),
});
const pageSchema = z.array(commentSchema).max(commentsPerPage);

// Bound decoded HTTP bytes independently of the kept UTF-8 text. JSON also
// carries GitHub metadata, including repeated user objects, on every page.
const responseCeiling = 2 * 1024 * 1024;
class ResponseLimit extends Error {}
class ReadFailure extends Error {
  constructor(readonly reason: Reason) { super(reason); }
}

async function readJson(url: string, token: string, controller: AbortController): Promise<unknown> {
  const response = await fetch(url, {
    signal: controller.signal, redirect: "manual",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "IssueReader" },
  });
  const { status } = response;
  if (status >= 300 && status < 400) throw new ReadFailure("moved");
  if (status === 429 || (status === 403 && response.headers.get("x-ratelimit-remaining") === "0")) {
    throw new ReadFailure("rate-limited");
  }
  if (!response.ok || !response.body) throw new ReadFailure("cannot-read");
  const reader = response.body.getReader();
  // Cancel the pending read as well as fetch. A response can have arrived
  // before the deadline while its body is still waiting for the next chunk.
  const cancel = () => { void reader.cancel().catch(() => {}); };
  controller.signal.addEventListener("abort", cancel, { once: true });
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let json = "";
  try {
    while (true) {
      if (controller.signal.aborted) throw new ReadFailure("timed-out");
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes >= responseCeiling) {
        controller.abort();
        throw new ResponseLimit();
      }
      json += decoder.decode(value, { stream: true });
    }
    return JSON.parse(json + decoder.decode());
  } finally {
    controller.signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

const sourceRoutes = z.array(z.object({
  repo: repositoryScope,
  slot: z.string().regex(/^[A-Z][A-Z0-9_]{0,39}$/),
}).strict());

// Read only after authorization. Once routing is configured, never fall back
// to a shared token, even on malformed configuration or a missing credential.
function sourceToken(repo: string): string | undefined {
  const raw = process.env.GITHUB_SOURCE_REPOSITORIES;
  if (raw === undefined) return process.env.GITHUB_SOURCE_TOKEN?.trim();
  let routes: unknown;
  try {
    routes = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const parsed = sourceRoutes.safeParse(routes);
  if (!parsed.success) return undefined;
  const slots = new Map<string, string>();
  for (const route of parsed.data) {
    const key = route.repo.toLowerCase();
    if (slots.has(key)) return undefined;
    slots.set(key, route.slot);
  }
  const slot = slots.get(repo);
  return slot ? process.env[`GITHUB_SOURCE_TOKEN_${slot}`]?.trim() : undefined;
}

export const importIssue = action({
  args: { brandId: brandIdValidator, url: v.string() },
  handler: async (ctx, { brandId, url }): Promise<ImportResult> => {
    const deadline = Date.now() + 20_000;
    const userId = await requireUserId(ctx);
    await ctx.runQuery(internal.githubSources.checkBrand, { brandId });
    const link = parseIssueUrl(url);
    if ("reason" in link) return refuse(link.reason);
    const repo = `${link.owner}/${link.repo}`.toLowerCase();
    try {
      await requireGrant(ctx, userId, "source:github-import", repo);
    } catch (error) {
      if (grantRequired(error)) return refuse("no-access", repo);
      throw error;
    }
    const token = sourceToken(repo);
    if (!token) return refuse("not-set-up");
    const [issueUrl, ...pages] = issueRequests(link);
    const controller = new AbortController();
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      controller.abort();
    }, Math.max(0, deadline - Date.now()));
    const read = async (endpoint: string) => {
      if (Date.now() >= deadline) throw new ReadFailure("timed-out");
      const value = await readJson(endpoint, token, controller);
      if (expired || Date.now() >= deadline) throw new ReadFailure("timed-out");
      return value;
    };

    let issue: Issue | undefined;
    let stopped: "time" | "size" | undefined;
    const comments: IssueComment[] = [];
    try {
      const raw = await read(issueUrl);
      if (raw && typeof raw === "object" && "pull_request" in raw) return refuse("pull-request");
      const result = issueSchema.safeParse(raw);
      if (!result.success || (result.data.number !== undefined && result.data.number !== link.number)) {
        return refuse("cannot-read", repo);
      }
      issue = result.data;
      for (const page of pages) {
        if (comments.length >= issue.comments || issueTextBudget(issue, comments).full) break;
        const parsed = pageSchema.safeParse(await read(page));
        if (!parsed.success) return refuse("cannot-read", repo);
        comments.push(...parsed.data.slice(0, issue.comments - comments.length));
        if (parsed.data.length < commentsPerPage) break;
      }
    } catch (error) {
      // Never propagate transport diagnostics, JSON snippets or schema errors.
      if (expired || (error instanceof ReadFailure && error.reason === "timed-out")) {
        if (!issue) return refuse("timed-out");
        stopped = "time";
      } else if (issue && error instanceof ResponseLimit) {
        stopped = "size";
      } else {
        return refuse(error instanceof ReadFailure ? error.reason : "cannot-read", repo);
      }
    } finally {
      clearTimeout(timer);
      controller.abort();
    }

    if (!issue) return refuse("cannot-read", repo);
    const { documents, commentsKept, cut } = renderIssue(issue, comments, stopped);
    const meta = {
      title: issue.title, link: `https://github.com/${link.owner}/${link.repo}/issues/${link.number}`,
      commentCount: issue.comments, commentsKept, cut,
    };
    const stored = await ctx.runMutation(internal.githubSources.storeIssue, {
      brandId, repo, issueNumber: link.number,
      documents: documents.map((document, i) => i === 0 ? { ...document, meta } : document),
    });
    if (!stored.ok) return stored;
    return { ...stored, repo, issueNumber: link.number, title: issue.title, commentCount: issue.comments, commentsKept, cut };
  },
});
