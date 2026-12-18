import type { Cut } from "@/lib/githubIssueSource";

export const invalidIssueLink = "That is not a GitHub issue link. It should look like https://github.com/owner/repo/issues/42.";
export const sourceAccessNotice = "You don't have access to one of the sources of this series.";
export const sourceLimitNotice = "These sources are too large to read together. Remove a source or use a shorter one, then try again.";
const attachmentMessages = [sourceAccessNotice, sourceLimitNotice, "A series can draw on up to ten sources."];

// Convex wraps ordinary server Errors. Extract only known interface messages;
// transport diagnostics and arbitrary server strings must never reach the page.
export function sourceErrorCopy(error: unknown) {
  const raw = error instanceof Error ? error.message : "";
  return attachmentMessages.find(message => raw.includes(message)) ?? "The source could not be added. Try again.";
}

export function cutCopy(cut: Cut | null | undefined, commentsKept = 0) {
  if (!cut) return null;
  const n = cut.commentsLeftOut;
  const comments = n === 1 ? "comment was" : "comments were";
  if (cut.by === "comments") return `Only the first ${commentsKept} comments were read. ${n} later ${comments} left out.`;
  if (cut.by === "size") return `This thread is long. The last ${n} ${comments} left out.`;
  return `GitHub was slow. ${n} ${n === 1 ? "comment was" : "comments were"} left out; add the link again to retry.`;
}

export const eligibilityCopy = {
  "local-path": "mentions a file path",
  internal: "internal material",
  "not-accepted": "not accepted",
  secret: "contains a secret",
} as const;
