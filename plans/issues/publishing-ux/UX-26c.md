# UX-26c · By account: sending and results

## Parent
#247 — Publishing UX overhaul. This is **UX-26c**, in M6 — Accounts and settings.

## Why
The integrated send already goes through `bufferLive.confirmAndSchedule`, `publishing.claimBufferSubmission`, `publishReview.buildReviewed` and the final `revalidateBufferClaim`. Recovery is in `bufferAttempts`, `reviewedDispatch` and `bufferDelivery`. Extend this one claim and attempt; do not introduce an approve–pin–send sequence or a second send path.

## What to build

**Creation boundary.** Add optional `accountId: Id<"publishingAccounts">` and `accountSelection: "unassigned"` on existing `v2Posts` and `postSeries`. Exactly one selection is stored for every new post: a validated account id, or the explicit marker when no usable usual account exists. Neither field on an old record means the legacy route forever; reads and ordinary saves never backfill it. A marker and id together are invalid. An explicitly requested invalid account refuses creation; it is never replaced by a default. Buffer accounts are the only selectable accounts until UX-30a. Blog publication and other provider flows keep their own existing eligibility rules; an unassigned Buffer route does not block opening an article pull request.

At new series creation, pin the usable usual LinkedIn account or the unassigned marker. New sequence parts inherit and revalidate that saved selection. A new part of a legacy series without a selection resolves the usual account once at the part's creation, not on later reads. Changing a usual account never retargets existing posts or a pinned series. Validate brand ownership, editor access, allowed brand, channel and enabled state at creation; no account-management grant is required merely to use an allowed account. Brand, voice, sources and series access remain unchanged.

Audit every creation/materialization path. Current integrated entry points include `publishing.createCanonicalPost`, `createPostWithIntent`, `createVariantPost`, preview seeding, `ideas.ts`, `draftSet.ts`, `draftGeneration.ts`, `cohesion.ts`, `preparedImports.ts`, `seriesPlacement.createUnplacedPart`, `seriesDrafting` and new-series writers (`seriesSetup`, `series`, `campaignSeries`). Research and ordinary drafts flow through canonical creation; legacy `workflow.createDraftFromIdea` writes the old `posts` table, so assign when it is materialized as a v2 post rather than pretending it already is one. Include additional callers found by search. Never copy a legacy absence to a newly created v2 post. Preserve prepared-import idempotence and unplaced-part protections.

**Reviewed account send.** Extend account cases throughout `publishReadiness`, `prepareForPublish`, `publishReview.buildReviewed`, `bufferSubmissionContext`, `claimBufferSubmission`, `revalidateBufferClaim`, `bufferLive.executeBufferSubmit`, `lib/providerAdapters.ts` and their validators. Carry account id, revision, delivery, verified organisation/channel tuple, assembled body/comment, exact date/time/timezone and evidence through the review, immutable attempt snapshot and allocation. Display the actual saved account in the existing `ScheduleReview` preview; a default or brand label is insufficient. The account portion of `reviewed` must change when this selection or its eligibility changes, even if two routes share one physical tuple.

At confirmation rebuild the full identity, then atomically approve, pin, claim capacity and insert one attempt only if it matches and all gates pass. A mismatch returns `stale-review` with no writes, including no approval or audit. Keep unsaved-edit and exact-version refusal. Refresh and recheck the exact account tuple immediately before create; never resolve it by label or brand fallback. A revoked editor, disabled/disallowed account, route mismatch, newer evidence, service gate or backoff stops create. A raw `submit` request without the reviewed identity cannot send an account post; batch account sends remain refused until UX-26d. `setApproval`, destination pinning and every legacy queue entry point cannot combine to bypass this reviewed account confirmation. No simulated fallback.

**Results and recovery.** Extend `ProviderSubmission`, snapshot validators, result persistence and immutable claim checks together. Buffer's returned id/channel/time remain the evidence for Scheduled; never fill missing receipt fields from the request. Status lookup, cancellation and the hourly poll use the original receipt and allocation even after default changes, account disablement or brand-permission removal, subject to the existing post ownership/editor checks. Such changes prohibit a new send but cannot strand reconciliation of the old one.

Keep UX-19c's complete-history and single-attempt rules: known ids allow only lookup; missing-id manual absence is recorded but does not authorize replay; elapsed time alone proves nothing; a late success attaches to its original attempt and retains any newer claim. Only definitive no-id rejection or proven preflight non-dispatch permits one new attempt after a fresh review. Extend `earlierSend`, `settleUnknownSend`, `recordBufferSubmitResult`, `markDispatchUncertain` and `bufferDelivery.applyRefresh` as needed without a parallel account recovery system.

**Other route readers and rollout.** Update calendar list/single-item row data and cadence's `convex/seriesCadence.ts` route reader. Its current unconditional account refusal must go; verified account and legacy routes to one tuple collide on a day, while draft fallback keys cannot collide with physical tuples. Keep placement transactional. Until UX-26d, old batch paths must hold account posts before approvals, capacity calculation or review persistence; adding new account posts must not prevent unrelated legacy selections from working. No account picker or account-change mutation ships here.

**Rollout gate.** Before deployment require a clean UX-25b inventory preview and Jake’s explicit application of the reviewed inventory. Repeat the check against the current mappings and require a valid usual account for every mapped LinkedIn brand. Block rollout if any are missing or stale. In `seriesSetup.saveBasics`, a brand change before drafting must atomically select the new brand’s usual account or mark the series unassigned. Refuse a brand change once any draft part exists.

## Acceptance criteria
- [ ] Test a mapped brand without inventory, a changed mapping after preview, successful bootstrap, and brand changes both before and after drafting. Use invented fixtures only.
- [ ] Exercise every creation path above: with a valid usual account it stores that id; without one it stores explicit unassigned, including a mapped brand. Explicit invalid selection refuses. Import replay creates no duplicate and never reassigns an existing post. Blog pull-request and non-Buffer regressions pass.
- [ ] Change the usual account after creating a series and posts. Their selections remain fixed; a legacy post still uses its legacy mapping. A new part inherits the pinned series selection, and a new part of a legacy series gets a selection once. Invalid inherited choices refuse before inserting any post/intent.
- [ ] Review account A, then change account revision, permission, delivery, identity, payload, schedule or evidence. Confirmation returns stale/refused with no approval, pin, attempt, claim, provider request or unauthorized audit. Same tuple through another account/route does not reuse the review.
- [ ] Two simultaneous confirmations and a replayed old review produce one create, one claim and one attempt. Raw submit, manual/unassigned/foreign accounts and old batch entry points cannot send an account post. Legacy single and batch paths still work.
- [ ] Disable the account, revoke editor access or change route facts between claim and final check. No create occurs; record the proven preflight outcome on that attempt. A post remains immutable while its claim is active.
- [ ] Matching real receipt schedules; simulated id, missing/wrong channel or time, malformed receipt, timeout and held service draft retain their distinct outcomes and capacity holds. Test persistence loss and reload using existing recovery suites.
- [ ] After disablement/default or permission changes, known-id status/cancel target the original receipt, not another account. Manual absence never enables replay; late success/settlement races preserve accepted evidence and affect only their own allocation.
- [ ] Cadence refuses a same-day collision across legacy and account routes to one tuple, permits distinct tuples, and has no physical/draft key collision. No-account fixtures preserve prior behaviour.

## Out of scope
- Changing an existing post's account (UX-29a); account pickers (UX-29b); manual confirmation/reminders (UX-30a onwards); enabling account batch review (UX-26d).

## Depends on
- UX-26b (#306).
- UX-19a (#278), UX-19c (#280), UX-19b (#281), UX-17a (#261), UX-18a (#274), UX-18b (#276), UX-40 (#273), and UX-67 (#251), whose integrated boundaries this extends.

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
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.3, §4.5–4.8, §7 (A14), §8 (M6), §10, §16 (R8–R10, F3), §17. Those sections are normative.
