import { describe, expect, it, vi } from "vitest";
import { linkKey, plainLinks, sameLinkedInPost, shortLinks } from "../linkedInLinks";
import { resolveShortLink } from "../linkedInShortLink";

describe("links in published posts", () => {
  it("finds each short link once and leaves punctuation out", () => {
    const text = "Read https://lnkd.in/aB-1_x. Again http://lnkd.in/aB-1_x, and https://example.com/a?b=1).";
    expect(shortLinks(text)).toEqual(["https://lnkd.in/aB-1_x"]);
    expect(plainLinks(text)).toEqual(["https://example.com/a?b=1"]);
  });
  it("treats www, tracking, case of host and a trailing slash as the same page", () => {
    const key = linkKey("https://example.com/blog/post");
    for (const same of ["https://www.example.com/blog/post/", "http://EXAMPLE.com/blog/post?utm_source=x#top"])
      expect(linkKey(same)).toBe(key);
    expect(linkKey("https://example.com/blog/Post")).not.toBe(key);
    for (const bad of [undefined, "", "javascript:alert(1)", "not a link"]) expect(linkKey(bad)).toBeNull();
  });
});

describe("reading a short link", () => {
  const link = "https://lnkd.in/abc";
  const html = (tag: string) => vi.fn().mockResolvedValue(new Response(`<html>${tag}</html>`));
  it("reads the address from the notice page, whatever the attribute order", async () => {
    const attr = 'data-tracking-control-name="external_url_click"';
    expect(await resolveShortLink(link, html(`<a href="https://example.com/a?x=1&amp;y=2" ${attr}>`)))
      .toBe("https://example.com/a?x=1&y=2");
    expect(await resolveShortLink(link, html(`<a href="https://other.example"> <a ${attr} href="https://example.com/a">`)))
      .toBe("https://example.com/a");
  });
  it("reads a plain redirect without following it", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(null, { status: 301, headers: { location: "https://example.com/a" } }));
    expect(await resolveShortLink(link, fetchImpl)).toBe("https://example.com/a");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });
  it("returns nothing for a refusal, an odd page, a script address or a lost connection", async () => {
    expect(await resolveShortLink(link, vi.fn().mockResolvedValue(new Response("", { status: 429 })))).toBeNull();
    expect(await resolveShortLink(link, html("<p>Sign in</p>"))).toBeNull();
    expect(await resolveShortLink(link, html('<a data-tracking-control-name="external_url_click" href="javascript:x">'))).toBeNull();
    expect(await resolveShortLink(link, vi.fn().mockRejectedValue(new Error("offline")))).toBeNull();
  });
  it("is not fooled by comments, scripts or look-alike attributes", async () => {
    const attr = 'data-tracking-control-name="external_url_click"';
    const page = `<!-- <a ${attr} href="https://evil.example/1"> --><script>"<a ${attr} href='https://evil.example/2'>"</script>
      <a data-href="https://evil.example/3" ${attr} href='https://example.com/real'>`;
    expect(await resolveShortLink(link, html(page))).toBe("https://example.com/real");
    expect(await resolveShortLink(link, html(`<a data-href="https://evil.example/3" ${attr}>`))).toBeNull();
  });
  it("stops reading an endless page", async () => {
    let sent = 0;
    const cancel = vi.fn();
    const body = new ReadableStream({
      pull(controller) { sent += 65_536; controller.enqueue(new Uint8Array(65_536)); }, cancel,
    });
    expect(await resolveShortLink(link, vi.fn().mockResolvedValue(new Response(body)))).toBeNull();
    expect(cancel).toHaveBeenCalled();
    expect(sent).toBeLessThan(1_000_000);
  });
  it("never requests an address that is not a short link", async () => {
    const fetchImpl = vi.fn();
    for (const bad of ["https://lnkd.in.evil.example/a", "https://lnkd.in/a/../b", "http://169.254.169.254/"])
      expect(await resolveShortLink(bad, fetchImpl)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("two addresses of one LinkedIn post", () => {
  const feed = (name: string) => `https://www.linkedin.com/feed/update/urn:li:${name}`;
  it("compares LinkedIn's own number in every form of the address", () => {
    for (const other of ["https://linkedin.com/feed/update/urn%3Ali%3Ashare%3A71/?utm_source=x", "https://www.linkedin.com/posts/me_we-share-3-tips-share-71-AbCd"])
      expect(sameLinkedInPost(feed("share:71"), other)).toBe(true);
    expect(sameLinkedInPost(feed("share:71"), feed("share:72"))).toBe(false);
    expect(sameLinkedInPost("https://www.linkedin.com/a", "https://www.linkedin.com/b")).toBe(false);
  });
  it("does not guess between different kinds of number, or without an address", () => {
    expect(sameLinkedInPost(feed("share:71"), feed("activity:72"))).toBeNull();
    expect(sameLinkedInPost(feed("share:71"), undefined)).toBeNull();
    expect(sameLinkedInPost("not an address", "not an address")).toBeNull();
  });
});
