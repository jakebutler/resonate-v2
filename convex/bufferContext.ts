import type { BufferRequestBudget } from "../lib/bufferContracts";
import { bufferLiveChecks } from "./bufferLiveChecks";

/** Server-only provider settings for one Buffer request. Never return this from a function. */
export function bufferAdapterContext(requestBudget?: BufferRequestBudget) {
  return {
    requestBudget,
    env: {
      BUFFER_API_KEY: process.env.BUFFER_API_KEY,
      BUFFER_LIVE_SUBMISSION: process.env.BUFFER_LIVE_SUBMISSION,
      LIVE_PROVIDER_VALIDATION_APPROVED: process.env.LIVE_PROVIDER_VALIDATION_APPROVED,
    },
    liveProviderValidationApproved: bufferLiveChecks().validation,
  };
}
