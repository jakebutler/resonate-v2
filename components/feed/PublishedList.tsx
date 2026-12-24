"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { dateWords, viewsWords } from "@/lib/feed/words";
import type { Overview } from "./types";

const FEW = 4;

/** What readers already saw, newest first. */
export function PublishedList({ page, onOpen }: { page: Overview; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const live = page.items.filter((item) => item.status === "live" && item.at !== null).sort((a, b) => b.at! - a.at!);
  if (!live.length) return null;
  return <section aria-labelledby="already-out" className="space-y-2">
    <h2 id="already-out" className="text-rs-lg font-semibold">Already out</h2>
    <ul className="divide-y divide-rs-line overflow-hidden rounded-panel border border-rs-line bg-rs-surface">
      {live.slice(0, all ? undefined : FEW).map((item) => <li key={item.id}>
        <button type="button" onClick={() => onOpen(item.id)}
          className="w-full px-4 py-3 text-left hover:bg-rs-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-rs-action">
          <span className="line-clamp-2 block font-medium break-words">{item.title}</span>
          <span className="block text-rs-sm text-rs-ink-muted">{[dateWords(item.at!, page.cadence.timezone), viewsWords(item.impressions)].filter(Boolean).join(" · ")}</span>
        </button>
      </li>)}
    </ul>
    {live.length > FEW && <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${live.length}`}</Button>}
  </section>;
}
