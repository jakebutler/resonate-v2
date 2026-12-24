import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Existing hourly job: refreshes oldest active receipts under a bounded request budget.
crons.hourly(
  "refresh-buffer-statuses",
  { minuteUTC: 15 },
  internal.bufferLive.refreshSubmittedStatuses
);

// Tells people about posts that went wrong, and about their week on Monday.
// Runs after the check above, so it knows what Buffer just sent.
crons.hourly("watch-feeds", { minuteUTC: 25 }, internal.feedWatch.run, {});

// Reads what was really published on LinkedIn, for accounts the operator linked.
// Kept away from the status check at :15 because the two share one Buffer lock.
crons.daily(
  "import-linkedin-history",
  { hourUTC: 12, minuteUTC: 40 },
  internal.linkedInImport.runDaily,
  {}
);

// A3: weekly answer-engine visibility runs. The batch itself is fail-closed —
// without the runtime kill switch or gateway credentials it exits with an
// explicit outcome instead of spending anything.
crons.weekly(
  "aeo-answer-engine-runs",
  { dayOfWeek: "monday", hourUTC: 17, minuteUTC: 35 },
  internal.answerEngine.runAnswerEngineBatch,
  {}
);

// A5: weekly suggested-competitor discovery, alongside the answer-engine
// cycle. Fail-closed like the answer-engine batch: disabled without the
// runtime kill switch, and explicit (never silent) about missing credentials
// or a refused budget.
crons.weekly(
  "aeo-competitor-discovery",
  { dayOfWeek: "monday", hourUTC: 17, minuteUTC: 50 },
  internal.competitorSuggestions.runDiscoveryBatch,
  {}
);

export default crons;
