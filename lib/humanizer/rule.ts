export type Severity = "block" | "revise" | "note";
export type Finding = {
  ruleId: string;
  family: string;
  severity: Severity;
  start: number;
  end: number;
  excerpt: string;
  suggestion: string;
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
