# UX-27b · Connections: account status

## Parent
#247 — Publishing UX overhaul. This is **UX-27b**, in M6 — Accounts and settings.

## Why
A valid Buffer key does not establish that the intended account is connected, unpaused, recently verified or able to accept a first comment. The integrated `BufferDestinationPanel` shows some of this evidence per brand, while `lib/queueCapacity.ts` treats unknown/incomplete capacity conservatively. These controls must move to account rows without weakening either check.

## What to build
Extend UX-27a's account rows with Connected, Needs attention or Not set up, the latest verification time and reason, and “Check now”. A saved `delivery: manual` row can be labelled You post but is never checked or sent through Buffer here; creating one remains UX-30a. Show the last success separately when a later check fails. No current Connected state from a key, enabled flag, stale result, incomplete identity or historical success alone. Report stale, paused, disconnected, unsupported and unknown states in words. Account connection and ability to schedule a particular post are separate: a connected account can still need capacity or plan evidence.

Use UX-26a's `bufferLive.refreshAccountDestination({ brandId, accountId })` and `refreshAccountCapacity({ brandId, accountId })`; read the account-aware destination, observation and queue-plan queries. Never call a brand-only refresh for a post with an account, and never copy a brand-route result onto an account. Account identity must match the saved immutable organisation/channel. Preserve the existing failed-refresh block before requests, latest-refresh protection, request budgets, backoff, freshness and partial-pagination failure. These actions do not pin a post review or approve/send anything. Grant checks from UX-25a/26a must cover every affected brand before account configuration writes; no UI permission substitutes for them.

**Add account** opens live discovery through `publishingAccounts.discoverBufferAccounts` and creates only through `addBufferAccount` (UX-26a). List authorized Buffer channels not already added, with friendly label, page/profile and safe profile link. Missing, ambiguous, duplicated, changed or unsupported identities cannot be guessed or added; explain the next action. Revalidate selection, ownership, editor access, grants and current discovery at creation. Double clicks/concurrent adds produce one account per physical identity under UX-26a's rule. An empty discovery says “No other LinkedIn accounts found. Connect an account in Buffer, then check again.” Never assume a spare personal-profile channel or claim it can send without evidence. UX-25b's configuration inventory is a different operation and is not repeated here.

**Details** contains the channel plan limit, its evidence/time, first-comment support and evidence/time, plus current capacity and the safe reason when unknown. Reuse UX-26a's account-aware forms and `bufferDestinations.get` and `queuePlanning.plan/lastPlan/saveDryRun/confirmConstraint` optional `accountId` contract where relevant. Channel limit input must keep the existing validation, explicit evidence and access rules. The organisation queue ceiling comes from complete live data only: no manual override, guessed value or editable organisation-limit field. First-comment choices remain unknown/supported/unsupported with non-empty bounded evidence for the displayed account; they cannot infer entitlement from account type. A changed identity invalidates stale forms. Rendering evidence must redact secrets/internal identities and treat free text as text, not markup.

Keep original Buffer controls reachable until replacements work; this issue does not remove the rail. Do not expose reviewed-confirmation, recovery or retry controls inside a connection check. An account disabled after a send still retains its original cancellation/status path and immutable history.

Deployment-wide Buffer discovery and channel diagnostics require `accounts:manage` for every mapped Buffer brand as well as the selected brand. Verify the full set on the server before a request and again before disclosing results or adding an account. Fail closed on unresolved mapping scope. Existing single-post checks keep their own access rules.

## Acceptance criteria
- [ ] With grants on one of two mapped brands, make zero discovery calls and expose no channel or mapping details. Revocation during discovery discards the response.
- [ ] Matrix covers never checked, current verified, stale, failed newer refresh, paused/disconnected, identity mismatch, incomplete response, active backoff and manual delivery. Failed or incomplete checks never reuse an earlier pass as current authority.
- [ ] Two accounts on one brand and two brands sharing an account refresh the selected physical identity only. Physical-channel and organisation capacity counting remains shared, with no extra free slots or reservations created by Check now.
- [ ] Discovery/add tests cover empty, ambiguous/duplicate identity, unsupported channel, stale discovery, concurrent add, wrong owner, viewer, missing grant and grant revoked before completion. Refusals create no account or partial evidence and make no unauthorized request.
- [ ] A new account requires verified returned identity; client label/profile/id edits cannot retarget it. Duplicate clicks yield one account. No manual account creation is offered yet.
- [ ] Details tests cover missing/invalid channel limit, missing evidence, unknown first-comment support, identity changed while a form is open, and missing live organisation limit. No path accepts an organisation-limit override; incomplete pagination leaves capacity unknown.
- [ ] Existing destination/capacity freshness and failed-refresh tests carry forward with account fixtures; no-account posts retain their old behaviour. Check now never changes post approval, pin, batch review, claim, attempt, reservation or unresolved recovery.
- [ ] Extend UX-27a's registered account fixtures and `e2e/destination-refresh-hold.spec.ts`, `buffer-foundations.spec.ts` and queue-planning coverage as appropriate. Capture desktop/phone empty, loading, restricted, unknown and failed states; no raw internal ids, secrets or repeated error text.

## Out of scope
- Account discovery/refresh API implementation (UX-26a), new publish checks, organisation-limit overrides, test sends, profile connection purchases and manual account creation.
- Post pickers and removing old controls (UX-29b, UX-15b).

## Depends on
- UX-27a (#310): account list, edit controls and fixtures.
- UX-26a (#305): account-scoped discovery/add, destination/capacity refresh and reads; UX-25a (#303) supplies account validation and grants.
- UX-67 (#251), UX-69 (#270), UX-19c (#280): preserve grants, single routing contract and original-attempt recovery.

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
- Add table tests for each rule changed and a regression proving an existing post without an account keeps its route and behaviour. Use invented fixtures and mocked network calls; offline results never prove live delivery.

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.5, §4.6, §10, §17. Those sections are normative.
