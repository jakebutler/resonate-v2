# UX-07b · Primitives, first set, and the `/design` page

## Parent
#247 — Publishing UX overhaul. This is **UX-07b**, in M2 — Design foundations.

## Why
Series setup (UX-42a onward) and the schedule review (UX-19b) need a small set of shared parts that do not exist, or exist only as one-off shell pieces:
- `components/shell/PageHeader.tsx:5-12` requires an icon, a label above the title and a description. Plan §5 wants a title and an actions slot, with no label.
- `components/shell/Notice.tsx:5` has two looks, info and warning, built from class strings.
- `components/shell/MainCard.tsx` and `SidebarCard.tsx` are two names for one panel.
- There is no stepper, list, empty state, page frame or status pill. Each screen builds its own.

There is also nowhere to see the shared parts together, so drift is found late.

This issue adds only what the first series needs. The second set is UX-07c.

## What to build
Nine primitives in `components/ui`, one file each, lower-case file names as shadcn uses. All styling comes from the UX-06 token utilities: no hex, no palette class, no size outside `text-rs-*`. The test from UX-07a that scans `components/ui` covers them.

| File and export | Contract |
|---|---|
| `page-container.tsx` · `PageContainer` | The frame of a page: canvas background, centred, one maximum width, side padding that narrows on a phone. `width="default" \| "narrow"` (narrow is for setup steps and forms). |
| `page-header.tsx` · `PageHeader` | `title` (the page's one `h1`, `text-rs-2xl`), optional `description`, optional `actions` slot, optional `back` link. No icon and no label above the title. Actions wrap under the title at 390px. |
| `panel.tsx` · `Panel` | Surface, line border, `rounded-panel`. Optional `title` (an `h2`) with an `actions` slot, and an optional footer. `tone="surface" \| "sunken"`. |
| `list.tsx` · `List`, `ListRow` | A bordered list on surface. `ListRow` has a title, optional secondary line, optional leading and trailing slots. A row is plain, a link (`href`) or a button (`onSelect`); the whole row is then one target with a visible focus mark. Optional column header row on sunken. Renders `ul`/`li`. |
| `notice.tsx` · `Notice` | `tone="info" \| "attention" \| "danger" \| "success"`; optional `title`; body; optional `action` slot. Each tone has its own icon as well as its colour. `danger` uses `role="alert"`; the others `role="status"`. Not dismissible. |
| `empty-state.tsx` · `EmptyState` | `title`, `body`, and `action`, which is required by the type. Optional `secondaryAction`. |
| `stepper.tsx` · `Stepper` | `steps: { id, label, state }[]` with `state` one of `done`, `current`, `upcoming`. Renders an ordered list inside a `nav` with an accessible name; the current step has `aria-current="step"`; each step shows its number, or a tick when done, so state does not rest on colour. A done step is a button when `onSelect` is given; upcoming steps are never clickable. Below 640px it shows one line, "Step 2 of 5 · Outline". |
| `status-pill.tsx` · `StatusPill` | A small pill with a dot and text. `tone="neutral" \| "action" \| "success" \| "attention" \| "danger" \| "yours"`. The text is the child. It does not know post statuses; the mapping from a status to a tone and a word belongs to `lib/displayStatus.ts` (UX-13). |
| `field.tsx` · existing family | `components/ui/field.tsx` already exports `Field`, `FieldLabel`, `FieldDescription`, `FieldError` and others (`field.tsx:227`). Do not add a second Field. Add one wrapper, `FormField`, in the same file: `label`, optional `hint`, optional `error`, and one control as its child. It gives the control an `id`, ties the label to it, sets `aria-describedby` to the hint and error, and `aria-invalid` when there is an error. Existing exports and `FieldAndInputGroup.test.tsx` are unchanged. |

The shell's `PageHeader`, `Notice`, `MainCard` and `SidebarCard` are not edited, moved or deleted, and no screen is moved onto the new parts. UX-11a and the screen issues do that.

The mockup (`prototypes/70-publishing-ux/index.html`, the `.steps`, `.pill`, `.panel`, `.notice`, `.list` and `.page-head` rules, lines 62-76, 103-104, 159-176) is the visual reference. The mockup's violet "You post" pill (line 67) is the `yours` tone, on the `rs-yours` tokens from UX-06.

**The `/design` page.** New route `app/design/page.tsx`.
- It shows: the colour tokens as swatches with name and value; the type scale; the two radii; Button in every variant, size and state (rest, hover, focus, disabled, loading); each of the nine primitives in every state named in its contract, including a long-text case and a 390px case.
- Sections come from one list, `components/design/gallery.tsx`, an array of `{ id, title, render }`. Later issues add an entry there and nothing else.
- A test fails when a file in `components/ui` has no gallery entry. Files that exist before this issue and are not shown yet (`command`, `dropdown-menu`, `dialog`, `drawer`, `sheet`, `popover`, `tabs`, `select`, `switch`, `radio-group`, `scroll-area`, `separator`, `input-group`, `badge`, `card`, `input`, `textarea`, `label`, `Modal`, `SlideOver`, `Toggle`) go on a named "not shown yet" list in that test. The list may only shrink; UX-07c empties it.
- The page is for signed-in people only: it is not added to the public routes in `proxy.ts`. It is not linked from the navigation. It uses no Convex data.
- It is built with PageContainer, PageHeader and Panel, so it is also their first real use.

**Records.** `DESIGN.md` gains one short section per new primitive: what it is for, its props, and one rule for when not to use it.

## Acceptance criteria
- [ ] Each primitive has unit tests for its contract. In particular: `PageHeader` renders exactly one `h1` and has no label or icon prop; `EmptyState` without `action` is a type error (checked with `@ts-expect-error`); `Notice` roles per tone; `Stepper` marks one step `aria-current="step"`, renders done steps as buttons only when `onSelect` is given, and never makes an upcoming step clickable; a `ListRow` with `href` is one link whose accessible name is its title; `FormField` ties label, hint and error to the control and sets `aria-invalid`.
- [ ] `StatusPill` renders its text for every tone and exposes the tone as `data-tone`; no tone relies on colour alone (a dot plus text).
- [ ] The scan test from UX-07a passes over the new files.
- [ ] Contrast of text on every Notice and StatusPill tone is 4.5:1 or better (test).
- [ ] `/design` renders a section for every gallery entry. The coverage test passes, and fails when an entry is removed.
- [ ] A Playwright spec, `e2e/design-gallery.spec.ts`, loads `/design` at 1360px and 390px: every section heading is visible; the page has no horizontal scroll at 390px; the Stepper shows its one-line form at 390px; Tab reaches a done step, a list row and the empty state's action in order, each with a visible focus mark.
- [ ] Signed out, `/design` behaves like any other protected route.
- [ ] No file under `components/shell/` and no screen file is in the diff. Existing unit and e2e tests pass unchanged.
- [ ] `DESIGN.md` names every new primitive; a test checks that each gallery id appears in it.
- [ ] Screenshots of `/design` at 1360px and 390px are in the pull request.

## Out of scope
- Sheet, Toast, InlineSelect, BrandPicker and Skeleton (UX-07c). AccountPicker (UX-29b).
- Moving any screen to PageContainer or PageHeader (UX-11a) or to any other new part.
- Deleting the shell's `PageHeader`, `Notice`, `MainCard`, `SidebarCard` or `components/shell/tokens.ts` (UX-56a to UX-56c).
- The mapping from a post's stored state to a status word and tone (UX-13).
- The design and vocabulary guards (UX-09a, UX-09b). A link to `/design` from Settings › About (UX-10).

## Depends on
UX-07a (#257).

## Definition of done
- Tests for the acceptance criteria are written first and fail before the change.
- `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass.
- The issue adds its own block of criteria to `verification/publishing-ux.manifest.json` and `npm run verify:feature -- publishing-ux` passes offline. It edits no other issue's block.
- An interface change carries screenshots at 1360px and 390px in the pull request, including empty, error and blocked states.
- No change to approval, sending or access behaviour beyond what this issue states.
- New Convex fields are optional and need no data migration; new tables and indexes are listed in the pull request.
- A new status, kind or delivery value is added together with every validator, label map, filter and reader that enumerates it.
- Interface copy uses the words of plan §4.2 and none of its barred words. Sample text in the gallery follows the same rule and uses invented content.
- If this contract is wrong or cannot be met as written, stop and say so on the issue. Do not improvise around it.
- The pull request lists anything in this issue that was not done, and why.

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §5, §10. Those sections are normative.
