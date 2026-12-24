import type { Overview } from "./types";

/** What the owner put away one by one, the last one first. It stays out of the way until somebody looks for it. */
export function ArchivedList({ page, onOpen }: { page: Overview; onOpen: (id: string) => void }) {
  if (!page.archived.length) return null;
  return <details className="rounded-panel border border-rs-line bg-rs-surface">
    <summary className="cursor-pointer px-4 py-3 font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-rs-action">Archived ({page.archived.length})</summary>
    <ul className="divide-y divide-rs-line border-t border-rs-line">
      {page.archived.map(({ id, title }) => <li key={id}>
        <button type="button" onClick={() => onOpen(id)}
          className="w-full px-4 py-3 text-left break-words hover:bg-rs-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-rs-action">{title}</button>
      </li>)}
    </ul>
  </details>;
}
