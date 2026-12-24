/**
 * LinkedIn rewrites every link in a published post to lnkd.in, and Buffer
 * returns that rewritten text. These helpers find the short links, read the
 * real address from LinkedIn's public "leaving LinkedIn" page, and compare
 * addresses without caring about www, tracking parameters or a trailing slash.
 */
const SHORT = /https?:\/\/lnkd\.in\/[A-Za-z0-9_-]+/g;
const ANY = /https?:\/\/[^\s<>"')\]]+/g;
const MAX_PAGE_CHARS = 400_000;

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

function outside(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.replace(/&amp;/g, "&"));
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password || url.href.length > 2000) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** The address behind one lnkd.in link, or null when LinkedIn did not say. The target itself is never requested. */
export async function resolveShortLink(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  if (!/^https:\/\/lnkd\.in\/[A-Za-z0-9_-]+$/.test(url)) return null;
  try {
    const response = await fetchImpl(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { Accept: "text/html" },
    });
    if (response.status >= 300 && response.status < 400)
      return outside(response.headers.get("location"));
    if (!response.ok) return null;
    const html = (await response.text()).slice(0, MAX_PAGE_CHARS);
    const anchor = (html.match(/<a\b[^>]*>/gi) ?? []).find((tag) =>
      /data-tracking-control-name="external_url_click"/.test(tag),
    );
    return outside(anchor?.match(/\bhref="([^"]+)"/)?.[1]);
  } catch {
    return null;
  }
}
