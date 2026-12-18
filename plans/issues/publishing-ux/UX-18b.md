# UX-18b · Refresh before review

## Parent
#247 — Publishing UX overhaul. This is **UX-18b**, in M4 — First series: scheduling part 1.

## Why
Several things a send depends on go out of date quickly, and each has its own button somewhere else. The account check lasts 15 minutes (`lib/bufferContracts.ts:3`), free capacity 5 minutes (`lib/queueCapacity.ts:1`), first-comment support 24 hours (`lib/bufferContracts.ts:4`), article evidence 15 minutes (`lib/articleContracts.ts:3`), and the plan limit 30 days (`convex/queuePlanning.ts:108-111`). He has to know which is stale and where its button lives.

When live sending is not available, the editor quietly does a simulated send instead: on a first send (`components/PersistedPublishingPanel.tsx:725-733`) and again on a retry (`774-786`). `executeBufferSubmit` reports the same `liveGateOff` for three different causes (`convex/bufferLive.ts:65-83`), so a missing key also ends in a simulated send that looks like progress.

## What to build

**A. `convex/publishReadiness.ts`, `prepareForPublish({ postId })` (action).** One call that brings the two fast-expiring inputs up to date, in a fixed order, then returns the readiness result of UX-18a.

1. Resolve the post's route with `resolvePublishRoute`. If it cannot be sent, call no service and return the readiness result.
2. If the service asked for a wait that has not passed (`internal.bufferDelivery.control`, `convex/bufferDelivery.ts:46`), call no service. Return the result with `service-wait` failing and the time to wait until.
3. **Account first.** Do what `bufferLive.refreshDestination` does (`convex/bufferLive.ts:330-335`) and record the outcome.
4. **Stop if it failed.** If the account refresh did not verify, do not check capacity. In the result `account` is `fail` or `unknown` with the verified reason, and `capacity` is `unknown` with "Not checked, because the account check did not pass."
5. **Capacity second.** Do what `bufferLive.refreshCapacity` does (`convex/bufferLive.ts:338-348`), including its comparison of the live identity with the saved one.
6. Record any wait the service asked for during the calls (`recordBackoff`, `convex/bufferDelivery.ts:65`), as the existing actions do.

Use UX-69’s post-aware helper for both refreshes. It reuses the existing refresh code; the two existing actions stay and keep working for the screens that call them.

**B. A failed refresh never leaves an older pass in place.** After a refresh that failed, was cut short, or returned a partial read, the check for that input is `fail` or `unknown` until a later refresh succeeds, even when an older passing record is still inside its time window. Today a failed capacity read only returns "Capacity check failed; capacity remains unknown." to its caller (`convex/bufferLive.ts:338-348`); this issue makes the stored state say so too.

**C. No simulated send on the live path, including on retry.** Remove the two fallbacks at `components/PersistedPublishingPanel.tsx:725-733` and `774-786`. When live sending is not available the editor shows which of the three causes applies, from the `live-switches` and `credentials` checks, and sends nothing. `submitMockProvider` stays reachable only from the control that is shown in test mode (`showSimulate`, `1494-1496`), and from nowhere else. `executeBufferSubmit` returns the three causes separately.

**D. Every input that expires has a refresh or a stated manual step.** The readiness `fix` for each must be exactly this:

| Input | Lasts | Brought up to date by |
|---|---|---|
| Account | 15 minutes | Step 3 |
| Capacity | 5 minutes | Step 5 |
| Organisation queue limit | With capacity | Step 5 reads it (`lib/queueCapacity.ts:86-87`) |
| Channel queue limit | 30 days | Manual: he enters the limit with a note of where he saw it (`queuePlanning.confirmConstraint`, `convex/queuePlanning.ts:204`). The blocker says so and opens that form. |
| First-comment support | 24 hours | Step 3 when the service reports it. Otherwise manual: he confirms it with a note (`bufferDestinations.confirmFirstComment`, `convex/bufferDestinations.ts:24-27`), or chooses to put the link in the text instead (`bodyLinkAlternative`, `34-37`). Both stay available. |
| Article evidence | 15 minutes | Its own check, `articlePublication.refresh` (`convex/articlePublication.ts:13`), from the blocker's button. Not run by `prepareForPublish`. |

**E. Waiting when asked.** When the service asks for a wait, nothing in this action retries by itself. The result carries the time; the browser may offer "Check again" once that time has passed.

## Acceptance criteria
- [ ] With both inputs stale, one call refreshes the account and then capacity, in that order (asserted on the order of service calls), and returns a `ready` result when nothing else is wrong.
- [ ] When the account refresh fails, the capacity read is not called, `capacity` is `unknown` with the sentence of step 4, and `ready` is false.
- [ ] An account that verified 3 minutes ago and whose refresh now fails is not `pass`. The same test for a capacity record 2 minutes old whose refresh fails or returns a partial read.
- [ ] After such a failure, `bufferLive.submit` for that post is refused; after a later successful refresh it is eligible again.
- [ ] With a wait in force, the action makes no service call and returns the time; the same when the wait is set by the first of its two calls (the second is not made).
- [ ] A changed live identity between the saved account and the capacity read is reported as a `fail` on `account`, not as a capacity problem.
- [ ] Panel test: with live sending unavailable for each of the three causes, clicking send and clicking retry call `submitMockProvider` zero times, and the message names the cause.
- [ ] Panel test: in test mode the simulated control still works and is the only caller of `submitMockProvider`.
- [ ] Each row of table D has a test where that input is stale and the readiness `fix` is the one named; for the two manual rows, completing the manual step turns the check to `pass`.
- [ ] A post with no route, or on an account not yet ready, causes no service call.
- [ ] No key or token appears in a result, a log line or an audit entry.

## Out of scope
- Confirm and schedule (UX-19a) and the review interface (UX-19b). Until UX-19b, the existing buttons remain; this issue only removes the two fallbacks.
- Refreshing several posts or a batch at once.
- Changing any time window.
- The Connections page (M6).

## Depends on
- UX-18a (#274).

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
- `e2e/destination-refresh-hold.spec.ts` and `e2e/buffer-foundations.spec.ts` are updated where they relied on the simulated fallback, and the pull request says which assertions changed.

## Routing
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.5, §8 (M4), §10, §15 (B7), §16 (R8, F2). Those sections are normative.
