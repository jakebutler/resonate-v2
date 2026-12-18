# UX-07c · Primitives, second set

## Parent
#247 — Publishing UX overhaul. This is **UX-07c**, in M2 — Design foundations.

## Why
The first set is integrated: `components/design/gallery.tsx` has a registry and `DesignGallery.test.tsx` freezes 21 files in `NOT_SHOWN_YET`. `components/ui/sheet.tsx` already exports Radix Sheet parts; there is no shared Toast, InlineSelect, BrandPicker or Skeleton. Build on those parts rather than create a second sheet or duplicate the first set.

## What to build
Use UX-06 tokens, the integrated focus mark and `text-rs-*` scale. Preserve existing Sheet exports and callers. Add these contracts, document them in `DESIGN.md`, and give each a stable gallery id matching its exact case-sensitive file name, including Modal, SlideOver and Toggle.

| File/export | Contract |
|---|---|
| `sheet.tsx`: existing family | Keep Radix composition and `side` API. Support the prototype's wide right-hand editor sheet with a SheetContent width prop that selects the matching `data-[side=right]:sm:max-w-*` utility and defaults to the current narrow width. At 390px right-hand content fits the viewport. Modal focus trap, labelled title, description, Escape and outside-close semantics, focus return and background scroll lock work. Header/footer can stay visible while the body scrolls. Close is visibly and accessibly labelled. |
| `toast.tsx`: `Toast` | Presentational controlled feedback: message, tone (`info`, `success`, `attention`, `danger`), dismiss callback, optional action. Success/info use `role="status"`; danger/attention use `role="alert"`. Icon and words identify tone. No own global host, timers or data calls; UX-08 owns those. Dismiss says **Dismiss message**. Wraps safely on phone, never covers its action with the close control. |
| `inline-select.tsx`: `InlineSelect` | Compact labelled single choice built on existing `select.tsx`: controlled value, options `{ value, label, disabled? }`, `onValueChange`, accessible label, optional placeholder and disabled state. Keyboard navigation, Escape, selected/disabled announcements and focus return follow the existing Select. Empty options show **No choices available** and cannot emit a value. Long labels wrap or truncate visually with the full accessible name. |
| `brand-picker.tsx`: `BrandPicker` | Controlled InlineSelect over caller-supplied brands `{ id, name }`, optional **All brands** choice only when caller opts in, loading and disabled states. No hard-coded access list, default selection, account lookup or backend calls. Missing selected brand shows **Choose a brand**, never selects the first silently; the caller must explicitly resolve it before saving. Loading says **Loading brands…**. |
| `skeleton.tsx`: `Skeleton` | Token-based placeholder, caller controls layout dimensions. Decorative blocks are `aria-hidden`; their example loading region has one **Loading…** status and `aria-busy`. Animation respects reduced motion; loading state never masquerades as an empty result. |

Expand `/design` using `components/design/gallery.tsx`; leave `app/design/page.tsx` as registry rendering. Add realistic interactive states, long text, blocked/disabled states and phone previews. Empty `NOT_SHOWN_YET`: give every previously deferred UI file a real demonstration of its public states (including open overlays and errors). A single entry may compose related parts, but each file has an explicit matching coverage id. Do not “cover” a file by adding only a heading. Existing Button, FormField and first-set examples remain.

Evidence: existing `sheet.tsx`, `select.tsx`, `Modal.tsx`, `SlideOver.tsx`, gallery registry and coverage test; prototype `.sheet`, `.sheet-head`, `.sheet-body`, `.sheet-foot`, `.inline-select`, and screen 2. Toast/Skeleton behaviour above fills states the prototype does not show.

## Acceptance criteria
- [ ] New tests in `components/ui/__tests__/PublishingPrimitivesSecondSet.test.tsx` cover every prop/state above, including invalidated selection, disabled options, no callback on empty/disabled choices and no silent brand default.
- [ ] Sheet unit and Playwright tests prove title/description naming, focus trap, Escape/outside close, trigger focus return and scroll lock restoration after close/unmount. Nested Select opens within Sheet and Escape closes the topmost layer first.
- [ ] Toast roles, action and dismiss keyboard targets work for all tones; text contrast is at least 4.5:1. Skeleton reduced-motion behaviour is checked with Playwright media emulation.
- [ ] Every UI file has a gallery demonstration and `NOT_SHOWN_YET` is empty; removing any registered file's coverage fails the test. No backend queries are needed for gallery BrandPicker examples.
- [ ] Extend `e2e/design-gallery.spec.ts`, `components/design/__tests__/DesignGallery.test.tsx` and `DESIGN.md`. Screenshots include open Sheet, long choices, all Toast tones, empty/disabled BrandPicker and loading examples at both widths, with no horizontal scroll.
- [ ] The existing token scan in `components/ui/__tests__/Tokens.test.tsx` and all first-set tests pass; no existing Sheet, Modal, SlideOver or Select API is removed.

## Out of scope
Shell-level feedback and campaign migration (UX-08), editor sheet hosting (UX-16), account selection (UX-29b), screen migration, account model and deleting old primitives. Gallery demonstrations do not change those screens.

## Depends on
UX-07b (#260), which follows UX-07a (#257) and UX-06 (#252). Preserve the additional schedule-review gallery entry already integrated by UX-19b (#281).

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
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §5, §10, §17. Those sections are normative.
