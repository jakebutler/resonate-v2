import { useMemo, type RefObject } from "react";
import { detect, type Finding } from "@/lib/humanizer/patterns";

export function WritingFindings({ text, brand, field }: {
  text: string;
  brand: string;
  field: RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
}) {
  const findings = useMemo(() => detect(text, { brand }), [text, brand]);
  if (!findings.length) return null;
  // Fixes stay visible. Style notes are optional and stay folded so the
  // editor does not turn into a wall of advice.
  const fixes = findings.filter(f => f.severity !== "note");
  const notes = findings.filter(f => f.severity === "note");

  function select({ start, end }: Finding) {
    const input = field.current;
    if (!input || input.value !== text) return;
    input.focus();
    input.setSelectionRange(start, end);
  }

  const list = (items: Finding[], label: string) => <ul aria-label={label} className="max-h-56 space-y-2 overflow-y-auto text-rs-sm">
    {items.map(f => <li key={f.ruleId + f.start} className="break-words">
      <button type="button" className="block min-h-8 text-left text-rs-ink hover:underline" onClick={() => select(f)}>
        {f.start > 32 && "…"}{text.slice(Math.max(0, f.start - 32), f.start)}
        <mark className="rounded-sm bg-amber-100 text-amber-950">{f.excerpt}</mark>
        {text.slice(f.end, f.end + 32)}{f.end + 32 < text.length && "…"}
      </button>
      <p className={f.severity === "block" || f.strict ? "text-rs-attention" : "text-rs-ink-muted"}>
        {f.severity === "block" ? "Fix before publishing. " : f.strict ? "Avoid in this brand's writing. " : ""}{f.suggestion}
      </p>
    </li>)}
  </ul>;

  return <div className="space-y-2">
    {fixes.length > 0 && list(fixes, "Writing suggestions")}
    {notes.length > 0 && <details className="text-rs-sm">
      <summary className="min-h-8 cursor-pointer text-rs-ink-muted">
        Show {notes.length} style {notes.length === 1 ? "note" : "notes"}
      </summary>
      {list(notes, "Style notes")}
    </details>}
  </div>;
}
