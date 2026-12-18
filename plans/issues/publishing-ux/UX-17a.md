# UX-17a · Safe saves

## Parent
#247 — Publishing UX overhaul. This is **UX-17a**, in M1 — Shared safety rules.

## Why

The editor will save as he types (UX-17b). The server writes it will call are not safe for that today.

- `updateContent` (`convex/publishing.ts:1249-1303`) and `updatePlatformSettings` (`:1305-1318`) set `approvalState: "unapproved"` and `status: "draft"` on every call, even when nothing changed. A save that changes nothing removes an approval.
- Neither asks whether the post has been handed to a service. A send is claimed by writing `activeBufferClaimKey` on the schedule record (`claimBufferSubmission`, `convex/publishing.ts:2289`) before the service answers. An edit in that window changes text the service is already receiving.
- `updateContent` returns nothing (`returns: v.null()`), and its only staleness check is optional and covers text alone (`expectedArticleSignature`). Two tabs can overwrite each other.
- The editor saves text, then blog fields, then the date as three awaited calls with nothing passed between them (`components/PersistedPublishingPanel.tsx:680-703`). If the second fails, the first has already removed the approval.
- Other paths write text or dates with their own partial checks: `bodyLinkAlternative` (`convex/bufferDestinations.ts:35`) and `applyLink` (`convex/articleDependencies.ts:319`) compare the text version but not the send state; `reschedule` (`convex/publishing.ts:1063-1133`) compares nothing.

## What to build

**1. One version value.** `lib/postVersion.ts`: `postSaveVersion({ post, intent })`, pure. It covers the text (`socialReleaseVersion`, `lib/socialPayload.ts:7`), the date (`postScheduleVersion` of the latest schedule record, `:8`), the blog fields for an article (`blogEditorialFingerprint`), the approval state of the post and of the record, the post's status, and `activeBufferClaimKey`. Any change to any of these changes the value. Every query that gives the editor a post returns it as `saveVersion`.

**2. Four writes, each on its own.** `updateContent`, `updatePlatformSettings`, `updateBlogMetadata` and `reschedule` each take a required `expectedSaveVersion` and return `{ changed, saveVersion }`. `updateContent`, `updatePlatformSettings` and `updateBlogMetadata` also take an optional `acknowledgeApprovalReset`. No write changes a field that belongs to another write.

Each write runs these steps in order. The first one that stops it wins, and a stopped write changes nothing.

| # | Step | Result |
|---|---|---|
| 1 | Access, as today (`getOwnedPost`, `convex/publishing.ts:258-270`) | existing error |
| 2 | The values sent equal the values stored | no write, no audit row; return `{ changed: false, saveVersion: <current> }` |
| 3 | `allowedTransition("edit-text", "change-date" or the narrowly eligible "change-article-pr-date", evidence)` (UX-61) says no | `ConvexError`, code `SAVE_REFUSED_SENT`, with the reason from UX-61 |
| 4 | `expectedSaveVersion` differs from the current value | `ConvexError`, code `SAVE_REFUSED_STALE` |
| 5 | The post or its record is approved, the write would remove the approval, and `acknowledgeApprovalReset` is not `true` | `ConvexError`, code `SAVE_NEEDS_ACKNOWLEDGEMENT` |
| 6 | Write, audit as today | return `{ changed: true, saveVersion: <new> }` |

Step 2 comes before step 3 so that a save of unchanged text on a sent post is quiet, not an error. Whether a write removes approval stays as it is today for each write: text, settings and changed blog metadata do (`updateBlogMetadata`, `convex/publishing.ts:1893-1909`); a date change does not (`reschedule` keeps approval). The existing refusals in `reschedule` stay and run before step 3. `updateBlogMetadata` keeps its existing no-op check (`convex/publishing.ts:1869-1920`) and gains steps 3–5. An unchanged save may return the current version even when the supplied version is stale, but that return grants no authority to a later changed write. For a changed date on an eligible article PR, `reschedule` uses UX-61's `change-article-pr-date` transition and preserves the existing GitHub sync scheduling path. All other date changes use `change-date`; Buffer receipts get no exception.

**3. The other paths that change text, dates or approval** get step 3, and keep any version check they already have:

- `bufferDestinations.bodyLinkAlternative` (`convex/bufferDestinations.ts:35`)
- `articleDependencies.link` and `applyLink` (`convex/articleDependencies.ts:264, 319`)
- `visualFigures.updateArticle` and `clearFigureFinalApproval` (`convex/visualFigures.ts:299-313`), the write at `convex/visualWorkflow.ts:102-103`, and `recordPreparedHero` (`convex/publishing.ts:2886-2899`)
- `setApproval` when it removes approval (`convex/publishing.ts:1040-1061`): its status list stays, and `allowedTransition("unapprove", …)` is added, so approval cannot be removed while a claim is open.

Search `convex/` for every other patch of `title`, `content`, `linkedinFirstComment`, `platformSettings`, `scheduledDate`, `scheduledTime` or `approvalState` on a post or schedule record. Each one either gets step 3 or is listed in the pull request with the reason it is exempt. Paths that record what a service answered are exempt by design.

**4. Callers.** After UX-14 the editor's save lives in its own hook. It pins the original `saveVersion` when local editing begins, before reactive updates can replace the displayed server version, and sends text, settings, blog fields and date as separate calls. Start the chain with that pinned version. Advance the chain version only after a successful `changed: true` response made against the chain's expected version. On `changed: false`, retain the version sent; never adopt a newer returned version. Reactive updates while local edits are pending do not replace this baseline. Reload explicitly rebases it; after all local edits have been saved, a later edit starts from the then-current version. This preserves quiet stale no-ops without letting them authorize an overwrite.

- `SAVE_REFUSED_STALE`: stop the chain; keep what he typed on screen; show "This post changed somewhere else." with a **Reload** button. No later call in the chain runs.
- `SAVE_REFUSED_SENT`: stop; show that the post can no longer be edited, with the status from `lib/displayStatus.ts` if UX-13 has landed, otherwise the stored status label used today.
- `SAVE_NEEDS_ACKNOWLEDGEMENT`: ask once, "Editing returns this post to draft. Edit anyway?" On yes, repeat that call with `acknowledgeApprovalReset: true` and do not ask again while the post stays open and unapproved.
- `components/ArticleDependencyPanel.tsx:259` passes `expectedSaveVersion` to `reschedule`.
- Every other caller of the four writes is updated, including the tests that call them.

## Acceptance criteria

- [ ] `postSaveVersion` changes when any one covered field changes, and is equal for equal inputs. One test per field.
- [ ] Saving an approved post with unchanged text writes nothing: approval, status, `updatedAt` and the audit log are unchanged, and `changed` is `false`. Same for settings, blog fields and date.
- [ ] A changed write with an old `expectedSaveVersion` is refused with `SAVE_REFUSED_STALE` and changes nothing. Tested for all four writes.
- [ ] Changing text on an approved post without the acknowledgement is refused and the post stays approved. With it, the post returns to draft, as today.
- [ ] Changing only the date of an approved post keeps the approval and needs no acknowledgement.
- [ ] **Claim window.** With an approved post, run `claimBufferSubmission` so the claim key and a pending attempt exist, and do not record an answer. Each of these is refused and changes nothing: `updateContent`, `updatePlatformSettings`, `updateBlogMetadata`, `reschedule`, `bodyLinkAlternative`, `applyLink`, and `setApproval` removing approval. The post still equals the claim's stored snapshot. Then record a success: the post is reconciled as it is today.
- [ ] The same seven are refused for a post with a real Buffer receipt, and for one whose last attempt is `ambiguous`. A clean article PR has only the date-change exception below.
- [ ] A post with only a failed attempt, or only a test-mode send, can still be edited.
- [ ] Three changed chained calls, each passing the returned `saveVersion` on, all succeed. The same three changed calls each sending the first value: the second is refused. Unchanged calls retain the version they sent.
- [ ] Another tab changes the date after local editing begins. An unchanged text save returns `changed: false` and the newer server version; the caller retains its pinned original version. Its following changed date save refuses as stale, preserves the other tab's date, stops the chain and keeps local edits, including across a reactive update.
- [ ] A changed blog metadata save on an approved post or approved record needs acknowledgement; refusal writes nothing. Acknowledgement clears approval as today, and the chain asks only once. Unchanged metadata clears nothing.
- [ ] Regression: changing only the date on a clean open article PR preserves approval, updates post and latest intent, sets `blogSyncPending` and schedules exactly one existing GitHub frontmatter sync. A repeated unchanged save schedules none. Pending export, pending sync, older active Buffer claim, ambiguous attempt or independent Buffer receipt refuses with no writes or scheduled task.
- [ ] Editor: a stale refusal on the first call makes no second call, keeps the typed text, and shows Reload. Tested in a component test.
- [ ] Editor: the approval question appears once per open post, not once per call.
- [ ] Regression: a post changed outside these guards between claim and answer (a direct patch in the test) is still caught by the existing comparison at `convex/publishing.ts:2632-2645` and ends as it does today.
- [ ] The pull request lists every write found by the search in step 3 and what was done with each.

## Out of scope

- Saving as he types, the saved/unsaved indicator and debouncing (UX-17b).
- Refusing review while changes are unsaved (UX-19b).
- Refusing unclean text when sending (UX-62a).
- Changing a post's account (UX-29a).
- `deletePost`. If the search finds it unguarded against an open claim, say so in the pull request; do not change it here.
- Any change to what counts as approved, or to the claim and send steps themselves.

## Depends on

UX-61 (#249), #197, UX-14 (#258).

## Definition of done

- Tests for the acceptance criteria are written first and fail before the change.
- `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass.
- The issue adds its own block of criteria to `verification/publishing-ux.manifest.json` and `npm run verify:feature -- publishing-ux` passes offline. It edits no other issue's block.
- An interface change carries screenshots at 1360px and 390px in the pull request, including empty, error and blocked states. Here: the stale message, the cannot-edit message and the approval question.
- No change to approval, sending or access behaviour beyond what this issue states.
- New Convex fields are optional and need no data migration; new tables and indexes are listed in the pull request.
- A new status, kind or delivery value is added together with every validator, label map, filter and reader that enumerates it.
- Interface copy uses the words of plan §4.2 and none of its barred words.
- If this contract is wrong or cannot be met as written, stop and say so on the issue. Do not improvise around it.
- The pull request lists anything in this issue that was not done, and why.

## Routing

- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.3, §4.5, §9, §10, §15 (B9), §16 (R7). Those sections are normative.
