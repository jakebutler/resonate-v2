import { corvoWritingIssue } from "./corvoWriting";
import { containsPlaceholderTokens, PLACEHOLDER_TOKEN_PATTERN } from "./campaignDrafts";
import { framingOpener } from "./cohesion";
import { findUnpublishable } from "./publishableText";

export type SequencePart = {
  partId: string;
  seq: number;
  title: string;
  content: string;
  firstComment?: string;
  /** Citations stored on the post, rather than passages offered for drafting. */
  citations: readonly string[];
};

export type SequenceCheckContext = { sourced: boolean; brandId?: string };
export type SequenceCheckCode =
  | "brand-language"
  | "empty-text"
  | "source-marker"
  | "placeholder-text"
  | "repeated-opening"
  | "no-passage-cited"
  | "cannot-be-sent";
export type SequenceCheckNote = {
  partId: string;
  code: SequenceCheckCode;
  blocks: boolean;
  message: string;
};
export type SequenceCheckResult = { notes: SequenceCheckNote[]; blocked: boolean };

type FindingKind = ReturnType<typeof findUnpublishable>[number]["kind"];

/** Read the current parts without changing text, citations or their order. */
export function checkSequence(
  parts: readonly SequencePart[],
  context: Readonly<SequenceCheckContext>,
): SequenceCheckResult {
  const notes: SequenceCheckNote[] = [];
  const openers = new Map<string, number>();
  // Part ids also break sequence ties, so array order never decides the result.
  const ordered = [...parts].sort((a, b) => a.seq - b.seq ||
    (a.partId < b.partId ? -1 : a.partId > b.partId ? 1 : 0));

  for (const part of ordered) {
    const add = (code: SequenceCheckCode, message: string) => notes.push({
      partId: part.partId,
      code,
      blocks: code === "empty-text" || code === "source-marker" || code === "placeholder-text",
      message,
    });
    const fields = [part.content, part.firstComment ?? ""];
    const kinds = new Set(fields.flatMap(text => findUnpublishable(text).map(finding => finding.kind)));
    const label = `Part ${part.seq}`;
    const hasText = part.content.trim().length > 0;

    if (!hasText) add("empty-text", `${label} has no text yet.`);
    if (kinds.has("source-marker")) {
      add("source-marker", `${label} still contains a source marker. Remove it before this goes on the calendar.`);
    }
    // Reuse the existing token pattern and finder. Ignore only the individual
    // tokens that contain source markers, never other tokens in the same part.
    const hasPlaceholderToken = fields.some(text => containsPlaceholderTokens(text) &&
      [...text.matchAll(new RegExp(PLACEHOLDER_TOKEN_PATTERN))].some(([token]) =>
        !findUnpublishable(token).some(finding => finding.kind === "source-marker")));
    if (kinds.has("unfilled-placeholder") || hasPlaceholderToken) {
      add("placeholder-text", `${label} still contains placeholder text.`);
    }

    const language = corvoWritingIssue(context.brandId ?? "", part.title, ...fields);
    if (language) notes.push({ partId: part.partId, code: "brand-language", ...language });
    const opener = framingOpener(part.content);
    if (opener) {
      const earlier = openers.get(opener);
      if (earlier !== undefined) {
        add("repeated-opening", `${label} opens the same way as part ${earlier}.`);
      } else {
        openers.set(opener, part.seq);
      }
    }
    if (context.sourced && hasText && part.citations.length === 0) {
      add("no-passage-cited", `${label} does not draw on any passage from the sources.`);
    }
    // A fixed kind order keeps multiple advisory notes deterministic too.
    const advisoryKinds: FindingKind[] = ["local-path", "private-address", "internal-link"];
    for (const kind of advisoryKinds) {
      if (kinds.has(kind)) {
        add("cannot-be-sent", `${label} contains something that cannot be sent as it is: ${kind.replaceAll("-", " ")}.`);
      }
    }
  }

  return { notes, blocked: notes.some(note => note.blocks) };
}
