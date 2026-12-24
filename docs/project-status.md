# Project Status

Last updated: 12/24/2026 05:35:42 PST

## State

Resonate is a working content operations app with active surfaces for calendar planning, content editing, workflow review, and idea capture.

## Current Task

Maintain the living documentation and preserve a handoff-quality snapshot of the repo state.

## Session Focus

- Refreshed documentation for the current repository state.

## Last Completed Task

- f7304fc chore: drop two unused imports

## Recent Commits

- f7304fc chore: drop two unused imports
- ca9cc6b fix(queue): never store a guess about what was published
- 9b1abed fix: compare drafts with what was marked by hand, and make every mark exact to undo
- f12814a fix: only count what Buffer accepted, and only accept answers for the text shown
- d05bc50 feat: one shared picture of each LinkedIn feed

## Local Working Tree

- M  components/__tests__/PersistedPublishingPanel.test.tsx
- M  components/publishing/useCalendarState.ts
- M  convex/__tests__/feed.test.ts
- M  convex/__tests__/queueRelease.test.ts
- M  convex/_generated/api.d.ts
- M  convex/feed.ts
- M  convex/feedModel.ts
- M  convex/linkedInHistory.ts
- A  convex/linkedInLink.ts
- M  convex/markedByHand.ts
- M  convex/publicationHold.ts
- M  convex/publishing.ts
- M  convex/queueRelease.ts
- M  lib/feed/__tests__/classify.test.ts
- M  lib/feed/alreadyPosted.ts
- M  lib/feed/answer.ts

## Next Agent Pickup

- Start by checking the living docs against the current code before making assumptions.
- If the working set includes product changes, keep `docs/spec.md`, `docs/changelog.md`, and `docs/project-status.md` aligned in the same session.

## Branch

- feat/queue-feed
