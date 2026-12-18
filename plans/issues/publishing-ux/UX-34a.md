# UX-34a · Series kinds and the parent-article rule

## Parent
#247 — Publishing UX overhaul. This is **UX-34a**, in M3 (First series: from an issue link to drafts on the calendar).

## Why

A series of LinkedIn posts with no blog article cannot be sent today. Two pieces of code cause it.

- `companionSubmissionHold` (`convex/articleDependencies.ts:36-50`) holds any post that has a series link and no parent article. It finds the first link (`:44-47`) and never looks at what kind of series it is. Every send, plan and review calls it: `convex/publishing.ts:2099` and `:2974`, `convex/queuePlanning.ts:449`, `convex/seriesReview.ts:181`, `convex/articleDependencies.ts:229`.
- Every series entry must have an article. `seriesEntries.articlePostId` is required (`convex/schema.ts:210`), `attachEntry` insists the article is a blog post (`convex/series.ts:29`), and readers use the field without checking it (`convex/series.ts:54`, `:67-68`; `components/SeriesWorkspace.tsx:441`).

The campaign bridge works around this by naming the first social post as the "article" (`convex/campaignSeries.ts:126-132`). That is the shape this issue replaces for new series.

## What to build

**1. Two kinds, stored.** Optional fields, no data migration:

- `postSeries.kind`: `"article"` or `"sequence"`. Absent means `"article"`.
- `seriesEntries.kind`: the same two values. Absent means `"article"`.
- `seriesEntries.partId`: string, set only on a sequence entry.
- `seriesEntries.articlePostId` becomes optional. Existing rows keep theirs.

This schema change lands in its own pull request with its readers, before any other schema edit in Wave 1 (plan §9).

**2. What each kind must look like.** One function in `convex/series.ts`, `readEntry(series, entry)`, decides this, and every reader below goes through it. It returns one of three results.

- **Article entry.** Entry kind absent or `"article"`; series kind absent or `"article"`; `articlePostId` present; no `partId`. Lead article and supporting posts, exactly as today.
- **Sequence entry.** Entry kind `"sequence"`; series kind `"sequence"`; no `articlePostId`; `partId` non-empty and equal to the entry's `key`; `companionPostIds` holds exactly one post id, which is the part's post.
- **Malformed.** Anything else, with a reason. A series holds entries of its own kind only.

**3. Writing.**

- `series.create` (`convex/series.ts:39-43`) takes an optional `kind`. A series' kind never changes after it is created.
- New internal helper in `convex/series.ts`: `attachSequencePart(ctx, userId, seriesId, partId, postId)`. It requires a `sequence` series, the same owner and brand as the post (`seriesPost`, `:14-19`), a post that is not on `corvo-blog`, a `partId` not already used in that series, and a post not already linked to that series. It writes one sequence entry and one `seriesPostLinks` row together and raises the series revision. `placeSequence` (UX-35b) is its caller.
- **Article-only actions are refused on a sequence series**, before any write: `attach` and `attachEntry` (`:20-38`, `:63`), `move` (`:74-78`) and `addCompanions` (`:79-84`). Message: "This series is a sequence of posts. It has no lead article and no supporting posts." Because the prepared-files importer calls `attachEntry` (`convex/preparedImports.ts:408`), it is refused on a sequence series the same way.
- `ensureCampaignSeries` (`convex/campaignSeries.ts:52`) refuses when the campaign's series (`:65-68`) is a sequence. It never writes an article entry into one.

**4. Reading.**

- `series.entries` (`:51-56`) returns each entry with its kind. A sequence entry returns its one post. A malformed entry is returned marked as malformed, with its reason; one bad entry never fails the page.
- `series.detach` (`:64-73`): unchanged for an article entry. For a sequence entry, detaching the entry (no `postId`, or the `postId` of its one post) deletes the entry and its link together. It never leaves a sequence entry with no post.
- `components/SeriesWorkspace.tsx`: the entry type (`:26`), the progress counts (`:219-221`), the attach form (`:369-392`) and the "Detach companion" control (`:441`) handle both kinds. On a sequence series the attach form is not offered, parts are counted as parts, and each part offers one detach control.
- Readers that only follow `seriesPostLinks` need no change but gain a test with a sequence: `seriesReview.membership` (`convex/seriesReview.ts:67-84`), `queuePlanning.reserve` (`convex/queuePlanning.ts:268`), `buildQueuePlan` (`:369`), `queueRelease.prepare` (`convex/queueRelease.ts:62-75`), the calendar's series filter (`convex/publishing.ts:612-617`) and `deletePost` (`:936`).

**5. The parent-article rule.** In `companionSubmissionHold`:

- The date check (`exactScheduleHold`, `:40-41`) runs first, for every post, as today.
- A post with a `companionLink` is checked exactly as today (from `:52`).
- A post with no `companionLink` is checked against **every** series link it has, not the first. Read at most 20; more than 20 is treated as malformed.
- It is exempt from the parent-article hold only when it has at least one link and **every** link passes all of these: the series exists and is a `sequence`; the series has the post's owner and brand; the entry exists, belongs to that series and is a well-formed sequence entry; the entry's one post is this post (the entry and the link point at each other); the post is not on `corvo-blog`.
- If any link is to an article entry, the existing message stands (`:49`).
- If any link is malformed, the post is held with: "This post's place in its series could not be confirmed. Open the series to repair it."
- A post with no series link is unaffected.

## Acceptance criteria

- [ ] Existing series, entries and fixtures read as `article` with no data change. `convex/__tests__/series.test.ts`, `seriesReview.test.ts`, `queuePlanning.test.ts`, `queueRelease.test.ts`, `preparedImports.test.ts` and `campaignSeriesBridge.test.ts` pass with no assertion weakened.
- [ ] After the schema change `npm run typecheck` passes with no cast or non-null assertion added on `articlePostId`.
- [ ] A five-part LinkedIn sequence, approved and dated, with live sending stubbed on as in `convex/__tests__/bufferFoundations.test.ts:16`, reaches a mocked Buffer create for part 1. No parent-article hold appears in `details`, the queue plan or the series review row.
- [ ] Table test of `companionSubmissionHold`: sequence only (exempt); article member with no link to its parent (held, existing message); a post in one sequence and one article series (held); and each malformed case held with the new message: series of another owner, series of another brand, entry in a different series, entry missing, entry kind and series kind disagree, entry with an article id, entry with two posts, entry whose one post is a different post, post on `corvo-blog`, 21 links.
- [ ] A sequence part with no date is still held by the date check.
- [ ] `attach`, `move`, `addCompanions` and the prepared-files importer are each refused on a sequence series with the stated message and write nothing. `attachSequencePart` is refused on an article series.
- [ ] `series.entries` returns both kinds, and a malformed entry does not throw.
- [ ] `series.detach` removes a sequence entry and its link together, and still works unchanged for an article entry and for one supporting post.
- [ ] `ensureCampaignSeries` writes nothing to a sequence series.
- [ ] `SeriesWorkspace.test.tsx` covers a sequence series: no attach form, parts counted, detach works.

## Out of scope

- Sequence plans and part ids on the plan (UX-35a). Creating entries at placement (UX-35b).
- Reordering or adding parts on a sequence (UX-35e, UX-46b).
- The series list and detail screens (UX-41, UX-46a). Migrating campaign series (UX-49a, UX-49b).
- Any change to the checks on a post that has a `companionLink`.

## Depends on

None. It is first in the order for approval, series review and the campaign tests: UX-34a → #197 → UX-35b.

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
- The pull request lists every reader of `seriesEntries` and `seriesPostLinks` it found, and what it did with each.

## Routing

- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.8 Membership, §6, §9, §10, §15 B1, §16 R3. Those sections are normative.
