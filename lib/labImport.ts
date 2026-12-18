import { isUnusableExtract, segmentDocument, type DocumentKind, kindForFileName } from "@/lib/corpusExtract";
import { findSecrets, sourceRefusal, type SecretFinding } from "./sourceSafety";

export { findSecrets as secretScan, SECRET_PATTERNS, type SecretFinding } from "./sourceSafety";

export type LabDocumentBundle = {
  name: string;
  kind: DocumentKind;
  text: string;
  excerpts: {
    text: string;
    provenance: string;
    unusable: boolean;
    unusableReason?: string;
  }[];
};

/**
 * Front-matter provenance for lab entries (#64): `type:` front-matter plus the
 * date prefix in the filename, e.g. "2026-05-26 · hypothesis".
 */
export function frontMatterProvenance(text: string, name: string): string {
  const dateMatch = name.match(/(\d{4}-\d{2}-\d{2})/);
  const typeMatch = text.match(/^type:\s*(.+)$/m);
  const parts = [dateMatch?.[1], typeMatch?.[1]?.trim()].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : name;
}

export class SecretScanFailure extends Error {
  readonly documentName: string;
  readonly findings: SecretFinding[];

  constructor(documentName: string, findings: SecretFinding[], message: string) {
    super(message);
    this.name = "SecretScanFailure";
    this.documentName = documentName;
    this.findings = findings;
  }
}

/**
 * Classify and segment lab files with the same extraction pipeline as uploads.
 * Reject secrets in the original file or any generated passage (D-18).
 */
export function buildLabDocument(name: string, text: string): LabDocumentBundle {
  const kind = kindForFileName(name);
  if (!kind) {
    throw new Error("Unsupported format. Choose a supported source file.");
  }

  const provenance =
    kind === "md" || kind === "txt" ? frontMatterProvenance(text, name) : name;
  const excerpts = segmentDocument({ name, kind, text }).map((excerpt) => ({
    ...excerpt,
    provenance: excerpt.provenance === "document text" ? provenance : `${provenance} · ${excerpt.provenance}`,
  }));

  const document = { name, kind, text, excerpts };
  // Check even unusable passages before the CLI filters them out.
  const refusal = sourceRefusal([document]);
  if (refusal) {
    const nameFindings = findSecrets(name);
    throw new SecretScanFailure(nameFindings.length ? "[redacted]" : name, [
      ...nameFindings, ...findSecrets(text),
    ], refusal);
  }
  return document;
}

export function summarizeLabBundle(documents: LabDocumentBundle[]) {
  const excerptCount = documents.reduce(
    (total, document) => total + document.excerpts.length,
    0
  );
  const usableCount = documents.reduce(
    (total, document) =>
      total +
      document.excerpts.filter(
        (excerpt) => !excerpt.unusable && !isUnusableExtract(excerpt.text).unusable
      ).length,
    0
  );
  return { documentCount: documents.length, excerptCount, usableCount };
}
