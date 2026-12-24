import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type Overview = FunctionReturnType<typeof api.feed.overview>;
export type FeedRow = Overview["items"][number];
export type Article = Overview["articles"][number];
export type PostRow = Extract<FeedRow, { kind: "post" }>;
export type BrandId = "corvo" | "personal" | "lower-db" | "freshproof";
