import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type DraftingData = FunctionReturnType<typeof api.seriesDrafting.getDrafting>;
export type DraftingRefusal = { code: string; message: string };
export const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
export const isAccessRefusal = (code?: string) => !!code && ["source-access-denied", "brand-access-denied", "campaign-not-found"].includes(code);
export function recoveryFor(code: string) {
  return {
    voice: code === "voice-not-chosen" || code === "input-too-large",
    sources: isAccessRefusal(code),
    outline: ["invalid-title", "part-without-passages", "no-usable-passages", "input-too-large", "over-limit"].includes(code),
    retry: ["expired", "interrupted", "stale", "invalid-draft", "drafting-auth-failed", "drafting-failed", "drafting-interrupted"].includes(code),
  };
}
export function draftingRefusal(data: DraftingData, launch?: DraftingRefusal | null) {
  if (isAccessRefusal(data.refusal?.code)) return data.refusal;
  if (data.parts.length) return null;
  if (data.budgetRefusal) return data.budgetRefusal;
  if (launch) return launch;
  if (data.refusal && data.refusal.code !== "already-running") return data.refusal;
  const run = data.latestRun;
  if (!run || run.status === "stored" || data.effectiveRunning) return null;
  return { code: run.reason ?? "expired", message: run.message ?? "Drafting was interrupted. Nothing was saved." };
}
export function saveRefusal(error: unknown) {
  const data = error && typeof error === "object" && "data" in error ? error.data : null;
  const record = data && typeof data === "object" ? data as { code?: string; message?: string } : null;
  return { stale: record?.code === "SAVE_REFUSED_STALE", message: record?.message ??
    (record?.code === "SAVE_REFUSED_STALE" ? "This post changed elsewhere. Reload the saved text before saving." : "This post could not be saved. Try again.") };
}
