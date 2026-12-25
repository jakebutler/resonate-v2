"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAction, useConvexAuth, useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { writingFailure } from "@/lib/feed/refusal";

/** What the writing form opens with. */
export type WriteRequest = {
  articleId?: string; day?: string; picked?: string; ideaId?: string; note?: string;
  /** The posts on the owner's other account that it goes together with. */
  goesWith?: string[];
  /** Something else was chosen since the last answer, so what was said then does not go for this. */
  changed?: boolean;
};
type Stored = FunctionReturnType<typeof api.articlePosts.orders>[number];
type Args = FunctionArgs<typeof api.articlePosts.write>;
export type Order = {
  args: Args;
  title: string;
  /** The form it belongs to, while this page is open. */
  from?: WriteRequest;
  /** The failed ones it was filled in from. They are kept until the server has this one. */
  instead?: string[];
  /** What the form held when it was closed, if that is not what was ordered, and the article it was about by then. */
  left?: WriteRequest; leftTitle?: string;
};
/** A form that was closed with a note in it that nothing was ordered with. Only this page knows it. */
type Unsent = { state: "unsent"; args: Pick<Args, "brandId" | "requestId">; title: string; from: WriteRequest; left: WriteRequest };
export type Job = Unsent | Order & (
  | { state: "writing" }
  | { state: "unclear" | "failed"; problem: string }
  | { state: "written"; postId: string; dated: boolean });

const replacedBy = (job: Job) => (job.state === "unsent" ? [] : job.instead ?? []);
const over = ({ state }: Job) => state === "written" || state === "failed";
/** An order as it is known here, with what the server says came of it. */
const withAnswer = (job: Job, there?: Stored): Job =>
  (!there || job.state === "unsent" || over(job) ? job : { ...there, args: job.args, from: job.from, instead: job.instead });
const same = (id: string) => ({ args }: { args: { requestId: string } }) => args.requestId === id;
/** Everything that was filled in for an order. */
const ordered = ({ args: { articleId, day = "", start, note, goesWith } }: Order): WriteRequest => ({
  articleId, day, note, goesWith,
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
  const [given, setGiven] = useState<Job[]>([]);
  if (Array.isArray(answer) && answer !== stored) {
    setStored(answer);
    // Another tab can close it, and then the server does not tell it any more. It is still what came of it.
    setGiven((old) => old.map((job) => {
      const now = withAnswer(job, answer.find(same(job.args.requestId)));
      return over(now) ? now : job;
    }));
  }
  const [closed, setClosed] = useState<string[]>([]);
  const told = useRef(new Set<string>());
  useEffect(() => {
    const replaced = given.filter(({ args }) => stored.some(same(args.requestId))).flatMap(replacedBy);
    for (const requestId of [...closed, ...replaced]) if (!told.current.has(requestId)) {
      told.current.add(requestId);
      // Not worth a word. Should it go wrong, the notice is there again next time.
      close({ requestId }).catch(() => {});
    }
  }, [closed, given, stored, close]);

  const gone = [...closed, ...given.flatMap(replacedBy)];
  const unordered: Job[] = [
    ...given.map((job) => withAnswer(job, stored.find(same(job.args.requestId)))),
    ...stored.filter(({ args }) => !given.some(same(args.requestId))),
  ].filter(({ args }) => !gone.includes(args.requestId));
  // Two notices can look alike, so each keeps the place where it first was.
  const [places, setPlaces] = useState<string[]>([]);
  const added = unordered.map(({ args }) => args.requestId).filter((id) => !places.includes(id));
  if (added.length) setPlaces([...places, ...added]);
  const place = (job: Job) => places.indexOf(job.args.requestId);
  const jobs = unordered.sort((a, b) => place(a) - place(b));

  const put = (old: Job[], job: Job) => [...old.filter((other) => !same(job.args.requestId)(other)), job];
  /** Once it is known what came of an order, a lost answer does not change that. */
  const tell = (job: Job) => setGiven((old) => (old.some((other) => same(job.args.requestId)(other) && over(other)) ? old : put(old, job)));
  /** Only for what the owner has read or lets go of: a note that was typed goes with it. */
  const forget = (...done: Job[]) => {
    const orders = done.filter(({ state }) => state !== "unsent");
    if (orders.length) setClosed((old) => [...old, ...orders.flatMap((job) => [job.args.requestId, ...replacedBy(job)])]);
    if (orders.length < done.length) setGiven((old) => old.filter((job) => job.state !== "unsent" || !done.some(same(job.args.requestId))));
  };
  async function start({ args, title, from, instead = [] }: Order) {
    // The same form once more takes the place of its last try.
    const last = jobs.filter((job) => from && job.from === from);
    const before = places.findIndex((id) => last.some(same(id)));
    if (before >= 0) setPlaces(places.map((id, index) => (index === before ? args.requestId : id)));
    forget(...last.filter(({ state }) => state === "unsent"));
    const order = { args, title, from, instead: [...instead, ...last.filter(({ state }) => state === "failed").flatMap((job) => [job.args.requestId, ...replacedBy(job)])] };
    tell({ ...order, state: "writing" });
    try {
      tell({ ...order, state: "written", ...await write(args) });
    } catch (error) {
      tell({ ...order, ...writingFailure(error) });
    }
  }
  /** Puts what was not written back into a form, with what was said about it. */
  function reopen(job: Job) {
    const from = job.state === "unsent" ? { ...job.left } : { ...(job.left ?? ordered(job)) };
    setGiven((old) => put(old, { ...job, from }));
    return from;
  }
  /** A form is closed. What was ordered in it goes on. What it held is kept, once there is a note in it or an order. */
  function leave(from: WriteRequest, left: WriteRequest, brandId: Args["brandId"], title: string) {
    const own = jobs.find((job) => job.from === from);
    if (own?.state === "unsent" && !left.note?.trim()) forget(own);
    else if (own) setGiven((old) => old.map((job) => (same(own.args.requestId)(job) ? { ...job, left, ...(job.state === "unsent" ? { title } : { leftTitle: title }) } : job)));
    else if (left.note?.trim()) setGiven((old) => put(old, { state: "unsent", args: { brandId, requestId: crypto.randomUUID() }, title, from, left }));
  }
  return { jobs, start, forget, reopen, leave };
}
