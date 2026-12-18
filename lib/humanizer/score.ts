import type { Finding, Severity } from "./rule";

export type Summary = {
  bySeverity: Record<Severity, number>;
  byFamily: Record<string, number>;
  score: number;
};

// Editing priority only. A hard stop outweighs several style suggestions.
export function summarize(findings: Finding[]): Summary {
  const bySeverity = { block: 0, revise: 0, note: 0 };
  const byFamily: Record<string, number> = {};
  for (const { family, severity } of findings) {
    bySeverity[severity]++;
    byFamily[family] = (byFamily[family] ?? 0) + 1;
  }
  return { bySeverity, byFamily, score: Math.min(100, bySeverity.block * 40 + bySeverity.revise * 10 + bySeverity.note) };
}
