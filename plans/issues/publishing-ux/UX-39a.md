# UX-39a · Drafts in the brand's voice

## Parent
#247 — Publishing UX overhaul. This is **UX-39a**, in M3 (First series: from an issue link to drafts on the calendar).

## Why

Step 4 of series setup drafts every part of an accepted outline, each written knowing its place in the sequence. The drafting that exists cannot do this safely.

- It finds source material through linked ideas (`convex/draftGeneration.ts:96-98`). A sequence part has none (UX-35a).
- It does all the model work first and claims nothing (`convex/draftGeneration.ts:330-345`). Two runs can start together, and nothing ties the stored result to the plan, passages or voice the request was built from.
- It stores the citations a part was *offered*, not the ones the model used (`convex/draftGeneration.ts:343`).
- Its prompt has no brand and no voice and asks for citations inside the text (`lib/campaignDrafting.ts:170-179`, `:175`).
- It creates posts with no schedule record (`convex/draftGeneration.ts:226-245`), so they cannot be edited, and then runs the check that inserts a post and rewrites openings (`convex/draftGeneration.ts:360-362`).
- Its cost limit is per run (`lib/campaignDrafting.ts:96-125`); a failed run costs nothing on the next try.

UX-35a makes that routine refuse a sequence. This issue is the drafting a sequence uses.

## What to build

Action `draftParts({ campaignId })` in `convex/seriesDrafting.ts`, using the run table, claim, lease, spend and per-series limit that UX-38 built. This issue adds run kind `"drafts"`, with a 15-minute lease and UX-38's `callsMade` count.

**1. Refusals, before any model call and any spend.** Each has a stable code. The codes and messages `voice-not-chosen`, `drafting-not-set-up`, `no-usable-passages`, `input-too-large`, `over-limit`, `already-running` and the refusals of UX-36c are those of UX-38. New here:

| Code | Trigger | Message |
|---|---|---|
| `outline-not-accepted` | The sequence plan is not accepted | "Accept the outline before drafting." |
| `already-drafted` | Any part of the plan has a post, or the plan has a `materializations` row | "This series is already drafted." |
| `part-without-passages` | A part lists passages and none of them is eligible now | "Part {n} has no usable passage left." |

A plan is drafted once. The estimate is one call per part. Campaign ownership and explicit editor access to its current brand are required; `getOwnedCampaign` membership alone is insufficient. UX-38's complete-request and aggregate run byte budgets apply before any claim or spend.

**2. One run, claimed first.** The claim of UX-38 is taken before the first call. A second `draftParts`, or an outline request, for the same series is refused while it holds. If the action throws, it marks the run `failed`. If it is interrupted and cannot, the lease runs out, the next claim marks it `failed`, and its late response is thrown away.

**3. What the run is tied to.** Use UX-38's `buildSeriesDraftInput` and canonical SHA-256 `snapshot` contract, not a raw copy of passage text. It covers the current series title, brand, channel, complete ordered plan and parts, attached source order, full passage content/provenance and live classification, voice identity/version/text, all request input and the absence of posts/materialization. Source versions or unchanged citation names alone are insufficient. Recompute transactionally at claim, before every paid call and at storage; grants are live checks, never cached proof.

**4. The calls.** One call per part in plan order, sequentially. Before **each** request, `authorizeDraftCall({ runId, callIndex })` (UX-38) checks live grants and editor access, run ownership, status, lease and full current input digest, then atomically charges and raises `callsMade`. A change between calls one and two discards the run, counts only calls already authorized, sends no second request and stores nothing. Expiry or replacement likewise prevents later requests and storage.

Each call is given the chosen voice, current series title/channel, a safe outline with this part's number, and this part's eligible passages only from `eligiblePassagesForCampaign`. Apply UX-36b's derived-text rule to **every** part in the whole outline: if any grounding citation is now ineligible or missing, omit that part's derived title/angle/summary from all prompts; retain only safe identity/order and eligible citation references. If the target part listed passages but now has none eligible, return `part-without-passages` before spend. A hand-written part with no grounding citations may keep its manual text. Never send a previously derived field merely because another citation remains eligible. A reclassification after claim invalidates the whole run before the next request rather than silently changing its input. No fixed prompt, fallback voice or sample path.

**5. What comes back, for each part.** Text, and separately a list of the citations it used.

- The text is not empty and has no placeholder token (`containsPlaceholderTokens`, `lib/campaignDrafts.ts:134`).
- **Markers per #197.** Citations are kept beside the text, never in it. The text is passed through `extractSourceMarkers` (#197, `lib/publishableText.ts`); any citation it lifts out joins the returned list. `findUnpublishable` must then report nothing for the cleaned text.
- Collect returned citations from all text-bearing fields (including titles or first comments if returned), the separate list, and markers extracted before cleaning. The returned citations are checked with `checkReturnedCitations(returned, offered)` (UX-36b) against the passages that part was offered. What is stored in `sourceExcerptIds` is the returned list, not the offered one.
- A part that returns no citation is allowed. UX-35d notes it.

If any part fails, nothing is stored for any part. The run becomes `failed` and he sees "Part {n} could not be drafted. Nothing was saved. Try again." There is no automatic retry.

**6. The storing step.** One mutation, all or nothing.

1. This is the same caller/campaign/kind run, still `running`, owned by the action and within its lease.
2. `buildSeriesDraftInput` recomputes the digest transactionally and compares with `snapshot`, with current editor access, source grants and eligibility checked again.
3. If anything differs: nothing is written, the run becomes `discarded`, and the code is `stale` with "The series changed while the drafts were being written, so they were not used."
4. If everything matches: each part is created through `createUnplacedPart` (UX-35b), so it has a post, a schedule record with `placement: "unplaced"` and a state row. One `materializations` row is written with mode `live`, so the one-set-per-plan rule (`convex/draftGeneration.ts:206-214`) still holds. The run becomes `stored` and records the voice version it used. One audit event, with counts and ids and no text.

It gives no dates, creates no series entries, approves nothing and never calls `runCohesionGate`.

**7. Recovery before any draft exists.** Mutation `reopenUndraftedOutline({ campaignId })` requires campaign ownership and brand editor access. It permits an accepted sequence to return to `proposed` only if there are no posts for any part, no `materializations` row and no unexpired running row of either kind. It marks expired running rows failed, invalidates their late results, raises the plan revision once, preserves titles/angles/citations and all run/spend history, and returns `nextStep: "outline"`. It does not depend on the later setup schema or write `setupStep`; the setup UI persists the return step with `setStep` after success. It does not bypass an exhausted budget. Any live run or any existing draft refuses with no writes. This narrow recovery belongs here; reopening a drafted plan stays UX-35c.

**8. Reading.** Query `getDrafting({ campaignId })` checks ownership/access and returns the latest run (kind, status, `callsMade`, reason, `leaseUntil`), `serverNow`, `effectiveRunning` across either run kind, the active run if different from the latest, the current plan state, `canReopenUndraftedOutline` and its blocking reason, the parts from `listParts` (UX-35b), and the notes of `checkSequence` (UX-35d) worked out on the parts as they are now, with `sourced` true when the series has a source attached. Notes are not stored.

## Acceptance criteria

- [ ] With the gateway stubbed, a five-part accepted plan gives five unplaced parts in plan order, each a draft, unapproved, with no date, editable through `updateContent`, and absent from the calendar queries.
- [ ] Each request holds the chosen voice's text, the safe outline context and only that part's eligible passages. An excluded passage never appears in any request.
- [ ] Stored `sourceExcerptIds` are the citations the stub returned. A returned citation that was not offered fails the run.
- [ ] Stored text gives no finding from `findUnpublishable`. A response with a finding left after clean-up, empty text or placeholder text fails the run, and no part is stored.
- [ ] Each refusal has a test showing its code, no request and no spend.
- [ ] Two `draftParts` started together make one set of requests and one set of parts.
- [ ] Stale cases, each ending in `discarded`, no post, no schedule record, no `materializations` row, and counted spend: a new voice version is saved mid-run; a listed passage is reclassified mid-run (`convex/corpora.ts:286-289`); a passage's text is edited; his grant is removed; parts are created by hand mid-run (`createEmptyParts`).
- [ ] A second signed-in person causes no request and no stored draft.
- [ ] A run cut off after two of five calls: its lease runs out, the next claim marks it `failed`, two calls' cost is counted, and its late result is thrown away.
- [ ] Failed and discarded runs count: a series at its limit gets `over-limit` and makes no request.
- [ ] After a stored run, a second `draftParts` gets `already-drafted`.
- [ ] No `cohesionRuns` row, series entry, reservation or approval is written.
- [ ] `getDrafting` returns `checkSequence` notes that change when a part's text is edited, with no new run.
- [ ] `draftGeneration.test.ts` passes unchanged for the article plans. No request, response, passage text or key is logged.
- [ ] Revoke a grant or mark a passage internal between calls one and two: no second request, no further charge, no stored posts, prior spend retained. Markers in an excluded passage, its provenance and every derived outline title/angle are absent from all requests.
- [ ] Content changes under an unchanged citation, series title/brand changes, replacement run, and lease expiry prevent subsequent requests and storage; duplicate call indices cannot authorize twice.
- [ ] `reopenUndraftedOutline` works after refusal/failure/expiry with zero posts, retaining spend and editable parts and rejecting old results; it refuses with a live run, any existing post or materialization. Concurrent recovery/retry cannot produce a reopened plan with stored late drafts.
- [ ] `getDrafting` exposes expiry and effective running state after reload without another claim; budget exhaustion is reported separately from recoverable interruption.

## Out of scope

- The Drafts screen (UX-44). Placement and dates (UX-35b, UX-40).
- Redrafting one part or the whole series, and reopening a plan after drafts exist (UX-39b, UX-35c). An accepted outline with no posts can recover through `reopenUndraftedOutline` here.
- Which passages are eligible (UX-36b, UX-36c). Marking parts after a source is removed (UX-36d).
- The checks themselves (UX-35d). The marker rules (#197).

## Depends on

- UX-38 (#267) (runs, limit, refusals), UX-35b (#266) (`createUnplacedPart`, `listParts`), UX-35d (#262) (`checkSequence`), #197 (marker clean-up and finder).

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
- No test calls a real model or holds a real key. Fixture passages are invented.

## Routing

- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.8 Drafting and Voice, §4.9 last bullet, §4.10, §6, §15 B2 and B3, §16 R1, R5 and R6. Those sections are normative.
