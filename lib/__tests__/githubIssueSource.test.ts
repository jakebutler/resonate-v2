import { expect, it } from "vitest";
import { issueRequests, parseIssueUrl, renderIssue } from "../githubIssueSource";

const url = "https://github.com/Cloud-Puff/under_score.1/issues/42";
const parts = { owner: "Cloud-Puff", repo: "under_score.1", number: 42 };

it.each(["", "/", "#issuecomment-33", "/#details?x=1"])("accepts only the issue path %s", suffix => {
  expect(parseIssueUrl(url + suffix)).toEqual(parts);
});

it.each([
  url.replace("https", "http"), url.replace("https", "file"),
  ...["www.github.com", "api.github.com", "github.com.evil.invalid", "github.com:443",
    "github.com:8443", "user@github.com", "evil@github.com", "github.com@else.invalid",
    "github.com.", "git\nhub.com"].map(host => url.replace("github.com", host)),
  url + "?", url + "?query#hash", url + "/extra", url + "//",
  url.replace("issues", "pull"), url.replace("issues", "extra/../issues"),
  url.replace("issues", "%2e/issues"), url.replace("/issues", "\\issues"),
  ...[".", "..", "", "%2f", "some thing", "bad!", "é"].flatMap(name =>
    [url.replace(parts.owner, name), url.replace(parts.repo, name)]),
  ...["-bad", "bad-", "a--b", "a_b", "a.b", "a".repeat(40)].map(owner => url.replace(parts.owner, owner)),
  url.replace(parts.repo, "a".repeat(101)),
  ...["", "0", "01", "+1", "-3", "1.0", "1234567890", "42\n", "42 "].map(n => url.replace("42", n)),
])("rejects noncanonical or unsafe input %s", input => {
  expect(parseIssueUrl(input)).toEqual({ reason: "not-an-issue-link" });
});

it("rebuilds five fixed API URLs, preserving no pasted suffix", () => {
  const base = "https://api.github.com/repos/Cloud-Puff/under_score.1/issues/42";
  expect(issueRequests(parts)).toEqual([base, ...[1, 2, 3, 4].map(n => base + "/comments?per_page=25&page=" + n)]);
  expect(parseIssueUrl(url.replace("42", "999999999"))).toMatchObject({ number: 999999999 });
});

const body = { body: "# Heading\n**An invented example**", user: { login: "cloudy" }, created_at: "2026-04-20T08:00:00Z" };
const issue = { ...body, title: "Notes", comments: 2 };
const comment = { ...body, user: { login: "puffy" }, created_at: "2026-04-21T08:00:00Z" };

it("segments Markdown, retaining raw documents for scanning and stable provenance for every passage", () => {
  const { documents, cut } = renderIssue(issue, [comment, comment]);
  expect(cut).toBeNull();
  expect(documents.map(d => d.text)).toEqual(Array(3).fill(body.body));
  expect(documents.map(d => d.excerpts[0].text)).toEqual(Array(3).fill("Heading\nAn invented example"));
  expect(documents.map(d => d.excerpts[0].provenance)).toEqual([
    expect.stringMatching(/Issue body.*cloudy.*2026-04-20/),
    expect.stringMatching(/Comment 1.*puffy.*2026-04-21/),
    expect.stringMatching(/Comment 2.*puffy.*2026-04-21/),
  ]);
});

it("counts UTF-8 bytes in order and never splits or skips past an oversized comment", () => {
  const result = renderIssue({ ...issue, comments: 3, body: "a" }, [
    { ...comment, body: "é".repeat(204799) }, comment, { ...comment, body: "x" },
  ]);
  expect(result.commentsKept).toBe(1);
  expect(result.cut).toEqual({ by: "size", commentsLeftOut: 2 });
  expect(result.documents).toHaveLength(2);
});

it("caps a long issue body on a UTF-8 boundary before considering comments", () => {
  const prefix = "a".repeat(409599);
  const result = renderIssue({ ...issue, body: prefix + "é" }, [comment, comment]);
  expect(result.cut).toEqual({ by: "size", commentsLeftOut: 2 });
  expect(result.documents[0].excerpts[0].text.length).toBe(prefix.length);
  expect(result.commentsKept).toBe(0);
});
