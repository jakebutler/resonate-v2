// Only fields read from a Buffer post. Never populate these from create input.
export type BufferReceipt = {
  id?: string;
  channelId?: string;
  dueAt?: string;
  status?: string;
};

type Expected = {
  organizationId: string;
  channelId: string;
  dueAt?: string;
  id?: string;
};

export type DispatchProof = "preflight" | "definitive-rejection";
export type ReviewedOutcome =
  | "cancelled-before-send"
  | "rejected"
  | "unknown"
  | "scheduled"
  | "held-as-draft";

export function bufferReceipt(post: Record<string, unknown> | null): BufferReceipt {
  const receipt: BufferReceipt = {};
  for (const key of ["id", "channelId", "dueAt", "status"] as const) {
    const field = post?.[key];
    // A non-string is malformed evidence, not a missing field to fill in.
    if (field != null) receipt[key] = typeof field === "string" ? field : "";
  }
  return receipt;
}

export function reviewedDeliveryStatus(status?: string) {
  switch (status?.toLowerCase()) {
    case "scheduled":
      return "queued";
    case "sending":
      return "publishing";
    case "sent":
      return "published";
    case "needs_approval":
    case "draft":
      return "provider-draft";
    case "error":
      return "failed";
    default:
      return "needs-review";
  }
}

function instant(value?: string) {
  // Date.parse alone accepts local dates and normalizes invalid calendar days.
  if (
    !value ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3}0*)?(?:Z|[+-]\d\d:\d\d)$/.test(
      value,
    )
  )
    return NaN;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return NaN;
  const day = value.slice(0, 10);
  return new Date(day).toISOString().slice(0, 10) === day ? ms : NaN;
}

function isRealId(id?: string): id is string {
  return !!id && id === id.trim() && !id.startsWith("mock-");
}

export function matchesBufferPost(receipt: BufferReceipt | undefined, expected: Expected) {
  return Boolean(
    isRealId(receipt?.id) &&
    (expected.id === undefined || receipt.id === expected.id) &&
    expected.organizationId.trim() &&
    expected.channelId.trim() &&
    receipt.channelId === expected.channelId &&
    instant(receipt.dueAt) === instant(expected.dueAt),
  );
}

export function verifyBufferReceipt(receipt: BufferReceipt | undefined, expected: Expected) {
  if (!matchesBufferPost(receipt, expected)) return "unknown";
  switch (reviewedDeliveryStatus(receipt?.status)) {
    case "provider-draft":
      return "held-as-draft";
    case "queued":
    case "publishing":
    case "published":
      return "scheduled";
    default:
      return "unknown";
  }
}

export function needsReceiptLookup(receipt: BufferReceipt, expected: Expected) {
  if (!isRealId(receipt.id)) return false;
  if (receipt.channelId !== undefined && receipt.channelId !== expected.channelId) return false;
  if (receipt.dueAt !== undefined && instant(receipt.dueAt) !== instant(expected.dueAt))
    return false;
  if (
    receipt.status !== undefined &&
    ["needs-review", "failed"].includes(reviewedDeliveryStatus(receipt.status))
  )
    return false;
  return (
    receipt.channelId === undefined || receipt.dueAt === undefined || receipt.status === undefined
  );
}
