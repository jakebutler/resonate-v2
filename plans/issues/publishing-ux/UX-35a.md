# UX-35a · Sequence plans

## Parent
#247 — Publishing UX overhaul. This is **UX-35a**, in M3 (First series: from an issue link to drafts on the calendar).

## Why

A plan today is one of three fixed article layouts. Nothing can hold "five LinkedIn posts in order".

- The plan type is `seed`, `standard` or `deep` everywhere: `convex/schema.ts:157-161`, `convex/shapes.ts:17-21`, `lib/campaignShapes.ts:11`. Each layout starts with a blog article and mixes channels (`lib/campaignShapes.ts:43-83`).
- A plan cannot be accepted until every part has a linked idea (`convex/shapes.ts:311-316`, `lib/campaignShapes.ts:118-128`), and the link is to the old `ideas` table (`convex/schema.ts:862`). A series made from an issue link, or written by hand, has no such ideas.
- A part is known only by its position, `seq`. Moving a part swaps positions (`convex/shapes.ts:274-296`), so nothing stable names a part across a reorder.
- A plan has no revision number, so a late model response cannot be told from a current one.
- The old drafting and check routines assume an article layout. The check inserts a LinkedIn post and rewrites openings (`convex/cohesion.ts:81-152`, `:153-185`).

## What to build

**1. A fourth plan type, `sequence`.** Optional fields, no data migration:

- `campaignShapes.preset` gains `"sequence"`.
- `campaignShapes.revision`: number. Set to 1 when a sequence plan is created. Absent on existing plans.
- `campaignSlots.partId`: string. Set when a part is created, unique within its plan, never changed afterwards.
- `campaignSlots.role` gains `"part"`, the role of every sequence part.
- `campaignSlots.excerptCitations`: optional list of strings in the citation form `v2Posts.sourceExcerptIds` already uses (`convex/schema.ts:296`). These are the passages a part draws on. This issue stores and returns them. UX-38 fills them; UX-36b and UX-36c decide which passages may be listed.

Add each new value to every place that lists the old ones: the schema validators (`convex/schema.ts:157-169`), the plan-type type and record (`lib/campaignShapes.ts:11`, `:43`), the role lists in `lib/cohesion.ts` and `lib/campaignDrafts.ts`, and `components/campaigns/CampaignShapeBuilder.tsx:26`, `:52`, `:83`, `:110`.

**2. A sequence plan's rules.**

- 2 to 12 parts. All parts are on one channel, chosen when the plan is created, and never `corvo-blog`.
- A part has a title (at most 200 characters), an angle (at most 600 characters), and optionally its passages. Count Unicode code points consistently in the server and interface. `updateSlot` and `acceptShape` enforce these limits for sequences, including direct calls, with "Part {n} title must be at most 200 characters." or "Part {n} angle must be at most 600 characters." A refused edit or acceptance changes nothing. Empty titles are allowed while editing but refused at acceptance with "Part {n} needs a title."
- A part never has a linked idea: `ideaId` stays absent, and `linkSlotIdea` (`convex/shapes.ts:252-272`) is refused on a sequence part.
- `seq` is the order, contiguous from 1. `partId` is the identity. A reorder changes `seq` only.
- A campaign has at most one plan, as today. A campaign with a sequence plan cannot be given an article layout: `proposeShape` (`convex/shapes.ts:80`) is refused on it, because that routine deletes every existing part before it writes the layout (`:141-146`). `presetValidator` (`:17-21`) keeps its three values, so `proposeShape` can never create a sequence.

**3. Mutations, in `convex/shapes.ts`.** Each checks ownership the way the existing ones do and writes an audit event.

- `createSequencePlan({ campaignId, channel, partCount })`: creates the plan in `proposed` state with `partCount` empty parts, each with a new `partId`. Refused when the campaign already has any plan.
- `addPart`, `removePart`: keep the count within 2 to 12 and `seq` contiguous. A removed part's id is never reused.
- `updateSlot` (`:229-250`) and `moveSlot` (`:274-296`) work on a sequence part; `updateSlot` also accepts `excerptCitations`.
- **Every one of these raises `revision` by 1** when it changes anything, and by 0 when it changes nothing.
- `acceptShape` (`:298-328`): for a sequence, the linked-idea rule does not apply. It accepts when there are 2 to 12 parts, on one channel, with distinct part ids and a non-empty title each. An accepted sequence plan is fixed to ordinary edits, as accepted plans are today (`assertShapeMutable`, `:206-212`). UX-39a later adds a guarded reopen only before any draft exists; reopening after drafts is UX-35c. Until UX-35c a plan is drafted once.
- `getCampaignShape` (`:330-391`) returns the plan type, the revision and each part's `partId` and passages.
- One exported reader, `loadSequencePlan(ctx, campaignId)`, returns the plan and its parts in order, or null when the campaign's plan is not a sequence. UX-35b, UX-38 and UX-39a read the plan through it.

**4. The old routines refuse a sequence.** Each refuses before any model call, any write and any spend, with: "This series is drafted and checked from its setup steps, not here."

- Old drafting: `draftSet.generateDraftSet` (`convex/draftSet.ts:22`), `draftGeneration.generateLiveDraftSet` (`convex/draftGeneration.ts:286`), `loadLiveDraftContext` (`:35`) and `recordLiveDraftSet` (`:161`).
- Old check: `cohesion.runCohesionGate` (`convex/cohesion.ts:23`). It keeps running, unchanged, for the three article layouts only.

**5. The old plan screen.** `CampaignShapeBuilder` must not crash on a sequence plan and must not offer to switch it to an article layout. It shows the parts read-only.

## Acceptance criteria

- [ ] `createSequencePlan` makes 2 to 12 parts on one channel, each with a distinct `partId`, revision 1. It refuses 1 part, 13 parts, `corvo-blog`, and a campaign that already has a plan.
- [ ] After any mix of `moveSlot`, `addPart` and `removePart`, every surviving part keeps its `partId`, `seq` is contiguous, and no id is reused.
- [ ] Each change raises `revision` by exactly 1. A save that changes nothing leaves it alone.
- [ ] A sequence plan with no linked ideas is accepted. One with an empty title, with parts on two channels, or with 1 part is refused, and the message says which.
- [ ] `linkSlotIdea` is refused on a sequence part. `proposeShape` is refused on a campaign with a sequence plan and deletes nothing.
- [ ] After acceptance, `updateSlot`, `moveSlot`, `addPart` and `removePart` are refused.
- [ ] Each of the four old drafting entry points and `runCohesionGate` refuses a sequence with the stated message. A test with a failing fetch stub proves no model call; a database read proves no post, no part, no `materializations` row and no `cohesionRuns` row was written.
- [ ] `campaignShape.test.ts`, `draftGeneration.test.ts`, `draftSet.test.ts`, `cohesion.test.ts` and `queue.test.ts` pass for the three article layouts with no assertion weakened.
- [ ] Removing an idea from a campaign (`convex/campaigns.ts:363-378`) leaves a sequence plan and its revision untouched.
- [ ] `CampaignShapeBuilder.test.tsx` covers a sequence plan: parts shown, no layout switch, no crash.
- [ ] `loadSequencePlan` returns null for an article plan. For another person's campaign it throws, as the existing readers do.
- [ ] Direct `updateSlot` and `acceptShape` accept 200-character titles and 600-character angles and reject 201/601 with the same stated messages and no revision or state change; Unicode counting agrees with the interface.

## Out of scope

- Proposing titles and angles with a model (UX-38). Drafting (UX-39a). Checks for a sequence (UX-35d).
- Posts, schedule records, series entries and dates (UX-35b). The old add-to-calendar's refusal is in UX-35b.
- Reopening an accepted plan before any drafts (UX-39a), reopening after drafts (UX-35c) and reconciling series links after a reorder (UX-35e).
- The setup screens (UX-42a, UX-43). The article format (UX-48a).
- Any rule about which passages are usable (UX-36b, UX-36c).

## Depends on

- UX-34a (#250) (series kinds; its schema change lands first and alone).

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
- The pull request lists every place that enumerates plan types or part roles, and what it did with each.

## Routing

- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.8 Sequence plans, §6, §10, §15 B2 to B4, §16 R5. Those sections are normative.
