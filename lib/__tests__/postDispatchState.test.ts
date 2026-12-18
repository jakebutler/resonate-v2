import { expect, it } from "vitest";
import {
  dispatchClass,
  isUnsent,
  allowedTransition,
  type DispatchEvidence,
} from "../postDispatchState";

function evidence(patch: Partial<DispatchEvidence> = {}): DispatchEvidence {
  return {
    post: { status: "draft", channelId: "linkedin" },
    intents: [],
    latestIntent: null,
    attempts: [],
    providerStates: [],
    reservations: [],
    claims: [],
    ...patch,
  };
}
const withdrawal = {
  providerId: "buffer",
  status: "removed",
  providerPostId: "first",
};
const receipt = {
  providerId: "buffer",
  status: "success",
  providerPostId: "first",
};
const pending = { status: "pending", providerId: "buffer" };
const scenarios: Record<string, Partial<DispatchEvidence>[]> = {
  unknown: [
    { attempts: [pending] },
    { attempts: [{ ...pending, status: "ambiguous" }] },
    { claims: [{ status: "uncertain" }] },
    { providerStates: [{ status: "needs-review" }] },
  ],
  "in-flight": [
    { intents: [{ activeBufferClaimKey: "active" }, {}], latestIntent: {} },
    { claims: [{ status: "active" }] },
    ...["blogSyncPending", "blogExportClaimKey"].map((key) => ({
      post: { status: "draft", channelId: "corvo-blog", [key]: "active" },
    })),
  ],
  withdrawn: ["cancelled", "removed"].map((status) => ({
    providerStates: [{ ...withdrawal, status }],
    attempts: [receipt],
  })),
  sent: [
    { attempts: [receipt] },
    { attempts: [{ providerId: "github-pr", status: "success" }] },
    { attempts: [{ ...receipt, status: "permanent-failure" }] },
    { manualReceipt: true },
    { post: { status: "draft", channelId: "corvo-blog", prUrl: "pr" } },
    { claims: [{ status: "confirmed" }] },
    { reservations: [{ status: "consumed" }] },
    ...[
      "submitted",
      "queued",
      "publishing",
      "published",
      "provider-draft",
      "cancel-requested",
      "cancel-intent-recorded",
      "cancelled",
      "removed",
    ].map((status) => ({ providerStates: [{ status }] })),
    ...["prUrl", "publishedUrl", "providerPostId"].map((key) => ({
      providerStates: [{ status: "not-submitted", [key]: "id" }],
    })),
  ],
  reserved: [{ reservations: [{ status: "reserved" }] }],
  simulated: [
    { attempts: [{ status: "success", providerId: "mock" }] },
    { providerStates: [{ status: "submitted", simulated: true }] },
  ],
  failed: ["permanent-failure", "retryable-failure", "unavailable"].map(
    (status) => ({ attempts: [{ status, providerId: "buffer" }] }),
  ),
  inconsistent: [{ post: { status: "submitted", channelId: "linkedin" } }],
  unsent: [{}, { providerStates: [{ status: "not-submitted" }] }],
};
for (const [name, cases] of Object.entries(scenarios)) {
  it.each(cases.map((patch, i) => [i, patch] as const))(
    name + " case %i is independent of dates",
    (_, patch) => {
      const base = evidence(patch);
      for (const postDate of [true, false])
        for (const intentDate of [true, false]) {
          const latestIntent = {
            ...base.latestIntent,
            scheduledDate: intentDate ? "2026-12-18" : undefined,
          };
          const item = {
            ...base,
            post: {
              ...base.post,
              scheduledDate: postDate ? "2026-12-18" : undefined,
            },
            intents: [...base.intents, latestIntent],
            latestIntent,
          };
          expect(dispatchClass(item)).toBe(name);
          expect(isUnsent(item)).toBe(name === "unsent");
        }
    },
  );
}

it("uses class precedence and respects competing evidence", () => {
  const combinations: [string, Partial<DispatchEvidence>][] = [
    ["unknown", { claims: [{ status: "active" }, { status: "uncertain" }] }],
    [
      "in-flight",
      { providerStates: [withdrawal], claims: [{ status: "active" }] },
    ],
    ["withdrawn", { providerStates: [withdrawal], attempts: [receipt] }],
    ["sent", { attempts: [receipt], reservations: [{ status: "reserved" }] }],
    [
      "reserved",
      {
        reservations: [{ status: "reserved" }],
        attempts: [{ ...receipt, providerId: "mock" }],
      },
    ],
    [
      "simulated",
      {
        providerStates: [{ status: "submitted", simulated: true }],
        attempts: [{ ...pending, status: "unavailable" }],
      },
    ],
    [
      "failed",
      {
        post: { status: "submitted", channelId: "linkedin" },
        attempts: [{ ...pending, status: "unavailable" }],
      },
    ],
    ["inconsistent", { post: { status: "submitted", channelId: "linkedin" } }],
  ];
  for (const [name, patch] of combinations)
    expect(dispatchClass(evidence(patch))).toBe(name);
  for (const patch of [
    { attempts: [{ ...receipt, providerPostId: "second" }] },
    { attempts: [{ ...receipt, providerId: "github-pr" }] },
    { manualReceipt: true },
    { post: { channelId: "linkedin", status: "draft", prUrl: "pr" } },
    { reservations: [{ status: "consumed" }] },
    { claims: [{ status: "confirmed" }] },
    {
      providerStates: [
        withdrawal,
        { ...withdrawal, publishedUrl: "published" },
      ],
    },
    { providerStates: [{ ...withdrawal, providerId: "github-pr" }] },
  ])
    expect(
      dispatchClass(evidence({ providerStates: [withdrawal], ...patch })),
    ).toBe("sent");
});
it("intersects class and placement rules for every transition", () => {
  const changes = [
    "edit-text",
    "change-date",
    "unapprove",
    "change-account",
    "add-to-calendar",
    "place",
    "clean-text",
  ] as const;
  const counts: Record<string, number> = {
    unsent: 7,
    failed: 4,
    simulated: 4,
    reserved: 3,
    withdrawn: 2,
  };
  for (const [name, cases] of Object.entries(scenarios)) {
    for (const unplaced of [true, false]) {
      const e = evidence(cases[0]);
      if (unplaced) e.latestIntent = { placement: "unplaced" };
      for (const [i, change] of changes.entries()) {
        const allowed =
          i < (counts[name] ?? 0) &&
          (unplaced
            ? change === "place" || change === "edit-text"
            : change !== "place");
        expect(
          allowedTransition(change, e).allowed,
          name + " " + change + " " + unplaced,
        ).toBe(allowed);
      }
    }
  }
});
it("limits the article date exception to the original PR on the latest intent", () => {
  const post = {
    channelId: "corvo-blog",
    status: "pr-created",
    prUrl: "pr",
    branchName: "topic",
    blogPrStatus: "open",
  };
  const state = {
    intentId: "current",
    providerId: "github-pr",
    status: "submitted",
    prUrl: "pr",
    lastAttemptId: "a",
  };
  const attempt = {
    _id: "a",
    intentId: "current",
    providerId: "github-pr",
    status: "success",
    idempotencyKey: "github-pr:current:topic",
  };
  const e = evidence({
    post,
    latestIntent: { _id: "current" },
    providerStates: [state],
    attempts: [attempt],
  });
  expect(allowedTransition("change-article-pr-date", e).allowed).toBe(true);
  for (const change of ["change-date", "edit-text"] as const)
    expect(allowedTransition(change, e).allowed).toBe(false);
  for (const patch of [
    { post: { ...post, prUrl: undefined } },
    { post: { ...post, branchName: undefined } },
    { post: { ...post, blogPrStatus: "merged" } },
    { post: { ...post, blogPrStatus: "closed" } },
    { post: { ...post, blogSyncPending: "active" } },
    { post: { ...post, blogExportClaimKey: "active" } },
    { latestIntent: { _id: "other" } },
    { providerStates: [{ ...state, prUrl: "other" }] },
    { intents: [{ activeBufferClaimKey: "active" }] },
    { attempts: [attempt, receipt] },
    { attempts: [{ ...attempt, idempotencyKey: "other" }] },
    { attempts: [pending] },
    { manualReceipt: true },
    { claims: [{ status: "confirmed" }] },
    { reservations: [{ status: "consumed" }] },
  ]) {
    expect(
      allowedTransition("change-article-pr-date", { ...e, ...patch }).allowed,
    ).toBe(false);
  }
});

it("a previous simulation does not lock a definitively failed real send", () => {
  const attempts = [
    { providerId: "mock", status: "success", providerPostId: "mock-id" },
    { providerId: "buffer", status: "permanent-failure" },
  ];
  expect(dispatchClass(evidence({attempts, post:{status:"failed",channelId:"linkedin"}}))).toBe("failed");
  expect(dispatchClass(evidence({attempts:[...attempts,pending]}))).toBe("unknown");
});
