import { segmentMarkdown } from "./corpusExtract";

type IssueLink = { owner: string; repo: string; number: number };

// Match the original characters. URL normalization would hide credentials,
// default ports, dot segments, backslashes and embedded control characters.
export function parseIssueUrl(input: string): IssueLink | { reason: "not-an-issue-link" } {
  const match = /^https:\/\/github\.com\/([a-zA-Z0-9-]{1,39})\/([a-zA-Z0-9._-]{1,100})\/issues\/([1-9][0-9]{0,8})\/?(?:#[^\s]*)?$/.exec(input);
  if (!match || /^-|--|-$/.test(match[1]) || /^\.{1,2}$/.test(match[2])) {
    return { reason: "not-an-issue-link" };
  }
  return { owner: match[1], repo: match[2], number: Number(match[3]) };
}

export const commentsPerPage = 25;
const pageCount = 4;
export const maxComments = commentsPerPage * pageCount;
export const maxTextBytes = 400 * 1024;

export function issueRequests({ owner, repo, number }: IssueLink) {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${encodeURIComponent(number)}`;
  // GitHub returns issue comments in ascending ID order.
  return [base, ...Array.from({ length: pageCount }, (_, i) =>
    `${base}/comments?per_page=${commentsPerPage}&page=${i + 1}`)];
}

export type IssueComment = {
  body: string | null;
  user: { login: string } | null;
  created_at: string;
};
export type Issue = IssueComment & { title: string; comments: number };
export type Cut = { by: "time" | "comments" | "size"; commentsLeftOut: number };

// Reuse the same budget when deciding whether to request another page and
// when rendering. Only complete comments can be included.
export function issueTextBudget(issue: Issue, comments: IssueComment[]) {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(issue.body ?? "");
  let remaining = maxTextBytes - bytes.length;
  let kept = 0;
  for (const comment of comments.slice(0, maxComments)) {
    const size = encoder.encode(comment.body ?? "").length;
    if (size > remaining) break;
    remaining -= size;
    kept++;
  }
  return {
    kept,
    full: bytes.length > maxTextBytes || (kept < issue.comments &&
      (remaining <= 0 || kept < Math.min(comments.length, maxComments))),
  };
}

export function renderIssue(issue: Issue, comments: IssueComment[], stopped?: "time" | "size") {
  const { kept: commentsKept, full } = issueTextBudget(issue, comments);
  const cut: Cut | null = full || commentsKept < issue.comments
    ? { by: full ? "size" : stopped ?? "comments", commentsLeftOut: issue.comments - commentsKept }
    : null;
  const documents = [issue, ...comments.slice(0, commentsKept)].map((item, index) => {
    const text = item.body ?? "";
    // Keep the original for the shared secret scan. Streaming decode leaves
    // any incomplete trailing code point out of the stored passages.
    const kept = !index && full
      ? new TextDecoder().decode(new TextEncoder().encode(text).subarray(0, maxTextBytes), { stream: true })
      : text;
    const name = index ? `Comment ${index}` : "Issue body";
    const label = `${name} by ${item.user?.login ?? "deleted user"} on ${item.created_at.slice(0, 10)}`;
    return {
      name, kind: "md" as const, text,
      excerpts: segmentMarkdown(kept, label).map(({ text, provenance }) => ({ text, provenance })),
    };
  });
  return { documents, commentsKept, cut };
}
