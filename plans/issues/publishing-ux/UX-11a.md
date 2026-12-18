# UX-11a · One page frame

## Parent
#247 — Publishing UX overhaul. This is **UX-11a**, in M5 — Calendar, editor and navigation.

## Why
`SeriesWorkspace` and `QueuePlanningPanel` build their own main widths and headings. `CampaignsHome` and `CampaignSession` use another width and heading pattern. `ResearchApp` uses `WorkspaceLayout` with the shell's icon-and-label `PageHeader`. `VerificationPage` does the same. The shared `components/ui/page-container.tsx` and `page-header.tsx` now exist; these pages do not use them.

## What to build
Move the page frame and header of the following existing screens onto `PageContainer` and `PageHeader` from `components/ui`. Follow the mockup `.page` and `.page-head` spacing and type, using tokens from UX-06. Keep the contents, actions and data behaviour of each screen. The shared header has title, optional description, actions and back link; no icon or label above the title.

| Screen and named owner | Heading and retained controls |
|---|---|
| `/series`: `SeriesWorkspace` | **Series**; retain selection, list, detail and new-series entry |
| `/queue`: `QueuePlanningPanel` | **Queue**; retain brand/series filters, plan preview, reasons, release and recovery controls |
| `/campaigns`: `CampaignsHome` | **Saved series**; keep start, resume and saved article workflows |
| `/campaigns/[campaignId]`: `CampaignSession` | Saved title; existing back link and actions |
| `/campaigns/[campaignId]/shape`: `CampaignShapeBuilder` | **Outline**; all plan-edit controls |
| `/campaigns/[campaignId]/drafts`: `DraftSetView` | **Drafts**; all draft-generation and review links |
| `/campaigns/[campaignId]/queue`: `ApprovalQueue` | **Review posts**; all approval and calendar actions |
| `/research`: `ResearchApp` | **Research**; description **Find sources and develop a draft.** Keep every current tab, saved item and review path |
| `/verification`: `VerificationPage` | **Verification report**; description **See what was checked, when, and what still needs checking.** Keep `VerificationReportContent`, `loadVerificationReportData`, Suspense and evidence links |

Include `/research/review/[postId]` (`VariantReviewPanel`) in the same frame, title **Review posts**, retaining the post-specific controls and return link. Update only frame and header copy; a post's own title or body is never rewritten by a vocabulary rule.

Each screen has one main landmark containing the PageContainer and exactly one page h1 in loaded, loading, empty, unavailable and error states. Do not put a main inside an existing main or inside Shell's content wrapper as a second main. Use h2 for inner sections that currently compete with the page title. Long saved titles wrap without hiding actions. Existing titles are rendered as text. Use the existing error boundary and retry actions; do not add a retry that triggers a paid action.

For Research, replace the outer `WorkspaceLayout` but retain its status banner and BrandSelector in an accessible region; keep brand selection, `activeTab`, saved research, idea capture, variant generation and review state. Do not remove the Ideas tab or rewrite `createIdea`, `runSourceDiscovery`, `generateClaimMap`, `generateOutline`, `generateLongFormDraft`, `openCapturedIdeaInIdeasTab` or their arguments. UX-53a owns preserving saved work before tab removal. The review in plan §17 does not authorize bypassing source, access or send rules during a visual migration.

For Campaigns, migrate loading and unavailable early returns in `CampaignSession` too. Keep all `/campaigns*` URLs, ids, prepared import and resume links. These screens are not equivalent to sequence setup yet. AEO is UX-11b; do not edit its frame here. Series setup and Voice already have their own owners; do not add duplicate outer headers to them.

Use existing shared parts for any rewritten frame controls. Keep all other shell primitives in place until their screen owners migrate them. Do not delete `WorkspaceLayout`, shell PageHeader, tokens or cards: other screens still use them. Files rewritten here must meet the design/vocabulary guards when those land; migrate touched frame strings to §4.2 without broad changes to data-driven content.

**Verification.** Add `e2e/page-frames.spec.ts` and `page-frames` mocked sync fixtures via the existing fixture registry. Use an invented saved series with a long title, a saved Research item and a pending review. Exercise normal, loading, empty, read failure and inaccessible ids on the named routes. Mock reads and writes; no research, draft, schedule, export or paid service is invoked by a page-frame test.

## Acceptance criteria
- [ ] Every route in the table and Research review uses the shared PageContainer and PageHeader, has one main and one h1, and no page-level icon or label above it. Loading and unavailable states keep the same frame.
- [ ] At 1360px all named screens share the same outer width, padding and heading scale. At 390px titles/actions wrap; no page overflow; any intrinsically wide table scrolls in its labelled region.
- [ ] Regression tests preserve Series selection and `initialSeriesId`; Queue's `initialBrandId` and `initialSeriesId`; every Campaign route's `campaignId`; Research brand/tab state and saved-item selection; report loading, missing evidence and error output.
- [ ] Keyboard can reach every retained header action, brand filter, Research tab and back link; focus is visible. Moving the frame neither submits a form nor remounts an editor on an unrelated reactive read.
- [ ] Existing `SeriesWorkspace.test.tsx`, `QueuePlanningPanel.test.tsx`, `CampaignsHome.test.tsx`, `CampaignSession.test.tsx`, `CampaignShapeBuilder.test.tsx`, `ApprovalQueue.test.tsx` and `ResearchApp.test.tsx` retain their behavioural assertions; update only assertions invalidated by the stated header/frame change.
- [ ] `/campaigns*`, saved Research and `/research/review/fixture-post` remain reachable from their existing links, including when a list is empty or an item is unavailable. An unavailable item never falls back to someone else's record.
- [ ] `UX-11a` manifest block covers the route/state matrix offline. Screenshots show the full set of frames at both widths, including long title, loading, empty, failed read and inaccessible item.

## Out of scope
- Rebuilding inner cards, forms or tables; changing approval, drafts, source access, research calls or queue release.
- Removing Campaigns, Research tabs or saved work; redirecting routes; AEO frame and tabs (UX-11b).
- Calendar/editor migration, Ideas (UX-12), setup, Voice or deleting shared shell primitives.

## Depends on
UX-07c (#286) (transitively UX-07b #260). Existing workflow contracts UX-34a (#250), UX-35b (#266) and UX-19c (#280) stay intact. This precedes UX-11b and UX-12, and Research work UX-37c / UX-53a, per plan §9. This issue does not wait for those later Research changes.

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

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.1, §4.2, §4.11, §5, §9, §10, §15 (S5), §17. Those sections are normative.
