// Factual preservation and single-pass review inspired by blader/humanizer
// and harshaneel/humanize (MIT, see NOTICE).
import { z } from "zod";
import { parseDraft, type PartDraft } from "../seriesDrafting";
import { detect, HUMANIZER_RULES_VERSION } from "./patterns";
import { summarize, type Summary } from "./score";

const change = z.object({
  ruleId: z.string(), before: z.string().min(1).max(500), after: z.string().max(500),
}).strict();
const revision = z.object({ text: z.string(), changes: z.array(change).max(50) }).strict();

export type Humanizer = {
  rulesVersion: string;
  applied: boolean;
  rejectedReason?: string;
  before: Summary;
  after: Summary;
  changes: z.infer<typeof change>[];
};

export type ReviewedDraft = PartDraft & { humanizer: Humanizer };

// Sort without deduplicating. Match URLs first so a numeric path or fragment
// cannot be traded for a measurement or hashtag elsewhere in the copy.
const linkOrTag = /\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>"“”]+|#[\p{L}\p{M}\p{N}_]+/u;
const number = /[+\-−]?[$€£¥]?(?:\d+(?:[.,:/]\d+)*|[.,]\d+)/;
const unit = /[ \t]?(?:°[CF]|[%‰°℃℉]|(?:kg|mg|g|lbs?|oz|ml|l|km|cm|mm|mi|ft|m|mph|kph|km\/h|m\/s|ms|s|sec|mins?|hrs?|[kmgt]?i?b|mbps|[kmgt]?hz|kw[h]?|bps|pp|usd|eur|gbp|percent|million|billion|(?:kilo|milli|centi)?(?:metre|meter|gram|litre|liter)s?|inches|feet|yards?|miles?|pounds?|hours?|minutes?|seconds?|days?|weeks?|months?|years?|watts?)\b)|[\p{L}µ]+/u;
const protectedToken = new RegExp(linkOrTag.source + "|" + number.source + "(?:" + unit.source + ")?", "giu");

function protectedTokens(text: string) {
  const tokens = text.match(protectedToken) ?? [];
  return JSON.stringify(tokens.map(t => t.replace(/[.,;!?)]+$/, "")).sort());
}

export function reviewRevision(draft: PartDraft, candidate: unknown, brand: string, offered: string[]): ReviewedDraft {
  const findings = detect(draft.content, { brand });
  const before = summarize(findings);
  function keep(rejectedReason?: string): ReviewedDraft {
    return { ...draft, humanizer: {
      rulesVersion: HUMANIZER_RULES_VERSION, applied: false, before, after: before, changes: [],
      ...(rejectedReason ? { rejectedReason } : {}),
    } };
  }
  if (!before.bySeverity.block && !before.bySeverity.revise) return keep();
  const parsed = revision.safeParse(candidate);
  if (!parsed.success) return keep("The edit had an invalid format.");
  const { changes } = parsed.data;
  const content = parsed.data.text.trim();
  const result = parseDraft({ content, citations: draft.citations }, offered);
  if (!result || result.content !== content) return keep("The edit failed the source or publishing checks.");
  if (content === draft.content) return keep("The edit made no change.");
  if (protectedTokens(content) !== protectedTokens(draft.content)) return keep("A measurement, link or hashtag changed.");
  const originalLength = Array.from(draft.content).length;
  if (Math.abs(Array.from(content).length - originalLength) * 100 > originalLength * 15) {
    return keep("The length changed by more than 15%.");
  }
  const after = summarize(detect(content, { brand }));
  if (after.bySeverity.block || after.bySeverity.revise > before.bySeverity.revise) {
    return keep("The edit left a blocked phrase or added more patterns.");
  }
  // Never retain free-form provider explanations or unrelated snippets.
  if (!changes.every(c => findings.some(f => f.ruleId === c.ruleId) &&
      draft.content.includes(c.before) && content.includes(c.after))) {
    return keep("The change list did not match the text.");
  }
  return { ...result, humanizer: { rulesVersion: HUMANIZER_RULES_VERSION, applied: true, before, after, changes } };
}
