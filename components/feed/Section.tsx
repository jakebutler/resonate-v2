import type { ReactNode } from "react";

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-1"><h3 className="text-rs-sm font-medium text-rs-ink-muted">{title}</h3>{children}</section>;
}
