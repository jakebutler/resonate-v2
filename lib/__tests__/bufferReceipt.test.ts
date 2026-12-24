import { expect, it, vi } from "vitest";
import { verifyBufferReceipt } from "../bufferReceipt";
import { bufferProviderAdapter } from "../providerAdapters";
import { destinationIdentity } from "../bufferContracts";

const dueAt = "2035-09-03T21:30:00.000Z";
const account = { organizationId: "org", channelId: "page" };
const expected = { ...account, dueAt, id: "real" };
const receipt = { id: "real", channelId: "page", dueAt, status: "scheduled" };
const destination = {
  ...account,
  handle: "corvo-labs-us",
  displayName: "Company",
  accountType: "page",
  checkedAt: Date.now(),
  flagsVerified: true,
  locked: false,
  disconnected: false,
  queuePaused: false,
  firstComment: {
    value: "unknown" as const,
    source: "unknown" as const,
    checkedAt: 0,
    evidence: "",
  },
};

it.each([
  ["scheduled", "scheduled"],
  ["sending", "scheduled"],
  ["sent", "scheduled"],
  ["draft", "held-as-draft"],
  ["needs_approval", "held-as-draft"],
  ["unexpected", "unknown"],
  ["error", "unknown"],
])("verifies actual Buffer status %s", (status, outcome) => {
  expect(verifyBufferReceipt({ ...receipt, status }, expected)).toBe(outcome);
});

it("requires a real id, exact account, explicit UTC instant and complete evidence", () => {
  for (const patch of [
    { id: "" },
    { id: " " },
    { id: "wrong" },
    { id: undefined },
    { id: "mock-123" },
    { dueAt: "2035-09-03T21:30:00" },
    { dueAt: "2035-09-03T21:30:00.001Z" },
    { dueAt: undefined },
    { channelId: undefined },
    { channelId: "wrong" },
    { status: undefined },
  ])
    expect(verifyBufferReceipt({ ...receipt, ...patch }, expected)).toBe("unknown");
  expect(verifyBufferReceipt({ ...receipt, id: "mock-123" }, { ...expected, id: "mock-123" })).toBe(
    "unknown",
  );
  expect(verifyBufferReceipt(receipt, { ...expected, organizationId: "" })).toBe("unknown");
  expect(verifyBufferReceipt({ ...receipt, dueAt: "2035-09-03T14:30:00-07:00" }, expected)).toBe(
    "scheduled",
  );
});

async function submit(
  post: Record<string, unknown>,
  lookup: unknown = receipt,
  remaining = 4,
  headers?: Record<string, string>,
  /** The whole answer to a send from the older, unreviewed path. */
  unreviewed?: Response,
) {
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    const { query, variables } = JSON.parse(String(init?.body));
    calls.push(query);
    if (query.includes("BufferAccount"))
      return Response.json({ data: { account: { organizations: [{ id: "org" }] } } });
    if (query.includes("BufferChannels"))
      return Response.json({
        data: {
          channels: [
            {
              id: "page",
              organizationId: "org",
              name: destination.handle,
              service: "linkedin",
              isDisconnected: false,
              isLocked: false,
              isQueuePaused: false,
            },
          ],
        },
      });
    if (query.includes("BufferCreatePost"))
      return unreviewed ?? Response.json({ data: { createPost: { post } } }, { headers });
    expect(variables).toEqual({ id: "real" });
    if (lookup instanceof Error) throw lookup;
    return Response.json({ data: { post: lookup } });
  });
  const result = await bufferProviderAdapter.submit(
    {
      postId: "post",
      brandId: "corvo",
      channelId: "linkedin",
      title: "Title",
      content: "Text",
      scheduledDate: "2035-09-03",
      scheduledTime: "14:30",
      timezone: "America/Los_Angeles",
      idempotencyKey: "test",
      expectedDestination: destination,
    },
    {
      route: {
        kind: "brand-route",
        brandId: "corvo",
        channelName: destination.handle,
        routable: true,
        destinationIdentity: destinationIdentity(destination),
      },
      env: { BUFFER_API_KEY: "test", BUFFER_LIVE_SUBMISSION: "approved" },
      liveProviderValidationApproved: true,
      reviewed: !unreviewed,
      fetchImpl,
      requestBudget: { remaining },
    },
  );
  const creates = calls.filter((query) => query.includes("BufferCreatePost"));
  expect(creates).toHaveLength(1);
  expect(creates[0]).toMatch(/post\s*\{[^}]*channelId/);
  return { result, lookups: calls.filter((query) => query.includes("query BufferPost")).length };
}

it("uses one lookup by the returned id for incomplete evidence and records actual values", async () => {
  const actual = { ...receipt, dueAt: "2035-09-03T14:30:00-07:00" };
  for (const partial of [
    { id: "real" },
    { ...receipt, channelId: undefined },
    { ...receipt, dueAt: undefined },
    { ...receipt, status: null },
  ]) {
    expect(await submit(partial, actual)).toMatchObject({
      lookups: 1,
      result: { ok: true, providerPostId: "real", bufferReceipt: actual },
    });
  }
});

it("never looks up contradictory evidence, missing ids or mock ids", async () => {
  for (const patch of [
    { channelId: "other", dueAt: null },
    { dueAt: "later", status: null },
    { status: "mystery", channelId: null },
    { id: "mock-12" },
    { id: undefined },
  ]) {
    expect(await submit({ ...receipt, ...patch })).toMatchObject({
      lookups: 0,
      result: { ok: false, status: "ambiguous" },
    });
  }
});

it("retains an id and uncertainty when lookup is inconclusive, conflicting, exhausted or backed off", async () => {
  for (const lookup of [
    null,
    { ...receipt, id: "wrong" },
    { ...receipt, dueAt: undefined },
    { ...receipt, channelId: "wrong" },
    { ...receipt, status: "draft" },
    new Error("timeout"),
  ]) {
    expect(await submit({ ...receipt, channelId: null }, lookup)).toMatchObject({
      lookups: 1,
      result: { ok: false, status: "ambiguous", providerPostId: "real" },
    });
  }
  for (const response of [
    await submit({ id: "real" }, receipt, 3),
    await submit({ id: "real" }, receipt, 4, { "retry-after": "60" }),
  ]) {
    expect(response).toMatchObject({
      lookups: 0,
      result: { ok: false, status: "ambiguous", providerPostId: "real" },
    });
  }
});

const no = { data: { createPost: { message: "Rejected" } } };
const failed = [{ message: "Something went wrong" }];
it.each([
  ["a limit", { errors: failed }, 429, "retryable-failure"],
  ["no access", { errors: failed }, 401, "permanent-failure"],
  ["a clear no", no, 200, "permanent-failure"],
  ["a clear no that sounds unsure", { data: { createPost: { message: "Unknown channel" } } }, 200, "permanent-failure"],
  ["a request that was not valid", { errors: [{ message: "Unknown field", extensions: { code: "GRAPHQL_VALIDATION_FAILED" } }] }, 200, "permanent-failure"],
  ["a limit inside a normal answer", { errors: [{ message: "Slow down", extensions: { code: "RATE_LIMIT_EXCEEDED" } }] }, 200, "retryable-failure"],
  ["a limit that was hit while it ran", { data: { createPost: null }, errors: [{ message: "Slow down", path: ["createPost"], extensions: { code: "RATE_LIMIT_EXCEEDED" } }] }, 200, "ambiguous"],
  ["a client error from inside the new post", { data: { createPost: null }, errors: [{ message: "Something went wrong", path: ["createPost", "post", "id"] }] }, 400, "ambiguous"],
  ["one refusal among other errors", { errors: [{ message: "a", extensions: { code: "FORBIDDEN" } }, { message: "b" }] }, 200, "ambiguous"],
  ["a refusal beside an answer", { ...no, errors: [{ message: "a", extensions: { code: "FORBIDDEN" } }] }, 200, "ambiguous"],
  ["a clear no beside an error", { ...no, errors: failed }, 200, "ambiguous"],
  ["a no with a post", { data: { createPost: { message: "Rejected", post: { id: null } } } }, 200, "ambiguous"],
  ["a timeout before an answer", { errors: failed }, 408, "ambiguous"],
  ["a server that broke", { errors: failed }, 503, "ambiguous"],
  ["an error on the change", { data: { createPost: null }, errors: [{ message: "timeout", path: ["createPost"] }] }, 200, "ambiguous"],
])("takes only a proven refusal for one: %s", async (_, body, status, outcome) => {
  expect((await submit({}, receipt, 4, undefined, Response.json(body, { status }))).result).toMatchObject({ ok: false, status: outcome });
});
it.each([400, 401, 429, 200])("takes nothing from an answer it cannot read: %i", async (status) => {
  const cut = '{"data":{"createPost":null},"errors":[{"message":"time';
  for (const body of [cut, "", "{}", "<html>"])
    expect((await submit({}, receipt, 4, undefined, new Response(body, { status }))).result).toMatchObject({ ok: false, status: "ambiguous" });
});
