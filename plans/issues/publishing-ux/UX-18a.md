# UX-18a · Readiness: every check at once

## Parent
#247 — Publishing UX overhaul. This is **UX-18a**, in M4 — First series: scheduling part 1.

## Why
Today a send tells him one thing that is wrong, after the click. `bufferSubmissionContext` (`convex/publishing.ts:2020-2199`) returns at the first failure, and `providerSubmissionIneligibilityReason` (`lib/approvalGate.ts:9-24`) does the same. He fixes one, clicks, and meets the next. Two of the "failures" are not his to fix at all: the send demands an approval and an account review that the new Schedule action will itself perform.

## What to build

**`convex/publishReadiness.ts`, `getPublishReadiness({ postId })` (query).** It runs every check and never stops at the first. Each check uses the same function the send uses, not a copy.

| Check id | Rule it reuses |
|---|---|
| `live-switches`, `credentials` | `convex/bufferLive.ts:65-83`. Three separate causes, told apart: the live switch, the validation approval, the key. |
| `access`, `channel` | `convex/publishing.ts:2025-2045` |
| `route` | `resolvePublishRoute` (UX-69) |
| `saved-version` | Post and schedule record agree (`convex/publishing.ts:2091-2099`) |
| `time` | An exact time in the future (`exactScheduleHold`, `lib/articleContracts.ts:29`) |
| `text` | Non-empty assembled text (`lib/providerAdapters.ts:1051-1068`) and no findings (UX-62a) |
| `account` | `destinationHold` (`lib/bufferContracts.ts:6-15`) and a stored refresh error |
| `first-comment` | Only when the post has a first comment: the support rule inside `destinationHold` |
| `capacity`, `plan-limit` | `dispatchCapacity` (`convex/queueDispatch.ts:24-117`) and the unknown reasons of `lib/queueCapacity.ts:71-87` |
| `article` | Only for a post tied to an article: `companionSubmissionHold` (`convex/publishing.ts:2100-2107`) |
| `earlier-send` | `priorDispatchHold` (`convex/bufferAttempts.ts:18-30`), the duplicate rule (`convex/publishing.ts:2137-2172`) and an active claim (`2375-2395`) |
| `service-wait` | A wait the service asked for (`convex/bufferLive.ts:84-90`) |
| `approval`, `account-review` | See below |

Each check returns `{ id, result, sentence, fix? }`. `result` is one of:

- `pass`.
- `fail`: a cause Resonate has verified. The sentence states it. `fix` names what repairs it: an existing action or mutation, a field in the editor, the Connections page, a time to wait until, or a server setting (the setting's name is shown only inside a "How to fix" disclosure, plan §4.2).
- `unknown`: Resonate could not determine it (never checked, a partial read, a flag the service did not report). The sentence says so. It is never reported as `pass` and never as a stated cause.
- `confirmed-by-review`: only for `approval` and `account-review`, when all that is missing is the approval or the account review that Confirm and schedule will write (UX-19a). They are `pass` when already current for this text, account and time.

The query also returns `ready` (true only when there is no `fail` and no `unknown`), the route, and, when ready, `preview` (the exact assembled text, first comment, account label, date, time, timezone) and `reviewed`, an identity the browser passes back unchanged in UX-19a. `reviewed` is built on the server by one function, which UX-19a reuses. It covers the post, the text with hashtags, the first comment, the account's physical identity, the time with its timezone, and the evidence versions `releasePin` already gathers (`convex/queueDispatch.ts:118-176`).

Keep the `earlier-send` decision in a shared server helper used by readiness and the claim. Include the latest attempt identity and state in `reviewed` so an intervening attempt invalidates an old confirmation even if the text still matches. Keep current retry restrictions here. UX-19c extends that helper with recovery and new-key eligibility before UX-19b exposes the flow.

A signed-in person without access to the brand gets "Post not found", as today. A viewer gets a result whose `access` check fails.

## Acceptance criteria
- [ ] A post with three independent faults (no exact time, a stale account check, unknown capacity) returns all three in one result, each with its own sentence and fix.
- [ ] Parity: for every refusal `bufferSubmissionContext` and `executeBufferSubmit` can give today, a table test has a fixture where readiness reports that cause on the matching check. The table lists each refusal string and its check id.
- [ ] Agreement: for each fixture in that table, the send still refuses; for a fixture where readiness is `ready` apart from `confirmed-by-review` rows, approving and reviewing the account by today's means makes today's send eligible.
- [ ] An unapproved post with no account review, and nothing else wrong, is `ready` with both rows `confirmed-by-review`.
- [ ] Capacity never checked, a partial read, and unreported account flags each return `unknown`, not `fail` and not `pass`.
- [ ] A draft for a brand with no route has `route` as `fail` with a fix that leads to Connections.
- [ ] `preview.text` is byte-for-byte what the send would submit for the same stored post.
- [ ] The query writes nothing and calls no outside service.

## Out of scope
- Refreshing anything (UX-18b). Here a `fix` names today's actions.
- Confirm and schedule, and writing approval or the account review (UX-19a).
- Any interface for the result (UX-19b).
- Accounts: the table, storing an account on a post, and sending through one (UX-25a, UX-26c).
- Creating a brand's `v2Channels` row from the interface.

## Depends on
- UX-69 (#270).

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
- The pull request carries the refusal-to-check table of the parity test.

## Routing
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.5, §8 (M4), §10, §15 (B7), §16 (R8, F2). Those sections are normative.
