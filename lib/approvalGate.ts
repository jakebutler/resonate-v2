/**
 * The ADR 0002 approval-gate ladder, as one pure function. This is the app's
 * central submission invariant: routable → approved → scheduled → fingerprint
 * unchanged. The Convex submit paths and the lib/domain domain-model check all
 * delegate here so the tested copy IS the copy that runs.
 *
 * Returns null when eligible, otherwise the human-readable reason.
 */
type SubmissionFacts = {
  routable: boolean;
  approvalState: string;
  scheduledDate?: string | null;
  contentFingerprint: string;
  currentFingerprint: string;
};

export function submissionChecks(input: SubmissionFacts) {
  return {
    route: input.routable ? null : "Channel is not routable.",
    approval: input.approvalState === "approved" ? null : "Post is not approved.",
    date: input.scheduledDate ? null : "Scheduled date is required.",
    version: input.contentFingerprint === input.currentFingerprint
      ? null : "Content changed after approval.",
  };
}

export function providerSubmissionIneligibilityReason(input: SubmissionFacts): string | null {
  const checks = submissionChecks(input);
  return checks.route ?? checks.approval ?? checks.date ?? checks.version;
}
