import { registerSyncFixture, type SyncFixture } from "./registry";

export type DestinationRefreshHoldFixture = Record<never, never>;

registerSyncFixture<DestinationRefreshHoldFixture>(
  "destination-refresh-hold",
  () => {
    const post = {
      _id: "fixture-social",
      userId: "fixture-editor",
      brandId: "corvo",
      channelId: "linkedin",
      platformId: "linkedin",
      title: "Reviewed destination fixture",
      content: "Exact reviewed copy with no provider submission.",
      approvalState: "approved",
      status: "scheduled",
      scheduledDate: "2030-10-07",
      scheduledTime: "09:00",
      timezone: "America/Los_Angeles",
      createdAt: 1,
      updatedAt: 1,
    };
    const destination = {
      channelId: "fixture-page",
      organizationId: "fixture-org",
      displayName: "Fixture Company",
      handle: "corvo-labs-us",
      accountType: "page",
      disconnected: false,
      locked: false,
      queuePaused: false,
      flagsVerified: true,
      checkedAt: Date.now(),
      firstComment: {
        value: "unknown",
        source: "unknown",
        checkedAt: Date.now(),
        evidence: "Unknown fixture plan",
      },
    };
    const readiness = () => ({ ready: false, route: { kind: "brand-route" }, checks: [{ id: "account", result: "unknown", sentence: "The last account check did not finish successfully.", fix: { kind: "action", target: "bufferLive.refreshPostDestination" } }] });
    return {
      handlers: {
        action: (path) => { if (path === "prepareForPublish:prepareForPublish") return readiness(); throw new Error(`Unexpected refresh action: ${path}`); },
        value: (path) => {
          if (path === "publishing:listBrands")
            return [{ brandId: "corvo", name: "Corvo Labs" }];
          if (path === "series:list") return [];
          if (path === "publishing:listCalendarItems")
            return [
              {
                route: { kind: "brand-route" },
                post,
                intent: {
                  _id: "fixture-intent",
                  scheduledDate: post.scheduledDate,
                  scheduledTime: post.scheduledTime,
                  timezone: post.timezone,
                },
                providerState: { status: "not-submitted" },
                attemptCount: 0,
              },
            ];
          if (path === "publishing:getPostById") return post;
          if (path === "publishReadiness:getPublishReadiness") return readiness();
          if (path === "publishing:getPostAuditTrail")
            return { attempts: [], auditEvents: [] };
          if (path === "publishing:bufferLiveSubmissionEnabled")
            return { enabled: true };
          if (path === "bufferDestinations:get")
            return {
              destination,
              error: "Connection lookup failed; refresh Connections.",
            };
          return null;
        },
      },
    } satisfies SyncFixture<DestinationRefreshHoldFixture>;
  },
);
