"use client";
import { useEffect, useMemo, useState } from "react";
import { useConvexAuth, useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { posts } from "@/lib/feed/words";
import { cn } from "@/lib/utils";

type Waiting = FunctionReturnType<typeof api.feedWatch.waiting>;
/** One change is often followed by another. */
const QUIET_MS = 5_000;
/** Counting reads every post of an account, so it does not follow every single change. */
const REST_MS = 60_000;

/** How many posts wait for this person on each account, or undefined while that is not known. It must never break a page. */
export function useWaiting() {
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo((): RequestForQueries => (isAuthenticated ? { waiting: { query: api.feedWatch.waiting, args: {} } } : {}), [isAuthenticated]);
  const { waiting } = useQueries(queries) as { waiting?: Waiting | Error };
  return Array.isArray(waiting) ? waiting : undefined;
}

/** Has the server count again once something changed since the last time. */
function useFreshCount(old: Waiting) {
  const count = useMutation(api.feedWatch.count);
  const [asked, setAsked] = useState(0);
  const brands = old.map(({ brandId }) => brandId).join(" ");
  useEffect(() => {
    if (!brands) return;
    let timer: number | undefined;
    const wait = () => {
      window.clearTimeout(timer);
      // Nobody reads the menu of a hidden tab.
      if (!document.hidden) timer = window.setTimeout(ask, Math.max(QUIET_MS, asked + REST_MS - Date.now()));
    };
    const ask = () => {
      // From the moment of asking, so that coming back to the tab does not ask again while the first answer is on its way.
      setAsked(Date.now());
      const { timeZone: timezone } = Intl.DateTimeFormat().resolvedOptions();
      void Promise.allSettled((brands.split(" ") as Waiting[number]["brandId"][]).map((brandId) => count({ brandId, timezone, onlyIfOld: true })));
    };
    wait();
    document.addEventListener("visibilitychange", wait);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", wait); };
  }, [brands, asked, count]);
}

/** The count beside Queue in the menu. It fades while it is being counted again. */
export function QueueCount() {
  const accounts = useWaiting() ?? [];
  const old = accounts.filter((account) => account.old);
  useFreshCount(old);
  const count = accounts.reduce((sum, account) => sum + account.waiting, 0);
  if (!count) return null;
  return <>
    <span aria-hidden="true" className={cn("ml-1.5 inline-flex min-w-5 justify-center rounded-full px-1.5 text-rs-xs font-semibold tabular-nums",
      old.length ? "bg-rs-sunken text-rs-ink-muted" : "bg-rs-attention-soft text-rs-attention")}>{count > 99 ? "99+" : count}</span>
    <span className="sr-only">{old.length ? " (counting again)" : ` (${posts(count)} ${count === 1 ? "needs" : "need"} you)`}</span>
  </>;
}
