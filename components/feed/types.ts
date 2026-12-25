import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type Overview = FunctionReturnType<typeof api.feed.overview>;
export type FeedRow = Overview["items"][number];
export type Article = Overview["articles"][number];
export type PostRow = Extract<FeedRow, { kind: "post" }>;
export type BrandId = "corvo" | "personal" | "lower-db" | "freshproof";
/** The owner chooses which articles may be suggested here, and has not chosen any. An older server knows of no such choice. */
export const nothingMarked = ({ marks }: Overview) => Boolean(marks?.length) && !marks!.some(({ marked }) => marked);
