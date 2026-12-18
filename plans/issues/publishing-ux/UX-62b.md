# UX-62b · Refuse unclean text: articles and batches

## Parent
#247 — Publishing UX overhaul. This is **UX-62b**, in M5 — Calendar, editor and navigation.

## Why
UX-62a (#265) now checks assembled LinkedIn text before a Buffer claim. Article export still needs the same last boundary: `app/api/publish/route.ts` and `convex/visualPublication.ts:createPr` reach `publishing.claimBlogExport`, which currently checks editorial identity and schedule without `assertPostPublishable`. In `queueRelease.prepare`, capacity is obtained before each row's eligibility is known, and held rows enter the stored review. `queuePlanning.buildQueuePlan` has separate pre-capacity checks. These paths must agree without changing retained reservations or uncertainty handling.

## What to build
**Articles.** Reuse `lib/publishableText.ts` (`findUnpublishable`, `assertPublishable`) from #197, with no new patterns or override. Check the actual text exported: title, body, excerpt, author, category, tags, slug, publication intent, date/time/timezone and all exported image alternative text, including the reviewed hero and figures rather than obsolete cover fields. Inspect `lib/github.ts:prepareBlogPublication` and `createBlogPostPR` for the final article representation; findings in exportable text refuse before any GitHub branch, file or pull request write. Enforce again against current stored/reviewed data in `publishing.claimBlogExport`, before setting a claim or audit. Cover both the prepared-hero API path and the direct visual action so a direct call or approval from before #197 cannot bypass the check. Keep visual qualification, asset byte/hash, metadata, schedule and claim checks. Never clean at export. A refusal retains approval/date and reports fields plus finding kinds/counts, without offending text or private source ids. Existing claim/record reconciliation still handles a remote PR created before a later recording failure.

**Batch eligibility before capacity.** In `queuePlanning.buildQueuePlan` and `queueRelease.prepare`, classify the requested posts before assigning candidate capacity or constructing the release review. Run non-capacity eligibility first: access, membership/channel/route, placement, current approval/version, valid future time, prior claim/attempt/receipt, article dependencies, account/first-comment checks and assembled-text findings. Unauthorized or invalid selection requests still fail as today; do not turn access failures into a list of private titles. Ordinary ineligible owned rows become exclusions with post id/title and a safe reason. An excluded row consumes no candidate slot. Existing physical occupancy, retained reservations and uncertain claims still count against capacity; exclusion never releases them.

Only the remaining candidates take part in capacity allocation, in the requested order. Rows excluded by capacity are also reported and kept out of the executable selection. Use the UX-69 resolver and UX-62a assembly/check functions. Do not call `bufferSubmissionContext` with fabricated capacity just to bypass its capacity check; share the non-capacity checks so planning, preparation and final claim cannot disagree.

**Review contract.** Store executable `queueReleaseReviews.postIds` and `queueReleaseRows` for eligible remaining posts only, with their exact snapshots and existing size/count bounds. Store/display exclusions as separate safe summaries, never executable rows. `QueueReleasePanel.tsx` shows what was left out and why, then the exact remaining selection with text/account/time/timezone. Clear confirmation whenever selection or review identity changes. The editor must explicitly confirm that remaining selection before `bufferLive.queueSelected`; preparation alone never sends. With zero eligible posts return exclusions and “No posts are ready to schedule”, offer fixes and no executable review or confirm action. Update return validators, callers and tests together.

Keep `queueRelease.latest`, `begin`, per-row claim/revalidation and `bufferLive.queueSelected` protections for expiry, changed text/account/time/article evidence, changed membership, reservations and capacity. A post becoming blocked after review stops the existing batch as today; do not silently shrink an already confirmed review. Unknown attempts still require reconciliation, never an automatic retry. UX-47b later reuses this contract; it does not add a second findings implementation.

Extend `assertPostPublishable` to include exported figure alt text and publication intent. Call it before the claim and audit in `claimBlogExport` and in both export paths. Store optional `queueReleaseReviews.exclusions: {postId, title, reason}[]` with safe display titles and reasons only. Execution in `bufferLive`, `queueDispatch` and `QueueReleasePanel` must ignore these summaries.

## Acceptance criteria
- [ ] Prove field parity against `prepareBlogPublication`, including alt text and intent, and prove exclusions consume no capacity even if a caller includes them in a request.
- [ ] A table covers every exported text field, including reviewed hero/figure alt text. For each finding kind from #197, article API and direct visual action refuse before remote writes, with no new claim, attempt or asset upload; a direct claim call cannot bypass it.
- [ ] Race: clean preview followed by a changed stored article with findings cannot claim/export. Approval and date remain unchanged after refusal; safe errors/logs contain no offending text or private id.
- [ ] With one free candidate slot, selecting an unclean/held post first and a clean eligible post second reviews the clean post. Repeat for article hold and prior-dispatch hold. Held rows consume no candidate slots or executable review rows.
- [ ] Existing reserved/consumed slots and uncertain claims retain their capacity effect even when their posts are excluded; no reservation/claim/attempt is deleted or released by preparing a selection.
- [ ] Mixed selection shows exclusions and the exact remaining posts; no send until explicit confirmation. Changing the selection clears confirmation. Zero eligible posts makes no executable review, send, attempt or allocation.
- [ ] After review, change each pinned fact (text, account, date, article evidence, membership, reservation and capacity). Existing stop/review-again behaviour remains, with no silent subset send and no blind retry of an unknown attempt.
- [ ] Offline fixtures exercise queue planning, release panel and final claim. Clean article exports and an existing account-less LinkedIn post retain their successful paths.
- [ ] Existing `convex/__tests__/blogExport.test.ts`, `queuePlanning.test.ts`, `queueRelease.test.ts`, API/visual export tests, and `e2e/queue-planning.spec.ts` / `queue-release.spec.ts` carry forward their assertions with invented clean success fixtures and retained refusal cases.

## Out of scope
- Stored-post repair (UX-63), account-aware batch grouping (UX-26d), redesigned series batch review (UX-47a/47b), automatic cleaning or approval overrides.
- Changing Buffer transport, limits, reservation release or uncertain-send reconciliation.

## Depends on
- UX-62a (#265), #197 (shared findings/cleaning) and UX-61 (#249).
- UX-35b (#266) precedes this issue on queue files; UX-69 (#270) supplies route resolution. This issue precedes UX-26b, UX-26d and UX-47a/47b, per §9.
- UX-19a (#278) and UX-19c (#280) supply the integrated final-claim and recovery rules; preserve them.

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
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §3.5, §4.2, §4.5, §8 (M5), §9, §10, §16 (R11), §17. Those sections are normative.
