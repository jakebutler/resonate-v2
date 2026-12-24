import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/status-pill";
import { needWords, posts, statusFor } from "@/lib/feed/words";
import type { Overview, PostRow } from "./types";

const MOST_ROWS = 5;

function Group({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return <li className="space-y-2 px-4 py-3">
    <p className="font-medium">{title}</p>
    <p className="text-rs-sm text-rs-ink-muted">{body}</p>
    {children}
  </li>;
}

/** Everything else that waits for the owner. The first thing is already at the top of the page. */
export function NeedsYou({ page, onOpen, onReview, onPlan }: {
  page: Overview; onOpen: (id: string) => void; onReview: (ids: string[]) => void; onPlan: () => void;
}) {
  const { action } = page.answer;
  const first = "id" in action ? action.id : null;
  const rows = page.items.filter((item): item is PostRow => item.kind === "post" && item.id !== first);
  const single = rows.filter((row) => ["failed", "needs-check"].includes(row.status) || row.need === "answer" || row.need === "held");
  const waiting = rows.filter((row) => row.status === "not-confirmed" && row.need !== "answer").map((row) => row.id);
  const missed = rows.filter((row) => row.status === "missed" && row.need !== "answer").length;
  const drafts = rows.filter((row) => row.status === "draft" && row.need !== "answer").length;
  const showMissed = missed > 0 && action.code !== "review-missed";
  const showWaiting = waiting.length > 0 && action.code !== "confirm";
  const status = (row: PostRow) => statusFor(row.status as Parameters<typeof statusFor>[0], page.sendable, page.canEdit, row.need);
  if (!single.length && !showMissed && !showWaiting && !drafts) return null;
  return <section aria-labelledby="needs-you" className="space-y-2">
    <h2 id="needs-you" className="text-rs-lg font-semibold">Also waiting for you</h2>
    <ul className="divide-y divide-rs-line overflow-hidden rounded-panel border border-rs-line bg-rs-surface">
      {single.slice(0, MOST_ROWS).map((row) => <li key={row.id}>
        <button type="button" onClick={() => onOpen(row.id)}
          className="w-full space-y-1 px-4 py-3 text-left hover:bg-rs-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-rs-action">
          <span className="block font-medium break-words">{row.title}</span>
          <span className="block text-rs-sm text-rs-ink-muted">{row.need === "held" && row.hold ? row.hold : needWords(row.need, page.sendable, page.canEdit)}</span>
          <StatusPill tone={status(row).tone}>{status(row).word}</StatusPill>
        </button>
      </li>)}
      {single.length > MOST_ROWS && <li className="px-4 py-3 text-rs-sm text-rs-ink-muted">And {posts(single.length - MOST_ROWS)} more like these.</li>}
      {showWaiting && <Group title={`${posts(waiting.length)} ${page.sendable ? "not confirmed" : `for ${page.canEdit ? "you" : "an editor"} to publish`}`}
        body={!page.sendable ? "Resonate cannot send to this account." : `${waiting.length === 1 ? "It has a date, but does" : "They have a date, but do"} not go out until ${page.canEdit ? "you confirm" : "an editor confirms"}.`}>
        <Button size="sm" variant="secondary" onClick={() => onReview(waiting)}>{page.canEdit ? "Review" : "Read"} {waiting.length === 1 ? "it" : "them"}</Button>
      </Group>}
      {showMissed && <Group title={`${posts(missed)} missed ${missed === 1 ? "its" : "their"} date`} body={`${missed === 1 ? "It was" : "They were"} never sent, and can still fill open days.`}>
        <Button size="sm" variant="secondary" onClick={onPlan}>{page.canEdit ? "Plan new dates" : "See the posts"}</Button>
      </Group>}
      {drafts > 0 && <Group title={`${posts(drafts)} without a date`} body={drafts === 1 ? "A draft you can put on an open day." : "Drafts you can put on open days."}>
        <Button size="sm" variant="secondary" onClick={onPlan}>{page.canEdit ? `Give ${drafts === 1 ? "it" : "them"} a day` : "See the posts"}</Button>
      </Group>}
    </ul>
  </section>;
}
