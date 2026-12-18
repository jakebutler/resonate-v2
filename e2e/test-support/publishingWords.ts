import type { Locator } from "@playwright/test";

// Publishing plan §4.2. Keep setup/review vocabulary checks on this shared list.
export const BARRED_PUBLISHING_WORDS = [
  "item", "companion", "variant", "campaign", "entry", "slot", "installment", "corpus", "corpus version", "document", "excerpt",
  "shape", "working set", "destination", "channel mapping", "manual delivery", "voice pack", "gate", "hold", "ingest", "materialize",
  "provider", "intent", "receipt", "packet", "canonical", "payload", "fingerprint", "SHA", "idempotency", "Convex", "Clerk", "legacy",
  "simulated", "dry-run", "commit", "spawn", "MVP", "operator", "pillar", "satellite", "cohesion",
] as const;
const escaped = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
export function barredPublishingCopy(strings: readonly string[], userAndSourceContent: readonly string[] = []) {
  const exceptions = [...userAndSourceContent].filter(Boolean).sort((a, b) => b.length - a.length);
  const text = strings.map(value => exceptions.reduce((copy, ownText) => copy.split(ownText).join(" "), value)).join("\n");
  return BARRED_PUBLISHING_WORDS.filter(word => new RegExp(`\\b${escaped(word)}\\b`, "i").test(text));
}

/** Read visible interface text and accessible names only inside the new setup/review surface.
 * Input values are deliberately omitted. Explicit source and user strings are excluded,
 * while nearby field labels, counts, hints, notices and actions still get checked.
 */
export async function readPublishingCopy(surface: Locator, userAndSourceContent: readonly string[] = []) {
  const strings = await surface.evaluate(root => {
    const visible = (element: Element) => {
      const style = getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden" && !element.closest('[hidden], [aria-hidden="true"]') && element.getClientRects().length > 0;
    };
    const output: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement && visible(node.parentElement) && !node.parentElement.closest("textarea, input, script, style")) output.push(node.textContent ?? "");
    }
    for (const element of [root, ...root.querySelectorAll("*")]) {
      if (!visible(element)) continue;
      for (const attribute of ["aria-label", "title", "alt", "placeholder"]) {
        const value = element.getAttribute(attribute); if (value) output.push(value);
      }
    }
    return output;
  });
  return barredPublishingCopy(strings, userAndSourceContent);
}
