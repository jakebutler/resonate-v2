/**
 * LinkedIn rewrites every link in a published post to lnkd.in, and Buffer
 * returns that rewritten text. These helpers find the short links and compare
 * addresses without caring about www, tracking parameters or a trailing slash.
 * linkedInShortLink.ts looks up what a short link points to.
 */
const SHORT = /https?:\/\/lnkd\.in\/[A-Za-z0-9_-]+/g;
const ANY = /https?:\/\/[^\s<>"')\]]+/g;

export function shortLinks(text: string): string[] {
  return [...new Set((text.match(SHORT) ?? []).map((url) => url.replace(/^http:/, "https:")))];
}

/** Every full address written out in the text, without the short ones. */
export function plainLinks(text: string): string[] {
  return [
    ...new Set(
      (text.match(ANY) ?? [])
        .map((url) => url.replace(/[.,;:!?]+$/, ""))
        .filter((url) => !/^https?:\/\/lnkd\.in\//.test(url)),
    ),
  ];
}

/** Two addresses with the same key are the same page. */
export function linkKey(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    return host + (url.pathname.replace(/\/+$/, "") || "/");
  } catch {
    return null;
  }
}

/** Page addresses an imported post links to, comparable with an article's address. */
export function historyLinkKeys(row: { text: string; links: readonly { target?: string }[] }) {
  return [...row.links.map((link) => link.target), ...plainLinks(row.text)]
    .map((url) => linkKey(url))
    .filter((key) => key !== null);
}

/**
 * Whether two addresses name the same LinkedIn post, or null when they cannot
 * say. LinkedIn numbers one post separately as a share and as an activity.
 */
export function sameLinkedInPost(a: string | undefined, b: string | undefined): boolean | null {
  const name = (value: string | undefined) => {
    const key = linkKey(value);
    if (!key) return null;
    // The last one: words in the address can look like a name too.
    const named = /.*(share|ugcpost|activity)[:-](\d+)/.exec(key.replace(/%3a/gi, ":").toLowerCase());
    return named ? { kind: named[1], id: named[2] } : { kind: "page", id: key };
  };
  const [first, second] = [name(a), name(b)];
  return first && second && first.kind === second.kind ? first.id === second.id : null;
}
