"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAction, useConvexAuth, useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { writingFailure } from "@/lib/feed/refusal";

/** What the writing form opens with. */
export type WriteRequest = { articleId?: string; day?: string; picked?: string; ideaId?: string; note?: string };
type Stored = FunctionReturnType<typeof api.articlePosts.orders>[number];
export type Order = {
  args: FunctionArgs<typeof api.articlePosts.write>;
  title: string;
  /** The form it belongs to, while this page is open. */
  from?: WriteRequest;
};
export type Job = Order & (
  | { state: "writing" }
  | { state: "unclear" | "failed"; problem: string }
  | { state: "written"; postId: string; dated: boolean });

const over = ({ state }: Job) => state === "written" || state === "failed";
/** Everything that was filled in for an order. */
const filled = ({ args: { articleId, day = "", start, note } }: Order): WriteRequest => ({
  articleId, day, note,
  ...(start.kind === "idea" ? { picked: "idea", ideaId: start.ideaId } : { picked: start.kind === "article" ? `article:${start.articleId}` : `section:${start.key}` }),
});

/**
 * The drafts that were ordered, until the owner has dealt with what came of
 * them. They belong to the page, because writing takes longer than a form stays
 * open. The server keeps them too, so a lost answer comes in after all, and
 * loading the page again loses nothing. Repeating an order finds the same draft.
 * A new one is paid for again.
 */
export function useWriting(refreshKey: number) {
  const { isAuthenticated } = useConvexAuth();
  const write = useAction(api.articlePosts.write);
  const close = useMutation(api.articlePosts.close);
  const queries = useMemo((): RequestForQueries => (isAuthenticated ? { orders: { query: api.articlePosts.orders, args: { refreshKey } } } : {}), [isAuthenticated, refreshKey]);
  const answer = useQueries(queries).orders as Stored[] | Error | undefined;
  const [stored, setStored] = useState<Stored[]>([]);
  if (Array.isArray(answer) && answer !== stored) setStored(answer);
  const [given, setGiven] = useState<Job[]>([]);
  const [closed, setClosed] = useState<string[]>([]);
  const told = useRef(new Set<string>());
  useEffect(() => {
    for (const requestId of closed) if (!told.current.has(requestId)) {
      told.current.add(requestId);
      // Not worth a word. Should it go wrong, the notice is there again next time.
      close({ requestId }).catch(() => {});
    }
  }, [closed, close]);

  const same = (id: string) => ({ args }: Order) => args.requestId === id;
  const jobs: Job[] = [
    ...given.map((job) => {
      const there = stored.find(same(job.args.requestId));
      return !there || over(job) ? job : { ...there, args: job.args, from: job.from };
    }),
    ...stored.filter(({ args }) => !given.some(same(args.requestId))),
  ].filter(({ args }) => !closed.includes(args.requestId));

  const put = (job: Job) => setGiven((old) => [...old.filter((other) => !same(job.args.requestId)(other)), job]);
  const forget = (...done: Job[]) => { if (done.length) setClosed((old) => [...old, ...done.map(({ args }) => args.requestId)]); };
  async function start({ args, title, from }: Order) {
    const order = { args, title, from };
    // The same form once more answers what was said about its last try.
    forget(...jobs.filter((job) => from && job.from === from && job.state === "failed"));
    put({ ...order, state: "writing" });
    try {
      put({ ...order, state: "written", ...await write(args) });
    } catch (error) {
      put({ ...order, ...writingFailure(error) });
    }
  }
  /** Puts an order that failed back into a form, with what was said about it. */
  function reopen(job: Job) {
    const from = filled(job);
    put({ ...job, from });
    return from;
  }
  return { jobs, start, forget, reopen };
}
