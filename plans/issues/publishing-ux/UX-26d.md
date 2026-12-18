# UX-26d · By account: batch review

## Parent
#247 — Publishing UX overhaul. This is **UX-26d**, in M6 — Accounts and settings.

## Why
`queueRelease.prepare` currently uses one brand capacity snapshot and one remaining-slot counter. `seriesReview.reviewRow` and `queueDispatch.releasePin` snapshot a destination without an account selection. A mixed selection needs distinct account reviews with shared physical capacity, while keeping one claim and attempt per post.

## What to build

**Group before review.** Extend `convex/seriesReview.ts`, `convex/queueRelease.ts`, `convex/queueDispatch.ts`, `convex/bufferLive.ts` (`queueSelected`) and the shared claim validation. Keep explicit selections of 1–20 distinct owned posts and existing brand/series access boundaries; this issue permits multiple accounts within that scope, not arbitrary cross-brand access. Resolve every post, then partition by route kind, account id and delivery; legacy brand routes form separate explicit groups. Multiple account groups may share a physical tuple and all may share an organisation. Never key the remaining count by account alone.

Apply UX-62b's text/dispatch/placement and other eligibility holds before a held row consumes selected capacity or is stored as an executable review. Report the omitted/held posts and why, returning them as `heldRows` and retaining that report on any resulting packet. These are display records, not executable `queueReleaseRows`. An empty eligible set creates no executable review. Manual accounts remain held and cannot reach Buffer until UX-30a; this issue defines a delivery discriminator for that later layer without inventing manual confirmation. Existing editorial-only approval remains separate from sending.

**Preparation contract.** Add `bufferLive.prepareQueueReview({ brandId, seriesId?, postIds })`: resolve and authorize the selection, refresh destination then capacity once per distinct Buffer route group, and call the existing `queueRelease.prepare` mutation to validate and persist the result. Recheck access/selection after the reads. Stop a group's capacity read when its destination read fails; honor a global provider wait before starting any further group. No group reuses an older passing refresh. The mutation remains callable directly for offline/pre-refreshed evidence but performs the same checks; it never fetches or trusts browser-supplied grouping or evidence.

Add optional `accountReviewVersion: 1` on new account-aware queue reviews and series review packets, with immutable route/account/delivery/tuple/evidence data per group and row. Name the group collection `groups`, with each row referring to its group; expose both `groups` and `heldRows` in the read result. Store each group's observation and reservation set; the old single `snapshotId` is not evidence for every group. Pins include the selected account id/revision and delivery as well as the exact payload/schedule and physical tuple. Use a common selection ledger by tuple and organisation so shared accounts, channels and reservations are charged once, and a last organisation slot cannot be promised to two groups. Current live organisation limits are required for each relevant observation. Conflicting or incomplete organisation evidence holds preparation rather than selecting the most generous limit.

**Stale refusal and execution.** A review made before this schema version is inspectable history but cannot approve or send, even for a legacy post. Return "This review was made before accounts were added. Review the posts again." at packet approval, `latest`, `begin`, the claim and final pre-create check; validate before approval, attempt, allocation or provider writes. Fresh reviews of legacy posts still use the legacy route. Any account, permission, selection, series revision, payload, time, evidence, reservation or limit change stales the relevant review. Never silently upgrade an old snapshot.

`queueSelected` executes only the exact new reviewed rows through the existing claim and `executeBufferSubmit`, with one attempt per row. Extend the shared reviewed receipt/result checks to account batch rows; a non-mock id alone is not Scheduled. Persist per-row outcomes and the group that was reviewed. Partial completion is explicit: accepted rows keep receipts; unknown/held rows keep allocations; untouched rows need review before further execution. Preserve the current stop-on-first-uncertain/failure/backoff policy across groups. Do not retry a group or accepted row automatically, and do not turn UX-19c's single-post settlement into a batch retry bypass. Status reconciliation uses the original account/receipt.

**Rollout.** Activate account batch sends only here, after UX-26c. Existing Queue controls can still perform a legacy-only single-group review through the compatible mutation until UX-26e adopts preparation/group display. Add optional `displayedAccountReviewVersion: 1` to `queueSelected`; require it for any account-backed or multi-group packet, and propagate it through begin/claim validation. The version is a compatibility check, never authorization to alter the saved selection. An older client cannot confirm a packet it cannot display in full.

## Acceptance criteria
- [ ] A selection on two Buffer accounts plus a legacy route partitions correctly, refreshes each group once in order, and stores exact account/payload/time/evidence per row. Manual, unplaced, marked-text and otherwise held rows do not consume selected capacity or become executable rows.
- [ ] Two brands tested separately on one physical account share usage; one selection with two accounts in one organisation cannot promise the last organisation slot twice. Reservations, reflected receipts and claims count once. Distinct physical tuples do not collide.
- [ ] Failed destination/capacity discovery, backoff, expired evidence, inconsistent organisation counts or incomplete pagination blocks affected preparation without old-pass reuse or provider create. No operator organisation limit supplies missing evidence.
- [ ] Old reviews and series packets, including forged missing/wrong-version requests, remain readable but fail approval, begin, claim and final check without approval, attempt or allocation writes. A fresh legacy review succeeds.
- [ ] Mutate each pinned input or revoke access after preparation and after begin. The next check refuses without sending that row. A grouping/display-version mismatch cannot be confirmed by an older client.
- [ ] Race execution and repeat confirmation: one create/attempt per row. Accept one row, then return unknown for the next; accepted receipt survives reload, unknown stays held, later groups remain untouched, and no replay occurs.
- [ ] Wrong/missing channel/time receipts and service drafts never appear Scheduled. Original-account reconciliation survives disablement and leaves unrelated groups' reservations/claims unchanged. Existing batch release regressions retain their safety assertions.

## Out of scope
- Mixed cross-brand selections; series-wide scheduling controls (UX-47b); manual delivery, emails and single-post recovery policy changes; Queue screen redesign (UX-26e).

## Depends on
- UX-26c (#307).
- UX-62b (#298): its eligible-only filtering must merge first. This is a hard dependency, not permission to bypass marked text until it lands.
- UX-19a (#278), UX-19c (#280), UX-61 (#249) and UX-67 (#251), for receipt, recovery, dispatch and access rules.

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
- Add table tests for each rule touched and a regression proving an existing post without an account keeps its route and behaviour. Use invented fixtures and mocked services; offline checks do not prove live delivery.

## Routing
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.3, §4.5–4.8, §8 (M6), §10, §16 (R9–R11), §17. Those sections are normative.
