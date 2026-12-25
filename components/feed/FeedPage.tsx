"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useConvexAuth, useMutation, useQueries, useQuery, type RequestForQueries } from "convex/react";
import { useWaiting } from "@/components/shell/QueueCount";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { api } from "@/convex/_generated/api";
import { BRANDS } from "@/lib/domain";
import { timeWords, writtenWords } from "@/lib/feed/words";
import { cn } from "@/lib/utils";
import { ArchivedList } from "./ArchivedList";
import { Emails } from "./Emails";
import { FeedAccount, type AccountForm } from "./FeedAccount";
import { FeedAnswer } from "./FeedAnswer";
import { dayId, FeedWeeks } from "./FeedWeeks";
import { FillPanel } from "./FillPanel";
import { JobNotice } from "./JobNotice";
import { MarkedArticles } from "./MarkedArticles";
import { NeedsYou } from "./NeedsYou";
import { PostPanel } from "./PostPanel";
import { PromoteArticles } from "./PromoteArticles";
import { PublishedList } from "./PublishedList";
import type { BrandId, Overview } from "./types";
import { useWriting, type WriteRequest } from "./useWriting";
import { WritePanel } from "./WritePanel";

const REFRESH_MS = 5 * 60_000;
const FILL_WEEKS = 9;
/** The pages first. The personal profile is copied and posted by hand. */
const accounts = [...BRANDS].sort((a, b) => Number(a.id === "personal") - Number(b.id === "personal"));
type OpenPost = { id: string; then?: string[]; note?: string };
const nameOf = (id: string) => (id === "personal" ? "My profile" : accounts.find((account) => account.id === id)?.name);

/** One account's feed, and whether the newest read of it failed. What was read before stays on the page. */
function useOverview(args: { brandId: BrandId; weeks: number; refreshKey: number } | null) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const key = args && `${args.brandId}:${args.weeks}:${args.refreshKey}`;
  const queries = useMemo(
    (): RequestForQueries => (args ? { page: { query: api.feed.overview, args: { ...args, timezone } } } : {}),
    // The key holds every argument.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, timezone],
  );
  const value = useQueries(queries).page as Overview | Error | undefined;
  const failed = value instanceof Error;
  const read = failed ? undefined : value;
  // A refresh, more weeks or a failed read must not blank the page, or throw away a plan that is being made.
  const [kept, setKept] = useState<{ brandId: BrandId; value: Overview }>();
  if (args && read && kept?.value !== read) setKept({ brandId: args.brandId, value: read });
  // The next plan starts from what is true then.
  if (!args && kept) setKept(undefined);
  return { failed, page: read ?? (kept && kept.brandId === args?.brandId ? kept.value : undefined) };
}

export function FeedPage({ initialBrandId, initialSeriesId, showLimits = false }: {
  initialBrandId?: string; initialSeriesId?: string; showLimits?: boolean;
}) {
  const { isAuthenticated } = useConvexAuth();
  const brands = useQuery(api.publishing.listBrands, isAuthenticated ? {} : "skip");
  const mine = accounts.filter(({ id }) => brands?.some((brand) => brand?.brandId === id));
  const [wanted, setWanted] = useState(initialBrandId ?? "corvo");
  const brandId = (mine.find(({ id }) => id === wanted) ?? mine[0])?.id as BrandId | undefined;
  const [seriesId, setSeriesId] = useState(initialSeriesId);
  const [weeks, setWeeks] = useState(3);
  const [plan, setPlan] = useState<{ day?: string }>();
  /** Opens on top of the plan, so looking at a post does not lose it. */
  const [post, setPost] = useState<OpenPost>();
  /** Opens on top of both. A post that is being written goes on without it. */
  const [writing, showForm] = useState<WriteRequest>();
  /** A look at a post that already waits, on top of the form, so that nothing typed there is lost. */
  const [look, setLook] = useState<string>();
  const setWriting = (request?: WriteRequest) => { setLook(undefined); showForm(request); };
  const [refreshKey, setRefreshKey] = useState(0);
  const { jobs, start, forget, reopen, leave } = useWriting(refreshKey);
  const own = writing && jobs.find((job) => job.from === writing);
  // The form that asked for it is still open: its draft takes its place.
  if (own?.state === "written") {
    forget(own);
    setWriting(undefined);
    setPost({ id: own.postId, note: writtenWords({ wanted: own.args.day, dated: own.dated }) });
  }
  const [message, setMessage] = useState<string>();
  const [form, setForm] = useState<AccountForm | undefined>(showLimits ? "limit" : undefined);
  /** Where emails should go, while that is being typed. */
  const [address, setAddress] = useState<string>();
  const messageRef = useRef<HTMLDivElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const planRef = useRef<HTMLHeadingElement>(null);
  const home = () => messageRef.current ?? answerRef.current;
  /** Which version of a post the owner last had in front of them. */
  const [shown, setShown] = useState<Record<string, string>>({});
  const onRead = useCallback((id: string, version: string) => setShown((old) => (old[id] === version ? old : { ...old, [id]: version })), []);
  // Time alone makes the page old. A tab nobody looks at waits until it is opened again.
  useEffect(() => {
    let read = Date.now();
    const refresh = () => {
      if (document.hidden || Date.now() - read < REFRESH_MS - 5_000) return;
      read = Date.now();
      setRefreshKey((key) => key + 1);
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);

  const { page, failed } = useOverview(brandId ? { brandId, weeks, refreshKey } : null);
  const far = useOverview(brandId && (plan || writing) ? { brandId, weeks: FILL_WEEKS, refreshKey } : null);
  // This page and the menu should say the same. Either can be the old one, so the server counts again.
  // Once for every read: two pages that do not agree must not keep each other busy.
  const count = useMutation(api.feedWatch.count);
  const menu = useWaiting()?.find((account) => account.brandId === brandId);
  const differs = Boolean(page && menu && (menu.old || menu.waiting !== page.answer.counts.waiting));
  const read = page && `${brandId} ${page.now}`;
  const counted = useRef<string>(undefined);
  useEffect(() => {
    if (!brandId || !differs || counted.current === read) return;
    counted.current = read;
    count({ brandId, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }).catch(() => {});
  }, [brandId, differs, read, count]);
  const again = <Button size="sm" variant="secondary" onClick={() => setRefreshKey((key) => key + 1)}>Try again</Button>;

  /** Whatever opens next, what was said before is old. A draft that did not work out stays until it is dealt with. */
  const clear = () => {
    setMessage(undefined);
    // Behind something that is open, nobody has seen it yet.
    if (!plan && !post) forget(...jobs.filter(({ state }) => state === "written"));
  };
  const openPlan = (day?: string) => { clear(); setPlan({ day }); };
  const openPost = (id: string, then?: string[]) => { clear(); setPost({ id, then }); };
  const openWriting = (request: WriteRequest) => { clear(); setWriting(request); };
  const switchTo = (id: string) => {
    setWanted(id);
    setSeriesId(undefined);
    setWeeks(3);
    setPlan(undefined);
    setPost(undefined);
    setWriting(undefined);
    setMessage(undefined);
    setForm(undefined);
  };
  /** What became of the drafts whose form is closed. It says whose draft it is when that is not this account. */
  const jobNotices = jobs.filter((job) => job !== own && (!writing || !["failed", "unsent"].includes(job.state))).map((job) => {
    const { brandId: owner, requestId } = job.args;
    const toOwner = () => { if (owner !== brandId) switchTo(owner); };
    return <JobNotice key={requestId} job={job} account={owner === brandId ? undefined : nameOf(owner)} onAgain={() => { if (job.state !== "unsent") void start(job); }} onForget={() => forget(job)} {...(!writing && mine.some(({ id }) => id === owner) && {
      onRead: () => { toOwner(); forget(job); if (job.state === "written") setPost({ id: job.postId, note: writtenWords({ wanted: job.args.day, dated: job.dated }) }); },
      onReopen: () => { toOwner(); setWriting(reopen(job)); },
    })} />;
  });
  const showDay = (day: string) => {
    const row = document.getElementById(dayId(day));
    row?.scrollIntoView({ block: "center" });
    row?.focus({ preventScroll: true });
  };
  function act() {
    if (!page) return;
    const { action } = page.answer;
    if (action.code === "confirm") openPost(action.ids[0], action.ids.slice(1));
    else if ("id" in action) openPost(action.id);
    else if (action.code === "none") setForm("rhythm");
    else openPlan();
  }

  const header = <PageHeader title="Queue" actions={mine.length > 1 && <div role="group" aria-label="Account" className="flex flex-wrap gap-1">
    {mine.map(({ id }) => <Button key={id} variant="ghost" aria-pressed={id === brandId} onClick={() => switchTo(id)}
      className={cn(id === brandId && "bg-rs-action-soft text-rs-action-hover")}>{nameOf(id)}</Button>)}
  </div>} />;

  if (brands && !mine.length)
    return <main><PageContainer>{header}<EmptyState title="No account to show" body="You are not a member of any brand yet." action={<Button asChild><Link href="/#connections">Open Connections</Link></Button>} /></PageContainer></main>;
  if (failed && !page)
    return <main><PageContainer>{header}<Notice tone="danger" title="The queue could not be loaded" action={again}>Nothing was changed. Your posts and dates are safe.</Notice></PageContainer></main>;
  if (!page || !brandId)
    return <main><PageContainer>{header}<p role="status" className="text-rs-ink-muted">Reading your feed…</p></PageContainer></main>;

  const series = seriesId ? page.items.flatMap((item) => (item.kind === "post" ? item.series : [])).find((s) => s.id === seriesId) : undefined;
  const next = post?.then?.[0];

  return <main><PageContainer>
    {header}
    {message && <div ref={messageRef} tabIndex={-1} className="outline-none">
      <Notice tone="success">{message}</Notice>
    </div>}
    {!writing && jobNotices}
    {failed && <Notice tone="attention" action={again}>This page could not be refreshed. It shows your queue as it was at {timeWords(page.now, page.cadence.timezone)}.</Notice>}
    {!page.canEdit && <Notice>You can read this queue, but not change it. That needs an editor of this brand.</Notice>}
    {page.linkAgain && <Notice tone="danger" title="This LinkedIn account has to be linked again">
      Your access to this brand changed, or Buffer now sends to another account. Nothing is sent until the link is made again.</Notice>}
    {!page.complete && <Notice tone="attention">There are more posts than this page can check at once. Posts that still have to go out come first, some older ones are left out, and dates have to be changed in the editor.</Notice>}
    <div ref={answerRef} tabIndex={-1} className="outline-none"><FeedAnswer page={page} onAct={act} onDay={showDay} /></div>
    {series && <Notice action={<Button size="sm" variant="secondary" onClick={() => setSeriesId(undefined)}>Stop highlighting</Button>}>
      The posts of “{series.title}” are highlighted below.</Notice>}
    <div className="grid gap-6 lg:gap-y-0 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
      <div className="min-w-0 empty:hidden lg:col-start-2 lg:row-start-1 lg:mb-6">
        <NeedsYou page={page} onOpen={openPost} onReview={(ids) => openPost(ids[0], ids.slice(1))} onPlan={() => openPlan()} />
      </div>
      <div className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <FeedWeeks page={page} more={weeks > 3} seriesId={seriesId} onOpen={openPost} onFill={openPlan} onWrite={openWriting}
          onMore={weeks < FILL_WEEKS ? () => setWeeks(Math.min(FILL_WEEKS, weeks + 2)) : undefined} />
      </div>
      <div className="min-w-0 space-y-6 lg:col-start-2 lg:row-start-2">
        <MarkedArticles key={`marks ${brandId}`} brandId={brandId} page={page} />
        <PromoteArticles brandId={brandId} page={page} more={weeks > 3} onWrite={(articleId) => openWriting({ articleId })} />
        <PublishedList page={page} onOpen={openPost} />
        <ArchivedList page={page} onOpen={openPost} />
        <FeedAccount key={brandId} brandId={brandId} page={page} form={form} onForm={setForm} />
        <Emails now={page.now} linked={page.linked || page.linkAgain} typed={address} onTyped={setAddress} />
      </div>
    </div>
    {plan && <FillPanel key={plan.day ?? "all"} brandId={brandId} live={far.page} failed={far.failed} day={plan.day} shown={shown} title={planRef} home={home}
      onOpen={(id) => setPost({ id })} onClose={() => setPlan(undefined)} onDone={(text, ids) => {
        // What was said about the day of a new draft is not true any more once the plan gave it another one.
        forget(...jobs.filter((job) => job.state === "written" && ids.includes(job.postId)));
        setPlan(undefined);
        setMessage(text);
      }} onWrite={openWriting} />}
    {post && <PostPanel id={post.id} brandId={brandId} page={page} note={post.note} onWrite={(articleId) => openWriting({ articleId })} home={() => planRef.current ?? home()} onRead={onRead} onClose={() => setPost(undefined)}
      onOpen={(id) => setPost({ id })}
      onNext={next ? () => setPost({ id: next, then: post.then!.slice(1) }) : undefined} left={post.then?.length ?? 0} />}
    {writing && <WritePanel brandId={brandId} page={far.page} failed={far.failed} request={writing} home={() => planRef.current ?? home()} onClose={(left) => {
        if (left) leave(writing, left.request, brandId, left.title);
        setWriting(undefined);
      }}
      own={own} notices={jobNotices} wait={jobs.some((job) => job !== own && ["writing", "unclear"].includes(job.state))}
      onWrite={(order) => void start(order)} onOpen={setLook} />}
    {/* The posts to look at here are all about the article of the form, so another one about it is written there. */}
    {writing && look && <PostPanel id={look} brandId={brandId} page={page} left={0} home={home} onRead={onRead} onOpen={setLook} onWrite={() => setLook(undefined)} onClose={() => setLook(undefined)} />}
  </PageContainer></main>;
}
