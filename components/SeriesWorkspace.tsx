"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useConvexAuth, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RestoreSeries, seriesError, type SeriesRow } from "./series/RestoreSeries";
import { SeriesReviewPanel } from "./SeriesReviewPanel";
import { PreparedPackageImport } from "./PreparedPackageImport";
import { tokens } from "@/components/shell/tokens";
import { cn } from "@/lib/utils";
import { typedId, typedIds } from "@/lib/typedIds";
import { articleArtifactVersion } from "@/lib/articleContracts";
import { blogEditorialFingerprint } from "@/lib/blogContract";
import { SETUP_LABELS, SETUP_STEPS } from "./series/setup/types";
import { BRANDS, STATUS_LABELS, type PostStatus } from "@/lib/domain";

type Entry = Omit<Doc<"seriesEntries">, "kind"> & {
  kind?: "article" | "sequence" | "malformed";
  reason?: string;
  posts: {
    post: Doc<"v2Posts">;
    providerState: Doc<"v2ProviderStates"> | null;
    postedAt?: number | null;
    postedCopy?: boolean;
    articlePublication?: Doc<"articlePublications"> | null;
  }[];
};

/**
 * A second click within five seconds confirms a detach or archive.
 */
function ConfirmSeriesButton({
  label,
  confirmingLabel,
  onConfirm,
  testId,
  explanation,
  disabled,
}: {
  label: string;
  confirmingLabel: string;
  onConfirm: () => void;
  testId: string;
  explanation?: string;
  disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  return (
    <>
      {armed && explanation && <p className="text-sm" role="status">{explanation}</p>}
      <Button
        disabled={disabled}
        variant={armed ? "primary" : "secondary"}
        size="xs"
        data-testid={testId}
        onClick={() => {
          if (!armed) {
            setArmed(true);
            timer.current = window.setTimeout(() => {
              timer.current = null;
              setArmed(false);
            }, 5000);
            return;
          }
          if (timer.current !== null) window.clearTimeout(timer.current);
          timer.current = null;
          setArmed(false);
          onConfirm();
        }}
      >
        {armed ? confirmingLabel : label}
      </Button>
    </>
  );
}

function ArchiveSeries({ series, onArchived }: { series: SeriesRow; onArchived?: () => void }) {
  const archive = useMutation(api.series.archive);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  if (!series.canEdit) return null;
  return <div className="flex flex-wrap items-center gap-2">
    <ConfirmSeriesButton
      label="Archive"
      confirmingLabel="Confirm archive"
      testId={`archive-${series._id}`}
      disabled={pending}
      explanation="Hides this series and its drafts. Nothing is deleted, and you can restore it."
      onConfirm={async () => {
        setError("");
        setPending(true);
        try {
          await archive({ seriesId: series._id });
          onArchived?.();
        } catch (e) { setError(seriesError(e)); }
        finally { setPending(false); }
      }}
    />
    {error && <p role="alert" className="text-sm">{error}</p>}
  </div>;
}

export function SeriesWorkspace({ initialSeriesId }: { initialSeriesId?: string }) {
  const { isAuthenticated } = useConvexAuth();
  const [selected, setSelected] = useState(initialSeriesId ?? "");
  const [title, setTitle] = useState("");
  const [brand, setBrand] = useState<Doc<"postSeries">["brandId"]>("corvo");
  const [message, setMessage] = useState("");
  const rows = useQuery(api.series.list, isAuthenticated ? {} : "skip") as
    | Doc<"postSeries">[]
    | undefined;
  const archived = useQuery(api.series.list, isAuthenticated ? { archived: true } : "skip") as SeriesRow[] | undefined;
  const inSetup = useQuery(api.seriesSetup.listInSetup, isAuthenticated ? {} : "skip") as SeriesRow[] | undefined;
  const create = useMutation(api.series.create);
  async function onCreate() {
    try {
      setSelected(await create({ brandId: brand, title }));
      setTitle("");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Series creation failed");
    }
  }
  return (
    <main className={cn("mx-auto max-w-6xl space-y-6 p-6", tokens.canvasBg)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-semibold">Publication series</h1>
        <p className={cn("mt-1 text-sm", tokens.textMuted)}>
          Plan a sequence of posts or group articles with the posts that share them.
        </p></div>
        <Button asChild><Link href="/series/new">New series</Link></Button>
      </div>
      {!!inSetup?.length && <section aria-label="In setup" className="space-y-3">
        <h2 className="text-rs-lg font-semibold">In setup</h2>
        <ul className="space-y-2">{inSetup.map(row => <li key={row._id} className={cn(tokens.panel, "flex flex-wrap items-center justify-between gap-3 p-4")}>
          <div><p className="font-medium">{row.title}</p><p className="text-rs-sm text-rs-ink-muted">{BRANDS.find(b => b.id === row.brandId)?.name} · <span>Step {SETUP_STEPS.indexOf(row.setupStep as typeof SETUP_STEPS[number]) + 1} of 5 · {SETUP_LABELS[row.setupStep ?? "basics"]}</span></p></div>
          <ArchiveSeries series={row} onArchived={() => setSelected(current => current === row._id ? "" : current)} />
          <Link href={`/series/new?id=${row._id}`} className="text-rs-action underline">Continue</Link>
        </li>)}</ul>
      </section>}
      <div className={cn(tokens.panel, "flex flex-wrap items-end gap-4 p-4")}>
        <div className="flex min-w-56 flex-col gap-1.5">
          <label className="text-xs font-semibold uppercase tracking-wide" htmlFor="series-picker">
            Series
          </label>
          <Select
            value={selected}
            onValueChange={(value) => setSelected(value)}
          >
            <SelectTrigger id="series-picker" className="w-full" aria-label="Series">
              <SelectValue placeholder="Select a series" />
            </SelectTrigger>
            <SelectContent>
              {rows?.map((row) => (
                <SelectItem key={row._id} value={row._id}>
                  {row.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex min-w-56 flex-col gap-1.5">
          <label className="text-xs font-semibold uppercase tracking-wide" htmlFor="new-series-title">
            New series title
          </label>
          <Input
            id="new-series-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Name the series"
          />
        </div>
        <div className="flex min-w-40 flex-col gap-1.5">
          <label className="text-xs font-semibold uppercase tracking-wide" htmlFor="series-brand">
            Brand
          </label>
          <Select value={brand} onValueChange={(value) => setBrand(value as typeof brand)}>
            <SelectTrigger id="series-brand" className="w-full" aria-label="Brand">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BRANDS.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          disabled={!isAuthenticated || !title.trim()}
          onClick={() => void onCreate()}
          data-testid="create-series"
        >
          Create series
        </Button>
      </div>
      <PreparedPackageImport />
      {message ? (
        <p role="alert" className={cn("text-sm", tokens.textMuted)}>
          {message}
        </p>
      ) : null}
      {selected && isAuthenticated ? (
        <SeriesDetail onArchived={() => setSelected(current => current === selected ? "" : current)} key={selected} seriesId={typedId<"postSeries">(selected)} />
      ) : null}
      {!!archived?.length && <details className={cn(tokens.panel, "p-4")}>
        <summary className="cursor-pointer font-semibold">Archived ({archived.length})</summary>
        <ul>{archived.map(row => <li key={row._id}><RestoreSeries series={row} /></li>)}</ul>
      </details>}
    </main>
  );
}

export function SeriesDetail({ seriesId, onArchived }: { seriesId: Id<"postSeries">; onArchived?: () => void }) {
  const series = useQuery(api.series.get, { seriesId }) as SeriesRow | undefined;
  const sequence = series?.kind === "sequence";
  const entries = usePaginatedQuery(api.series.entries, series?.archivedAt !== undefined ? "skip" : { seriesId }, { initialNumItems: 25 });
  const picker = usePaginatedQuery(api.series.picker, !series || sequence || series.archivedAt !== undefined ? "skip" : { seriesId }, { initialNumItems: 100 });
  const attach = useMutation(api.series.attach);
  const addCompanions = useMutation(api.series.addCompanions);
  const detach = useMutation(api.series.detach);
  const move = useMutation(api.series.move);
  const [article, setArticle] = useState("");
  const [companions, setCompanions] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  if (series?.archivedAt !== undefined) return <RestoreSeries series={series} direct />;
  const posts = picker.results as Doc<"v2Posts">[];
  const loaded = entries.results as Entry[];
  const valid = loaded.filter((e) => e.kind !== "malformed");
  const linked = valid.flatMap((e) => e.posts);
  function verifiedArticle(x: Entry["posts"][number]) {
    const e = x.articlePublication?.evidence;
    return (
      e?.availability === "verified" &&
      e.deploymentContainsArticle === true &&
      e.editorialVersion === blogEditorialFingerprint(x.post) &&
      e.artifactVersion === articleArtifactVersion(x.post.blogArtifact)
    );
  }
  function status(x: Entry["posts"][number]) {
    if (x.post.channelId === "corvo-blog")
      return verifiedArticle(x)
        ? "Published (verified article)"
        : x.post.blogPrStatus
          ? `Article PR ${x.post.blogPrStatus} · availability unverified`
          : x.post.status === "published"
            ? "Legacy publication unverified"
            : x.post.status;
    if (x.postedAt) return "Posted by hand";
    if (x.providerState?.simulated) return "Simulated receipt";
    return (
      STATUS_LABELS[(x.providerState?.status ?? x.post.status) as PostStatus] ??
      x.providerState?.status ??
      x.post.status
    );
  }
  const progress = {
    articles: valid.length,
    companions: valid.reduce((n, e) => n + e.companionPostIds.length, 0),
    approved: linked.filter((x) => x.post.approvalState === "approved").length,
    queued: linked.filter(
      (x) =>
        !x.providerState?.simulated &&
        ["queued", "publishing"].includes(x.providerState?.status ?? ""),
    ).length,
    published: linked.filter((x) =>
      x.post.channelId === "corvo-blog"
        ? verifiedArticle(x)
        : x.postedAt ? !x.postedCopy : (x.providerState?.status === "published" && !x.providerState.simulated),
    ).length,
    held: linked.filter((x) =>
      ["needs-review", "failed", "unavailable"].includes(x.providerState?.status ?? ""),
    ).length,
  };
  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
      setMessage("");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Series change failed");
    }
  }
  const moreEntriesAvailable = entries.status === "CanLoadMore";
  const first = sequence && series.setupStep && valid.find(row => row.sequence === 1)?.posts[0]?.post;
  const focusedReview = first && first.channelId === "linkedin";
  const bulkReview = <SeriesReviewPanel seriesId={seriesId} posts={linked.map(x => x.post)} />;
  return (
    <section aria-label="Series detail" className="space-y-4">
      <h2 className="text-xl font-semibold">{series?.title}</h2>
      <div className="flex flex-wrap items-center gap-3">
        {series && <ArchiveSeries series={series} onArchived={onArchived} />}
        {focusedReview && <Button asChild><Link href={`/series/review?seriesId=${encodeURIComponent(seriesId)}&postId=${encodeURIComponent(first._id)}`}>Review part 1</Link></Button>}
        <Link className="underline" href={`/?seriesId=${seriesId}`}>
          View series in calendar
        </Link>
        <Link
          className="underline"
          href={`/queue?seriesId=${seriesId}&brandId=${series?.brandId ?? "corvo"}`}
        >
          {sequence ? "Plan queue" : "Plan companion queue"}
        </Link>
      </div>
      {entries.isLoading ? (
        <p className={cn("text-sm", tokens.textMuted)} data-testid="series-progress-loading">
          Loading series progress…
        </p>
      ) : (
        <div>
          <dl
            aria-label="Series progress"
            data-testid="series-progress"
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
          >
            {(
              [
                ...(sequence
                  ? [["Parts", valid.length]] as const
                  : [["Articles", progress.articles], ["Companions", progress.companions]] as const),
                ["Approved", progress.approved],
                ["Queued", progress.queued],
                ["Published", progress.published],
                ["Held", progress.held],
              ] as const
            ).map(([label, value]) => (
              <div
                key={label}
                data-testid={`series-stat-${label.toLowerCase()}`}
                className={cn(tokens.panel, "px-3 py-2.5")}
              >
                <dt className={cn("text-[11px] font-semibold uppercase tracking-wide", tokens.textMuted)}>
                  {label}
                </dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {moreEntriesAvailable ? (
            <p className={cn("mt-1.5 text-xs", tokens.textMuted)}>
              Counts cover the {loaded.length} loaded entries; load more below
              to include the rest.
            </p>
          ) : null}
        </div>
      )}
      {!entries.isLoading && loaded.length === 0 ? (
        <div
          className={cn(tokens.panel, "border-dashed px-6 py-10 text-center")}
          data-testid="series-empty"
        >
          <p className={cn("text-sm", tokens.textMuted)}>
            {sequence ? "No parts in this sequence yet." : "No entries in this series yet. Attach an existing article with its companions above to build the first entry."}
          </p>
        </div>
      ) : null}
      {focusedReview ? <details className="space-y-3">
        <summary className="cursor-pointer text-rs-md font-medium text-rs-action">Review multiple posts</summary>
        {bulkReview}
      </details> : bulkReview}
      {series && !sequence ? <fieldset className={cn(tokens.panel, "space-y-3 p-4")}>
        <legend className="px-1 text-sm font-semibold">Attach existing posts</legend>
        <div className="flex min-w-72 flex-col gap-1.5">
          <label className="text-xs font-semibold uppercase tracking-wide" htmlFor="article-picker">
            Article
          </label>
          <Select value={article || undefined} onValueChange={(value) => setArticle(value)}>
            <SelectTrigger id="article-picker" aria-label="Article">
              <SelectValue placeholder="Choose an existing article" />
            </SelectTrigger>
            <SelectContent>
              {valid.map((entry) => (
                <SelectItem key={entry._id} value={`entry:${entry._id}`}>
                  Add companions to {entry.posts[0].post.title}
                </SelectItem>
              ))}
              {posts
                .filter((p) => p.channelId === "corvo-blog")
                .map((p) => (
                  <SelectItem key={p._id} value={p._id}>
                    {p.title} — {p.status}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="max-h-56 overflow-auto" aria-label="Companion picker">
          {posts.filter((p) => p.channelId !== "corvo-blog").length === 0 ? (
            <p className={cn("px-1 py-2 text-sm", tokens.textMuted)}>
              No companion posts available to attach.
            </p>
          ) : null}
          {posts
            .filter((p) => p.channelId !== "corvo-blog")
            .map((p) => (
              <label key={p._id} className="flex items-center gap-2 py-1 text-sm">
                <input
                  type="checkbox"
                  checked={companions.includes(p._id)}
                  onChange={(e) =>
                    setCompanions((current) =>
                      e.target.checked
                        ? [...current, p._id]
                        : current.filter((id) => id !== p._id),
                    )
                  }
                />{" "}
                {p.title} — {p.channelId} · {p.status}
              </label>
            ))}
        </div>
        {picker.status === "CanLoadMore" ? (
          <Button variant="secondary" size="sm" onClick={() => picker.loadMore(100)}>
            Load more existing posts
          </Button>
        ) : null}
        <Button
          disabled={!article}
          onClick={() =>
            void run(async () => {
              if (article.startsWith("entry:"))
                await addCompanions({
                  seriesId,
                  entryId: typedId<"seriesEntries">(article.slice(6)),
                  postIds: typedIds<"v2Posts">(companions),
                });
              else
                await attach({
                  seriesId,
                  key: crypto.randomUUID(),
                  articlePostId: typedId<"v2Posts">(article),
                  companionPostIds: typedIds<"v2Posts">(companions),
                });
              setArticle("");
              setCompanions([]);
            })
          }
        >
          Attach selected posts
        </Button>
      </fieldset> : null}
      {message ? (
        <p role="alert" tabIndex={-1} className={cn("text-sm", tokens.textMuted)}>
          {message}
        </p>
      ) : null}
      <ol className="space-y-4">
        {loaded.map((entry) => entry.kind === "malformed" ? (
          <li className={cn(tokens.panel, "p-4")} key={entry._id}>
            {sequence ? "Part" : "Entry"} {entry.sequence} · {entry.reason}
          </li>
        ) : (
          <li className={cn(tokens.panel, "p-4")} key={entry._id}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className={cn("text-sm font-medium", tokens.textMuted)}>
                {sequence ? "Part" : "Entry"} {entry.sequence}
              </span>
              {!sequence && <>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => void run(() => move({ seriesId, entryId: entry._id, direction: "up" }))}
              >
                Move up
              </Button>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => void run(() => move({ seriesId, entryId: entry._id, direction: "down" }))}
              >
                Move down
              </Button>
              </>}
              <ConfirmSeriesButton
                label={sequence ? "Detach part" : "Detach entry"}
                confirmingLabel={sequence ? "Confirm detach part?" : "Confirm detach entry?"}
                testId="detach-entry"
                onConfirm={() => void run(() => detach({ seriesId, entryId: entry._id }))}
              />
            </div>
            <ul>
              {entry.posts.map(({ post, providerState, articlePublication, postedAt }) => (
                <li key={post._id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <Link className="underline" href={sequence && series.setupStep && post.channelId === "linkedin"
                    ? `/series/review?seriesId=${encodeURIComponent(seriesId)}&postId=${encodeURIComponent(post._id)}`
                    : `/?postId=${post._id}`}>
                    {post.title}
                  </Link>
                  <span className={cn(tokens.textMuted)}>
                    {post.channelId} · {post.approvalState} ·{" "}
                    {status({ post, providerState, articlePublication, postedAt })}
                  </span>
                  <span className={cn(tokens.textMuted)}>
                    {post.scheduledDate ?? "Unscheduled"} {post.scheduledTime}{" "}
                    {post.timezone}
                  </span>
                  {!sequence && post._id !== entry.articlePostId ? (
                    <ConfirmSeriesButton
                      label="Detach companion"
                      confirmingLabel="Confirm detach companion?"
                      testId="detach-companion"
                      onConfirm={() =>
                        void run(() =>
                          detach({ seriesId, entryId: entry._id, postId: post._id }),
                        )
                      }
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {entries.status === "CanLoadMore" ? (
        <Button variant="secondary" size="sm" onClick={() => entries.loadMore(25)}>
          Load more entries
        </Button>
      ) : null}
    </section>
  );
}
