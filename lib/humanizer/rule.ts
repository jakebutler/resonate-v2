export type Severity = "block" | "revise" | "note";
export type Finding = {
  ruleId: string;
  family: string;
  severity: Severity;
  start: number;
  end: number;
  excerpt: string;
  suggestion: string;
  /** Generated copy must not keep this phrase. Author text only sees a strong warning. */
  strict?: boolean;
};

export function rule(id: string, family: string, severity: Severity, description: string,
  matches: RegExp | ((text: string) => RegExpMatchArray[])) {
  return {
    id, family, severity, description,
    find(text: string): Finding[] {
      const hits = typeof matches === "function" ? matches(text) : Array.from(text.matchAll(matches));
      return hits.map(({ 0: excerpt, index: start = 0 }) => ({
        ruleId: id, family, severity, start, end: start + excerpt.length, excerpt, suggestion: description,
      }));
    },
  };
}

export function strict<T extends { find(text: string): Finding[] }>(r: T): T {
  return { ...r, find: (text: string) => r.find(text).map(f => ({ ...f, strict: true })) };
}
