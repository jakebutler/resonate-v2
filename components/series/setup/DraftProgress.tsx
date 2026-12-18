import { Panel } from "@/components/ui/panel";
import { List } from "@/components/ui/list";

export function DraftProgress({ total, current, previews, statuses }: {
  total: number; current: number; previews: string[]; statuses?: string[];
}) {
  const received = previews.length;
  return <Panel title={`${received} of ${total} drafts received`}>
    <div className="mb-4 space-y-2">
      <progress aria-label="Drafts received" className="block h-2 w-full accent-rs-action" max={total} value={received} />
      <p className="text-rs-sm text-rs-ink-muted">{total - received} remaining. You can edit the drafts once all parts pass their checks.</p>
    </div>
    <List aria-label="Draft progress">{Array.from({ length: total }, (_, i) => {
      const line = previews[i];
      const writing = i + 1 === current;
      return <li key={i} className={`space-y-3 p-4 ${writing ? "bg-rs-action-soft" : ""}`}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-medium">Part {i + 1}</h3>
          <span className={writing ? "text-rs-sm font-semibold text-rs-action" : "text-rs-sm text-rs-ink-muted"}>
            {line ? statuses?.[i] ?? "Drafted" : writing ? "Writing…" : i < current ? "Checking…" : "Waiting"}
          </span>
        </div>
        {line ? <p className="line-clamp-3 whitespace-pre-wrap break-words">{line}</p> :
          <div aria-hidden="true" className={`space-y-2 ${writing ? "motion-safe:animate-pulse" : "opacity-60"}`}>
            <div className="h-3 w-11/12 rounded bg-rs-line" />
            <div className="h-3 w-2/3 rounded bg-rs-line" />
          </div>}
      </li>;
    })}</List>
  </Panel>;
}
