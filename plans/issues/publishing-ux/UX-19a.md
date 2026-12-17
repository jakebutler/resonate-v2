# UX-19a · Confirm what was reviewed

## Parent
#247 — Publishing UX overhaul. This is **UX-19a**, in M4 — First series: scheduling part 1.

## Why
Today three separate writes stand between a draft and a send, and none is tied to what he actually looked at. Approving a LinkedIn post sends no reviewed version (`components/PersistedPublishingPanel.tsx:619-628`). The account review stores whatever schedule is in the database at that moment, not the one he saw (`convex/bufferDestinations.ts:28-33`). Then the send claims. If the text or the time changes between those steps, he has approved something he did not read.

The send also reports `submitted: true` when the service only kept the post as a draft or flagged it for review (`lib/providerAdapters.ts:1159-1176`; `convex/bufferLive.ts:198-209`). The batch path already refuses to count that (`convex/bufferLive.ts:410-425`); the single send does not.

## What to build

**A. `convex/bufferLive.ts`, `confirmAndSchedule({ postId, reviewed })` (action).** `reviewed` is the identity `getPublishReadiness` returned; the browser passes it back unchanged. The action runs the same gates as `executeBufferSubmit` (`convex/bufferLive.ts:65-90`), calls the claim step **once**, and then continues through the existing code after the claim: the adapter call with its check immediately before the send (`119-131`, `revalidateBufferClaim` at `convex/publishing.ts:2940-3012`), the result record (`146-176`) and the fallback when recording fails (`177-196`). There is still one claim and one attempt.

**B. Extend `claimBufferSubmission` (`convex/publishing.ts:2289-2464`); do not add a second claim.** When `reviewed` is given, in this order, inside the one mutation:

1. Rebuild the identity from stored data with the function UX-18a added, and compare. It covers the post, the text with hashtags, the first comment, the account's physical identity, the time with its timezone, the evidence versions and the prior attempt identity and state. On any difference return `stale-review` with which of those changed, and write nothing.
2. Check the editor role as `applyEditorialApproval` does (`convex/publishing.ts:997-1038`).
3. Work out every other eligibility rule of `bufferSubmissionContext` (`2020-2199`) **as if** the approval and the account review were already written. Any failure returns `refused` and writes nothing.
4. Only then write, together: the approval for the reviewed text (what `applyEditorialApproval` writes, including its audit entry); the account review, with the identity and schedule taken from `reviewed`, which step 1 proved equal to the stored ones; the claim key (`2413-2416`); the pending attempt (`2418-2430`); the capacity allocation (`2432-2439`).

A refusal writes nothing. Without `reviewed`, the function behaves exactly as today, so the batch path is unchanged.

**C. One answer shape.** The action returns `outcome` and a sentence:

| `outcome` | When | State left behind | What he does next |
|---|---|---|---|
| `stale-review` | Step B1 found a difference | Nothing written | Review again; the panel says what changed |
| `refused` | A gate, a wait, or step B2 or B3 | Nothing written | Fix the blocker, review again |
| `cancelled-before-send` | The claim was made, then the check before the send or the adapter's own pre-checks stopped it, with proof that no request to create a post was made (for example "Exact scheduled time has passed.", `lib/providerAdapters.ts:1099`) | Attempt closed as not sent, capacity released, claim key cleared. The approval and account review stay: they are true of the text he read. | Review again. UX-19c governs eligibility for a fresh confirmation. |
| `rejected` | Definitive refusal with no service id or conflicting evidence | Attempt closed as failed, capacity released, claim key cleared | UX-19c requires fresh review |
| `held-as-draft` | The service accepted it but did not schedule it (draft, or waiting for approval there) | Attempt and service id recorded, no replay, capacity held for reconciliation | Plan §4.3 row 4: he finishes or deletes it in the service |
| `unknown` | No clear answer: a lost response, or the result could not be recorded (`markDispatchUncertain`, `convex/publishing.ts:3013`) | Attempt uncertain, capacity kept | UX-19c handles recovery. Never retried automatically. |
| `scheduled` | See D | Attempt succeeded, capacity confirmed for queued or publishing, released for published | Nothing |

**D. Prove the result before recording success.** Extend the Buffer adapter in `lib/providerAdapters.ts`. The create selection at 1102–1107 lacks `channelId`, and the destination and time at 1164–1174 are request data. Obtain actual `id`, `channelId`, `dueAt` and status from Buffer. Use the existing post lookup (1269–1278) by the returned id when create lacks evidence, at most once and within the request budget and backoff. Do not replace conflicting evidence with a lookup or fill missing fields from the request.

Persist the verified response fields separately from the intended route and time on the attempt. Bind the actual channel to the verified organisation and channel in the claim, match the returned post id across reads, and compare instants in UTC. A nonempty real id (never `mock-`), matching identity and time, and status queued, publishing or published are required for `scheduled`. A verified draft or pending approval is `held-as-draft`. Contradictory evidence, an error with an id, an inconclusive lookup or an uncertain transport failure yields `unknown`. Keep any returned id for reconciliation. Never turn a missing id alone into a rejection.

Make that decision before `recordBufferSubmitResult` reconciles capacity (`convex/publishing.ts:2555`). For reviewed attempts persist the outcome, original review identity and evidence of preflight cancellation or definitive rejection with the record. Preserve the matching claim and uncertain allocation on unknowns. Ensure the existing status refresh cannot confirm an unverified reviewed receipt. Preserve the batch caller’s return shape.

## Acceptance criteria
- [ ] Stale confirmation: for each of text, hashtags, first comment, time, timezone, account identity and evidence, changing it after the review and then confirming returns `stale-review` naming it. Afterwards the approval state, the stored account review, the schedule record, the attempts table and the capacity claims are identical to before the call.
- [ ] A matching confirmation on an unapproved, unreviewed post leaves it approved, with the account review, one claim key, one attempt and one allocation, and makes one adapter call.
- [ ] A viewer's confirmation returns `refused` and writes nothing.
- [ ] A failure in step B3 (for example full capacity) leaves the post unapproved.
- [ ] Two confirmations at once for the same post: one proceeds, the other is refused, and there is one attempt.
- [ ] One test per row of table C asserting the outcome, the attempt's final state, the capacity claim's final state and the claim key.
- [ ] A service answer of "draft" returns `held-as-draft`; a test id returns `unknown`; a receipt for a different channel or time is not `scheduled`.
- [ ] With matching request data, test absent and conflicting response channel, time and id, a lookup returning the wrong post, a failed lookup and an exhausted request budget. None confirms capacity or marks the post scheduled. A matching lookup succeeds, including an equivalent UTC offset.
- [ ] A preflight stop, definitive no-id rejection, ambiguous failure and error carrying an id leave distinguishable evidence on reload. No ambiguous case releases capacity.
- [ ] At most one create request and one optional receipt lookup. No outcome retries the create.
- [ ] The check immediately before the send still runs, and a failure there returns `cancelled-before-send`.
- [ ] Calling `claimBufferSubmission` without `reviewed` passes every existing test unchanged.

## Out of scope
- Recovery, settlement and new retry keys (UX-19c).
- The interface (UX-19b). Until it ships nothing in the browser calls this action.
- Batch confirmation (UX-47a, UX-62b) and sending through an account (UX-26c).
- Adopting a post found in the service by hand.
- Status wording on the calendar (UX-13).

## Depends on
- UX-18b (#276).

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
- The pull request shows, for the stale test, the before and after of each of the five records.

## Routing
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.3, §4.5, §7 (A1), §8 (M4), §10, §16 (R8, R10). Those sections are normative.
