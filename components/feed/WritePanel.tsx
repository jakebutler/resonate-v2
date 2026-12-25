"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { NOTE_LENGTH } from "@/lib/feed/newPost";
import { marksArticles, otherAccounts } from "@/lib/feed/accounts";
import { MOST_DATES } from "@/lib/feed/schedule";
import { dateWords, dayWords, dollarWords, lastWords, posts, weekWords } from "@/lib/feed/words";
import { cn } from "@/lib/utils";
import { nothingMarked, type Article, type BrandId, type Overview } from "./types";
import { useReturnFocus } from "./useReturnFocus";
import type { Job, Order, WriteRequest } from "./useWriting";

type Options = FunctionReturnType<typeof api.articlePosts.options>;

const FEW = 3;
const select = "h-8 w-full rounded-control border border-rs-line-strong bg-rs-surface px-2 text-rs-md text-rs-ink disabled:opacity-60";

/** Without a known post first, then the longest ago. An article with a post that still waits comes last. */
export const byRest = (articles: readonly Article[]) =>
  [...articles].sort((a, b) => Number(a.waiting > 0) - Number(b.waiting > 0) || (a.lastAt ?? 0) - (b.lastAt ?? 0));
const lowerFirst = (text: string) => text[0].toLowerCase() + text.slice(1);

const openDays = (page: Overview) => page.weeks.flatMap((week, index) =>
  week.days.flatMap(({ day, at }) => (at === null ? [] : [{ day, at, week: weekWords(week, index) }]))).slice(0, MOST_DATES);

/** The day this article is suggested for, or else the first one that nothing else is meant for. */
function firstDay(page: Overview, article?: Article) {
  const days = openDays(page).filter(({ at }) => article?.days.includes(at));
  const suggested = page.writing.find(({ candidateId }) => candidateId === article?.id)?.at;
  return (days.find(({ at }) => at === suggested) ?? days.find(({ at }) => !page.suggestions.some((s) => s.at === at)))?.day ?? "";
}

/** What a post about one article can start from. A read that fails for a moment does not empty the form. */
function useOptions(brandId: BrandId, articleId?: string) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const queries = useMemo((): RequestForQueries => (articleId
    ? { options: { query: api.articlePosts.options, args: { brandId, articleId: articleId as Id<"v2Posts">, timezone } } } : {}), [brandId, articleId, timezone]);
  const live = useQueries(queries).options as Options | Error | undefined;
  const failed = live instanceof Error;
  const read = failed ? undefined : live;
  const [kept, setKept] = useState<{ articleId?: string; value: Options }>();
  if (read && kept?.value !== read) setKept({ articleId, value: read });
  return { failed, options: read ?? (kept && kept.articleId === articleId ? kept.value : undefined) };
}

function Choice({ name, value, checked, disabled, onPick, title, tag, children }: {
  name: string; value: string; checked: boolean; disabled: boolean; onPick: (value: string) => void; title: string; tag?: string; children?: ReactNode;
}) {
  return <label className={cn("flex cursor-pointer items-start gap-3 rounded-control border border-rs-line px-3 py-2 hover:bg-rs-sunken has-focus-visible:outline-2 has-focus-visible:outline-rs-action",
    checked && "border-rs-action bg-rs-action-soft")}>
    <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={() => onPick(value)} className="mt-1 accent-rs-action outline-none" />
    <span className="min-w-0 flex-1 space-y-0.5">
      <span className="block font-medium break-words">{title}</span>
      {children}
      {tag && <span className="block text-rs-sm text-rs-ink-subtle">{tag}</span>}
    </span>
  </label>;
}

const noArticles = (page: Overview) => (page.complete ? nothingMarked(page) ? "No article is marked for your profile yet. Close this, and mark your strongest ones on the page."
    : "None of this account’s articles is confirmed as live."
  : "There are more posts than can be checked at once, so it is not clear which articles were promoted lately. Try again later.");

type FormProps = {
  brandId: BrandId; page: Overview; request: WriteRequest;
  /** What was ordered in this form. */
  own?: Job;
  /** What became of orders from other forms, and whether one of them has to be settled first. */
  notices: ReactNode; wait: boolean;
  onWrite: (order: Order) => void;
  /** Opens a post on top of this form. */
  onOpen: (id: string) => void;
  onClose: () => void;
  /** What the form holds now, for when it is closed. */
  onFill: (left: Left) => void;
};
/** A form as it was closed, and what it was about. */
type Left = { request: WriteRequest; title: string };

function WriteForm({ brandId, page, request, own, notices, wait, onWrite, onOpen, onClose, onFill }: FormProps) {
  const personal = marksArticles(brandId);
  const articles = byRest(page.articles);
  const find = (id: string) => page.articles.find((article) => article.id === id);
  const [articleId, setArticleId] = useState(() =>
    request.articleId ?? page.writing.find(({ at }) => openDays(page).some((d) => d.at === at && d.day === request.day))?.candidateId ?? articles[0]?.id ?? "");
  const [day, setDay] = useState(() => request.day ?? firstDay(page, find(articleId)));
  const [picked, setPicked] = useState(request.picked);
  const [ideaId, setIdeaId] = useState(request.ideaId ?? "");
  const [ideaTitle, setIdeaTitle] = useState("");
  const [note, setNote] = useState(request.note ?? "");
  const [goesWith, setGoesWith] = useState(request.goesWith ?? []);
  const [all, setAll] = useState(false);
  /** The order that something else was chosen after. What was said about it does not go for that. */
  const [changed, setChanged] = useState(() => (request.changed ? own?.args.requestId : undefined));
  const onChange = () => setChanged(own?.args.requestId);
  const pick = (value: string) => { setPicked(value); onChange(); };
  const { failed, options } = useOptions(brandId, articleId || undefined);
  const busy = own?.state === "writing";
  const unclear = own?.state === "unclear";
  /** Until it is known what came of the order, the form shows what was ordered. */
  const locked = busy || unclear;

  const article = find(articleId);
  useEffect(() => onFill({ request: { articleId, day, picked, ideaId, note, goesWith, changed: own !== undefined && changed === own.args.requestId }, title: article?.title ?? "" }));
  const open = openDays(page);
  const at = open.find((d) => d.day === day)?.at;
  const sections = options?.sections ?? [];
  const choices = [...sections.map(({ key }) => `section:${key}`), ...(options?.newer ?? []).map(({ id }) => `article:${id}`), ...(options?.ideas.length ? ["idea"] : [])];
  const start = picked ?? choices[0];
  const idea = start === "idea" ? options?.ideas.find(({ id }) => id === ideaId) : undefined;
  const ready = start !== undefined && choices.includes(start) && (start !== "idea" || idea);
  /** What the other account posts about this article near a day that is free otherwise. An older server knows of no such days. */
  const near = (at?: number) => article?.together?.find((day) => day.at === at)?.posts;
  const partners = near(at);
  // It was said about certain posts, and says nothing about another one that is near.
  const agreed = Boolean(partners?.every(({ id }) => goesWith.includes(id)));
  const other = otherAccounts[brandId]?.name;
  // A draft that was ordered can have taken its day itself.
  const dayProblem = !day || locked ? undefined : at === undefined ? "This day is not open any more. Choose another one."
    : partners ? agreed ? undefined : `There is a post about this article on ${other} less than two weeks from this day. Choose another day, or say that they belong together.`
    : article && !article.days.includes(at) ? "Another post about this article is less than 60 days from this day. Choose another day." : undefined;
  const waiting = page.candidates.filter((candidate) => candidate.articleIds.includes(articleId));
  // What was picked stays in sight when only a few are shown.
  const shown = sections.filter(({ key }, index) => all || index < FEW || `section:${key}` === start);

  const choose = (id: string) => {
    const next = find(id);
    setArticleId(id);
    setPicked(undefined);
    setAll(false);
    setGoesWith([]);
    onChange();
    if (day && !(at !== undefined && next?.days.includes(at))) setDay(firstDay(page, next));
  };

  function save() {
    if (!article || !ready) return;
    const [kind, id] = [start.slice(0, start.indexOf(":")), start.slice(start.indexOf(":") + 1)];
    const from = idea ? { kind: "idea" as const, ideaId: idea.id }
      : kind === "article" ? { kind: "article" as const, articleId: id as Id<"v2Posts"> } : { kind: "section" as const, key: id };
    // The first choice can be another one as soon as this post exists.
    setPicked(start);
    onWrite({
      args: {
        brandId, articleId: article.id, start: from, note, requestId: crypto.randomUUID(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(day ? { day } : {}), ...(partners && agreed ? { goesWith: partners.map(({ id }) => id) } : {}),
      },
      title: article.title, from: request,
    });
  }

  const cost = options?.cost;
  // What only the owner knows makes a post personal, so there it is asked for first.
  const noteField = <FormField {...(personal ? { label: "Your side of it (optional)", hint: "What happened, how it felt, or who helped. Only you know that, so a draft can only get it right when you say it here." }
      : { label: "Something to add (optional)", hint: "A new insight, a result or a detail that is not in the article. The post is built around it." })}>
      <Textarea rows={3} maxLength={NOTE_LENGTH} disabled={locked} value={note} onChange={(event) => { setNote(event.target.value); onChange(); }} />
    </FormField>;
  return <>
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      {notices}
      {!articles.length && <Notice tone="attention">{noArticles(page)}</Notice>}
      <FormField label="Article">
        <select className={select} disabled={locked} value={article ? articleId : ""} onChange={(event) => choose(event.target.value)}>
          {!article && <option value="">Choose an article</option>}
          {articles.map((other) => <option key={other.id} value={other.id}>
            {other.title} ({other.waiting ? `${posts(other.waiting)} waiting` : lowerFirst(lastWords(other, page.now, page.cadence.timezone))})</option>)}
        </select>
      </FormField>
      {waiting.length > 0 && <Notice action={<Button size="sm" variant="secondary" disabled={busy} onClick={() => onOpen(waiting[0].id)}>Read {waiting.length === 1 ? "it" : "the first one"}</Button>}>
        {posts(waiting.length)} about this article {waiting.length === 1 ? "is" : "are"} already waiting for a day. Using {waiting.length === 1 ? "it" : "one of them"} costs nothing.</Notice>}
      <FormField label="Day" error={dayProblem} hint={article && !article.days.length && !article.together?.length && open.length > 0 && article.lastAt !== null
        ? `${lastWords(article, page.now, page.cadence.timezone)}. No open day is 60 days away from that, so the draft waits without a date.` : undefined}>
        <select className={select} disabled={locked} value={day} onChange={(event) => { setDay(event.target.value); onChange(); }}>
          <option value="">No date yet</option>
          {day && at === undefined && <option value={day}>{dayWords(day, "long")}</option>}
          {[...new Set(open.map(({ week }) => week))].map((week) => <optgroup key={week} label={week}>
            {open.filter((d) => d.week === week).map((d) => {
              const tooSoon = !article?.days.includes(d.at) && !near(d.at);
              return <option key={d.day} value={d.day} disabled={tooSoon}>{dayWords(d.day, "long")}{tooSoon ? " (too soon for this article)" : near(d.at) ? ` (near a post on ${other})` : ""}</option>;
            })}
          </optgroup>)}
        </select>
      </FormField>
      {(partners || (locked && goesWith.length > 0)) && <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" className="mt-1 accent-rs-action" disabled={locked} checked={locked ? goesWith.length > 0 : agreed}
          onChange={(event) => { setGoesWith(event.target.checked ? partners!.map(({ id }) => id) : []); onChange(); }} />
        <span className="min-w-0"><span className="block font-medium">{partners && partners.length > 1 ? "These posts belong together" : "The two posts belong together"}</span>
          <span className="block text-rs-sm text-rs-ink-muted">{partners && `About this article on ${other}: ${partners.map((post) => dateWords(post.at, page.cadence.timezone)).join(" and ")}. `}
            Posts that promote it at the same time can go out close together, even on one day.</span></span>
      </label>}
      {personal && noteField}
      {!articleId ? null : !options ? failed ? <Notice tone="danger">The article could not be read. Close this and open it again. Your note is kept.</Notice>
          : <p role="status" className="text-rs-ink-muted">Reading the article…</p>
        : !choices.length && !locked ? options.refusal ? null : <Notice action={<Button asChild size="sm" variant="secondary"><Link href="/ideas" target="_blank" rel="noreferrer">Save an idea</Link></Button>}>
            There is nothing to start from. This article has no part that is long enough, and there is no newer article on its subject and no saved idea to use.</Notice>
        : <fieldset className="space-y-2">
          <legend className="font-medium">Start from</legend>
          {sections.length > 0 && <p className="text-rs-sm text-rs-ink-muted">A part of the article. Parts that no post has told yet come first.</p>}
          {shown.map(({ key, heading, excerpt, told }) => <Choice key={key} name="start" value={`section:${key}`} checked={start === `section:${key}`} disabled={locked} onPick={pick}
            title={heading} tag={told ? "Another post already tells this" : undefined}>
            <span className="line-clamp-2 text-rs-sm break-words text-rs-ink-muted">{excerpt}</span></Choice>)}
          {!all && shown.length < sections.length && <Button size="sm" variant="ghost" onClick={() => setAll(true)}>Show all {sections.length} parts</Button>}
          {options.newer.length > 0 && <p className="pt-1 text-rs-sm text-rs-ink-muted">Something newer you published on the same subject.</p>}
          {options.newer.map(({ id, title }) => <Choice key={id} name="start" value={`article:${id}`} checked={start === `article:${id}`} disabled={locked} onPick={pick} title={title} />)}
          {(options.ideas.length > 0 || (locked && start === "idea")) && <>
            <p className="pt-1 text-rs-sm text-rs-ink-muted">Something you saved.</p>
            <Choice name="start" value="idea" checked={start === "idea"} disabled={locked} onPick={pick} title="One of your ideas" />
            {start === "idea" && <FormField label="Idea" hint="Once the draft is saved, the idea is marked as used.">
              <select className={select} disabled={locked} value={idea || locked ? ideaId : ""} onChange={(event) => { setIdeaId(event.target.value); setIdeaTitle(event.target.selectedOptions[0].text); onChange(); }}>
                <option value="">Choose an idea</option>
                {/* It is used as soon as the draft exists. */}
                {locked && !idea && <option value={ideaId}>{ideaTitle}</option>}
                {options.ideas.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
              </select>
            </FormField>}
          </>}
        </fieldset>}
      {!personal && noteField}
    </div>
    <SheetFooter className="border-t border-rs-line">
      {busy ? <p role="status" className="text-rs-sm text-rs-ink-muted">Writing. This can take a minute or two.</p>
        : unclear ? null : options?.refusal ? <p className="text-rs-sm text-rs-attention">{options.refusal}</p>
        : cost && <p className="text-rs-sm text-rs-ink-muted">Costs up to {dollarWords(cost.estimate)}. {dollarWords(cost.used)} of {dollarWords(cost.limit)} was used in the last 24 hours.</p>}
      {own && "problem" in own && own.args.requestId !== changed && <p role="alert" className="text-rs-sm break-words text-rs-danger">{own.problem}</p>}
      <div className="flex flex-wrap gap-2">
        {unclear ? <Button onClick={() => onWrite(own)}>Try again</Button>
          : <Button loading={busy} disabled={wait || !article || !ready || Boolean(dayProblem) || !options || options.refusal !== null} onClick={save}>Write a draft</Button>}
        <Button variant="secondary" onClick={onClose}>{busy ? "Continue in the background" : unclear ? "Not now" : "Cancel"}</Button>
      </div>
    </SheetFooter>
  </>;
}

/** A new post about an article that is already live. It is a draft: nothing goes out before the owner confirms it. */
export function WritePanel({ page, failed, home, onClose, ...form }: Omit<FormProps, "page" | "onClose" | "onFill"> & {
  page: Overview | undefined; failed: boolean; home: () => HTMLElement | null;
  /** With what was in the form, if it was there. */
  onClose: (left?: Left) => void;
}) {
  const returnFocus = useReturnFocus(home);
  const left = useRef<Left>(undefined);
  const close = () => onClose(left.current);
  // What is typed in the form stays, also when a later read finds no articles.
  const [begun, setBegun] = useState(false);
  if (page?.articles.length && !begun) setBegun(true);
  return <Sheet open onOpenChange={(next) => { if (!next) close(); }}>
    <SheetContent onCloseAutoFocus={returnFocus} className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
      <SheetHeader className="gap-1 border-b border-rs-line pr-12">
        <SheetTitle className="text-rs-xl font-semibold">Write a post about an article</SheetTitle>
        <SheetDescription className="text-rs-ink-muted">{marksArticles(form.brandId) ? "In your own voice, with the article’s link in it. You get a draft to read, change and post yourself."
          : "In your account’s voice, with the article’s link in it. You get a draft to read. Nothing is sent."}</SheetDescription>
        {page?.accountName && <p className="text-rs-sm break-words text-rs-ink-muted">{page.accountName}</p>}
      </SheetHeader>
      {page ? begun ? <WriteForm {...form} page={page} onClose={close} onFill={(now) => { left.current = now; }} />
          : <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4"><Notice>{noArticles(page)}</Notice>
              {form.request.note?.trim() && <section className="space-y-1">
                <h3 className="font-medium">Your note is kept</h3>
                <p className="break-words whitespace-pre-wrap">{form.request.note.trim()}</p>
              </section>}</div>
        : <div className="p-4">{failed ? <Notice tone="danger">Your articles could not be loaded. Close this and try again.</Notice>
          : <p role="status" className="text-rs-ink-muted">Finding your articles…</p>}</div>}
    </SheetContent>
  </Sheet>;
}
