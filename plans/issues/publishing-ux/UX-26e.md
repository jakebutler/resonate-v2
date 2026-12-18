# UX-26e · By account: the Queue screens

## Parent
#247 — Publishing UX overhaul. This is **UX-26e**, in M6 — Accounts and settings.

## Why
The two Queue components are `components/QueuePlanningPanel.tsx` and `components/QueueReleasePanel.tsx`, hosted by `app/queue/page.tsx`. They currently fetch one brand plan and show one destination/capacity receipt. They must show the account-specific evidence and groups supplied by UX-26a to UX-26d without inventing client-side routing or capacity.

## What to build

**Planning.** Keep brand and optional series scope. Add an account filter populated from `publishingAccounts.listForBrand`, with a distinct "Existing brand route" choice for legacy posts. Keep explicit unassigned/blocked posts visible with the reason and link to their editor. Selecting an account is a queue filter, never an edit to the post's account. For mixed-account series, show each group and label; do not silently choose the brand's usual account or drop other parts. Read `queuePlanning.plan` and `lastPlan` with the exact account/legacy scope. Preserve the current accessible-brand fallback when a series is unavailable, while clearing stale account state.

Show the saved account label and verified profile/page, checked-at time, stale/error/disabled state, count and shared organisation usage. State that local reservations do not reserve slots in Buffer. Keep per-channel and optional daily-limit confirmation under Details with evidence and the current identity; enable management controls only with the grant the server requires. The organisation ceiling is read-only and from the live observation. Missing or incomplete evidence says unknown and blocks scheduling; neither zero nor a saved operator limit is a substitute. Raw identifiers and API quota detail stay under Details. Connection fixes lead to the current Connections destination used by the app.

**Review and results.** Change `QueueReleasePanel` preparation to `bufferLive.prepareQueueReview`; show every route/account/delivery group, included and held posts, the exact final body and first comment, date/time/timezone, and fresh evidence for each group before confirmation. Render the packet’s `groups` and `heldRows` and send `displayedAccountReviewVersion: 1` to `queueSelected`, as defined by UX-26d. Use `bufferLive.queueSelected` only after explicit confirmation of that exact stored selection. Clear confirmation when selection, brand, series, account filter, packet, freshness or account eligibility changes; reactive refreshes must not preserve a prior checked box.

Keep stale/old packets inspectable with their server reason and a fresh-review action. Show per-row scheduled, held, failed, unknown and untouched results using durable server outcomes; a generic action success is not a Scheduled receipt. A stopped mixed batch says how many were accepted and which need review. Reload restores its receipts/holds. Unknown outcomes link to delivery history and the permitted status/recovery action, never a blind Retry all. Manual and unassigned groups remain blocked with the next step; no Buffer action is offered for them.

**Interaction.** Reuse the integrated token primitives and the existing link-to-post contract. At 390px groups and exact copy stay readable without horizontal page scrolling; disclosures, labels and confirmation are keyboard accessible. Show loading, empty, failed lookup, stale, disabled account, grant-required and partially completed states. Keep the server authoritative when accounts/access change while a request is running; a late response cannot confirm the wrong scope.

## Acceptance criteria
- [ ] A brand with two accounts, a shared-account pair of brands, a mixed-account series and legacy-only scope show correct account evidence and candidates. Switching filters never edits posts or combines two plan receipts. Unassigned and blocked rows remain discoverable.
- [ ] Refresh and limit-confirmation calls carry the displayed account or explicit legacy context; per-channel/daily evidence writes require the server grant. Organisation limits have no editable control, and missing live limits display unknown.
- [ ] Before confirmation the user can read every group's exact text/comment/account/time/timezone and which rows were excluded. Review preparation calls the orchestrated action once; no rendering or filter change sends a post.
- [ ] Change account filter, brand, series, selection, account eligibility or packet while confirmation is checked, including during a delayed request. Confirmation clears and only the currently displayed fresh packet can be scheduled.
- [ ] An old-version review shows its refusal and fresh-review action. Empty, incomplete, stale, forbidden and disabled states cannot enable Queue selected. A foreign/unavailable series reveals no private post details.
- [ ] After one accepted row and one unknown outcome, the durable per-row results and untouched groups survive reload. There is no success banner for the entire batch and no blind retry control; known-id recovery targets the original receipt.
- [ ] Extend `components/__tests__/QueuePlanningPanel.test.tsx`, Queue release coverage, `e2e/queue-planning.spec.ts` and `e2e/queue-release.spec.ts` with offline mixed-account fixtures. Capture 1360px and 390px loading, empty, error, blocked, review and partial-result states.

## Out of scope
- Changing post accounts or adding the editor/series AccountPicker (UX-29a/29b); Connections redesign; changing readiness, capacity, recovery or batch execution rules; manual publishing.

## Depends on
- UX-26d (#308), including UX-26a (#305)'s account queries and UX-26b (#306)'s shared capacity.
- UX-06 (#252), UX-07a (#257) and UX-07b (#260), for the integrated tokens and primitives. No dependency on a new navigation redesign is required to update the existing `/queue` page.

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
- Implement: **Sol 6.1**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2–4.6, §5, §8 (M6), §10, §16 (R9), §17. Those sections are normative.
