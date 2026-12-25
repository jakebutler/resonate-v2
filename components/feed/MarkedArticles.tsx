"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { BrandId, Overview } from "./types";
import { useSave } from "./useSave";

/** The articles that are good enough for the owner's own profile. No others are suggested there. */
export function MarkedArticles({ brandId, page }: { brandId: BrandId; page: Overview }) {
  const mark = useMutation(api.feed.markArticle);
  const { busy, problem, save } = useSave();
  /** What was just clicked, until the page knows it too. */
  const [clicked, setClicked] = useState<{ id: string; marked: boolean }>();
  // A server from before this list does not send it.
  const marks = page.marks ?? [];
  const count = marks.filter(({ marked }) => marked).length;
  // Marking the first one must not close the list under the owner's hand.
  const [open] = useState(!count);
  if (!marks.length) return null;
  return <section aria-labelledby="marked" className="space-y-2">
    <h2 id="marked" className="text-rs-lg font-semibold">Articles for your profile</h2>
    <details open={open} className="rounded-panel border border-rs-line bg-rs-surface">
      <summary className="cursor-pointer px-4 py-3 font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-rs-action">
        {count ? `${count} of ${marks.length} marked` : "Mark your strongest articles"}</summary>
      <p className="px-4 pb-3 text-rs-sm text-rs-ink-muted">Only the articles you mark are suggested for your own profile.</p>
      {problem && <p role="alert" className="px-4 pb-3 text-rs-sm text-rs-danger">{problem}</p>}
      <ul className="divide-y divide-rs-line border-t border-rs-line">
        {marks.map(({ id, title, marked }) => <li key={id}>
          <label className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-rs-sunken has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-rs-action">
            <input type="checkbox" className="mt-1 accent-rs-action outline-none" checked={busy && clicked?.id === id ? clicked.marked : marked} disabled={busy}
              onChange={(event) => {
                const wanted = event.target.checked;
                setClicked({ id, marked: wanted });
                void save(() => mark({ brandId, articleId: id as Id<"v2Posts">, marked: wanted }));
              }} />
            <span className="min-w-0 break-words">{title}</span>
          </label>
        </li>)}
      </ul>
    </details>
  </section>;
}
