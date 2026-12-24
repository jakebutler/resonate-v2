import { parse, type DefaultTreeAdapterTypes } from "parse5";

const MAX_BYTES = 400_000;

function outside(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password || url.href.length > 2000) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Reads at most MAX_BYTES and drops the connection. The size a server states is not trusted. */
async function readPage(response: Response): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The link LinkedIn's "leaving LinkedIn" page offers, read from the parsed page. */
function noticeTarget(html: string): string | null {
  const nodes: DefaultTreeAdapterTypes.ChildNode[] = [...parse(html).childNodes];
  for (let node = nodes.shift(); node; node = nodes.shift()) {
    if (!("tagName" in node)) continue;
    const attribute = (name: string) => node.attrs.find((attr) => attr.name === name)?.value;
    if (node.tagName === "a" && attribute("data-tracking-control-name") === "external_url_click")
      return outside(attribute("href"));
    nodes.unshift(...node.childNodes);
  }
  return null;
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
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      return outside(response.headers.get("location"));
    }
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const html = await readPage(response);
    return html === null ? null : noticeTarget(html);
  } catch {
    return null;
  }
}
