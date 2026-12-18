# UX-36b · Source safety

## Parent
#247 — Publishing UX overhaul. This is **UX-36b**, in M3 (First series: from an issue link to drafts on the calendar).

## Why
Issue threads hold things that must not leave the app: keys pasted into a comment, and file paths on his own computer. Today the protection has four holes.

1. **The scan is not where the data is stored.** The ingest route only extracts text and hands it back (`app/api/campaigns/ingest-document/route.ts:285`). The browser then stores it by calling `createCorpusVersion` (`components/campaigns/IngestDocumentFlow.tsx:255-259`), which checks brand access and nothing else (`convex/corpora.ts:67-68`). Only the lab importer scans (`convex/corpora.ts:204`, through `lib/labImport.ts:116-135`).
2. **Nothing looks for local paths.** `lib/labImport.ts:18-50` has patterns for secrets only, and `lib/corpusExtract.ts` has none.
3. **Left-out passages leak through text made from them.** Drafting skips passages marked internal (`convex/draftGeneration.ts:125-126`) but still sends the idea written from them (`:142`, sent as "Linked idea" at `lib/campaignDrafting.ts:186`) and still offers the full citation list (`:143`). The passage's `provenance` string is sent too (`lib/campaignDrafting.ts:198`).
4. **Stored citations are what was offered, not what was used.** `convex/draftGeneration.ts:343` saves `slot.excerptCitations`, and that lands in `v2Posts.sourceExcerptIds` (`:240`, `convex/schema.ts:296`).

A passage's sensitivity can also change after it is saved without a new version (`convex/corpora.ts:286-289`), so "is this passage allowed" has to be decided from the passage as it is at the moment of use.

## What to build
**`lib/sourceSafety.ts`** — pure functions, one home for every rule.
- `findSecrets(text)`: the patterns now in `lib/labImport.ts:18-50` move here; `lib/labImport.ts` imports them and behaves as before. Findings give the kind of secret and a redacted preview, never the value (as `secretScan` does today, `lib/labImport.ts:56-72`).
- `findLocalPaths(text)` lives in **`lib/localPath.ts`**, owned by this issue and shared with #197. It returns matches with kind and start/end offsets; offsets use JavaScript string indices. `hasLocalPath(text)` in this module is only `findLocalPaths(text).length > 0`, never a second matcher. Match `/Users/<name>` and `/home/<name>` (including the home root itself), `/Volumes/<name>`, `/private/`, `~/` followed by a path character, Windows drive paths with slash or backslash, UNC paths, `file://`, and URL or bare host `localhost` (case-insensitive, optional port/path). Match inside Markdown links, code, quotes and punctuation and at string boundaries; do not match embedded words such as `notlocalhost.example` or ordinary remote HTTPS URLs whose paths merely contain `/home/`. Explicit local host/file URLs still match. Table tests define positive and negative boundary cases, both slash styles and trailing punctuation. There is no override for localhost or home paths: marking a passage safe never permits it; #197 uses this exact matcher and owns cleaning, not validation.
- `checkReturnedCitations(returned, offered)` returns the returned citations that were offered, or a refusal naming the first one that was not. UX-38 and UX-39a use it for outlines and drafts.
- `passageEligibility({ text, provenance, sensitivity, reviewState })` returns `{ eligible: true }` or `{ eligible: false, reason }`. Not eligible when: the review state is not accepted (`not-accepted`); the sensitivity is `internal-only` (`internal`); `hasLocalPath` is true for the text or the provenance (`local-path`); `findSecrets` finds anything in the text **or provenance** (`secret`). It reads the passage itself, so passages saved before this change are covered.

**Scan before storage.** The scan runs inside `insertCorpusVersion` (`convex/corpora.ts:107-177`), which every storing path goes through: `createCorpusVersion` (`:60-92`), `importLabBundle` (`:188-238`) and the GitHub reader of UX-36a. There is no switch by origin.
- A secret anywhere in the source refuses the whole source. Nothing is inserted. The message names the place in words: the document, the passage number or its provenance, and the kind of secret. Example: "This source was not added. Comment 4 by octo-dev contains what looks like an access key." It never repeats the value.
- A passage with a local path is stored, with the optional field `corpusExcerpts.exclusion: "local-path"` so screens can count it. The field is for display; eligibility is always decided by `passageEligibility`.
- Splitting, merging and editing passages happen in the browser before saving (`components/campaigns/ExcerptReviewList.tsx:150-176`), so their results are scanned here like any other passage. A split cannot move a path or a key into a passage that escapes the scan.
- The ingest route runs the same scan before it answers and returns a refusal with the places, so a source with a secret never reaches the review screen. This is a courtesy; the check that counts is the one in `insertCorpusVersion`.
- UX-36a depends on this issue and tests its future GitHub storing mutation itself; there is no interim merge branch. Scan source/document text and passage text and provenance, including direct writes.

**Reclassification.** `updateExcerptReview` (`convex/corpora.ts:272-321`) keeps working. Because eligibility is read at use, marking a passage internal takes effect on the next model call, and marking a local-path passage "safe" does not make it eligible.

**Model input from eligible passages only.** One Convex helper, `eligiblePassages(ctx, corpusIds)` in `convex/sourceEligibility.ts`, returns the eligible passages of those sources in a stable order with their citation strings (`buildCorpusCitation`, `lib/campaignGrounding.ts:46-55`). Every place that reads passages for a model uses it and nothing else:
- `suggestIdeas` (`convex/campaigns.ts:155-286`), replacing its own filter at `:205-206`.
- The drafting context in `convex/draftGeneration.ts:85-146`, replacing `:125-126`.
- Outline and drafting for sequences (UX-38, UX-39a) reach it through UX-36c.

**Derived text goes with its passage.** An idea, a summary or a title that cites any passage that is not eligible now is not sent to a model: not its text (`convex/draftGeneration.ts:142`), not its title. Its eligible citations may still be offered. The citation list offered to the model (`:143`) holds eligible citations only. A part left with no idea text and no eligible passage is refused with a reason in words; it is never drafted from the left-out text. Document names and other metadata are not added to model input by this issue, and `provenance` is sent only for eligible passages.

**Citations actually returned.** After a model answers, citations in its title, content, first comment and separate returned citation list are collected, deduplicated in first-use order, and checked against the set that was offered for that part. One outside the set fails the draft, as `validateComposedDraft` does today (`lib/campaignDrafting.ts:233-241`); that function now calls `checkReturnedCitations`. This issue owns citation validation, including titles, and storing the actual returned citation list. #197 follows this issue and owns marker cleaning with no local-path override; cleaning cannot hide a citation from validation. The list that was returned, not the list that was offered, is what goes into `v2Posts.sourceExcerptIds`. Posts drafted before this change keep what they have. The pull request says in one line that this limits what a model is given and records what it cited; it does not prove a draft is accurate.

## Acceptance criteria
- [ ] Table tests for `hasLocalPath` (every trigger, and web addresses that must not match) and `passageEligibility` (every reason).
- [ ] `createCorpusVersion` called directly, without the ingest route, with a secret in one passage: rejected, no row in `corpora`, `corpusDocuments` or `corpusExcerpts`, and the message names the document and passage but not the value.
- [ ] The same for `importLabBundle`, including a secret only in provenance. UX-36a owns the equivalent test of its future GitHub storing mutation.
- [ ] A passage with a local path is stored with `exclusion: "local-path"` and is absent from `eligiblePassages`.
- [ ] A passage split so that one half holds the path: that half is excluded, the other is eligible. Two passages merged, one with a path: the merged passage is excluded.
- [ ] A passage marked internal after saving is absent from the next `eligiblePassages` call, with no new source version.
- [ ] A local-path passage marked "safe" stays excluded.
- [ ] A passage saved before this change, with no `exclusion` field and a path in its text, is excluded.
- [ ] Drafting context: an idea citing one internal passage and one eligible passage sends no idea text and no idea title, and offers only the eligible citation. A marker string placed in the excluded passage, its provenance and the idea appears nowhere in the messages built by `buildDraftingMessages`.
- [ ] `suggestIdeas` creates no idea that cites an excluded passage.
- [ ] A model answer citing two of five offered passages stores exactly those two in `v2Posts.sourceExcerptIds`. An answer citing a passage that was not offered stores no draft.
- [ ] The existing tests in `lib/__tests__/labImport.test.ts`, `convex/__tests__/labImport.test.ts` and `convex/__tests__/draftGeneration.test.ts` pass, with assertions replaced where this issue changes the behaviour, and the changes listed in the pull request.
- [ ] A pre-existing passage with a secret only in provenance is excluded at use. A derived title/angle/summary grounded in an excluded passage is absent from model input.
- [ ] A citation appearing only in a returned title is validated and retained; an unoffered title citation rejects the answer. #197 consumes the same validation and `findLocalPaths` APIs without implementing a second matcher.

## Out of scope
- Who may see a source: UX-36a and UX-67. New series attachment: UX-36c.
- The GitHub reader: UX-36a.
- Marking parts when a source is removed: UX-36d.
- Rewriting or redacting a passage. A secret refuses; a path excludes; nothing is edited for him.
- Scanning posts, ideas typed by hand, or voice text.
- Removing or re-scanning sources that are already stored. They are covered at use by `passageEligibility`.
- The passage preview kept in the audit record by `recordExcerptCorrection` (`convex/corpora.ts:263`). It is not model input. Note it in the pull request; do not change it here.

## Depends on
- UX-34a (#250) (schema order; its schema change lands first and alone).
- UX-67 (#251).

## Definition of done
- Tests for the acceptance criteria are written first and fail before the change.
- `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass.
- The issue adds its own block of criteria to `verification/publishing-ux.manifest.json` and `npm run verify:feature -- publishing-ux` passes offline. It edits no other issue's block.
- No change to approval, sending or access behaviour beyond what this issue states.
- New Convex fields are optional and need no data migration; new tables and indexes are listed in the pull request.
- A new status, kind or delivery value is added together with every validator, label map, filter and reader that enumerates it.
- Interface copy uses the words of plan §4.2 and none of its barred words. This applies to every refusal message.
- The pull request lists every place that reads `corpusExcerpts` for a model call and shows that each goes through `eligiblePassages`.
- Fixtures use invented keys and paths that match the patterns. No real key appears in a test.
- If this contract is wrong or cannot be met as written, stop and say so on the issue. Do not improvise around it.
- The pull request lists anything in this issue that was not done, and why.

## Routing
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.9, §6, §15 B13, §16 R5, R6. Those sections are normative.
