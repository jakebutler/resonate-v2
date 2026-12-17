# UX-35b · Parts before the calendar

## Parent
#247 — Publishing UX overhaul. This is **UX-35b**, in M3 (First series: from an issue link to drafts on the calendar).

## Why

A drafted part has to be readable and editable before it has a date, and it must not be able to do anything else until it has one. Today neither holds.

- Drafting creates posts with no schedule record (`convex/draftGeneration.ts:226-245`, `convex/draftSet.ts:123-139`). Saving text needs one: `updateContent` throws "Publishing intent not found" (`convex/publishing.ts:1265-1266`), and so do `reschedule` (`:1079-1080`) and approval (`:1002-1003`). So a fresh draft cannot be edited.
- The only way onto the calendar is `materializeDraftSet`. It needs a linked idea on every part (`convex/queue.ts:154-163`) and a passing run of the check that rewrites text (`:109-122`). It gives every draft a new date at three fixed times a day and resets its status (`:185-231`), and it reads the first schedule record by index (`:190-193`), not the one publishing reads (`latestIntent`, `convex/publishing.ts:272-279`).
- A missing date is not a state. Nothing tells "a part waiting for its date" from "a record that lost its date".

## What to build

**1. The marker.** `v2PublishingIntents.placement`: optional, only value `"unplaced"`. Absent on every other record. A part is *unplaced* when its latest schedule record (`latestIntent`) carries the marker. Ordinary drafts without a date never get it and behave as they do today.

**2. Creating unplaced parts**, in `convex/seriesPlacement.ts`:

- Internal helper `createUnplacedPart`: in one write it inserts the post (draft, unapproved, no date, `sourceCampaignId`, `sourceSlotId`), its schedule record (no date, `placement: "unplaced"`) and its `not-submitted` state row, the way `createCanonicalPost` does (`convex/publishing.ts:831-911`). UX-39a's store step is its other caller.
- Mutation `createEmptyParts({ campaignId })`, for a series he writes by hand: one unplaced part with empty text per part of an accepted sequence plan (`loadSequencePlan`, UX-35a). Refused when any part already has a post.

**3. Reading and editing.**

- Queries `listParts({ campaignId })` and `getPart({ postId })` in `convex/seriesPlacement.ts` return a series' parts in plan order with post, schedule record and whether each is placed. Access is checked as `getOwnedPost` does (`convex/publishing.ts:259-270`). They work before and after placement.
- `listCalendarItems` (`:586`), UX-01's `getCalendarItem({ postId })` (return `null`), and `listPosts` (`:547`) leave unplaced parts out. Ordinary undated drafts still appear.
- The existing-series picker (`convex/series.ts:58-63`) also omits unplaced parts, using the latest intent marker rather than missing dates. The dedicated part queries remain their read path.
- Text is saved through the guarded saves of UX-17a. A save on an unplaced part keeps the marker.

**4. Refusals while unplaced.** Trigger for each: the post's latest schedule record carries the marker. Each refuses before any write, with "This part is not on the calendar yet. Add the series to the calendar first." UX-61's `allowedTransition` already allows an unplaced record only `edit-text` and `place`. Where a path below already asks that rule (after UX-17a, the saves and the date change do), this issue adds the test. Where it does not, this issue adds the check.

- Approval: `applyEditorialApproval` when asked to approve (`convex/publishing.ts:997`). That covers `setApproval` (`:1040`), the old approval screen that calls it (`components/campaigns/ApprovalQueue.tsx:86`, `:100`) and `seriesReview.approve` (`convex/seriesReview.ts:534`).
- Batches: `seriesReview.select` (`:317`) and `queueRelease.prepare` (`convex/queueRelease.ts:34`).
- Capacity: `queuePlanning.reserve` (`convex/queuePlanning.ts:268`). In `buildQueuePlan` (`:369`) an unplaced part is a held row, never eligible.
- Sending: `bufferSubmissionContext` (`convex/publishing.ts:2020`) never finds it eligible.
- Dates: the generic date change, `reschedule` (`:1063`). Only placement gives a part its first date.
- Ordinary membership: `series.attach`/`attachEntry` and `series.addCompanions` (`convex/series.ts:20-38, 79-85`) precheck every incoming post's latest intent and refuse the whole call before inserts, revision changes or audit if any is unplaced. This covers direct mutation calls and helper callers, including mixed selections. Only the guarded placement path may attach an unplaced part through `attachSequencePart` to its own campaign's sequence series; this is not a general attachment exception.
- Deleting: `deletePost` (`:931`), so a plan never has a part with no post.
- The old add-to-calendar: `materializeDraftSet` (`convex/queue.ts:93`) refuses any campaign whose plan is a sequence, before any write. #198 already refuses a set that holds an unplaced record; this refusal is by plan type, so it also covers a sequence that is half placed.

**5. Placement.** Mutation `placeSequence({ campaignId, placements: [{ partId, scheduledDate, scheduledTime }], timezone })` in `convex/seriesPlacement.ts`. One transaction. It needs no linked ideas, no `materializations` row and no run of the old check. It never approves and never reserves capacity.

1. He owns the campaign and may edit the brand. The plan is an accepted sequence plan.
2. Every part has exactly one post (matched on `sourceCampaignId` and `sourceSlotId`). None or two: refuse, naming the part.
3. Each part is read through its latest schedule record and put in one of three groups.
   - **To place**: marker present, no date on the post or the record, and `allowedTransition("place", evidence)` (UX-61) allows it.
   - **Already placed**: no marker, and the post and record carry the same date. It is left alone: date, time, approval, status and text are not touched, whatever its status.
   - **Inconsistent**: anything else (a marker with a date, a marker on a record UX-61 does not class as unsent, no marker and no date, dates that disagree, no schedule record). Refuse the whole call and write nothing, naming the part.
4. `checkSequence` (UX-35d) runs on the parts as they are now. A blocking note on a part to be placed refuses the call and names the part and the note. Other notes do not refuse.
5. Every part to place has exactly one entry in `placements`, with a valid local date and time in the future for `timezone`. An entry for a part already placed is ignored. An entry for an unknown part refuses.
6. The series is `campaigns.seriesId` (`convex/schema.ts:813`). It must be a `sequence` series of the same owner and brand. If the campaign has none, one is created with the campaign's title and stored there.
7. Every part gets its series entry and link through `attachSequencePart` (UX-34a) if it has none, including parts already placed. Entry order equals plan order.
8. For each part to place, the post and its schedule record get the same date, time and timezone in the same write, and the marker is removed. The post stays a draft and stays unapproved.
9. One audit event. It returns how many parts were placed and how many were already placed.

A second call with the same arguments writes nothing, not even an audit event. A set that is half placed is finished by placing only the rest.

## Acceptance criteria

- [ ] `createEmptyParts` makes one unplaced part per plan part; `updateContent` then saves text on each and the marker survives.
- [ ] An ordinary draft with no date has no marker, still appears in `listCalendarItems` and `listPosts`, and can still be approved and given a date as today.
- [ ] Unplaced parts are absent from `listCalendarItems`, `listPosts` and the series picker; `getCalendarItem` returns `null`. They remain present in `listParts` and `getPart`; another signed-in person gets nothing from those queries. Ordinary undated drafts remain visible to their owner in all ordinary read paths.
- [ ] Direct `series.attach`/`attachEntry` and `series.addCompanions` calls with an unplaced LinkedIn part refuse with no writes, including links, entry, series revision and audit; mixed placed/unplaced selections also leave nothing behind. Subsequent `placeSequence` succeeds with exactly one membership in its own sequence and none in the attempted article series.
- [ ] Each refusal in section 4 has a test that shows the stated message and no write. The reservation and batch tests force a series link onto an unplaced part to prove the marker alone refuses.
- [ ] `materializeDraftSet` refuses a sequence and still passes `queue.test.ts` and `campaignSeriesBridge.test.ts` for the article plans, with no assertion weakened.
- [ ] Placing five parts creates one `sequence` series, five entries in plan order and five links; sets the same date on each post and record; removes each marker; leaves every post a draft and unapproved; writes no reservation and no `cohesionRuns` row.
- [ ] After placement each part passes `companionSubmissionHold` with no parent-article hold, appears on the calendar, and can be approved.
- [ ] **Half placed**: with parts 1 and 2 placed (one of them approved, one given a different date by hand) and 3 to 5 unplaced, placement dates only 3 to 5 and changes nothing on 1 and 2.
- [ ] **Second run**: the same call again changes no row.
- [ ] **Two at once**: two calls started together leave five entries, five links and one audit event.
- [ ] Each inconsistent case in step 3, a part with no post, a part with two posts, a past date, an invalid local time, a missing placement and an unknown part id refuses the whole call and writes nothing.
- [ ] A part with empty text refuses placement and the message names it.
- [ ] A series of another owner or brand, or an `article` series, in `campaigns.seriesId` refuses.

## Out of scope

- Working out dates from a rhythm, and the one-a-day rule (UX-40). The Drafts and Schedule screens (UX-44, UX-45).
- Drafting (UX-39a). The checks themselves (UX-35d).
- Changing a plan or its parts after drafting (UX-35c, UX-35e, UX-46b).
- The article plans' add-to-calendar beyond the refusal above (#198).
- Scheduling a part to go out (UX-18a to UX-19b).

## Depends on

- UX-35a (#254) (sequence plans), #198 (add to calendar never resets posts), UX-17a (#261) (safe saves). Through them: UX-61 (`allowedTransition`) and UX-34a (`attachSequencePart`).
- UX-35d (#262): this issue calls `checkSequence`.
- UX-01 (#248): this issue filters its single-item `getCalendarItem` query.
- Order on shared files: UX-34a → #197 → UX-35b for approval and series review; this issue is first for queue planning and release.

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
- The pull request lists every reader and writer of schedule records it checked for the marker, and what it did with each.

## Routing

- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.8 Parts before the calendar, §6, §7 A16, §9, §10, §15 B2, §16 R2 and R4. Those sections are normative.
