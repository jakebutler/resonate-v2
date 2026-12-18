# UX-17b · Autosave

## Parent
#247 — Publishing UX overhaul. This is **UX-17b**, in M5 — Calendar, editor and navigation.

## Why
The extracted `PersistedPostComposer` in `components/publishing/PostComposer.tsx` still saves on a button click. `usePublishingActions.handleSaveComposer` already chains separate text, settings, metadata and date writes using UX-17a's pinned version. `ScheduleEditorState` currently exposes a fire-and-forget Save callback. Autosave needs an awaited completion boundary without weakening that version chain or scheduling from a stale draft.

## What to build
**Save state per post.** Add autosave to the editor delivered by UX-16. After 600ms without an input change, save a captured revision of all changed fields. At most one save chain per post runs at a time. Changes typed during that chain remain local and enqueue the latest revision after it completes; an older completion cannot mark newer input saved. No writes on mount or for unchanged fields. Show “Unsaved changes”, “Saving…”, “Saved” or a visible failure with Retry. “Saved” means every changed field in the current revision was acknowledged; no-op responses from newer remote state do not authorize further writes.

Keep `expectedSaveVersion` pinned from the first local edit across reactive updates. Reuse UX-17a's four separate writes and success/no-op version advancement exactly. A failure stops later calls in that chain. Preserve successful earlier fields and retain every unsaved value for a later explicit retry; do not replay an old snapshot over typing that arrived meanwhile. A stale or sent refusal pauses autosave for that post. Show “This post changed somewhere else.” and Reload for stale; Reload explicitly discards the local draft and adopts current server data only after confirmation. A sent refusal keeps a selectable local copy and the shared status, with no retry that bypasses the guard. Transport failures retain the draft and offer Retry; no automatic retry loop.

**Approval.** Before accepting an edit that would clear an existing approval, ask “Editing returns this post to draft. Edit anyway?” once for the approved baseline, including changed blog metadata and platform settings. Decline restores that attempted field change and writes nothing. Acceptance permits the queued save to acknowledge approval reset; server checks remain authoritative. Do not ask for an unchanged save or a date-only change. If a fresh approval arrives after the previous acknowledgement, a new edit needs a new acknowledgement. A clean open article pull request's date-only save retains approval and existing guarded GitHub sync. Never use that exception for Buffer.

**Awaited flush.** Extend the awaitable UX-16 `ScheduleEditorState.save` result with an ordered flush for the exact post. Before Schedule…, opening an article pull request, a post switch, sheet Close/Escape/backdrop, or in-app navigation: cancel the debounce, drain the current chain and any newer edits, then continue only if the latest revision is saved. Keep preparation, approval and confirmation disabled while dirty, saving, conflicted or failed. Continue a requested review only after a fresh readiness run; never carry an old `reviewed` identity across local edits, flushes, account/date changes or a reactive stale review. If edits occur during an open review, invalidate it immediately. Retain UX-19a's server stale comparison as the final guard.

Failed leave stays in the current sheet with Retry, Stay and explicit Discard and leave; no silent close. Route back/forward and an internal link use the same guard. On a browser refresh/tab close with pending changes install the native unload warning; do not claim an asynchronous save finished during unload or send a publication from unload. Do not store drafts in browser persistence as part of this issue. Prevent late completions from a closed/discarded post altering the next post's fields, status or review. Active sending/recovery keeps UX-16/19c's protection.

**Verification.** Use fake timers and controllable promises in component tests. Extend `components/__tests__/PersistedPublishingPanel.test.tsx`, the existing ScheduleReview tests and offline buffer/destination E2E tests. Table-test save, refusal, acknowledgement and exit outcomes; use the existing safe-save backend tests rather than reimplementing the server contract.

## Acceptance criteria
- [ ] Rapid typing produces one save after 600ms; two edits while a request is held produce serialized chains, never overlapping writes. Completing the first does not show Saved for the second.
- [ ] All four field groups use the pinned version. A stale no-op returning a newer version does not authorize the next changed write. Another tab's date change is preserved; local draft and original baseline survive reactive updates.
- [ ] A partial chain failure sends no later call, shows failure and keeps remaining edits. Retry after a transport error preserves acknowledged fields and current typing; stale/sent refusals remain paused until the documented action.
- [ ] Approval prompt covers text/settings/blog metadata, decline writes nothing, acceptance asks once per approved baseline, a later re-approval asks anew. Date-only and no-op saves do not ask or clear approval.
- [ ] Hold an autosave response, press Schedule… and type again. Neither readiness nor confirmation runs until the latest revision saves; review then shows that revision's exact text, account, date and timezone.
- [ ] Edit during review or change the server version before confirmation: old confirmation is unusable and fresh review is required; server stale-review writes no approval, claim or send.
- [ ] Each leave path awaits flush. Failure/declined acknowledgement keeps the sheet open; only explicit discard loses edits. A late completion after discard cannot affect a different post.
- [ ] A dirty browser unload is warned; clean unload is not. Reconnecting never schedules or retries a send automatically.
- [ ] Regression: date-only edit to a clean open article PR keeps approval and schedules one existing sync; unchanged retry schedules none. A Buffer receipt or active claim prevents changed saves.
- [ ] An existing post without an account retains its brand route and reaches the same reviewed schedule flow offline.

## Out of scope
- Changing safe-save server semantics (UX-17a), send/recovery protocols, cross-device draft persistence, background sending or automatic conflict merges.
- Debouncing article visual generation or any paid model call.

## Depends on
- UX-16 (#296).
- UX-17a (#261), UX-19b (#281), UX-19a (#278), UX-19c (#280). Their saved-version, reviewed-send and recovery contracts remain normative.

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
- A table test covers every changed safety rule; a regression proves an existing post without an account behaves as before.

## Routing
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2–§4.5, §8 (M5), §9, §10, §16 (R7), §17 (4–9). Those sections are normative.
