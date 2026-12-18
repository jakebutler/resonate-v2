# UX-28a · Service checks: web server

## Parent
#247 — Publishing UX overhaul. This is **UX-28a**, in M6 — Accounts and settings.

## Why
`app/api/providers/validate/route.ts` currently checks three keys on the web server on GET. `components/SocialConnectionsPanel.tsx` runs it on mount and turns its result into a single Connected light. This does not prove the database server can crawl or send. The integrated article export also has two runtimes: `app/api/publish/route.ts` uses `lib/github.ts` for ordinary exports, but delegates visual exports to `convex/visualPublication.ts`; date sync runs in `convex/githubPrSync.ts`.

## What to build
**A bounded capability contract, not a light per credential.** Introduce `lib/serviceChecks.ts` as the shared result contract. Each result has a stable capability id, runtime (`web` or `database`), setup state (`configured`, `missing`, `not-implemented`), latest check state (`not-checked`, `passed`, `failed`, `unknown`, `blocked`), checkedAt, optional verifiedAt, safe reason, and a finite fix code. Only a successful check sets verifiedAt. A failed or interrupted new check keeps any old success explicitly historical, never current. Include the runtime/configuration context so results from another environment or configuration cannot count. No raw response, exception text, token, credential fragment, internal account identity, repository path or deployment identifier crosses the result boundary.

Keep `/api/providers/validate` as the web endpoint, with GET returning setup and retained safe results without network activity; POST checks one enumerated web capability. Loading a page never calls a paid or remote test. Keep authentication and the production-disabled E2E bypass. Authorize the selected brand through the existing authenticated database access before any scoped check. Source access remains exclusively behind UX-67's repository grant; this endpoint neither reads source issues nor accepts an arbitrary URL, repository, token or model from the browser. Return generic denial without disclosing configuration to unauthorized callers.

| Web capability | Setup and safe check | Limit of the result |
|---|---|---|
| Open article pull requests | Effective `lib/github.ts` blog configuration and web `GITHUB_TOKEN`; read-only GitHub repository/permission metadata | Metadata can establish reported write permission, not that creating a PR succeeded. Never create a branch, commit, file or PR. |
| Drafting on the existing web routes | `PIONEER_API_KEY`, effective model used by `app/api/generate-draft`, `editorial-outline`, `long-form-draft`, `claim-map`, `research-brief` | Use read-only model/access metadata only if supported by that configured service. Otherwise report configured, not verified, with “Drafting is set up. It has not been tested here.” No generation or mock success. |
| Read Reddit account health | Existing Zernio account/health validation in `lib/providerAdapters.ts`, web `ZERNIO_API_KEY` and existing validation approval switch | This verifies account discovery/health only, never permission to publish or a completed send. |

Return separate ids `github.article-pr.web`, `drafting.web`, `reddit.health.web`. Buffer, Firecrawl, GitHub source reading, visual article export and PR date sync belong to the database checks (UX-28b); a web credential cannot make those pass. Retire the misleading web Buffer/Firecrawl success from this endpoint and update its direct consumer to tolerate capability results without breaking the existing Buffer controls; the full page is UX-28c.

Every remote check is explicit, read-only, bounded by a 15-second deadline and a finite request budget (at most six requests); allowlisted service hosts only, no cross-host credential forwarding. Missing setup, authorization failure, unsupported checks or disabled validation do not call the network. Honour Retry-After; disable another check until the returned retry time. Normalize 401/403, throttling, malformed responses and timeouts into distinct safe reasons. Keep latest results scoped to the authorized person, brand, runtime and configuration, and ensure an older request cannot overwrite a newer result. No browser-submitted result can mark a check passed.

## Acceptance criteria
- [ ] GET and page mount make zero remote requests. Each POST runs only its selected capability; unknown ids and extra URL/key arguments are refused before network or writes.
- [ ] Table tests cover each setup/check combination, missing and whitespace keys, validation approval absent/invalid, denied brand access, unauthenticated requests and production E2E bypass refusal.
- [ ] Read-only GitHub metadata showing read but no write access cannot pass the PR capability. Metadata success is labelled as permission evidence; no test calls an export, generation or publish method.
- [ ] Web Firecrawl configured and database Firecrawl missing cannot produce a successful Firecrawl result here. The same isolation holds for Buffer and for different drafting runtimes.
- [ ] Timeout, malformed JSON, empty success body, 401, 403, 429 and 5xx do not produce verifiedAt. A slower older pass cannot replace a newer failure. Retained success after failure is labelled historical.
- [ ] Put invented keys and secret-looking strings in upstream labels/errors/headers. Assert that responses, retained records, logs and rendered copy contain none of them and no raw internal identities.
- [ ] Extend `app/api/providers/validate/route.test.ts` and its consumer tests with mocked fetch and request-count assertions. Add a service-check fixture in `e2e/test-support/fixtures/` and register it using the existing registry pattern for UX-28c to reuse.

## Out of scope
- Remote mutations, actual drafting, emails, test posts, article exports and changing approval switches.
- Database checks, account discovery/creation and storing secrets in the app.
- Rewriting existing publishing, source or model access rules.

## Depends on
- No new feature prerequisite. Uses integrated authentication and brand access; UX-67 (#251) remains authoritative for source and account grants.
- UX-28b consumes the shared `lib/serviceChecks.ts` contract after this issue merges; UX-28c consumes both. Neither endpoint assumes the other's credentials are present.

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
