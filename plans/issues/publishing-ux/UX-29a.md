# UX-29a · Change a post's account

## Parent
#247 — Publishing UX overhaul. This is **UX-29a**, in M6 — Accounts and settings.

## Why
UX-26c binds an account into new posts, reviewed identities and sends. Changing that account must be an explicit server operation. `allowedTransition("change-account", ...)` in `lib/postDispatchState.ts` currently allows failed/simulated histories and the save helpers in `convex/postSave.ts` handle text/date edits. Neither alone satisfies §4.6's stricter rule: any reservation, claim, attempt or receipt blocks an account change.

## What to build
Add `convex/publishing.ts` `changePostAccount({ postId, accountId?, accountSelection?, expectedSaveVersion, acknowledgeApprovalReset? })`. A supplied `accountId` must be a current owned, enabled Buffer account permitted for the post's brand and channel, validated through UX-25a and `resolvePublishRoute`; manual delivery stays unavailable until UX-30a. Require exactly one selection: a supplied `accountId`, or `accountSelection: "unassigned"`. Both together or neither is refused before writes. Assignment clears the marker; unassignment clears the id and stores the marker. An omitted account is not an instruction to fall back to the brand's usual account. Explicit unassignment uses `accountSelection: "unassigned"`, never the absence of both fields. Do not offer a way to turn an account-bearing/unassigned post back into the historical brand-route kind. Historical no-account posts remain on that route unless an explicit successful assignment is made.

Authenticate and load the owned post, check editor access and current expected save version, then resolve/validate the proposed account on the server. Ordinary account selection does not require `accounts:manage`; account modification still does. Use `loadDispatchEvidence` and intersect the shared transition decision with the stricter history check below. Account selection cannot weaken placement or dispatch restrictions. A missing date is no authority. An unplaced part retains UX-35b's transition restrictions; it cannot use this mutation as a placement shortcut.

| Evidence anywhere in the post's history | Changed assignment |
|---|---|
| No reservation, claim, attempt, service receipt or other dispatch evidence; shared transition allows change | Allowed after all access, account and version checks |
| Any reservation, including released/consumed; any claim, including released; any attempt, including preflight-rejected, failed or mock | Refused; no release/delete/rewrite of history |
| Active claim, pending/unknown outcome, accepted service id, GitHub export/PR, manually recorded publication, independent service state or incomplete/conflicting history | Refused; keep the existing recovery action and original identity |
| Stale version, invalid/disabled/disallowed/wrong-channel account, denied ownership/editor access, unplaced restriction | Refused before writes |

A valid same-account/no-assignment-change request is a no-op after authentication and version checking: no cleared approvals, reviews, timestamps or audit writes. A stale no-op returns the stale refusal and grants no new version authority.

On a changed assignment, one mutation updates the post and corresponding publishing intent identity consistently, clears both post and intent approvals, clears the account review (`destinationReview`) and invalidates every batch review containing it, including `queueRelease` and `seriesReview` snapshots. Do not silently drop it from a confirmed batch and send the remainder. Preserve all original history. Leave text, date, timezone, brand, series membership and voice unchanged. Return `changed` and the fresh `saveVersion` following UX-17a. Require acknowledgement when an existing approval will be lost, with “Changing the account returns this post to draft. Review it again before scheduling.” Without it write nothing.

Extend `postSaveVersion` and every relevant review identity so account id, explicit unassignment and delivery/physical identity are part of comparison; UX-26c's bindings remain authoritative. A claim racing this mutation must serialize: either assignment wins and the old review becomes stale, or claim wins and the change is refused. No claim can send the new account with old approval. Generic text/settings/date mutations must not accept account fields as a bypass. Use exact server refusal codes `ACCOUNT_CHANGE_REFUSED_HISTORY` and `ACCOUNT_CHANGE_REFUSED_UNPLACED`, plus existing stale, acknowledgement and access failures; map them to plain actionable copy without identifiers.

**Series selection boundary for UX-29b.** Add `convex/seriesSetup.ts` `setAccount({ seriesId, accountId?, accountSelection?, expectedRevision })` for the series' creation choice, with the same exactly-one selection, brand/channel/account access validation and a revision check. It may change only before any part post exists (outline-only setup is allowed). It records the account or explicit unassignment on the series for future creation, never retargets already-created parts. Refuse while a drafting run is active, so a changed creation choice cannot race a run that is creating parts; use the existing run lease to identify an active run, not a browser flag. Once any part exists, refuse with “Change the account on each post after adding it to the calendar.” Current parts are always shown with their own saved accounts. This avoids an implicit bulk retarget; later bulk controls must specify their own atomic contract.

## Acceptance criteria
- [ ] Table tests use real record shapes for each row, checking all intents and independent evidence, not just the latest status. Released reservation/claim, failed/mock/rejected attempt and no-date post with older accepted evidence each refuse without any database/audit change.
- [ ] Unknown outcomes and late results keep original attempt, identity and capacity accounting. Neither changing status to draft nor manual negative search permits reassignment. No cancellation/status/settlement request targets the newly proposed account.
- [ ] Test wrong owner, viewer, revoked brand access, disabled/disallowed account, channel mismatch, manual account, both/neither selection fields and forged extra identity fields. No invalid account falls back to a usual or brand route. A valid selection without an account-management grant succeeds; it edits no shared account.
- [ ] Approved post needs explicit acknowledgement; successful change clears both approvals/account review and makes every containing batch snapshot unusable. Repeated valid same-account assignment is a no-op; stale same-account assignment is refused.
- [ ] Concurrent change versus claim, two account changes on the same version, and changing account while a batch review is open cannot send or retain approval for the wrong identity. Assert no partial assignment or stale pin survives.
- [ ] Generic save, prepared import update and series paths cannot bypass the dedicated mutation. Unplaced parts stay out of approval/batches and cannot change assignment through it; placement rules stay intact.
- [ ] Series choice before parts changes the creation default, preserves voice/source/outline and increments revision. Stale revision, an active drafting run or any existing part refuses without changes; no series choice rewrites existing posts. Draft creation rechecks the saved account under UX-26c.
- [ ] Extend `convex/__tests__/publishing.test.ts`, `queueRelease.test.ts`, series setup and save-version tests with invented account fixtures. Keep recovery/readiness and no-account routing regressions. Add a registered offline fixture for UX-29b's stale/blocked account changes.

## Out of scope
- Pickers, account configuration/discovery, manual delivery, automatic retargeting, bulk series reassignment and loosening recovery/dispatch protections.

## Depends on
- UX-26d (#308): account-aware batch identities and invalidation, after UX-26c (#307)'s storage/send binding.
- UX-17a (#261), UX-61 (#249): versioned saves and shared dispatch/placement protection.
- UX-25a (#303): validated accounts; UX-67 (#251): server-held account-management grants are not self-granted.
- UX-19c (#280), UX-69 (#270): preserve original-attempt recovery and the single route contract.
- UX-42a (#269): series setup ownership/revision and resumable Basics.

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
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.5, §4.6, §4.8, §10, §17. Those sections are normative.
