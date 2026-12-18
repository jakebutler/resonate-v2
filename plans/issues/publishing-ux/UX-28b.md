# UX-28b · Service checks: database server

## Parent
#247 — Publishing UX overhaul. This is **UX-28b**, in M6 — Accounts and settings.

## Why
The runtime used by the feature must verify its setup. `convex/aeoCrawl.ts` and `convex/keywordResearch.ts` read Firecrawl settings from the database server. `convex/bufferLive.ts` does the same for Buffer. Series drafting now uses `convex/seriesDrafting.ts` and `campaignDraftingCredential` in `lib/campaignDrafting.ts`, not the web drafting key. There is no Resend implementation in the integrated source; a configured key cannot prove an email arrived.

## What to build
Extend the UX-28a result with `environmentKind: "local" | "hosted" | "unknown"`. Derive it server-side from the database URL. Loopback is local, a non-loopback HTTPS host is hosted and missing or invalid configuration is unknown. Never return the URL or deployment id. Test all three.
Add `convex/serviceChecks.ts` for authorized setup reads and explicit, bounded read-only checks, returning the `lib/serviceChecks.ts` contract of UX-28a. A query reads no network and grants no authority. A check runs on the database server, retains only normalized safe results, and rechecks authorization before storing a delayed response. Scope results to the current person, brand, capability, runtime and configuration; changed settings invalidate current verification without exposing a key or its digest. Keep old verifiedAt as historical only. An old response cannot replace a newer check. Missing/disabled/not-implemented is never a pass.

| Capability id | Authoritative setup / safe check |
|---|---|
| `github.source-read.database` | `GITHUB_SOURCE_TOKEN` and UX-67 repository grant; use the bounded fixed-host reader's read-only access boundary for an authorized repository. Check access without importing/storing an issue body or comments; never fall back to `GITHUB_TOKEN`. |
| `github.article-pr.database` | Visual article export (`convex/visualPublication.ts` and its action implementation) uses the database's `lib/github.ts` configuration and `GITHUB_TOKEN`; read-only permission metadata only. Label permission evidence, not a completed export. |
| `github.pr-date.database` | `convex/githubPrSync.ts`, same runtime's effective publishing token/configuration; read-only permission metadata for an authorized saved article's recorded repository. No frontmatter or PR write; success does not prove an update happened. |
| `buffer.discovery.database` | Database `BUFFER_API_KEY`, validation approval and read-only Buffer organisation/channel lookup in `lib/providerAdapters.ts`. Do not create accounts or update publishing evidence here. |
| `buffer.send.database` | Report `bufferLiveChecks` and relevant backoff plus the preceding read-only access evidence separately. Sending enabled is setup, not a successful send. State “Sending is set up. A connection check does not send a post.” Never invoke submit. |
| `drafting.database` | Resolve `campaignDraftingCredential` exactly: Cortex first, OpenAI fallback only when no Cortex key, with effective model and existing cost ceiling. Read-only model/access metadata if supported; otherwise configured, not verified. Never draft or call mock generation. |
| `firecrawl.access.database` | Database `FIRECRAWL_API_KEY`; existing `firecrawlProviderAdapter.validateConnection` credit-usage request only, under database `LIVE_PROVIDER_VALIDATION_APPROVED` parsed as in `bufferLiveChecks`. When off, return blocked with `validation-not-approved` and make no request. Show feature switches separately: crawl uses `AEO_DISCOVERY_LIVE_APPROVED`; competitor suggestions need `AEO_DISCOVERY_ENABLED`, `AEO_SCHEDULED_TARGET_ID`, `AEO_DISCOVERY_LIVE_APPROVED` and the answer-engine key. Keyword research uses `AEO_KEYWORD_RESEARCH_ENABLED` and `AEO_KEYWORD_RESEARCH_LIVE_APPROVED`. A valid key cannot imply those features are enabled. |
| `email.database` | Until UX-32b implements sending, return not-implemented/not-checked: “Email sending is not available yet.” Never claim that a key or verified sending domain proves delivery. UX-32b owns its test-email action. |

Require signed-in brand access for status, editor access for checks, and `accounts:manage` for Buffer configuration/discovery diagnostics. Source checks additionally require `source:github-import` for the exact repository, before any network call and again on completion; do not leak names of inaccessible repositories. PR checks require access to the owned article/brand; do not accept arbitrary repository identifiers. Preserve UX-67's server-held grants; no new self-granted capability or key-writing endpoint.

Use the same finite request budget, 15-second deadline, allowlisted hosts, sanitization, no credential forwarding, Retry-After and latest-result rules as UX-28a. A source access probe does not bypass source eligibility or make passages available to drafting. These results are informational: they never pin an account, refresh capacity, approve a post, reconcile an unknown attempt or replace any readiness check.

Deployment-wide Buffer discovery and channel diagnostics require `accounts:manage` for every mapped Buffer brand as well as the selected brand. Verify the full set on the server before a request and again before disclosing results or adding an account. Fail closed on unresolved mapping scope. Existing single-post checks keep their own access rules.

## Acceptance criteria
- [ ] With grants on one of two mapped brands, make zero discovery calls and expose no channel or mapping details. Revocation during discovery discards the response.
- [ ] Fixture matrix: key only on web, only on database, neither, both with different outcomes. Each row reports only its own runtime. Whitespace key, invalid approval and feature-off cases are distinct and make no forbidden request.
- [ ] Firecrawl Check now calls credit usage only; zero crawl/search calls or jobs. Valid key with keyword research off reports access success and feature disabled separately.
- [ ] Table tests cover source grant revocation during a pending check, wrong repository, cross-user/brand article lookup, viewer, missing account grant and unauthenticated direct calls. Denial leaves results and application data unchanged and makes no unauthorized request.
- [ ] Cortex selected but failing does not silently test OpenAI instead. Unsupported metadata leaves drafting unverified. No prompt, private source content or model generation is sent.
- [ ] Buffer discovery success with sending disabled, active backoff, no channels or missing required identity cannot label sending verified. No account, destination, reservation, review, claim or attempt is created/modified.
- [ ] Email not implemented remains unverified even with an invented email key present. No outbound message runs from these checks.
- [ ] Cover malformed/partial responses, auth failure, timeout, throttling, configuration change in flight and out-of-order completion. Nothing raw or secret-bearing enters result storage, logs or UI.
- [ ] Add `convex/__tests__/serviceChecks.test.ts`; extend the shared offline service-check fixture from UX-28a with independent runtime results, historical success and backoff. Existing readiness, recovery and send tests retain their assertions.

## Out of scope
- Sending, generating, crawling/searching, importing sources, updating PR dates, emailing, changing configuration or account evidence.
- Proving live permissions by a remote write. Live send and email proof remain UX-65 and UX-59; email implementation is UX-32b.

## Depends on
- UX-28a (#312): shared result contract and fixture; merge first (an explicit serialization of the shared contract).
- UX-67 (#251), UX-36a (#259): existing grant and private-source access boundary.
- UX-19c (#280): checks must preserve durable recovery and never turn a diagnostic pass into retry authority.

## Definition of done
- Tests for the acceptance criteria are written first and fail before the change.
- `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass.
- The issue adds its own block of criteria to `verification/publishing-ux.manifest.json` and `npm run verify:feature -- publishing-ux` passes offline. It edits no other issue's block.
- An interface change carries screenshots at 1360px and 390px in the pull request, including empty, error and blocked states.
- No change to approval, sending or access behaviour beyond what this issue states.
- New Convex fields are optional and need no data migration; new tables and indexes are listed in the pull request.
- A new status, kind or delivery value is added together with every validator, label map, filter and reader that enumerates it.
- Interface copy uses the words of plan §4.2 and none of its barred words.
- If this contract is wrong or cannot be met as written, stop and say so on the issue. Do not improvise around it.
- The pull request lists anything in this issue that was not done, and why.
- Add table tests for each rule changed and a regression proving an existing post without an account keeps its route and behaviour. Use invented fixtures and mocked network calls; offline results never prove a live send or delivered email.

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.6, §4.9, §10, §17. Those sections are normative.
