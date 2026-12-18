# UX-62a · Refuse unclean text: Buffer

## Parent
#247 — Publishing UX overhaul. This is **UX-62a**, in M4 — First series: scheduling part 1.

## Why
`#197` stops text with findings (source markers, an unresolved `{{articleUrl}}`, a path from someone's computer) at approval. Nothing stops it at the send. The Buffer send builds its text in `bufferSubmissionContext` (`convex/publishing.ts:2174-2198`) and hands it to the service without looking at it again. A post approved before `#197` shipped, or one whose text reached the send by a path that does not re-approve, can still go out to LinkedIn with a source marker in it. A public post cannot be taken back cleanly, so the send itself must refuse.

## What to build
One refusal, at the one point every Buffer send passes through.

1. **Where.** `bufferSubmissionContext` (`convex/publishing.ts:2020-2199`) runs the findings check that `#197` adds. Use the function `#197` exports. Do not write a second one, and do not copy its patterns.
2. **What is checked.** Exactly what would be sent, after assembly: the result of `assembleLinkedInSubmissionContent(post.content, post.platformSettings)` (so hashtags are included) and the first comment. Nothing that is not sent is checked here.
3. **Result.** Any finding makes the post not eligible, with one reason. Because `claimBufferSubmission` calls the context first (`convex/publishing.ts:2328`) and writes only afterwards (`2413-2439`), a refusal here writes no claim key, no attempt and no capacity allocation. The existing skip audit (`convex/bufferLive.ts:102-117`) still records the refusal.
4. **Reason text.** It names the kinds of finding and how many of each, in the words of plan §4.2, for example: "This text still has 2 source notes and 1 unfinished article link. Remove them, then schedule again." It never repeats the offending text, and the audit entry stores kinds and counts only. A source marker can carry a private source id.
5. **Order among today's checks.** After the ownership, access, channel and route checks (`2025-2068`) and before the capacity check (`2129-2136`), so a post that cannot go never takes part in capacity. UX-18a later turns this into an independent check; this issue only has to make the send refuse.
6. **Every caller.** The single send (`bufferLive.submit`, `convex/bufferLive.ts:211-223`), a retry (`retry: true`, key rule at `convex/publishing.ts:2137-2172`) and each row of a batch (`queueSelected`, `convex/bufferLive.ts:350-444`) all reach the service through `executeBufferSubmit` and this context. The pull request states, from a search of the code, that no caller of `bufferProviderAdapter.submit` (`lib/providerAdapters.ts:1040`) bypasses the claim. If one does, stop and say so on the issue.
7. **Where he sees it.** Until UX-19b, the reason appears where today's refusals appear: the editor's message line after the click (`components/PersistedPublishingPanel.tsx:718-765`). No new control is added.
8. **Fixtures.** Any existing test that sends text containing a marker and expects success gets clean invented text; the refusal cases are kept and added to. The files are `convex/__tests__/publishing.test.ts`, `convex/__tests__/queueRelease.test.ts` and `convex/__tests__/bufferFoundations.test.ts`.

## Acceptance criteria
- [ ] A LinkedIn post whose text has a source marker is refused by `bufferLive.submit` with the reason of point 4; afterwards the post has no claim key on its schedule record, no new row in `v2PublishAttempts`, no new row in `queueDispatchClaims`, and the adapter was not called.
- [ ] The same holds, one test each, for an unresolved `{{articleUrl}}`, for a local path, for a finding that is only in the first comment, and for a finding that is only in a hashtag setting.
- [ ] A retry of a post whose last attempt is `retryable-failure` is refused the same way when the stored text has a finding.
- [ ] In a batch of three where one post has a finding, that row is refused with the reason and the other two proceed as they do today. (Leaving such posts out before the batch review is UX-62b.)
- [ ] Clean text behaves exactly as before: the existing success tests pass with no change other than point 8.
- [ ] Panel test: after a refused send the editor shows the reason and does not show the "Queued in Buffer" message.
- [ ] A refused post stays approved and keeps its date; only the send is stopped.
- [ ] The refusal reason and the audit entry contain no part of the post's text; a test asserts this with a marker that carries an invented id.
- [ ] A post that already has a pending attempt, or a real receipt, is not touched by this change.
- [ ] The check uses the function from `#197`; a test fails if the send and the approval paths disagree about the same text.

## Out of scope
- Article exports and leaving posts out of a batch before review (UX-62b).
- Repairing posts already stored with findings (UX-63).
- The approval paths (`#197`) and cleaning text at drafting time.
- The simulated send in test mode (`submitMockProvider`, `convex/publishing.ts:1320`). It reaches no service.
- Showing the finding as a blocker before the click (UX-18a, UX-19b).

## Depends on
- #197, which supplies the findings check.
- UX-17a (#261) (same file; it merges first).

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
- The pull request names every caller of the Buffer adapter it found and how each one reaches the refusal.

## Routing
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.5, §8 (M4), §10, §16 (R8). Those sections are normative.
