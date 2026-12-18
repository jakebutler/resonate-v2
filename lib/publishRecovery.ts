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
