# Project Status

Last updated: 12/24/2026 01:56:29 PST

## State

Resonate is a working content operations app with active surfaces for calendar planning, content editing, workflow review, and idea capture.

## Current Task

Maintain the living documentation and preserve a handoff-quality snapshot of the repo state.

## Session Focus

- Refreshed documentation for the current repository state.

## Last Completed Task

- 9b1abed fix: compare drafts with what was marked by hand, and make every mark exact to undo

## Recent Commits

- 9b1abed fix: compare drafts with what was marked by hand, and make every mark exact to undo
- f12814a fix: only count what Buffer accepted, and only accept answers for the text shown
- d05bc50 feat: one shared picture of each LinkedIn feed
- 84ae971 fix: spend at most two Buffer requests while the balance is unknown
- 3d50fed fix: never read Buffer without a known request balance

## Local Working Tree

- M  components/SeriesWorkspace.tsx
- M  components/__tests__/SeriesWorkspace.test.tsx
- M  components/feed/AlreadyPosted.tsx
- M  components/feed/__tests__/AlreadyPosted.test.tsx
- M  convex/__tests__/bufferText.test.ts
- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/queueRelease.test.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/feedTables.ts
- M  convex/linkedInHistory.ts
- M  convex/markedByHand.ts
- M  convex/publicationHold.ts
- M  convex/publishReadiness.ts
- M  convex/schema.ts
- M  convex/seriesReview.ts
- M  lib/feed/__tests__/classify.test.ts
- M  lib/feed/alreadyPosted.ts
- M  lib/feed/answer.ts
- M  lib/feed/words.ts
- M  lib/linkedInLinks.ts
- M  lib/schedules.ts

## Next Agent Pickup

- Start by checking the living docs against the current code before making assumptions.
- If the working set includes product changes, keep `docs/spec.md`, `docs/changelog.md`, and `docs/project-status.md` aligned in the same session.

## Branch

- feat/queue-feed
