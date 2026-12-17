# UX-19c · Recover an interrupted schedule without sending twice

## Parent
#247 — Publishing UX overhaul. This is **UX-19c**, in M4 — First series: scheduling part 1.

## Why
Closing the tab can lose the action’s answer after the server has claimed a send. An unchanged post then hits the duplicate check in `convex/publishing.ts:2137-2172`. A preflight stop can be recorded as a permanent failure even though no create request ran. Conversely a lost response can hide a real post in Buffer. The next action must follow durable evidence.

## What to build

**Read the outcome after reload.** Extend `getPublishReadiness` with `recovery` derived from the reviewed attempt, its intent, allocation and service state. Return the attempt id, outcome, permitted next action, server time and any pending deadline. Bind the reviewed identity to the prior attempt and its resolution. The server derives all permissions again on every write. A query never settles or sends. A recorded manual check with no subsequent proof shows the unresolved hold and account details, with no second settlement button.

| Evidence | Next action |
|---|---|
| Pending for less than ten minutes from claim | Wait. Report when to check again. |
| Pending for ten minutes or longer without a recorded result, or already ambiguous | Treat as unknown. Elapsed time alone never releases the claim or capacity. |
| Unknown with a service id | Refresh status for that id on the original account. No manual settlement. |
| Unknown without a service id | Check the original account, then explicitly confirm absence as described below. |
| Recorded preflight cancellation or definitive service rejection without an id | Fix the cause and review again. |
| Accepted, held as draft or already published | Inspect the existing post. No replay. |

**Resolve exactly one attempt.** Apply this only to UX-19a single-post claims. Keep the legacy and batch protections. Check signed-in ownership, current editor access and brand, post, intent, latest Buffer attempt, immutable submission, active claim key and the unique allocation by attempt. Refuse incomplete history, competing claims, a batch reservation, any independent live evidence or mismatched identity. Never clear another key or release another allocation.

- With an id, use the existing read-only Buffer lookup and `convex/bufferDelivery.ts` reconciliation. Verify id, channel and time against the original claim as in UX-19a before counting success. A missing post, partial response or mismatch leaves the hold in place. A confirmed terminal state releases only its allocation and retains the id and replay guard.
- Without an id, `settleUnknownSend({ postId, attemptId })` records the owning editor’s explicit confirmation that they checked the original account, including drafts, scheduled and published posts. Re-read every guard in one mutation. Record who checked, when, and which attempt. Keep the original identity and evidence. Close that attempt as manually reconciled, release only its allocation and clear only its matching key. Never infer non-dispatch solely from the editor’s search. Keep replay blocked absent definitive evidence. Explain the remaining hold and provide the account and attempt details for investigation.
- A late result must still be recorded against its original attempt. Never discard a late success through the early return in `recordBufferSubmitResult`. Preserve the audit trail and reinstate a hold on conflicting evidence, invalidate outstanding reviews, account for any accepted post without double counting, and leave newer claims untouched. A late definitive no-id rejection or proven preflight stop may establish non-dispatch. Reject repeat settlement without writes.

**One retry rule.** Extend the shared `earlier-send` decision of UX-18a in readiness, claim and the final pre-send check. At the final check, verify the current claim and exclude only its own pending attempt and allocation from earlier history. Only a proven preflight stop or definitive rejection without an id permits a new key for a reviewed attempt. Require complete history and no unresolved or accepted attempt, including across edits. Never use the generic failure status, a timeout or a browser retry flag as proof. Require a fresh review that includes the latest resolution and rechecks all other gates. Allocate a unique key atomically on confirmation. A repeated confirmation cannot reuse that review. Never retry automatically.

## Acceptance criteria
- [ ] Lose the action response before and after outcome persistence. A new session shows the correct next action, including just before and at ten minutes, with no extra create request.
- [ ] A preflight permanent failure and a definitive rejection without an id each permit exactly one new attempt with a fresh key after review. The prior review fails. Readiness and claim agree for every row above.
- [ ] A known id permits status refresh only. Wrong channel, wrong time, missing post and lookup failure keep the hold. A matching queued result confirms capacity exactly once.
- [ ] A viewer, different owner, revoked editor, wrong post, stale attempt, known id, live pending attempt, batch row, truncated history or mismatched key or allocation cannot settle. Assert unchanged attempts, claims, allocations, approvals and audit records.
- [ ] Race two settlements. Only one audit entry and one release result. An unrelated allocation on the same channel remains unchanged. Manual absence alone never enables another send.
- [ ] Race settlement and late success in both orders. The accepted id survives, capacity reflects it once and a stale confirmation cannot send. Replaying the result does not duplicate it or disturb a newer claim.

## Out of scope
- Editor controls (UX-19b), adopting a post by hand, and changing the batch retry policy.

## Depends on
- UX-19a (#278).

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

## Routing
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.3, §4.5, §7 (A1), §8 (M4), §10, §16 (R8, R10). Those sections are normative.
