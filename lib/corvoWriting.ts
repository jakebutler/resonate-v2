// Shared editorial checks for Corvo. Never mutate an author's text silently.
const hype = /\bgame[\s\p{Pd}]*chang(?:ing|ers?)\b/iu;
const jargon = /\b(?:leveraging|paradigm shift|unlock(?:ing)? (?:the |your )?(?:full )?potential|move the needle|cutting[\s\p{Pd}]edge|in today['’]s fast[\s\p{Pd}]paced|take (?:it|\w+) to the next level)\b/iu;

export function corvoWritingIssue(brand: string, ...fields: (string | undefined)[]) {
  if (brand !== "corvo") return null;
  const lines = fields.map(text => (text ?? "").normalize("NFKC").replace(/[\u200b-\u200d\u00ad\ufeff*_]/g, ""));
  if (lines.some(line => hype.test(line))) return {
    blocks: true, message: "Replace “game-changing” or “game-changer” with the specific result you observed.",
  };
  if (lines.some(line => jargon.test(line))) return {
    blocks: false, message: "Check for business jargon. Prefer “using” to “leveraging” and name the concrete change.",
  };
  return null;
}

export const corvoEditorialDirection = [
  "Write for a founder deciding what to try. Start each part with a different concrete observation or decision.",
  "Give each part a distinct lesson. Explain the constraint, the choice and its measured effect in plain language.",
  "Before returning copy, edit out stock introductions, promotional claims, metaphors and vague conclusions.",
  "Never write game-changing, game-changer or variations. Prefer use to leverage. Replace praise with evidence.",
  "Distinguish projects without naming private projects, their owners or internal references. Do not attribute their work to the publisher.",
  "Keep measurements paired with their actual baseline, units and scope. Omit unsupported claims and invented personal experience.",
].join(" ");
