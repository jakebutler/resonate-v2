import { ConvexError } from "convex/values";
import { parseCorpusCitation } from "./campaignGrounding";
import { findLocalPaths } from "./localPath";

/** Only standalone groups qualify. In particular, never edit a nested prompt. */
export function extractSourceMarkers(text: string) {
  const citations = new Set<string>();
  const lines: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    let depth = 0;
    let start = -1;
    let cursor = 0;
    let clean = "";
    for (let i = 0; i < line.length; i++) {
      if (line[i] === "[") {
        if (depth === 0) start = i;
        depth++;
      } else if (line[i] === "]" && depth > 0) {
        depth--;
        if (depth || start < 0) continue;
        const group = line.slice(start + 1, i);
        if (group.includes("[")) continue;
        const ids = group.trim().split(/\s*[,;]\s*|\s+/);
        if (!ids.every(id => parseCorpusCitation(id))) continue;
        for (const id of ids) citations.add(id);
        clean += line.slice(cursor, start);
        const left = clean.trimEnd();
        cursor = i + 1;
        while (cursor < line.length && /\s/.test(line[cursor]!)) cursor++;
        const spaced = clean !== left || cursor > i + 1;
        clean = left;
        if (spaced && clean && cursor < line.length && !/[.,!?;:…)]/.test(line[cursor]!)) {
          clean += " ";
        }
      }
    }
    if (!cursor) lines.push(line);
    else if (clean || cursor < line.length) lines.push(clean + line.slice(cursor));
  }
  return {
    cleanText: citations.size ? lines.join(text.includes("\r\n") ? "\r\n" : "\n") : text,
    citations: [...citations],
  };
}

type Kind = "source-marker" | "unfilled-placeholder" | "local-path" | "private-address" | "internal-link";

function privateAddress(authority: string) {
  // Canonicalize IPv4 shorthand, credentials, ports and IPv6 compression without DNS.
  let host: string;
  try {
    host = new URL("https://" + authority.replace(/[.!…]+$/u, "")).hostname;
  } catch {
    return false;
  }
  if (/^\[(?:::1\]|f[cd][a-f0-9]{2}:|fe[89ab][a-f0-9]:)/.test(host)) return true;
  const mapped = /^\[::ffff:([a-f0-9]+):[a-f0-9]+\]$/.exec(host);
  if (!mapped && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
  const [first, second] = mapped
    ? [parseInt(mapped[1]!, 16) >> 8, parseInt(mapped[1]!, 16) & 255]
    : host.split(".").map(Number);
  return first === 127 || first === 10 || (first === 192 && second === 168) ||
    (first === 172 && second >= 16 && second <= 31) || (first === 169 && second === 254);
}

export function findUnpublishable(text: string) {
  const matches: { start: number; kind: Kind }[] = [];
  const privateStarts = new Set<number>();
  const links = /(?<![\p{L}\p{N}_./-])(?:[a-z][a-z0-9+.-]*:)?\/\/([^\s/?#<>"'“”‘’\x60(){},;]+)/giu;
  for (const match of text.matchAll(links)) {
    if (privateAddress(match[1]!)) {
      privateStarts.add(match.index);
      matches.push({ start: match.index, kind: "private-address" });
    }
  }
  for (const { start, kind } of findLocalPaths(text)) {
    if (!privateStarts.has(start)) {
      matches.push({ start, kind: kind === "localhost" ? "private-address" : "local-path" });
    }
  }
  for (const [pattern, kind] of [
    [/corpus:\/\//gi, "source-marker"],
    [/\{\{[^{}]*\}\}/g, "unfilled-placeholder"],
    [/t3-thread:\/\//gi, "internal-link"],
  ] as const) {
    for (const match of text.matchAll(pattern)) matches.push({ start: match.index, kind });
  }
  return matches.sort((a, b) => a.start - b.start).map(({ kind }) => ({ kind, preview: "[redacted]" }));
}

export function assertPublishable(fields: Record<string, string | undefined>) {
  const findings = Object.entries(fields).flatMap(([field, text]) =>
    findUnpublishable(text ?? "").map(finding => ({ field, ...finding }))
  );
  if (!findings.length) return;
  const issues = findings.map(({ field, kind }) => field + " (" + kind + ")");
  throw new ConvexError({
    code: "UNPUBLISHABLE_TEXT",
    message: "Fix these fields before approval. " + [...new Set(issues)].join(", ") + ".",
    findings,
  });
}
