import type { Id } from "../convex/_generated/dataModel";
import type { ReviewedOutcome } from "./bufferReceipt";

// The browser may display a next action. Mutations derive it again from storage.
export type PublishRecovery = {
  attemptId: Id<"v2PublishAttempts">;
  outcome: ReviewedOutcome | "pending";
  nextAction: "wait" | "refresh" | "settle" | "review" | "inspect" | "hold";
  serverTime: number;
  deadline?: number;
  accountLabel: string;
  organizationId: string;
  channelId: string;
  date: string;
  time: string;
  timezone: string;
  providerPostId?: string;
  checkedAt?: number;
  sentence: string;
};

// Never display provider diagnostics, account identifiers or arbitrary text.
export function stopGuidance(reason?: string) {
  if (/first.?comment/i.test(reason ?? "")) return "Remove the first comment or check whether your plan supports it.";
  if (/queue.*paused/i.test(reason ?? "")) return "Resume this account’s queue in Buffer.";
  if (/queue|capacity|post.?limit/i.test(reason ?? "")) return "Check available queue space in Buffer.";
  if (/date|time has passed|schedule.*past/i.test(reason ?? "")) return "Choose a future date and time.";
  if (/disconnect|reconnect|locked/i.test(reason ?? "")) return "Reconnect or unlock this account in Buffer.";
  if (/image|asset|media|photo/i.test(reason ?? "")) return "Buffer could not use an image. Check the images, then review again.";
  if (/account|channel|destination|organi[sz]ation/i.test(reason ?? "")) return "Check the LinkedIn account in Connections.";
  if (/approval|changed|version/i.test(reason ?? "")) return "Check the latest post and schedule.";
  return "Check the post and account, then review again.";
}
