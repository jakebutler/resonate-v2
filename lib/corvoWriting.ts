import { brandFindings } from "./humanizer/brandRules";

export function corvoWritingIssue(brand: string, ...fields: (string | undefined)[]) {
  const issues = fields.flatMap(text => brandFindings(text ?? "", brand));
  const issue = issues.find(f => f.severity === "block") ?? issues[0];
  return issue ? { blocks: issue.severity === "block", message: issue.suggestion } : null;
}

export const corvoEditorialDirection = [
  "Write for a founder deciding what to try. Start each part with a different concrete observation or decision.",
  "Give each part a distinct lesson. Explain the constraint, the choice and its measured effect in plain language.",
  "Before returning copy, edit out stock introductions, promotional claims, metaphors and vague conclusions.",
  "Never write game-changing, game-changer or variations. Prefer use to leverage. Replace praise with evidence.",
  "Distinguish projects without naming private projects, their owners or internal references. Do not attribute their work to the publisher.",
  "Keep measurements paired with their actual baseline, units and scope. Omit unsupported claims and invented personal experience.",
].join(" ");
