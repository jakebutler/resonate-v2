# Publishing UX overhaul issues

[GitHub epic #247](https://github.com/jakebutler/resonate-v2/issues/247) tracks the [publishing UX plan](../../2026-12-17-publishing-ux-overhaul.md) and [twelve-screen mockup](../../../prototypes/70-publishing-ux/index.html).

The first batch covers 36 prerequisites and the production proof. It includes amendments to #197 and #198. The separate cleanup task #283 stays parked until Jake explicitly starts it. The second batch contains 33 reviewed issues for immediate repairs, design, the editor, navigation, accounts and Settings. Filing these issues does not authorize a production rollout.

Astra reviewed the first 36 drafts at medium effort. Recovery was split from UX-19a into [UX-19c](UX-19c.md) in response. See [the review responses](../../2026-12-17-publishing-ux-overhaul.md#17-first-issue-review-2026-12-17) for the changes.

First-batch references use `origin/main` at `9c118e3`. Second-batch references use the integrated publishing stack through #281. If code moves, follow the named function.

## Filed issues

### M0 — Immediate relief (on the current screens)

- [#248](https://github.com/jakebutler/resonate-v2/issues/248) · [UX-01 · Calendar opens on today; posts never vanish](UX-01.md)
- [#253](https://github.com/jakebutler/resonate-v2/issues/253) · [UX-02 · New post from the calendar](UX-02.md)

### M1 — Shared safety rules

- [#249](https://github.com/jakebutler/resonate-v2/issues/249) · [UX-61 · One "unsent" rule](UX-61.md)
- [#198](https://github.com/jakebutler/resonate-v2/issues/198) · [CB-02 · "Add to calendar" never resets approved or scheduled posts](198.md)
- [#197](https://github.com/jakebutler/resonate-v2/issues/197) · [CB-01 · Clean source markers before review](197.md)
- [#258](https://github.com/jakebutler/resonate-v2/issues/258) · [UX-14 · Split the publishing panel](UX-14.md)
- [#261](https://github.com/jakebutler/resonate-v2/issues/261) · [UX-17a · Safe saves](UX-17a.md)
- [#251](https://github.com/jakebutler/resonate-v2/issues/251) · [UX-67 · Who may read private sources and change shared settings](UX-67.md)

### M2 — Design foundations

- [#252](https://github.com/jakebutler/resonate-v2/issues/252) · [UX-06 · Tokens, fonts, DESIGN.md, PRODUCT.md](UX-06.md)
- [#257](https://github.com/jakebutler/resonate-v2/issues/257) · [UX-07a · Existing primitives on tokens](UX-07a.md)
- [#260](https://github.com/jakebutler/resonate-v2/issues/260) · [UX-07b · Primitives, first set, and the `/design` page](UX-07b.md)

### M3 — First series: from an issue link to drafts on the calendar

- [#250](https://github.com/jakebutler/resonate-v2/issues/250) · [UX-34a · Series kinds and the parent-article rule](UX-34a.md)
- [#254](https://github.com/jakebutler/resonate-v2/issues/254) · [UX-35a · Sequence plans](UX-35a.md)
- [#266](https://github.com/jakebutler/resonate-v2/issues/266) · [UX-35b · Parts before the calendar](UX-35b.md)
- [#262](https://github.com/jakebutler/resonate-v2/issues/262) · [UX-35d · Sequence checks](UX-35d.md)
- [#259](https://github.com/jakebutler/resonate-v2/issues/259) · [UX-36a · GitHub issue reader](UX-36a.md)
- [#255](https://github.com/jakebutler/resonate-v2/issues/255) · [UX-36b · Source safety](UX-36b.md)
- [#263](https://github.com/jakebutler/resonate-v2/issues/263) · [UX-36c · Attach sources to a series](UX-36c.md)
- [#256](https://github.com/jakebutler/resonate-v2/issues/256) · [UX-37a · Voice profiles and resolver](UX-37a.md)
- [#264](https://github.com/jakebutler/resonate-v2/issues/264) · [UX-37b · Voice page](UX-37b.md)
- [#267](https://github.com/jakebutler/resonate-v2/issues/267) · [UX-38 · Outline in the brand's voice](UX-38.md)
- [#271](https://github.com/jakebutler/resonate-v2/issues/271) · [UX-39a · Drafts in the brand's voice](UX-39a.md)
- [#273](https://github.com/jakebutler/resonate-v2/issues/273) · [UX-40 · Cadence](UX-40.md)
- [#268](https://github.com/jakebutler/resonate-v2/issues/268) · [UX-68 · Corvo Labs voice, with Jake](UX-68.md)
- [#269](https://github.com/jakebutler/resonate-v2/issues/269) · [UX-42a · Setup: frame and Basics](UX-42a.md)
- [#272](https://github.com/jakebutler/resonate-v2/issues/272) · [UX-42b · Setup: Sources](UX-42b.md)
- [#275](https://github.com/jakebutler/resonate-v2/issues/275) · [UX-43 · Setup: Outline](UX-43.md)
- [#277](https://github.com/jakebutler/resonate-v2/issues/277) · [UX-44 · Setup: Drafts](UX-44.md)
- [#279](https://github.com/jakebutler/resonate-v2/issues/279) · [UX-45 · Setup: Schedule](UX-45.md)

### M4 — First series: scheduling part 1

- [#265](https://github.com/jakebutler/resonate-v2/issues/265) · [UX-62a · Refuse unclean text: Buffer](UX-62a.md)
- [#270](https://github.com/jakebutler/resonate-v2/issues/270) · [UX-69 · One route contract](UX-69.md)
- [#274](https://github.com/jakebutler/resonate-v2/issues/274) · [UX-18a · Readiness: every check at once](UX-18a.md)
- [#276](https://github.com/jakebutler/resonate-v2/issues/276) · [UX-18b · Refresh before review](UX-18b.md)
- [#278](https://github.com/jakebutler/resonate-v2/issues/278) · [UX-19a · Confirm what was reviewed](UX-19a.md)
- [#280](https://github.com/jakebutler/resonate-v2/issues/280) · [UX-19c · Recover an interrupted schedule without sending twice](UX-19c.md)
- [#281](https://github.com/jakebutler/resonate-v2/issues/281) · [UX-19b · Schedule review in the editor](UX-19b.md)
- [#282](https://github.com/jakebutler/resonate-v2/issues/282) · [UX-65 · First-series readiness, with Jake](UX-65.md)

### M11 — Finish

- [#283](https://github.com/jakebutler/resonate-v2/issues/283) · [UX-60 · Remove legacy surfaces (parked)](UX-60.md)

## Second batch

Follow the dependencies inside each issue. The account rollout in #307 requires a reviewed inventory and explicit operator action. Real-data repair in #302 needs separate authorization.

### M0 — Immediate relief (on the current screens)

- [#284](https://github.com/jakebutler/resonate-v2/issues/284) · [UX-04 · Campaign dead end](UX-04.md)
- [#285](https://github.com/jakebutler/resonate-v2/issues/285) · [UX-05 · Connection card defects](UX-05.md)

### M2 — Design foundations

- [#286](https://github.com/jakebutler/resonate-v2/issues/286) · [UX-07c · Primitives, second set](UX-07c.md)
- [#287](https://github.com/jakebutler/resonate-v2/issues/287) · [UX-08 · One way to give feedback](UX-08.md)
- [#288](https://github.com/jakebutler/resonate-v2/issues/288) · [UX-09a · Design guard](UX-09a.md)
- [#289](https://github.com/jakebutler/resonate-v2/issues/289) · [UX-09b · Vocabulary guard and glossary](UX-09b.md)
- [#294](https://github.com/jakebutler/resonate-v2/issues/294) · [UX-13 · One status](UX-13.md)

### M5 — Calendar, editor and navigation

- [#290](https://github.com/jakebutler/resonate-v2/issues/290) · [UX-10 · Navigation and Settings area](UX-10.md)
- [#291](https://github.com/jakebutler/resonate-v2/issues/291) · [UX-11a · One page frame](UX-11a.md)
- [#292](https://github.com/jakebutler/resonate-v2/issues/292) · [UX-11b · AEO sub-navigation as tabs](UX-11b.md)
- [#293](https://github.com/jakebutler/resonate-v2/issues/293) · [UX-12 · Ideas inside the shell](UX-12.md)
- [#295](https://github.com/jakebutler/resonate-v2/issues/295) · [UX-15a · Calendar on the new model](UX-15a.md)
- [#296](https://github.com/jakebutler/resonate-v2/issues/296) · [UX-16 · Editor sheet](UX-16.md)
- [#297](https://github.com/jakebutler/resonate-v2/issues/297) · [UX-17b · Autosave](UX-17b.md)
- [#298](https://github.com/jakebutler/resonate-v2/issues/298) · [UX-62b · Refuse unclean text: articles and batches](UX-62b.md)
- [#299](https://github.com/jakebutler/resonate-v2/issues/299) · [UX-20 · Blog article in the same pattern](UX-20.md)
- [#300](https://github.com/jakebutler/resonate-v2/issues/300) · [UX-21 · Details disclosure](UX-21.md)
- [#301](https://github.com/jakebutler/resonate-v2/issues/301) · [UX-22 · New from anywhere](UX-22.md)
- [#302](https://github.com/jakebutler/resonate-v2/issues/302) · [UX-63 · Repair posts already stored](UX-63.md)

### M6 — Accounts and settings

- [#303](https://github.com/jakebutler/resonate-v2/issues/303) · [UX-25a · Accounts: model, access, resolver](UX-25a.md)
- [#304](https://github.com/jakebutler/resonate-v2/issues/304) · [UX-25b · Accounts: inventory and creation](UX-25b.md)
- [#305](https://github.com/jakebutler/resonate-v2/issues/305) · [UX-26a · By account: lookups and discovery](UX-26a.md)
- [#306](https://github.com/jakebutler/resonate-v2/issues/306) · [UX-26b · By account: capacity and reservations](UX-26b.md)
- [#307](https://github.com/jakebutler/resonate-v2/issues/307) · [UX-26c · By account: sending and results](UX-26c.md)
- [#308](https://github.com/jakebutler/resonate-v2/issues/308) · [UX-26d · By account: batch review](UX-26d.md)
- [#309](https://github.com/jakebutler/resonate-v2/issues/309) · [UX-26e · By account: the Queue screens](UX-26e.md)
- [#310](https://github.com/jakebutler/resonate-v2/issues/310) · [UX-27a · Connections: manage accounts](UX-27a.md)
- [#311](https://github.com/jakebutler/resonate-v2/issues/311) · [UX-27b · Connections: account status](UX-27b.md)
- [#312](https://github.com/jakebutler/resonate-v2/issues/312) · [UX-28a · Service checks: web server](UX-28a.md)
- [#313](https://github.com/jakebutler/resonate-v2/issues/313) · [UX-28b · Service checks: database server](UX-28b.md)
- [#314](https://github.com/jakebutler/resonate-v2/issues/314) · [UX-28c · Connections: services](UX-28c.md)
- [#315](https://github.com/jakebutler/resonate-v2/issues/315) · [UX-29a · Change a post's account](UX-29a.md)
- [#316](https://github.com/jakebutler/resonate-v2/issues/316) · [UX-29b · Account pickers](UX-29b.md)

## Issue format

```
# <ID> · <Title>

## Parent
#247 — Publishing UX overhaul. This is **<ID>**, in <milestone>.

## Why
## What to build              (What to do for the two tasks with Jake)
## Acceptance criteria        (checkboxes; each one testable)
## Out of scope
## Depends on
## Definition of done
## Routing
```

Use the stable UX identifiers from the plan and include the GitHub number for each filed dependency. The two shared issues keep their content bundles identifiers.

## Standard definition of done

Every code issue ends with these lines, plus any of its own:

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

## Routing line

```
- Implement: **<Terra 6.1 | Sol 6.1 | Astra 6.3>**
- Code review: **Opus 5.5** or **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §<sections>. Those sections are normative.
```

## Shared names

Issues written by different authors must agree on these. An implementer may not rename them.

| Thing | Name |
|---|---|
| Unsent rule | `lib/postDispatchState.ts`: `isUnsent(...)`, `allowedTransition(...)` |
| Access grant | `convex/accessGrants.ts`: `requireGrant(ctx, userId, capability, scope)`; capabilities `source:github-import` (scope `owner/repo`), `voice:edit` (scope brand id), `accounts:manage` (scope brand id). Grants are read from the Convex setting `RESONATE_ACCESS_GRANTS`; nothing in the app writes them. |
| Series kind | `postSeries.kind` and `seriesEntries.kind`: `"article"` or `"sequence"`; absent means `"article"`. `seriesEntries.partId` for a sequence entry. `seriesEntries.articlePostId` becomes optional. |
| Sequence plan | `campaignShapes.preset: "sequence"`; `campaignShapes.revision` (number); `campaignSlots.partId` (string, stable) |
| Part not yet on the calendar | `v2PublishingIntents.placement: "unplaced"`; absent for every other record |
| Placement step | `convex/seriesPlacement.ts`: `placeSequence` |
| Drafting run | table `seriesDraftRuns`; `convex/seriesDrafting.ts` |
| Sequence checks | `lib/sequenceChecks.ts`: `checkSequence(parts)` |
| GitHub reader | `lib/githubIssueSource.ts` (pure parsing and rendering); `convex/githubSources.ts` (the action) |
| Source safety | `lib/sourceSafety.ts` |
| Voice | table `voiceProfiles`; `convex/voice.ts`: `voiceForBrand` |
| Route contract | `lib/publishRoute.ts`: `resolvePublishRoute(...)` returning `kind: "brand-route" \| "account" \| "unassigned"` and the physical identity |
| Readiness | `convex/publishReadiness.ts`: `getPublishReadiness` (query), `prepareForPublish` (action) |
| Reviewed confirmation | `convex/bufferLive.ts`: `confirmAndSchedule({ postId, reviewed })` |
| Review component | `components/publishing/ScheduleReview.tsx` |
| Series setup | route `/series/new` (`?id=` to resume); components in `components/series/setup/` |
| Verification manifest | `verification/publishing-ux.manifest.json` |
| Label | `publishing-ux` |

## Rules for authors

- One pull request per code issue. If an issue cannot be done in one, split it and say so.
- Write what must be true, with the functions and files it concerns. Do not write the implementation.
- Every refusal the issue introduces has its exact trigger and a test.
- The repository is public. Fixtures use invented content. No key, token, real issue text or real notebook appears in an issue or a test.
- Plain words. Short sentences. No internal shorthand that the implementer has not been given.

## Names introduced by the issues

Each is defined in the issue named. Other issues refer to it by this name.

| Issue | Names |
|---|---|
| UX-01, UX-02 | `publishing.getCalendarItem`; `publishing.getNewPostDefaults`; `lib/newPostDefaults.ts`: `pickNewPostBrand` |
| UX-06 | Token utilities: `rs-*` colours, `rounded-control`, `rounded-panel`, `text-rs-*`, `shadow-overlay` |
| UX-07b | Primitive files in `components/ui`; StatusPill tones; `app/design/page.tsx`; `components/design/gallery.tsx` |
| UX-14 | The ten files under `components/publishing/` |
| UX-61 | `dispatchClass(evidence)`; `convex/postDispatchEvidence.ts`: `loadDispatchEvidence` |
| #198 | `lib/calendarTransition.ts`: `decideCalendarTransition` |
| #197 | `lib/publishableText.ts`: `extractSourceMarkers`, `findUnpublishable`, `assertPublishable` |
| UX-17a | `lib/postVersion.ts`: `postSaveVersion`; argument `expectedSaveVersion`; returned `saveVersion`; codes `SAVE_REFUSED_STALE`, `SAVE_REFUSED_SENT`, `SAVE_NEEDS_ACKNOWLEDGEMENT` |
| UX-67 | `hasGrant`, `myGrants`, `checkBrandGrant`; code `GRANT_REQUIRED`; `lib/accessGrants.ts`; test helper `convex/__tests__/helpers/grantContract.ts` (`expectGrantEnforced`) |
| UX-34a | `convex/series.ts`: `readEntry`, `attachSequencePart` |
| UX-35a | `createSequencePlan`, `addPart`, `removePart`, `loadSequencePlan`; role `"part"`; `campaignSlots.excerptCitations` |
| UX-35b | `convex/seriesPlacement.ts`: `createUnplacedPart`, `createEmptyParts`, `listParts`, `getPart` |
| UX-35d | `checkSequence(parts, { sourced })` |
| UX-36a | `convex/sourceAccess.ts`: `requireSourceAccess`, `canAccessSource`; `importIssue`, `parseIssueUrl`; `corpora.sourceRepo`, `sourceIssueNumber`, `importedBy`; origin `"github-issue"` |
| UX-36b | `lib/localPath.ts`: `findLocalPaths`; `passageEligibility`, `checkReturnedCitations`; `corpusExcerpts.exclusion`; `convex/sourceEligibility.ts`: `eligiblePassages` |
| UX-36c | `convex/seriesSources.ts`: `listSourcePassages`, `sourceInputDigest`, `attachSource`, `detachSource`, `listSources`, `eligiblePassagesForCampaign` |
| UX-37a | `listForBrand`, `getProfile`, `getVersion`, `createProfile`, `addStartingChoice`, `saveProfile`, `chooseVoice` |
| UX-38, UX-39a | `convex/seriesDrafting.ts`: `proposeOutline`, `draftParts`, `getDraftingCost`, `getDrafting`, `buildSeriesDraftInput`, `authorizeDraftCall`, `reopenUndraftedOutline`; run kinds `outline` and `drafts` |
| UX-40 | `lib/cadence.ts`: `cadenceDates`; `previewCadence`, `placeByCadence`; `postSeries.cadence` |
| UX-42a | `convex/seriesSetup.ts`: `start`, `saveBasics`, `setStep`, `get`, `listInSetup`; `postSeries.setupStep`, `postSeries.campaignId` |
| UX-18a | Check ids and results (`pass`, `fail`, `unknown`, `confirmed-by-review`); the `reviewed` identity |
| UX-19a | `confirmAndSchedule` outcomes (`scheduled`, `stale-review`, `refused`, `cancelled-before-send`, `rejected`, `held-as-draft`, `unknown`) |
| UX-19c | `getPublishReadiness` returns `recovery`. `settleUnknownSend({ postId, attemptId })` records a manual check when no id is known. |
| UX-45 | `e2e/t2-first-series.spec.ts` |
| UX-62b | `queueReleaseReviews.exclusions` contains non-executable summaries. Only eligible rows and ids may reach dispatch. |
| UX-25a, UX-25b | `publishingAccounts`, `expectedRevision`, `expectedDefaultsDigest`, `previewAccountInventory`, `createConfiguredAccounts` |
| UX-26a, UX-26c | `discoverBufferAccounts`, `addBufferAccount`, `refreshAccountDestination`, `refreshAccountCapacity`, `accountSelection` |
| UX-26d | `prepareQueueReview`, `accountReviewVersion`, `displayedAccountReviewVersion` |
| UX-28a, UX-28b | `lib/serviceChecks.ts`, `environmentKind`, `validation-not-approved` |
