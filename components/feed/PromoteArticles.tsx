"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { lastWords } from "@/lib/feed/words";
import type { Overview } from "./types";
import { byRest } from "./WritePanel";

const FEW = 3;

/** Live articles that could get another post, the ones that waited longest first. One that is already offered for a day is not repeated. */
export function PromoteArticles({ page, onWrite }: { page: Overview; onWrite: (articleId: string) => void }) {
  const [all, setAll] = useState(false);
  const offered = new Set(page.writing.map(({ candidateId }) => candidateId));
  const rested = byRest(page.articles).filter(({ id, waiting, days }) => !waiting && days.length && !offered.has(id));
  if (!rested.length) return null;
  return <section aria-labelledby="promote" className="space-y-2">
    <h2 id="promote" className="text-rs-lg font-semibold">Articles to promote</h2>
    <ul className="divide-y divide-rs-line overflow-hidden rounded-panel border border-rs-line bg-rs-surface">
      {rested.slice(0, all ? undefined : FEW).map((article) => <li key={article.id} className="flex items-start gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-medium break-words">{article.title}</p>
          <p className="text-rs-sm text-rs-ink-muted">{lastWords(article, page.now, page.cadence.timezone)}</p>
        </div>
        <Button size="sm" variant="secondary" aria-label={`Write a post about ${article.title}`} onClick={() => onWrite(article.id)}>Write a post</Button>
      </li>)}
    </ul>
    {rested.length > FEW && <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rested.length}`}</Button>}
  </section>;
}
