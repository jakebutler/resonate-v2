# UX-29b · Account pickers

## Parent
#247 — Publishing UX overhaul. This is **UX-29b**, in M6 — Accounts and settings.

## Why
The editor needs to say which account will publish a post. Series Basics and Schedule currently show a name from a brand channel row (`components/series/setup/BasicsStep.tsx`, `ScheduleStep.tsx`, `convex/seriesSetup.ts`), not a saved per-post choice. Changing a usual account must not silently move saved work.

## What to build
Add `components/ui/account-picker.tsx`, exported as `AccountPicker`, on the design-system primitives. Use UX-25a `publishingAccounts.listForBrand`/`getAccount`, scoped by the current brand/channel and authenticated reader. Show only enabled, allowed Buffer accounts as selectable until UX-30a introduces manual delivery. Show label, page/profile and safe profile link to distinguish similar labels. Never use a raw id as a label. No auto-selection, hidden fallback or account creation during render/refetch. A missing/disabled/disallowed saved choice remains visibly selected as unavailable, with “Choose another account” when server rules permit. A brand with no choice gets “No account is set up for this brand” with a working Connections link; saving a draft remains possible.

Host it in the editor sheet from UX-16, series Basics and the Schedule step. The picker uses persisted selections from UX-26c, not today's usual account. Historical posts (no account id and no `accountSelection`) say “Uses this brand's original account” with the resolved friendly account name when known. An explicit `accountSelection: "unassigned"` says “No account selected”; it must never be rendered as the original route or the current usual account. A historical post may be explicitly assigned if UX-29a permits. A read/refetch/usual-account change never writes an assignment.

In the editor, flush pending text saves and wait for their returned version before `changePostAccount`. Do not advance the pinned version from a reactive update. Show the approval-reset warning before submitting a changed approved assignment; cancel leaves the saved account and approval intact. Wait for the mutation result before replacing the displayed persisted choice or enabling review. Failure keeps typed text and the previous saved account, with a clear next action. Stale results require reload/review; never auto-retry with a newer version. Disable account change while a claim, history or placement rule forbids it and show the server reason; direct calls remain protected by UX-29a.

Series Basics uses `seriesSetup.setAccount` and its expected revision for the creation default before parts exist. Await it before Next or drafting, so new parts store the reviewed choice. A later usual-account change never changes that choice. Once parts exist, display their saved accounts and the explanation that account changes happen on each post after placement. The Schedule step shows the series creation choice plus any distinct saved per-part accounts honestly; it does not imply that changing a series default moved existing drafts. Its picker is read-only when UX-29a's series mutation is unavailable. Offer “Add drafts to calendar” and then “Open post” for eligible per-post changes. Unplaced parts retain their transition restrictions. This issue adds no implicit bulk account reassignment.

Review always uses the server's exact saved account, delivery and physical identity. Changing a choice clears the old confirmation via UX-29a and requires fresh prepare/review; no automatic Schedule/approve/refresh occurs. A recovered attempt keeps its original account details even if another account is usual or enabled now. Account management actions need the UX-67 grant; selecting an already-allowed account requires ordinary editor access only.

## Acceptance criteria
- [ ] Picker matrix: no accounts, one, several, duplicate labels, saved unavailable choice, explicit unassigned and historical no-account route. Labels are accessible and distinct without raw ids. Refetch/reorder and usual-account changes never alter the saved selection.
- [ ] Editor success saves the exact chosen account through `changePostAccount`; cancellation, missing acknowledgement, stale version, revoked access, failure and blocked history preserve the prior saved choice and typed text. Pending text saves finish first; no reactive update silently advances the version.
- [ ] A claim racing selection preserves the winner and refuses the other. The old review cannot confirm after account change. Reload during an unknown send shows the original attempt/account and no blind retry or account switch.
- [ ] Basics selection persists across resume and is awaited before Next/draft; resulting new posts store that choice through UX-26c. Brand/channel change revalidates the choice; invalid choices are never silently replaced.
- [ ] Schedule shows actual saved per-part accounts. With existing parts it offers the placement/open-post path, not a bulk retarget. Unplaced, reserved or attempted parts cannot be changed through a client shortcut. Part account changes never change voice or the brand.
- [ ] Users without the management grant can select allowed accounts if they can edit the post, but cannot manage shared settings. Viewers see names and no working mutation control. Server refusals are mapped to plain copy.
- [ ] Keyboard selection, labelled controls, pending state, focus restoration, error announcement and long labels work at 1360px and 390px. Screenshots include empty, unavailable, blocked and failed-save states.
- [ ] Reuse UX-27a and UX-29a account fixtures through the existing fixture registry; extend editor tests and `e2e/t2-first-series.spec.ts` without weakening reviewed-send assertions. Add component tests for AccountPicker, Basics and Schedule. Offline journeys make no remote calls.

## Out of scope
- Server account-changing rules (UX-29a), accounts/inventory/discovery, manual account selection (UX-30a), bulk reassignment, changes to approval/recovery or sending by account.

## Depends on
- UX-29a (#315): the only post assignment mutation and series creation-choice mutation.
- UX-16 (#296): editor sheet; UX-45 (#279): guided Schedule and T2 coverage.
- UX-26c (#307) (through UX-29a (#315)): creation-time assignment and explicit `accountSelection: "unassigned"`.
- UX-27a (#310) and UX-27b (#311): working Connections account section and reusable fixtures; this makes the empty-state link actionable.
- UX-17a (#261), UX-19b (#281), UX-19c (#280): pinned save versions, exact review and durable recovery.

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
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.5, §4.6, §4.8, §5, §10, §17. Those sections are normative.
