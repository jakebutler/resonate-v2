"use client";
import { useState } from "react";
import { useAction } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { api } from "@/convex/_generated/api";
import { writingFailure } from "@/lib/feed/refusal";

/** What the writing form opens with. After a draft failed, that is everything that was filled in. */
export type WriteRequest = { articleId?: string; day?: string; picked?: string; ideaId?: string; note?: string };
export type Order = {
  args: FunctionArgs<typeof api.articlePosts.write>;
  title: string;
  /** The form it was given in, and what that form said. */
  from: WriteRequest; filled: WriteRequest;
};
export type Job = Order & (
  | { state: "writing" }
  | { state: "unclear" | "failed"; problem: string }
  | { state: "written"; postId: string; dated: boolean });

/**
 * The one draft that is being written. It belongs to the page, because writing
 * takes longer than a form stays open. The order is kept exactly as it was
 * given: repeating it finds the same draft, and a new one is paid for again.
 */
export function useWriting() {
  const write = useAction(api.articlePosts.write);
  const [job, setJob] = useState<Job>();
  async function start({ args, title, from, filled }: Order) {
    const order = { args, title, from, filled };
    setJob({ ...order, state: "writing" });
    try {
      const { postId, dated } = await write(args);
      setJob({ ...order, state: "written", postId, dated });
    } catch (error) {
      setJob({ ...order, ...writingFailure(error) });
    }
  }
  return { job, start, forget: () => setJob(undefined) };
}
