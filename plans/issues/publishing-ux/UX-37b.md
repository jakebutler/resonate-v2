# UX-37b · Voice page

## Parent
#247 — Publishing UX overhaul. This is **UX-37b**, in M3 (First series: from an issue link to drafts on the calendar).

## Why
UX-37a stores a brand's voices and lets one be chosen, but there is no screen for it. Without one, Jake cannot read the voice Resonate will write in, change it, or choose it, and outline and drafting stay refused for every brand. He asked for the voice to be applied for him and editable in Settings.

The Settings area does not exist yet: there is no `app/settings` folder and no Settings link in the shell (`components/shell/Shell.tsx:36-76`). UX-10 builds it later. Until then this page stands alone at its final address and is reached from series setup (UX-42a) or by typing the address.

## What to build
**Route** `/settings/voice`, with `?brand=<brand id>` (default: the first brand in `BRANDS`, the list the Series page already uses at `components/SeriesWorkspace.tsx:24`). File `app/settings/voice/page.tsx`; components in `components/settings/voice/`. It renders inside the current `Shell`. It adds no link to the navigation.

Built only from the primitives of UX-07b: PageContainer, PageHeader, Panel, List, Field, Notice, EmptyState, StatusPill. All data comes from `convex/voice.ts` (UX-37a); the page holds no voice text of its own and never reads the constants in `lib/domain.ts`.

**Page header.** Title "Voice". A brand select. When the address carries `?return=`, a link "Back to series setup" to it. The return value is used only if it is a path on this site: it starts with one `/` and not with `//`. Anything else is ignored.

**The brand's voices.** A list from `listForBrand`. Each row: name, "Version 3", "Saved Dec 12", and a "Chosen" pill on the chosen one. One line above the list says what the choice means: "Resonate writes outlines and drafts for {brand} in the chosen voice."

**No voice yet.** An EmptyState with the title "No voice set up yet", the line "Resonate can't propose an outline or draft for {brand} until you choose a voice.", and the action "Write a voice". For Corvo a second action is shown: "Start from Jake Butler, personal". It calls `addStartingChoice`; the new voice appears in the list, not chosen.

**Voices but none chosen.** The list, with a Notice above it: "No voice is chosen for {brand} yet. Open one and choose it."

**One voice, open.** Selecting a row opens it on the same page.
- The name and the text, as Markdown source in a plain text area. No rich editor, no preview pane.
- "Edit" makes the name and text editable. "Save" is disabled until something has changed and while a save is running. A save calls `saveProfile` with the version the page loaded. On success: "Saved as version 4." "Cancel" restores what was loaded.
- When the server answers that the voice changed elsewhere, the page shows that message with the action "Reload". His unsaved text stays in the field until he reloads.
- "Use this voice for {brand}" calls `chooseVoice`. It is hidden on the chosen voice. If another voice is chosen, the button says so before he presses it: "Use this voice for {brand} instead of {current name}".
- The name and text limits of UX-37a are shown next to the field that broke them, in the server's words.

**Versions.** Under the open voice: the current version and up to five earlier ones, each with its number, date and "View". Viewing shows that version read-only with the action "Restore this version". Restoring saves that text as a new version; it does not delete anything.

**Write a voice.** A form with name and text, and "Save". It calls `createProfile` and opens the new voice. The new voice is not chosen.

**Without the grant.** UX-37a returns no text and refuses every write for a person without `voice:edit`. The page learns this from `myGrants` (UX-67), not by trying a write. It then shows the list, with names and versions, and a Notice: "You can see which voice is chosen. Reading or changing a voice needs access that is set on the server." No edit, save, choose, restore or write action is shown.

**Leaving with unsaved changes.** A link or the brand select pressed while the text has unsaved changes shows an inline Notice with "Keep editing" and "Discard changes". It does not use a browser dialog.

**States every screen has.** Loading (a skeleton of the list, not a spinner on a blank page), failed to load ("Voices could not be loaded." with "Try again"), and the states above.

## Acceptance criteria
- [ ] `/settings/voice` renders for a brand with no voice: the EmptyState, with "Start from Jake Butler, personal" for Corvo only.
- [ ] "Start from Jake Butler, personal" adds one voice, not chosen; the list shows it without the "Chosen" pill.
- [ ] Writing a voice, saving it, editing it and saving again shows "Version 2" and both versions under Versions.
- [ ] "Use this voice for Corvo Labs" marks it chosen, and the pill moves when a second voice is chosen.
- [ ] Restoring version 1 of a voice at version 3 produces version 4 with version 1's text; versions 1 to 3 are still listed.
- [ ] A save answered with "changed somewhere else" keeps his text in the field and offers "Reload".
- [ ] Without the grant: no voice text anywhere in the page, no action that writes, and the stated Notice.
- [ ] `?return=/series/new?id=abc` shows "Back to series setup" pointing there. `?return=https://example.com` and `?return=//example.com` show no link.
- [ ] Unsaved changes: pressing the brand select shows the inline Notice; "Keep editing" loses nothing.
- [ ] Every control is reachable and operable by keyboard, has a visible focus ring and a name a screen reader reads. The text area has a label.
- [ ] At 390px nothing scrolls sideways and every action is at least 44px tall.
- [ ] An offline end-to-end test, `e2e/voice.spec.ts`, with a named fixture registered in `e2e/test-support/fixtures/registry.ts`, covers: empty, start from the personal voice, write, save, choose, restore, and the no-grant view.
- [ ] No text on the page uses a barred word of plan §4.2 ("voice pack" in particular).

## Out of scope
- The table, the resolver and the access rules: UX-37a.
- The Settings layout, its navigation and a link in the shell: UX-10.
- Writing Corvo's company voice: UX-68. This page is where it is saved.
- Deleting a voice. Comparing two versions side by side. A rendered Markdown preview.
- Moving Research and the old editor to the resolver: UX-37c.
- An interview or a generator inside the app.

## Depends on
- UX-37a (#256).
- UX-07b (#260) (the primitives named above).

## Definition of done
- Tests for the acceptance criteria are written first and fail before the change.
- `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass.
- The issue adds its own block of criteria to `verification/publishing-ux.manifest.json` and `npm run verify:feature -- publishing-ux` passes offline. It edits no other issue's block.
- An interface change carries screenshots at 1360px and 390px in the pull request, including empty, error and blocked states. Here: no voice, none chosen, one open, editing, a refused save, versions, and the no-grant view.
- No change to approval, sending or access behaviour beyond what this issue states.
- New Convex fields are optional and need no data migration; new tables and indexes are listed in the pull request.
- A new status, kind or delivery value is added together with every validator, label map, filter and reader that enumerates it.
- Interface copy uses the words of plan §4.2 and none of its barred words.
- Fixtures and screenshots use invented voice text.
- If this contract is wrong or cannot be met as written, stop and say so on the issue. Do not improvise around it.
- The pull request lists anything in this issue that was not done, and why.

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.10, §5. Those sections are normative.
