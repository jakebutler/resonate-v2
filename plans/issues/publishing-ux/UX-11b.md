# UX-11b · AEO sub-navigation as tabs

## Parent
#247 — Publishing UX overhaul. This is **UX-11b**, in M5 — Calendar, editor and navigation.

## Why
`app/aeo/layout.tsx` wraps every AEO page in Shell and `AeoWorkspaceChrome`. That chrome has five hand-styled flow links and its own page width. `brandIdFromSearch`, `useStepCompletion` and `useAeoBrand` already preserve brand selection and data-backed completion. The visual migration must preserve those functions rather than restart a flow on every tab change.

## What to build
Use PageContainer and PageHeader from `components/ui` in `AeoWorkspaceChrome`. One main landmark, one h1 **AEO/SEO**, description **Review your site's visibility and plan improvements.** The shared chrome owns the page heading; inner panel headings remain h2 or below. Keep one Shell, supplied by `app/aeo/layout.tsx`. Follow the mockup `.page` / `.page-head` frame and shared token styling; the prototype does not specify new AEO behaviour.

Replace the current step look with one URL-backed tab strip, labelled **AEO/SEO sections**, using existing shared styling and link semantics. These are separate pages, so use a nav of links with `aria-current="page"`, not ARIA tabs that promise in-page arrow-key panels. Labels and order stay **Connect**, **Intel**, **Competitors**, **Gaps**, **Plan**, mapped to `/aeo`, `/aeo/intel`, `/aeo/competitors`, `/aeo/gaps`, `/aeo/plan`. Exactly one link is current on these routes. Every section remains directly addressable, reloadable and reachable by keyboard; there is no completion gate.

Keep `FLOWS` as the single section list. Keep `AeoBrandContext`, `useAeoBrand`, `brandIdFromSearch`, `setBrandId` and `useStepCompletion` contracts. A valid `?brand=` restores the selected brand on each section, reload and browser history navigation; invalid or absent values use the existing default `corvo`. Every section link carries the current valid brand. Brand changes preserve other query parameters on the current URL. Do not change a brand on the server during hydration or replace unrelated browser history entries when merely following a link.

Completion stays read-backed: only a result from the current brand's existing queries can show a check. Loading or missing output shows no completed check, never another brand's previous check. Expose completed sections with accessible text **Complete**, in addition to the check icon; do not change current-page semantics to `aria-current="step"`. Preserve the existing distinction between completion and permission: a check does not authorize a mutation.

Retain the BrandSelector and every flow's content, loading, error, retry and permission states: `ConnectFlow`, `IntelFlow`, `CompetitorsFlow`, `GapsFlow`, `PlanFlow` and `MutationFeedbackBar`. Switching sections must not connect a target, run research, pin a review or generate a plan. Keep the existing server checks and explicit actions. Below 768px the brand controls stack above content; the tab strip may scroll within its labelled region and must scroll the focused/current link into view. The page itself must not scroll horizontally at 390px. Focus indicators must remain visible at both ends of the strip.

**Verification.** Extend `e2e/aeo-flows.spec.ts` using invented offline `aeo-navigation` sync fixtures in the existing fixture registry. Give two brands deliberately different completion data. Include delayed reads, empty data, a query failure and a refused action; no live crawl, answer-engine check or plan generation. Keep existing flow tests and `PanelsWave3.test.tsx`, `IntelFlow.test.tsx` and the panel tests intact in meaning.

## Acceptance criteria
- [ ] All five deep links render the same shared frame with one main and one h1, and the correct section link has `aria-current="page"`; the old step semantics are gone.
- [ ] Table tests cover valid, absent and invalid `brand` values, unrelated query parameters, reload, back/forward and each section transition. The displayed brand, query arguments and generated link brand agree after hydration.
- [ ] With brand A complete and brand B pending, switching to B never shows A's check. Pending/empty reads have no check. A completed section exposes **Complete** to assistive technology as well as showing an icon.
- [ ] Every link works with Tab and Enter. At 390px the current and focused links remain visible within the scrolling strip; no page overflow or clipped focus. All five sections can be reached without a pointer.
- [ ] Delayed, empty, failed and permission-blocked content leaves the heading, BrandSelector and section navigation usable. Existing error and retry behaviour remains attached to the correct selected brand.
- [ ] Navigation itself makes no write/action calls. Connect, pin, run and generate operations retain their existing arguments, access and explicit action triggers.
- [ ] `UX-11b` manifest block runs section/brand navigation offline; screenshots at both widths include Connect, Plan, pending data, empty output, failed query and refused action.

## Out of scope
- AEO backend, new research, labels inside existing evidence results, new completion rules or an onboarding wizard.
- Moving AEO into primary navigation (it stays in More under UX-10), changing account access or shared Shell navigation.
- Replacing the BrandSelector or creating a second global tabs primitive.

## Depends on
UX-11a (#291) (depends on UX-07c (#286), and transitively UX-07b #260). UX-10 (#290) is the owner of global navigation, not a prerequisite for rendering the existing AEO routes. Coordinate only that boundary; this issue edits no Shell navigation definition.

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
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.1, §4.2, §5, §9, §10, §17. Those sections are normative.
