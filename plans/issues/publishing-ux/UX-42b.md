# UX-42b · Setup: Sources

## Parent
#247 — Publishing UX overhaul. This is **UX-42b**, in M3 (First series: from an issue link to drafts on the calendar).

## Why
Jake's material for a series is a GitHub issue thread in a private repository. Today the only way to give Resonate source material is the upload flow in Campaigns (`components/campaigns/IngestDocumentFlow.tsx`), which takes a file, pasted text or a public link, speaks in words he found cryptic, and cannot read a private issue. The server side of reading an issue, checking it and attaching it is built in UX-36a, UX-36b and UX-36c. This issue is the screen: step 2 of series setup, where he pastes the link and sees, in plain words, what was found, what was left out and why.

## What to build
The Sources step inside the frame of UX-42a, replacing its placeholder. Component in `components/series/setup/`. Primitives of UX-07b only: Panel, Field, List, Notice, EmptyState. Mockup: `prototypes/70-publishing-ux/index.html:418-438`. The mockup's File and Paste text tabs are not built here.

**Heading.** "What should this series draw on?" and one line under it: "Paste the link to a GitHub issue. Resonate reads the issue and its comments."

**Adding a source.**
- One field, labelled "GitHub issue link", with the example `https://github.com/owner/repo/issues/42` as help text, and the button "Add source".
- As he types, the link is checked in the browser with `parseIssueUrl` from `lib/githubIssueSource.ts` (UX-36a). A link that does not parse shows the reader's own message for that case under the field, and "Add source" stays disabled. The server checks again; the browser check is only for speed.
- "Add source" calls `importIssue` (UX-36a) with the series' brand, then `attachSource` (UX-36c) with the series' campaign row. While this runs, the field and button are disabled and a line reads "Reading the issue and its comments…".
- If the import succeeds and attaching fails, the row is shown as "Read, but not added to this series." with "Try again", which repeats only the attach.
- If he leaves the step while a link is being read, it is not added. He can add it again. The step says nothing false about it on return: it shows only what `listSources` returns.

**The list of sources.** From `listSources` (UX-36c). One row per source:
- The label: "{owner}/{repo} #{n}" and the issue title.
- What was found: "Issue and 14 comments · 86 passages found". With no comments: "Issue · 12 passages found".
- If the reader cut it short, a line in words from the stored facts: "Only the first 100 comments were read. 37 later comments were left out." or "This thread is long. The last 9 comments were left out." or "GitHub was slow. 20 comments were left out; add the link again to retry."
- If passages were left out for file paths: "3 passages mention file paths on your computer. They are not sent to the drafting model."
- "Review passages", described below.

With no source yet the list is an EmptyState: "No sources yet", "Add a GitHub issue to give the series something to draw on."

**Refusals, in words.** When `importIssue` or `attachSource` refuses, the `message` it returns is shown in a Notice under the field, and the link stays in the field so he can correct it. The screen adds nothing of its own and never shows an error code, a stack trace or a raw server string. The cases, each with a test: not an issue link; a pull request; no access to that repository; GitHub sources not set up on the server; the repository could not be read; a redirect; GitHub limiting requests; timed out; a secret found, which names the place ("Comment 4 by octo-dev contains what looks like an access key."); more than ten sources; and "You don't have access to one of the sources of this series." when the list itself is refused, in which case the whole step shows that Notice and no source rows.

**Review passages** (optional, read-only here). Opens the source's passages in a Panel under its row, from `listSourcePassages({ campaignId, sourceId, cursor? })` (UX-36c), fifty at a time with "Show more". Each passage shows its text and where it came from (issue or comment number, author, date). A passage left out of drafting carries a plain label: "Not sent to the drafting model: mentions a file path". Labels use the server's live eligibility reasons from `passageEligibility` (UX-36b), with plain explanations for local paths, internal material, unaccepted passages or secrets; the browser does not infer eligibility from stored `exclusion` alone. The returned cursor and `hasMore` drive "Show more", including beyond 1,000 passages. Access is checked again on every page; a refusal clears private rows and previews and shows the generic access Notice. Nothing can be edited, split, merged or re-marked here.

**Moving on.**
- "Continue" moves the step to Outline (`setStep`, UX-42a). It is enabled when the sum of live `eligiblePassageCount` from `listSources` is at least one. UX-42b adds the same live access/count condition to server `setStep` for Sources → Outline; direct calls cannot bypass it. Counts never come from only the loaded preview or stored exclusions. Otherwise it is disabled with the reason beside it: "Add a source to continue." or "None of the passages in these sources can be used. Add another source."
- "Back" returns to Basics. With a source attached, Basics shows the brand as read-only (UX-42a).
- A voice is not needed on this step. The header line of the frame still shows the voice state.

## Acceptance criteria
- [ ] Pasting a valid link and pressing "Add source" shows the reading state, then a row with the repository, number, title, and "Issue and N comments · M passages found" from the server's counts.
- [ ] A link that does not parse disables "Add source" and shows the message; no server call is made.
- [ ] Each refusal listed above has a test that the server's message is shown as given, that the link stays in the field, and that no row is added.
- [ ] A source cut short by each of the three limits shows its sentence with the right number.
- [ ] A source with passages left out for file paths shows the sentence with the count. A source with none does not show it.
- [ ] Import succeeds and attach fails: the "Read, but not added" row appears; "Try again" calls only `attachSource`; on success the row becomes a normal one.
- [ ] Two sources added one after the other both appear, in the order added, each with its own counts.
- [ ] "Review passages" lists passages with author and date, pages by fifty, marks the left-out ones, and offers no control that changes a passage.
- [ ] "Continue" is disabled with the right reason with no source and with no usable passage, and moves to the Outline step otherwise. Reloading `/series/new?id=` then opens on Outline.
- [ ] When `listSources` is refused, the step shows only the access Notice: no source label, title or passage text is in the page.
- [ ] No text on this step uses a barred word of plan §4.2. In particular it does not say corpus, excerpt, document, ingest or provider.
- [ ] `e2e/series-setup.spec.ts` gains: add a link, see counts and the file-path sentence, review passages, a refused link, continue. Fixture text is invented; the repository in it is `example/field-notes`.
- [ ] Keyboard only: paste, add, open the review, page through it and continue. Messages are announced to a screen reader when they appear.
- [ ] An internal-only or not-accepted source with no stored path exclusions still disables Continue. Reclassification updates live counts and the direct `setStep` guard. More than 1,000 passages can all be reviewed through cursor paging; revocation between pages clears the preview and refuses without private data.

## Out of scope
- Files, pasted text and "Skip this, I'll write the posts myself": UX-42c.
- Reading from GitHub, the safety rules, and the access rule: UX-36a, UX-36b, UX-36c.
- Removing a source and long source lists: UX-36d.
- Editing, splitting, merging or re-marking passages. Today's screens keep that until UX-49c.
- Refreshing a source when the issue changes.
- Showing whether he holds a grant before he pastes a link. The answer comes with the attempt.

## Depends on
- UX-42a (#269) (the frame, `setStep`, the series' campaign row).
- UX-36c (#263) (`attachSource`, `listSources`, `listSourcePassages`) and, through it, UX-36a (`importIssue`, `parseIssueUrl`) and UX-36b.

## Definition of done
- Tests for the acceptance criteria are written first and fail before the change.
- `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass.
- The issue adds its own block of criteria to `verification/publishing-ux.manifest.json` and `npm run verify:feature -- publishing-ux` passes offline. It edits no other issue's block.
- An interface change carries screenshots at 1360px and 390px in the pull request, including empty, error and blocked states. Here: empty, reading, one source, two sources, a cut source, a refused link, a secret refusal, the review open, and the access Notice.
- No change to approval, sending or access behaviour beyond what this issue states.
- New Convex fields are optional and need no data migration; new tables and indexes are listed in the pull request.
- A new status, kind or delivery value is added together with every validator, label map, filter and reader that enumerates it.
- Interface copy uses the words of plan §4.2 and none of its barred words.
- Fixtures and screenshots use invented issue text and the repository name `example/field-notes`.
- If this contract is wrong or cannot be met as written, stop and say so on the issue. Do not improvise around it.
- The pull request lists anything in this issue that was not done, and why.

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.8 (Setup, step 2), §4.9, §5. Those sections are normative.
