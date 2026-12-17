# UX-07a · Existing primitives on tokens

## Parent
#247 — Publishing UX overhaul. This is **UX-07a**, in M2 — Design foundations.

## Why
The shared controls carry their own colours, so the tokens from UX-06 do not reach the screen.
- `components/ui/button.tsx:13-14`: the `primary` variant is tangerine with a glow, and it is the default (`button.tsx:45`, `:97`). About 120 buttons in the app name no variant and 16 ask for `primary`, so the usual button is orange. Teal, the action colour, is a separate `accent` variant with hard-coded values (`button.tsx:27`), used 17 times.
- `danger` uses Tailwind reds (`button.tsx:22-23`); `secondary` uses `var(--ink-black)` (`button.tsx:18-19`).
- `components/ui/Modal.tsx`, `SlideOver.tsx` and `Toggle.tsx` hold hard-coded colours; the first two set their titles in Forum (`Modal.tsx:53`, `SlideOver.tsx:44`).
- The button's `sm` size uses `text-[0.8rem]` (`button.tsx:34`), a size outside the scale.

Plan §5: teal is the one action colour and tangerine is no longer a button colour.

## What to build
Only files in `components/ui`, their tests and `DESIGN.md` are edited. No screen file is touched; in particular not `components/PersistedPublishingPanel.tsx`, which the UX-01 → UX-02 → UX-14 chain is changing at the same time.

**Button** (`components/ui/button.tsx`). The exported names, props, sizes' heights, `asChild`, `loading` and `data-*` attributes do not change. The variants become:

| Variant | Look | Note |
|---|---|---|
| `primary` (still the default) | action background, on-action text, action-hover on hover, no shadow | the one filled button |
| `secondary` | surface background, line-strong border, ink text, sunken on hover | |
| `ghost` | no border or background, a faint ink wash on hover | |
| `danger` | danger-soft background, danger text and border | |
| `accent` | same classes as `primary` | kept so its 17 callers compile; marked deprecated |
| `default` | same classes as `primary` | shadcn's name; kept for generated code |
| `outline` | same classes as `secondary` | kept |
| `destructive` | same classes as `danger` | kept |
| `link` | action text, underline on hover | kept |

- Every variant shows the same focus mark: a 2px action outline, 2px away from the control.
- Disabled is 50% opacity with no hover change.
- Control radius is `rounded-control`. Text is `text-rs-md`; the `sm` and `xs` sizes use `text-rs-sm` and `text-rs-xs`.

**The rest of `components/ui`.**
- `Modal.tsx`, `SlideOver.tsx`, `Toggle.tsx`: every hard-coded colour becomes a token utility. The Forum titles become the sans face at `text-rs-lg`, weight 600.
- `card.tsx`: surface background, line border, `rounded-panel`.
- `badge.tsx`, `input.tsx`, `textarea.tsx`, `select.tsx`, `label.tsx`, `field.tsx`, `input-group.tsx`, `dialog.tsx`, `drawer.tsx`, `sheet.tsx`, `popover.tsx`, `dropdown-menu.tsx`, `command.tsx`, `tabs.tsx`, `switch.tsx`, `radio-group.tsx`, `separator.tsx`, `scroll-area.tsx`: these read the shadcn variables that UX-06 pointed at the tokens. Check each on screen and fix what the mapping alone gets wrong: overlays (dialog, drawer, sheet, popover, menus) sit on surface, not canvas, with `shadow-overlay`; inputs sit on surface with a line-strong border and the focus mark above; a ticked switch, radio or tab uses action.
- After this pull request no file in `components/ui` contains a hex colour, an `rgb(`/`oklch(` literal, a Tailwind palette class (`red-200`, `gray-500` and the like), one of the old brand variables, `font-forum`, or a font size that is not a `text-rs-*` utility. `dark:` classes that shadcn generated may stay.
- No component is renamed, moved or given new props. No new component is added (UX-07b).

**What changes on screen, and what to do about it.** Every default button turns from orange to teal. Where a screen put an orange `primary` beside a teal `accent`, it now shows two filled teal buttons. Do not fix those screens here. List each such place in the pull request, by file, so the issue that rewrites that screen picks one.

**Records.** `DESIGN.md` gains the Button section (the four variants to use, the five kept names and what they map to) and one line per existing primitive.

## Acceptance criteria
- [ ] `<Button>` with no variant renders `data-variant="primary"` and the action background utility; no class or style on it mentions tangerine or a shadow.
- [ ] `accent` and `default` produce the same class list as `primary`; `outline` the same as `secondary`; `destructive` the same as `danger`.
- [ ] All 19 existing tests in `components/ui/__tests__/Button.test.tsx` pass without a changed assertion, as do `Primitives.test.tsx`, `FieldAndInputGroup.test.tsx`, `Modal.test.tsx`, `SlideOver.test.tsx` and `Toggle.test.tsx`.
- [ ] A test scans every `.tsx` file in `components/ui` and fails on a hex colour, a colour function literal, a Tailwind palette class, an old brand variable, `font-forum`, or a font-size utility outside `text-rs-*`. (UX-09a later takes this over.)
- [ ] In a Playwright check, a default Button's computed background is `rgb(21, 97, 109)`; focused by keyboard it shows a 2px outline in that colour; an open Modal's panel background is white and its title is not in Forum.
- [ ] The contrast of text on each Button variant, in rest and hover states, is 4.5:1 or better (test).
- [ ] The diff touches no file outside `components/ui/`, `DESIGN.md`, `verification/` and test files.
- [ ] The pull request lists every file where a `primary` and an `accent` button now sit side by side.
- [ ] The pull request carries before and after screenshots, at 1360px and 390px, of every route under `app/` that has a `page.tsx` (22 today: `/`, `/series`, `/queue`, `/research`, `/research/review/[postId]`, `/ideas`, `/campaigns` and its four child routes, `/aeo` and its four child routes, `/editor/[id]`, `/verification`, `/setup`, `/legacy`, `/sign-in`, `/sign-up`). Routes that need data use the mocked e2e fixtures. A route that cannot be captured is named, with the reason.
- [ ] The same screenshots include one open Modal, one open SlideOver, one open menu and one form with an error.
- [ ] All existing e2e specs pass unchanged.

## Out of scope
- New primitives and the `/design` page (UX-07b, UX-07c).
- Editing any screen: replacing `accent`, removing raw `<button>` elements, choosing between two filled buttons, removing `font-forum` outside `components/ui`.
- Deleting the kept variant names or the old brand variables (UX-56a to UX-56c).
- `components/shell/*` (UX-06 moved its class strings; UX-07b and UX-11a replace its parts).
- The design guard (UX-09a).

## Depends on
UX-06 (#252).

## Definition of done
- Tests for the acceptance criteria are written first and fail before the change.
- `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass.
- The issue adds its own block of criteria to `verification/publishing-ux.manifest.json` and `npm run verify:feature -- publishing-ux` passes offline. It edits no other issue's block.
- An interface change carries screenshots at 1360px and 390px in the pull request, including empty, error and blocked states. For this issue that is the full set named in the acceptance criteria.
- No change to approval, sending or access behaviour beyond what this issue states.
- New Convex fields are optional and need no data migration; new tables and indexes are listed in the pull request.
- A new status, kind or delivery value is added together with every validator, label map, filter and reader that enumerates it.
- Interface copy uses the words of plan §4.2 and none of its barred words.
- If this contract is wrong or cannot be met as written, stop and say so on the issue. Do not improvise around it.
- The pull request lists anything in this issue that was not done, and why.

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §5, §10. Those sections are normative.
