// Match URLs as a unit so a remote site's path cannot look like a home
// directory. Explicit file and localhost URLs take precedence over that skip.
const prefixes = {
  file: /file:\/\//,
  localhost: /(?:[a-z][a-z0-9+.-]*:\/\/(?:[^\s/@]*@)?|\/\/)?localhost(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}_-])/u,
  remote: /[a-z][a-z0-9+.-]+:\/\//,
  unix: /\/(?:(?:Users|home|Volumes)\/(?=[\p{L}\p{N}_~@$+%-]|\.[\p{L}\p{N}_.-])|private\/)/u,
  home: /~\/(?=[\p{L}\p{N}_~@$+%-]|\.[\p{L}\p{N}_.-])/u,
  drive: /[a-z]:[\\/]/,
  unc: /(?:\\\\|\/\/)[^\s\\/:<>"'`()[\],;]+[\\/]/,
};

export type LocalPathMatch = {
  kind: Exclude<keyof typeof prefixes, "remote">;
  /** Half-open JavaScript string offsets, including the scheme when present. */
  start: number;
  end: number;
};

const boundary = /(?<![\p{L}\p{N}_./-])/u;
const tail = /[^\s<>"'`“”‘’()[\]{},;]*/;
const alternatives = Object.entries(prefixes)
  .map(([kind, pattern]) => "(?<" + kind + ">" + pattern.source + ")")
  .join("|");
const references = new RegExp(boundary.source + "(?:" + alternatives + ")" + tail.source, "giu");

export function findLocalPaths(text: string): LocalPathMatch[] {
  const matches: LocalPathMatch[] = [];
  for (const match of text.matchAll(references)) {
    const groups = match.groups!;
    if (groups.remote) continue;
    const kind = Object.keys(groups).find((key) => groups[key]) as LocalPathMatch["kind"];
    const value = match[0].replace(/[.!?:…]+$/u, "");
    matches.push({ kind, start: match.index, end: match.index + value.length });
  }
  return matches;
}

export function hasLocalPath(text: string): boolean {
  return findLocalPaths(text).length > 0;
}
