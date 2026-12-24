"use client";
import { useMemo } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { posts } from "@/lib/feed/words";

type Waiting = FunctionReturnType<typeof api.feedWatch.waiting>;

/** How many posts wait for this person on each account, or undefined while that is not known. It must never break a page. */
export function useWaiting() {
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo((): RequestForQueries => (isAuthenticated ? { waiting: { query: api.feedWatch.waiting, args: {} } } : {}), [isAuthenticated]);
  const { waiting } = useQueries(queries) as { waiting?: Waiting | Error };
  return Array.isArray(waiting) ? waiting : undefined;
}

/** The count beside Queue in the menu. */
export function QueueCount() {
  const count = (useWaiting() ?? []).reduce((sum, account) => sum + account.waiting, 0);
  if (!count) return null;
  return <>
    <span aria-hidden="true" className="ml-1.5 inline-flex min-w-5 justify-center rounded-full bg-rs-attention-soft px-1.5 text-rs-xs font-semibold text-rs-attention tabular-nums">{count > 99 ? "99+" : count}</span>
    <span className="sr-only">{` (${posts(count)} ${count === 1 ? "needs" : "need"} you)`}</span>
  </>;
}
