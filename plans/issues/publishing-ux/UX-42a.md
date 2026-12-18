# UX-42a · Setup: frame and Basics

## Parent
#247 — Publishing UX overhaul. This is **UX-42a**, in M3 (First series: from an issue link to drafts on the calendar).

## Why
Today a series is made by typing a title and pressing "Create series" on a page headed "Publication series" (`components/SeriesWorkspace.tsx:104-166`), which creates a bare row (`convex/series.ts:39-43`) for grouping posts that already exist. A series that Resonate drafts is made somewhere else, in Campaigns, through a screen Jake got stuck on. There is no single path from "I want a series" to drafts on the calendar.

This issue builds the frame of that path, five steps that can be left and resumed, and the first step. It also puts a way in, and a way back in, on the Series page as it is today, so the path is usable before the Series list is rebuilt (UX-41).

## What to build
**Route** `/series/new`, and `/series/new?id=<series id>` to resume. Page file `app/series/new/page.tsx`; components in `components/series/setup/`. Inside the current `Shell` with the Series item active. Built from the primitives of UX-07b: Stepper, PageContainer, PageHeader, Panel, Field, Notice, EmptyState. See the mockup, `prototypes/70-publishing-ux/index.html:415` for the header line and `:418-462` for the steps.

**Server, `convex/seriesSetup.ts`.**
- `start({ brandId, title, partCount })` does three things in one transaction. It needs a signed-in person with editor access to the brand, as `create` does today, and no grant.
  1. A `postSeries` row of kind `"sequence"` (UX-34a), with two new optional fields: `setupStep: "basics"` and `campaignId`.
  2. The campaign row the series owns, as `createCampaign` makes one (`convex/campaigns.ts:47-82`), with `campaigns.seriesId` pointing back (`convex/schema.ts:805-818`).
  3. A sequence plan for that campaign with `partCount` empty parts on the channel `"linkedin"`, by the rules of `createSequencePlan` (UX-35a). From this moment the old plan, drafting and check screens refuse this campaign, as UX-35a provides.
- `saveBasics({ seriesId, title, brandId, partCount })`: owner only (`ownedSeries` with edit, `convex/series.ts:7-13`). For every call, require editor access to the current brand; on a brand change also require editor access to the target brand before any write (`requireBrandAccess` membership alone is insufficient). The brand can change only while the series has no source; the change is written to the series and its campaign together. The part count can change only while no part has a title, that is, before an outline exists; it adds or removes empty parts at the end by the rules of `addPart` and `removePart` (UX-35a). After that the Outline step adds and removes parts.
- `setStep({ seriesId, step })`: moves `setupStep`. Values, in order: `"basics"`, `"sources"`, `"outline"`, `"drafts"`, `"schedule"`, `"done"`. It may move back to any earlier step and forward by one. Later issues add the condition for each forward move; in this issue, leaving Basics needs a valid title and part count.
- `get({ seriesId })`: the series, its campaign id, its step, its basics (the part count is read from the plan), the voice state from `voiceForBrand` (UX-37a) as name and version only, and the account line below. Refuses a series that is not the caller's or is not a sequence. If a saved Drafts step has a proposed outline and no posts/materialization (recovery committed before its follow-up `setStep`), return effective step Outline without writing; this resumes safely after an interrupted recovery navigation.
- `listInSetup()`: the caller's sequence series whose step is not `"done"`, newest first.

**Today's Campaigns page.** The series' campaign row will appear in `listCampaigns` (`convex/campaigns.ts:84-104`) until Campaigns is retired (UX-49c). That is accepted. Because the plan exists from `start`, the old screens can show it but cannot change or draft it (UX-35a).

**Frame.**
- A Stepper with the five names: Basics, Sources, Outline, Drafts, Schedule. He can go back to any step he has reached. He cannot jump ahead of the saved step.
- A header line on every step after Basics: "{brand} · {n} LinkedIn posts · {voice name} voice · Change", where Change goes to Basics. With no voice it reads "No voice yet · Set up a voice".
- Opening `/series/new?id=` goes to the saved step. An id that is not his, not a sequence, or not found shows an EmptyState: "This series could not be found." with "Back to Series". A series at `"done"` goes to `/series?seriesId=<id>` (the address today's page reads, `app/series/page.tsx`).
- Steps 2 to 5 are placeholders in this issue: a Panel saying "This step is not available yet." with "Back". UX-42b to UX-45 replace them one by one.
- The frame gives each step the series, the voice state and a way to move on. Any control that asks a model for an outline or drafts is disabled while the voice state is "not set up". The frame exposes that as one value so no step works it out for itself.

**Basics.**
- **Title.** Required, at most 120 characters.
- **Brand.** A select over `BRANDS` (`components/SeriesWorkspace.tsx:24`). Read-only, with the reason, once the series has a source.
- **Format.** One format for now, shown as text, not as a control: "LinkedIn posts in sequence".
- **Number of parts.** 2 to 12, default 5. Read-only, with the reason, once there is an outline.
- **Account.** Read-only in this release: the brand's LinkedIn channel from `listChannels` (`convex/publishing.ts:535-546`), shown by its `socialAccountLabel`, or its `label` when that is absent (`convex/schema.ts:230-243`). It reads "Publishing from {name}". If the brand has no LinkedIn channel that can send, a Notice says "No LinkedIn account is connected for {brand}. You can set the series up now and connect one before scheduling." with a link to Connections (`/#connections`). It does not block Continue.
- **Voice.** When chosen: "Voice: {name}, version {n}" with a link "View or change" to `/settings/voice?brand={id}&return=/series/new?id={id}`. When not: a Notice, "No voice set up yet for {brand}. Resonate can't propose an outline or draft until you choose one.", with the action "Set up a voice" to the same address. This does not block Continue; he can add sources first.
- **Saving.** The row is created by `start` the first time the title field is left with a title in it, or Continue is pressed with a valid title. The address then becomes `/series/new?id=<id>` without adding a history entry. After that each field saves when it is left. A line under the form says "Saved" or "Saving…", or shows the error in words with "Try again".
- **Continue** saves, moves the step to Sources and shows it. It is disabled, with the reason beside it, while the title or part count is invalid.

**Way in on today's Series page** (`components/SeriesWorkspace.tsx`).
- A primary link "New series" to `/series/new`, in the page's heading row.
- Above the existing controls, a list "In setup" from `listInSetup`: each row has the title, the brand, "Step 2 of 5 · Sources" and "Continue", which goes to `/series/new?id=`. The list is not rendered when it is empty.
- Nothing else on that page changes. Its existing create control still makes a series of the old kind.

## Acceptance criteria
- [ ] From `/series`, "New series" opens `/series/new` with the Stepper on Basics and the cursor in the title field.
- [ ] Typing a title and leaving the field creates exactly one series row, one campaign row and one sequence plan with five empty LinkedIn parts, linked as described, and the address gains `?id=`. Reloading shows the same values. Leaving the field again creates nothing more.
- [ ] Opening `/series/new` and leaving without typing creates no row.
- [ ] `/series` then lists that series under "In setup" with its step, and "Continue" reopens it on the saved step.
- [ ] Parts: 1 and 13 are refused in the form and by `saveBasics`. Changing 5 to 7 leaves seven empty parts with the first five ids unchanged; changing 7 to 4 leaves the first four. Once a part has a title the count is refused. Title: empty and 121 characters are refused by both.
- [ ] Changing the brand before any source is attached changes the series and its campaign together; with a source attached it is refused.
- [ ] `get`, `saveBasics` and `setStep` refuse another person's series and a series of the old kind. The page shows the "could not be found" state for each.
- [ ] `setStep` refuses a jump of two steps forward; the Stepper does not offer it.
- [ ] With no voice chosen for the brand: the Notice and "Set up a voice" are shown, Continue works, the header line on step 2 says "No voice yet", and the frame's value for model actions is "disabled".
- [ ] With a voice chosen: its name and version are shown, and no voice text is in the page.
- [ ] The link to the Voice page carries a `return` that brings him back to this series.
- [ ] With no LinkedIn channel for the brand, the stated Notice is shown and Continue still works.
- [ ] On the campaign made by `start`, the old layout mutation `proposeShape` is refused (UX-35a's rule), proving the plan exists before any old screen can reach it.
- [ ] `components/__tests__/SeriesWorkspace.test.tsx` passes with new cases for the link and the "In setup" list; `e2e/series.spec.ts` passes unchanged.
- [ ] A new offline spec, `e2e/series-setup.spec.ts`, with a named fixture in `e2e/test-support/fixtures/registry.ts`, covers: start, leave, resume from the Series page, and the no-voice state.
- [ ] Keyboard only: every field and action is reachable in order, the Stepper says which step is current to a screen reader, and errors are tied to their fields.
- [ ] A series owner with membership but no editor role on the target brand cannot change brands; series, campaign, parts and revision stay unchanged. Valid changes check both brands and commit together.

## Out of scope
- The Sources, Outline, Drafts and Schedule steps: UX-42b, UX-43, UX-44, UX-45.
- Choosing an account: UX-29b. The format "One article with supporting posts": UX-48a, UX-48b.
- The rebuilt Series list and the new copy for today's Series page: UX-41.
- Deleting a series that is in setup.
- The Voice page and the resolver: UX-37b, UX-37a.
- Moving existing campaigns into setup: UX-49a, UX-49b.

## Depends on
- UX-07b (#260) (Stepper, Field, Panel, Notice, EmptyState, PageContainer, PageHeader).
- UX-34a (#250) (`postSeries.kind`; `series.create` accepts a kind).
- UX-35a (#254) (`createSequencePlan`, `addPart`, `removePart`; the old routines refuse a sequence).
- UX-37b (#264) (the page the voice link opens) and, through it, UX-37a (`voiceForBrand`).

## Definition of done
- Tests for the acceptance criteria are written first and fail before the change.
- `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass.
- The issue adds its own block of criteria to `verification/publishing-ux.manifest.json` and `npm run verify:feature -- publishing-ux` passes offline. It edits no other issue's block.
- An interface change carries screenshots at 1360px and 390px in the pull request, including empty, error and blocked states. Here: Basics empty, filled, saving failed, no voice, no account, not found, and the Series page with and without "In setup".
- No change to approval, sending or access behaviour beyond what this issue states.
- New Convex fields are optional and need no data migration; new tables and indexes are listed in the pull request.
- A new status, kind or delivery value is added together with every validator, label map, filter and reader that enumerates it. Here: the six `setupStep` values. The pull request lists the two new fields on `postSeries`.
- Interface copy uses the words of plan §4.2 and none of its barred words.
- If this contract is wrong or cannot be met as written, stop and say so on the issue. Do not improvise around it.
- The pull request lists anything in this issue that was not done, and why.

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.8 (Setup), §4.10, §5, §7 A13, A15, §16 F4. Those sections are normative.
