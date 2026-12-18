import type { Doc } from "@/convex/_generated/dataModel";
export const SETUP_STEPS = ["basics", "sources", "outline", "drafts", "schedule"] as const;
export type SetupStep = typeof SETUP_STEPS[number] | "done";
export const SETUP_LABELS = { basics: "Basics", sources: "Sources", outline: "Outline", drafts: "Drafts", schedule: "Schedule", done: "Done" };
export type SetupVoice = { state: "not-set-up" } | { state: "chosen"; name: string; version: number };
export type SetupBasics = { format?: import("@/lib/seriesFormat").SeriesFormat; title: string; brandId: Doc<"postSeries">["brandId"]; partCount: number; brandLocked: boolean; partCountLocked: boolean };
export type SeriesSetupData = { series: Doc<"postSeries">; campaignId: NonNullable<Doc<"postSeries">["campaignId"]>; step: SetupStep; basics: SetupBasics; voice: SetupVoice; modelActionsDisabled: boolean; account: { name: string; channelId: string } | null };
export type SetupStepProps = { setup: SeriesSetupData; onNext: () => Promise<void>; onBack: () => Promise<void>; modelActionsDisabled: boolean };
export function voiceHref(brandId: string, seriesId?: string) {
  return `/settings/voice?brand=${brandId}&return=${encodeURIComponent(`/series/new${seriesId ? `?id=${seriesId}` : ""}`)}`;
}
