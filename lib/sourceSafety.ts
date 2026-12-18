import { hasLocalPath } from "./localPath";

export type SecretFinding = {
  kind: string;
  line: number;
  preview: string;
};

/**
 * Authoritative secret patterns — the CLI script mirrors these fail-fast locally.
 * Keyword anchors use `(?<![A-Za-z0-9])` instead of `\b`: `_` is a word
 * character, so `\b` never matches inside names like OPENAI_API_KEY or
 * AWS_SECRET_ACCESS_KEY — the most common real-world shapes. Prefixed
 * credential literals (sk-, ghp_, xox-…) match the value itself, independent
 * of any variable name. False positives are acceptable; false negatives are
 * not (D-18 hard-fails the import).
 */
export const SECRET_PATTERNS: { kind: string; pattern: RegExp }[] = [
  { kind: "private key block", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { kind: "openai api key", pattern: /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{16,}/ },
  { kind: "github token", pattern: /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,})/ },
  { kind: "payment provider key", pattern: /(?<![A-Za-z0-9])[sr]k_live_[A-Za-z0-9_]{16,}/ },
  { kind: "slack token", pattern: /(?<![A-Za-z0-9])xox[baprs]-[A-Za-z0-9-]{10,}/ },
  { kind: "google api key", pattern: /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{30,}/ },
  {
    kind: "jwt",
    pattern: /(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/,
  },
  {
    kind: "url credentials",
    pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]*:[^\s@/]*@/,
  },
  {
    kind: "api key assignment",
    pattern: /(?<![A-Za-z0-9])(api[_-]?key|apikey)(?![A-Za-z0-9])\s*[:=]\s*["']?[A-Za-z0-9_\-]{12,}/i,
  },
  { kind: "bearer token", pattern: /(?<![A-Za-z0-9])Bearer\s+[A-Za-z0-9_\-\.]{16,}/ },
  { kind: "aws access key", pattern: /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![0-9A-Z])/ },
  {
    kind: "password assignment",
    pattern: /(?<![A-Za-z0-9])(password|passwd|pwd)(?![A-Za-z0-9])\s*[:=]\s*["']?[^\s"']{6,}/i,
  },
  {
    kind: "aws secret key assignment",
    pattern: /(?<![A-Za-z0-9])(aws[_-]?)?secret[_-]?access[_-]?key(?![A-Za-z0-9])\s*[:=]\s*["']?[A-Za-z0-9/+=]{16,}/i,
  },
  {
    kind: "generic secret assignment",
    pattern: /(?<![A-Za-z0-9])(secret|token)(?![A-Za-z0-9])\s*[:=]\s*["']?[A-Za-z0-9_\-]{16,}/i,
  },
];

/**
 * A line can contain several secrets. Even a short prefix may leak a prior match.
 * Findings carry only a redacted preview — never the secret itself.
 */
export function findSecrets(text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    for (const { kind, pattern } of SECRET_PATTERNS) {
      const match = pattern.exec(lines[index]!);
      if (match) {
        findings.push({
          kind,
          line: index + 1,
          preview: "[redacted]",
        });
      }
    }
  }
  return findings;
}

type Passage = {
  text: string;
  provenance: string;
  sensitivity: string;
  reviewState: string;
};

export function passageEligibility(passage: Passage):
  | { eligible: true }
  | { eligible: false; reason: "not-accepted" | "internal" | "local-path" | "secret" } {
  if (passage.reviewState !== "accepted") return { eligible: false, reason: "not-accepted" };
  if (passage.sensitivity === "internal-only") return { eligible: false, reason: "internal" };
  if (hasLocalPath(passage.text) || hasLocalPath(passage.provenance)) {
    return { eligible: false, reason: "local-path" };
  }
  if (findSecrets(passage.text).length || findSecrets(passage.provenance).length) {
    return { eligible: false, reason: "secret" };
  }
  return { eligible: true };
}

export function checkReturnedCitations(returned: Iterable<string>, offered: Iterable<string>):
  | { ok: true; citations: string[] }
  | { ok: false; reason: string } {
  const allowed = new Set(offered);
  const citations = new Set<string>();
  for (const citation of returned) {
    if (!allowed.has(citation)) {
      return { ok: false, reason: `The draft cites a passage outside its grounding set (${citation}).` };
    }
    citations.add(citation);
  }
  return { ok: true, citations: [...citations] };
}

type SourceDocument = {
  name: string;
  text?: string;
  meta?: unknown;
  excerpts: { text: string; provenance: string; labels?: string[] }[];
};

// Metadata can contain arbitrary nested Convex values. Inspect strings directly
// so escaping, large integers and object keys cannot hide a credential.
function metadataSecret(value: unknown): SecretFinding | undefined {
  if (typeof value === "string") return findSecrets(value)[0];
  if (value && typeof value === "object") {
    for (const [key, field] of Object.entries(value)) {
      const finding = findSecrets(key)[0] ?? metadataSecret(field);
      if (finding) return finding;
    }
  }
}

/** Shared preflight for extracted sources and the authoritative storage boundary. */
export function sourceRefusal(documents: SourceDocument[]): string | null {
  const places: string[] = [];
  for (const [index, document] of documents.entries()) {
    const nameFinding = findSecrets(document.name)[0];
    const name = nameFinding ? `Source ${index + 1}` : `"${document.name}"`;
    const report = (location: string, finding?: SecretFinding) => {
      if (finding && places.length < 10) {
        const kind = finding.kind
          .replace("github", "GitHub").replace("openai", "OpenAI").replace("aws", "AWS")
          .replace("google", "Google").replace("slack", "Slack").replace("api", "API")
          .replace("url", "URL").replace("jwt", "JWT");
        const article = kind === "URL credentials" ? "" : /^[AO]/.test(kind) ? "an " : "a ";
        places.push(`${name}${location} appears to contain ${article}${kind}.`);
      }
    };
    for (const [i, excerpt] of document.excerpts.entries()) {
      const location = `, passage ${i + 1}`;
      report(location, findSecrets(excerpt.text)[0]);
      report(`${location} provenance`, findSecrets(excerpt.provenance)[0]);
      report(`${location} labels`, metadataSecret(excerpt.labels));
    }
    report(" name", nameFinding);
    report("", findSecrets(document.text ?? "")[0]);
    report(" details", metadataSecret(document.meta));
  }
  return places.length ? `This source was not added. ${places.join(" ")}` : null;
}
