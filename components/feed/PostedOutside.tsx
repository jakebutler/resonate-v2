import { cn } from "@/lib/utils";
import { timeWords } from "@/lib/feed/words";

export type OutsidePost = { id: string; text: string; sentAt: number; url: string | null };

/** Posts on one calendar day that did not go out from Resonate. They can be read on LinkedIn, not changed here. */
export function PostedOutside({ posts, timezone, small }: { posts?: readonly OutsidePost[]; timezone: string; small: boolean }) {
  if (!posts?.length) return null;
  return <ul aria-label="Posted on LinkedIn" className={cn("mt-1.5", small ? "flex flex-wrap gap-1" : "space-y-1.5")}>
    {posts.map(({ id, text, sentAt, url }) => {
      const title = text.trim().split("\n")[0] || "LinkedIn post";
      const label = `Posted on LinkedIn at ${timeWords(sentAt, timezone)}: ${title}`;
      const look = small ? "block size-3 rounded-full border-2 border-rs-line-strong bg-rs-surface"
        : "block w-full rounded-control border border-dashed border-rs-line-strong px-2 py-1.5 text-left";
      const body = small ? null : <>
        <span className="block truncate text-rs-xs font-medium text-rs-ink">{title}</span>
        <span className="block truncate text-rs-xs text-rs-ink-muted">{timeWords(sentAt, timezone)} · LinkedIn</span>
      </>;
      return <li key={id} className="min-w-0">
        {url ? <a href={url} target="_blank" rel="noreferrer" aria-label={label} title={title} className={cn(look, "hover:bg-rs-sunken focus-visible:outline-2 focus-visible:outline-rs-action")}>{body}</a>
          : <span role="img" aria-label={label} title={title} className={look}>{body}</span>}
      </li>;
    })}
  </ul>;
}
