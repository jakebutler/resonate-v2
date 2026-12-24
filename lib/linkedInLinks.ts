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
