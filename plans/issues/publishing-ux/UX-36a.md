# UX-36a · GitHub issue reader

## Parent
#247 — Publishing UX overhaul. This is **UX-36a**, in M3 (First series: from an issue link to drafts on the calendar).

## Why
A series starts from a GitHub issue in a private repository. Nothing in the app can read one today. The only link fetcher is the general one in `app/api/campaigns/ingest-document/route.ts:53-170`. It is built for public pages: it has no token, it follows up to five redirects (`:20`), and it reads the whole response into memory before it checks the size (`:149-150`). The only GitHub code, `lib/github.ts`, holds the token that opens pull requests on the blog repository and reads it when the module loads (`lib/github.ts:6`). A reader of private issues must not share that token or that fetcher.

Saved sources are also open to more people than they should be. Any signed-in account can give itself the owner role (plan §16 R1), and the public mutation `createCorpusVersion` (`convex/corpora.ts:60-92`) stores whatever passages and origin the browser sends. So the reader needs its own permission, and its own mark on what it stores that no other path can set.

## What to build
The reader files below, plus `convex/sourceAccess.ts` and protection of existing source readers and writers. Access protection lands in this issue, before the first private source can be stored. UX-36c adds series attachment APIs later.

**`lib/githubIssueSource.ts`** — pure, no network, no Convex.
- `parseIssueUrl(input)` returns `{ owner, repo, number }` or a refusal reason. It accepts exactly `https://github.com/{owner}/{repo}/issues/{n}`, with an optional trailing slash and an optional `#…` fragment, which is dropped. It refuses any other scheme, host (including `www.github.com` and `api.github.com`), port, user name, query string, extra path segment, `.` or `..` as a name, a name with characters GitHub does not allow, and a number that is not 1 to 9 digits without a leading zero.
- `issueRequests({ owner, repo, number })` returns the fixed list of request URLs, each built from the parsed parts with `encodeURIComponent`: `https://api.github.com/repos/{owner}/{repo}/issues/{n}` and the comment pages under it. Nothing from the pasted text other than the three parsed parts reaches a URL.
- `renderIssue(issue, comments)` turns the validated responses into the documents and passages to store. Passages are cut with `segmentMarkdown` (`lib/corpusExtract.ts:127`). Each passage's `provenance` names where it came from: the issue body or comment number, the author's login and the date.

**`convex/githubSources.ts`** — the action `importIssue({ brandId, url })` and one internal mutation that stores the result.

Order of work inside `importIssue`. Each step must finish before the next starts.
1. Signed-in user (`requireUserId`, `convex/campaignAccess.ts:18-24`) and brand access (`requireBrandAccess`, `:26-42`).
2. `parseIssueUrl`. A refusal stops here.
3. `requireGrant(ctx, userId, "source:github-import", "owner/repo")` from UX-67, with owner and repo in lower case. No grant, no fetch.
4. Read `GITHUB_SOURCE_TOKEN` from the Convex settings, inside the handler, at call time. There is no fallback to `GITHUB_TOKEN` or any other setting. Missing token, no fetch.
5. Fetch. Every request goes to `api.github.com` with `redirect: "manual"`, the token as a bearer header, GitHub's JSON accept header and a generic client name. Any 3xx answer is refused, not followed. Pagination links in response headers are never followed; the next page comes from `issueRequests`.
6. Refuse a pull request: an issue response that carries a `pull_request` field.
7. `renderIssue`, then the internal mutation.

**Limits.** At most 100 comments, oldest first. At most 400 KB of kept text (issue body plus comment bodies, in order). At most five requests for one import. Twenty seconds for the whole import, enforced by aborting the request. Every response body is read as a stream with a byte ceiling and the request is aborted at the ceiling; no response is read whole before its size is known. A comment that does not fit is left out whole. When a limit cuts the source short, the import still succeeds and the result says which limit applied and how many comments were left out.

**Storing.** The internal mutation calls `requireGrant` again, in the same transaction as the insert. If the grant was withdrawn while the fetch ran, nothing is stored. It stores through the shared helper `insertCorpusVersion` (`convex/corpora.ts:107-177`), the way `importLabBundle` does (`:188-238`), so the safety scan of UX-36b covers it. UX-36b is a prerequisite; there is no interim storage or scan branch. The storing mutation rechecks brand access as well as the grant.

**Provenance only the reader can set.** New optional fields on `corpora` (`convex/schema.ts:774-782`): the origin value `"github-issue"`, `sourceRepo` (`owner/repo`, lower case), `sourceIssueNumber` and `importedBy`. The schema validator for stored rows gains `"github-issue"`. The argument validator of the public mutation `createCorpusVersion` (`corpusOriginValidator`, `convex/corpora.ts:40-44`) does not, and that mutation cannot set `sourceRepo`, `sourceIssueNumber` or `importedBy`. Document `meta` is free-form and client-writable (`convex/schema.ts:784-789`), so no access decision may read it; it carries display facts only (title, link, comment count, comments left out, which limit applied).

**One access rule, `convex/sourceAccess.ts`.**
- `requireSourceAccess(ctx, userId, source)`: brand access as today, and, when `source.origin` is `"github-issue"`, `requireGrant(ctx, userId, "source:github-import", source.sourceRepo)` from UX-67. A GitHub source with no `sourceRepo` is refused. The decision reads `corpora.origin` and `corpora.sourceRepo` only, never document `meta`.
- `canAccessSource(...)`: the same rule as a yes or no, for lists, built on UX-67's `hasGrant`.
- Sources of any other origin behave exactly as they do today.

**The rule at every point.** Each existing function below calls it before returning or changing anything about a source. Parenthetical UX-36c functions are later work, not prerequisites for this issue:

| Point | Function | Without the grant |
|---|---|---|
| Listed | `listCorpora` | the GitHub source is left out of the list; no error |
| Previewed | `getCorpus`, `listCorpusExcerptPreview` | refused |
| Reviewed | `updateExcerptReview`, `recordExcerptCorrection` | refused |
| Attached | `attachCorpus` (UX-36c later covers `attachSource`) | refused |
| Used | `suggestIdeas`; the drafting context in `convex/draftGeneration.ts:85-146` (UX-36c later covers `eligiblePassagesForCampaign`) | refused; no model call is made |

Other code reads stored citations and may resolve them back to passage text: `convex/campaigns.ts:545`, `convex/queue.ts:33`, `convex/seriesReview.ts:87`, `convex/visualLinkedEvidence.ts:109`, `convex/cohesion.ts`. The implementer searches for every reader of `corpora`, `corpusDocuments` and `corpusExcerpts`, lists each one in the pull request, and gives each the rule or shows that it returns no passage text and no source name.

The refusal message is the same everywhere and names nothing: "You don't have access to one of the sources of this series." It does not say which repository.

**Result.** `{ ok: true, sourceId, repo, issueNumber, title, commentCount, commentsKept, passageCount, cut }` where `cut` is `null` or `{ by: "comments" | "size" | "time", commentsLeftOut }`; or `{ ok: false, reason, message }`. `message` is a sentence for the screen (UX-42b shows it as given).

**Refusals.** Each has one trigger and one test.

| `reason` | Trigger | `message` |
|---|---|---|
| `not-an-issue-link` | `parseIssueUrl` refuses | "That is not a GitHub issue link. It should look like https://github.com/owner/repo/issues/42." |
| `no-access` | `requireGrant` throws `GRANT_REQUIRED` (UX-67), before the fetch or at storing | "You don't have access to import from {owner}/{repo}." |
| `not-set-up` | `GITHUB_SOURCE_TOKEN` is absent or blank | "GitHub sources are not set up on this server." |
| `cannot-read` | 401, 403 or 404 from GitHub | "Resonate could not read {owner}/{repo}. Check that the source token can read that repository and that the issue exists." |
| `moved` | any 3xx | "GitHub answered with a redirect for {owner}/{repo}. Paste the issue's current link." |
| `pull-request` | the response has `pull_request` | "That number is a pull request. Paste an issue link." |
| `rate-limited` | 429, or 403 with no remaining quota | "GitHub is limiting requests right now. Try again in a few minutes." |
| `timed-out` | the time limit passes before the issue itself is read | "GitHub took too long to answer. Try again." |
| `secret-found` | the scan finds a secret | the message of UX-36b, naming the place |

**Logging.** No log line, error message or audit entry contains an issue title, an issue or comment body, a response body or the token. Errors carry the status code and `owner/repo` only.

## Acceptance criteria
- [ ] Table tests for `parseIssueUrl`: one accepted form (with and without trailing slash and fragment) and every refused form listed above.
- [ ] Every URL requested in every test starts with `https://api.github.com/repos/`; the ingest route's `fetchDocumentFromUrl` is not imported or called.
- [ ] UX-67's shared test `expectGrantEnforced` passes on `importIssue`, with spies on the network call and the stored rows: no grant, a removed grant and a malformed setting each give no network call, no stored row and `no-access`. A grant for a different repository gives the same.
- [ ] A grant withdrawn after the fetch and before storing: no `corpora`, `corpusDocuments` or `corpusExcerpts` row is written.
- [ ] `GITHUB_SOURCE_TOKEN` absent while `GITHUB_TOKEN` is set: no network call, `not-set-up`.
- [ ] A 3xx answer is refused and its `Location` is never requested.
- [ ] A pull request number is refused and nothing is stored.
- [ ] 101 comments: 100 kept, `cut.by` is `comments`, `commentsLeftOut` is 1. Text over 400 KB: later comments left out whole, `cut.by` is `size`.
- [ ] A response larger than the ceiling is aborted mid-stream; the test proves the rest was not read.
- [ ] At most five requests are made for one import, whatever the comment count.
- [ ] Each stored passage's `provenance` names issue body or comment number, author and date.
- [ ] The stored row has origin `github-issue`, `sourceRepo`, `sourceIssueNumber` and `importedBy`.
- [ ] Calling the public `createCorpusVersion` with origin `github-issue`, or with any of the three new fields, is rejected by its validator.
- [ ] With a marker string in the issue body, a comment and the token, no captured log line or thrown message contains any of the three, on success and on each refusal.
- [ ] Every row of the refusal table has a test for its trigger and message.
- [ ] Before any private import can be stored, every existing point in the access table and every source-table reader found by the audit enforces `requireSourceAccess` or `canAccessSource`. Cover `getCampaign` and any aggregate response containing sources, titles or passages as well as direct readers. No private source data leaks through brand membership alone.
- [ ] `expectGrantEnforced` covers each existing access-table function: granted user; another signed-in brand owner without a grant; withdrawn, malformed and wrong-repository grants; and a GitHub source missing `sourceRepo`. Lists omit inaccessible sources; other readers/writers refuse without returning private names/text, making model calls or changing rows. Other origins keep existing access behavior.
- [ ] The GitHub storing mutation rejects secrets in document text, passage text or provenance through UX-36b with zero source rows. No future-function test is required in UX-36b.
- [ ] The pull request inventories every reader and writer of the three source tables, including citation resolvers, and proves coverage before enabling import.

## Out of scope
- The safety rules themselves and passage eligibility: UX-36b.
- New series attachment, listing and eligibility APIs: UX-36c. Protection of all existing readers and writers belongs here.
- Any interface: UX-42b.
- Pull requests, discussions, issue search, labels, attachments and images in comments.
- Refreshing a source when the issue changes. Importing the same link again makes a second source.
- Changing `lib/github.ts` or the ingest route.

## Depends on
- UX-67 (#251) (`requireGrant`, including how an action calls it).
- UX-36b (#255): the scan inside `insertCorpusVersion` must exist before this issue can store anything.

## Definition of done
- Tests for the acceptance criteria are written first and fail before the change.
- `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass.
- The issue adds its own block of criteria to `verification/publishing-ux.manifest.json` and `npm run verify:feature -- publishing-ux` passes offline. It edits no other issue's block.
- No change to approval, sending or access behaviour beyond what this issue states.
- New Convex fields are optional and need no data migration; new tables and indexes are listed in the pull request.
- A new status, kind or delivery value is added together with every validator, label map, filter and reader that enumerates it. Here that is the origin `github-issue`: every reader of `corpora.origin` is listed in the pull request.
- Interface copy uses the words of plan §4.2 and none of its barred words. This applies to every `message` above.
- Fixtures are invented text. No real issue, repository name or token appears in a test.
- If this contract is wrong or cannot be met as written, stop and say so on the issue. Do not improvise around it.
- The pull request lists anything in this issue that was not done, and why.

## Routing
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.9, §6, §15 B12, §16 R1. Those sections are normative.
