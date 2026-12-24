# Project Status

Last updated: 12/24/2026 01:03:21 PST

## State

Resonate is a working content operations app with active surfaces for calendar planning, content editing, workflow review, and idea capture.

## Current Task

Maintain the living documentation and preserve a handoff-quality snapshot of the repo state.

## Session Focus

- Refreshed documentation for the current repository state.

## Last Completed Task

- 84ae971 fix: spend at most two Buffer requests while the balance is unknown

## Recent Commits

- 84ae971 fix: spend at most two Buffer requests while the balance is unknown
- 3d50fed fix: never read Buffer without a known request balance
- 9166f9d fix: count every Buffer request against the monthly reserve
- f079a53 fix: harden the LinkedIn import after review
- 6e183b1 feat: import published LinkedIn posts through Buffer

## Local Working Tree

- A  convex/__tests__/feed.test.ts
- M  convex/_generated/api.d.ts
- A  convex/feed.ts
- A  convex/feedModel.ts
- A  convex/feedTables.ts
- M  convex/postDispatchEvidence.ts
- A  convex/publicationHold.ts
- M  convex/publishReadiness.ts
- M  convex/publishing.ts
- M  convex/schema.ts
- A  lib/feed/__tests__/classify.test.ts
- A  lib/feed/__tests__/schedule.test.ts
- A  lib/feed/__tests__/suggest.test.ts
- A  lib/feed/alreadyPosted.ts
- A  lib/feed/answer.ts
- A  lib/feed/classify.ts
- A  lib/feed/schedule.ts
- A  lib/feed/suggest.ts

## Next Agent Pickup

- Start by checking the living docs against the current code before making assumptions.
- If the working set includes product changes, keep `docs/spec.md`, `docs/changelog.md`, and `docs/project-status.md` aligned in the same session.

## Branch

- feat/queue-feed
