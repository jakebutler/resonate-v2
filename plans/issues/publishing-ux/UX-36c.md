# UX-36c · Attach sources to a series

## Parent
#247 — Publishing UX overhaul. This is **UX-36c**, in M3 (First series: from an issue link to drafts on the calendar).

## Why
A series draws on one or more sources. The tables for that exist: a series owns a campaign row (plan §4.8, "Underneath"), and that row lists its sources in `campaigns.corpusIds` (`convex/schema.ts:805-818`), filled by `attachCorpus` (`convex/campaigns.ts:122-153`).

UX-36a already protects every existing source reader and writer before it stores a private issue. This issue reuses that rule for the new series APIs; it does not defer or duplicate the access rollout.

## What to build
**Existing access rule.** Reuse `requireSourceAccess` and `canAccessSource` from `convex/sourceAccess.ts` (UX-36a), with its generic refusal and no repository disclosure. All new APIs below enforce ownership and source access before returning or changing anything.

**Attach and combine, `convex/seriesSources.ts`.** These work on the campaign row a series owns. A series and its campaign row point at each other (`campaigns.seriesId`, `convex/schema.ts:805-818`; the setup of UX-42a creates both), and UX-38 and UX-39a work on the campaign id too.
- `attachSource({ campaignId, sourceId })`: the caller owns the campaign (`getOwnedCampaign`, `convex/campaignAccess.ts:44-57`); the source is of the same brand, as `attachCorpus` requires today; `requireSourceAccess` passes. Attaching a source that is already attached changes nothing. A series holds at most ten sources; the eleventh is refused with "A series can draw on up to ten sources." Order of attaching is kept.
- `detachSource({ campaignId, sourceId })`: allowed only while the series has no drafts, so a source added by mistake can be taken off before anything was written from it. Once a draft exists it is refused with "This series already has drafts. Removing a source comes later." It deletes nothing from the source itself.
- `listSources({ campaignId })`: for each attached source the caller may see: its id, its kind in words ("GitHub issue", "File", "Pasted text"), a label (for a GitHub issue, `owner/repo #n` and the issue title), `passageCount`, `eligiblePassageCount` and `localPathExcludedCount`, calculated over all stored passages using live `passageEligibility` (never only stored `exclusion`), and the comment and cut facts UX-36a stored. If the caller lacks the grant for an attached source, the whole call is refused; a series is never shown with some of its sources silently missing.
- `listSourcePassages({ campaignId, sourceId, cursor? })`: source must be attached; checks campaign ownership and live source access on every page. Returns at most fifty passages in stable document/passage/id order, their live eligibility reasons, `nextCursor` and `hasMore`. It pages beyond the old `getCorpus` 1,000-passage ceiling; no silent truncation. Counts and eligibility helpers likewise traverse every stored passage, not the old capped preview.
- `sourceInputDigest(ctx, userId, campaignId)`: an internal helper for UX-38/UX-39a, checks ownership and source access, then returns a canonical digest of all attached sources and their ordered current passages, including citation, text, provenance, sensitivity, review state and eligibility, even when excluded. It traverses all stored passages and never returns excluded text to a model or public caller. This lets runs detect reclassification and changed text without snapshots of raw passages or direct source-table queries in drafting code.
- `eligiblePassagesForCampaign(ctx, userId, campaignId)`: the only way outline and drafting (UX-38, UX-39a) read passages. It runs `requireSourceAccess` for every attached source, then returns UX-36b's `eligiblePassages` for them, in a stable order, each with its citation string, text, provenance, sensitivity and review state, so a drafting run can compare what it was given with what is there when it stores.

Several sources combine without extra work: a citation already names its source (`corpus://brand/source#excerpt-n`, `lib/campaignGrounding.ts:46-55`).

**The check happens at use, every time.** A grant withdrawn after a source was attached stops the next list, preview, review, outline and drafting call. Nothing is cached across calls.

## Acceptance criteria
- [ ] `expectGrantEnforced` covers all new APIs above for valid, absent, removed, malformed and wrong-repository grants. No private names or text, model calls or attachment writes escape a refusal. Existing reader coverage remains owned by UX-36a.
- [ ] `attachSource`: another brand's source is refused; another person's campaign is refused; attaching twice leaves one entry; the eleventh source is refused with the stated message.
- [ ] `listSources` returns the counts and labels described, and is refused as a whole when one attached source is not accessible.
- [ ] `eligiblePassagesForCampaign` with two sources returns passages of both, in the same order on two calls, without any passage UX-36b excludes.
- [ ] The pull request lists every reader of the three source tables and how each is covered.
- [ ] Existing tests in `convex/__tests__/campaigns.test.ts` and `convex/__tests__/campaignSession.test.ts` pass, with any changed assertion listed in the pull request.
- [ ] `detachSource` removes an attached source while the series has no drafts and outline and drafting no longer read it; with one draft present it is refused and nothing changes.
- [ ] Live counts change after reclassification even without an `exclusion` field; an internal-only or not-accepted source has zero eligible passages. With over 1,000 passages, all pages and counts are complete, stable and duplicate-free; revoking a grant between pages refuses the next page without private data.

## Out of scope
- Removing a source once the series has drafts, marking the parts that used it, and paging long source lists: UX-36d. Passage paging is included here.
- Reading from GitHub: UX-36a. Safety rules: UX-36b. The grant itself: UX-67.
- The Sources step: UX-42b. Files and pasted text in setup: UX-42c.
- Adding an owner to `corpora` or moving sources between brands.
- Changing who may see uploaded or pasted sources.

## Depends on
- UX-36a (#259) (origin `github-issue`, `sourceRepo`).
- UX-36b (#255) (`eligiblePassages`, `exclusion`).

## Definition of done
- Tests for the acceptance criteria are written first and fail before the change.
- `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass.
- The issue adds its own block of criteria to `verification/publishing-ux.manifest.json` and `npm run verify:feature -- publishing-ux` passes offline. It edits no other issue's block.
- No change to approval, sending or access behaviour beyond what this issue states.
- New Convex fields are optional and need no data migration; new tables and indexes are listed in the pull request.
- A new status, kind or delivery value is added together with every validator, label map, filter and reader that enumerates it.
- Interface copy uses the words of plan §4.2 and none of its barred words. This applies to the refusal messages and the kind labels.
- Fixtures use invented repository names and text.
- If this contract is wrong or cannot be met as written, stop and say so on the issue. Do not improvise around it.
- The pull request lists anything in this issue that was not done, and why.

## Routing
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.8 "Underneath", §4.9, §16 R1, R5. Those sections are normative.
