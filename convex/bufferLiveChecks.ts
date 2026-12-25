// Shared by the query and Node action. Never return the configured values.
export function bufferLiveChecks() {
  return {
    live: process.env.BUFFER_LIVE_SUBMISSION === "approved",
    validation: ["approved", "true", "1"].includes(
      (process.env.LIVE_PROVIDER_VALIDATION_APPROVED ?? "").trim().toLowerCase(),
    ),
    credentials: Boolean(process.env.BUFFER_API_KEY?.trim()),
  };
}

/** Posts that were confirmed while Buffer was full go there by themselves. The operator turns this on. */
export const topUpsOn = () => process.env.BUFFER_TOP_UPS?.trim() === "on";

export const liveRefusals = {
  live: "Live sending is turned off.",
  validation: "Live sending has not been approved.",
  credentials: "The Buffer key is missing.",
};

export function bufferLiveRefusal(checks = bufferLiveChecks()) {
  if (!checks.live) return liveRefusals.live;
  if (!checks.validation) return liveRefusals.validation;
  if (!checks.credentials) return liveRefusals.credentials;
}

export function bufferWaitUntil(control: { backoffUntil?: number } | null) {
  const until = control?.backoffUntil;
  return until !== undefined && until > Date.now() ? until : undefined;
}
