# Project Status

Last updated: 12/24/2026 01:19:14 PST

## State

Resonate is a working content operations app with active surfaces for calendar planning, content editing, workflow review, and idea capture.

## Current Task

Maintain the living documentation and preserve a handoff-quality snapshot of the repo state.

## Session Focus

- Refreshed documentation for the current repository state.

## Last Completed Task

- d05bc50 feat: one shared picture of each LinkedIn feed

## Recent Commits

- d05bc50 feat: one shared picture of each LinkedIn feed
- 84ae971 fix: spend at most two Buffer requests while the balance is unknown
- 3d50fed fix: never read Buffer without a known request balance
- 9166f9d fix: count every Buffer request against the monthly reserve
- f079a53 fix: harden the LinkedIn import after review

## Local Working Tree

- M  components/__tests__/calendarView.test.ts
- A  components/feed/AlreadyPosted.tsx
- A  components/feed/__tests__/AlreadyPosted.test.tsx
- M  components/publishing/PostDetail.tsx
- M  components/publishing/PublishingCalendar.tsx
- M  components/publishing/ScheduleReview.tsx
- M  components/publishing/calendarItem.ts
- M  components/publishing/calendarView.ts
- M  components/publishing/useCalendarState.ts
- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/queueRelease.test.ts
- M  convex/bufferAttempts.ts
- M  convex/bufferLive.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/feedTables.ts
- M  convex/linkedInHistory.ts
- M  convex/publicationHold.ts
- M  convex/publishReadiness.ts
- M  convex/publishing.ts
- M  lib/feed/__tests__/classify.test.ts
- M  lib/feed/__tests__/suggest.test.ts
- M  lib/feed/answer.ts
- M  lib/feed/classify.ts
- A  lib/feed/refusal.ts
- M  lib/feed/schedule.ts
- M  lib/feed/suggest.ts
- A  lib/feed/words.ts
- ?? components/feed/FeedAnswer.tsx
- ?? components/feed/FeedWeeks.tsx
- ?? components/feed/FillPanel.tsx
- ?? components/feed/types.ts

## Next Agent Pickup

- Start by checking the living docs against the current code before making assumptions.
- If the working set includes product changes, keep `docs/spec.md`, `docs/changelog.md`, and `docs/project-status.md` aligned in the same session.

## Branch

- feat/queue-feed
