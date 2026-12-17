# UX-37a · Voice profiles and resolver

## Parent
#247 — Publishing UX overhaul. This is **UX-37a**, in M3 (First series: from an issue link to drafts on the calendar).

## Why
A brand's voice is a constant in the code today. `lib/domain.ts:371-390` holds two entries for Corvo: a placeholder, and "Jake Butler — Personal Voice", which is marked as Corvo's default. `getDefaultVoiceMarkdown` returns the default, or else the first entry (`lib/voicePacks/index.ts:4-7`). The drafting route applies it with the brand written in as `"corvo"` (`app/api/llm/route.ts:48`). Research picks a voice in the browser and falls back to the first entry (`components/ResearchApp.tsx:212-215`). The series drafting prompt has no voice at all (`lib/campaignDrafting.ts:170-179`).

So a company series would be written either in no voice or in Jake's personal one, and he cannot change either without a code change. This issue stores voices as data, with versions, and gives outline and drafting one place to ask "which voice has he chosen for this brand?" The answer may be "none". It is never a fallback.

## What to build
**Table `voiceProfiles`** (new). A brand can have several voices. One of them may be the chosen one. Every save of a voice makes a new version. The implementer shapes the rows and indexes and lists them in the pull request; what must hold is below.

**`convex/voice.ts`.**

*The resolver.* `voiceForBrand(ctx, brandId)` returns `{ state: "chosen", profileId, name, version, markdown }` or `{ state: "not-set-up" }`. It is a helper for queries and mutations, and it is also exposed as an internal query so an action can call it.
- It reads `voiceProfiles` only. It never reads the constants in `lib/domain.ts` or `lib/voicePacks/`.
- It never returns another brand's voice.
- It never writes. A brand with no rows, or with voices but none chosen, is `not-set-up`.
- It takes no account or channel argument. The account does not change the voice.

*Reads for the interface.*
- `listForBrand({ brandId })`: the brand's voices with name, current version, when and by whom last saved, and which one is chosen. Needs brand access.
- `getProfile({ profileId })`: the current text and the list of kept versions. `getVersion({ profileId, version })`: the text of one kept version.
- The Markdown text is returned only to a caller who holds the grant `voice:edit` for that brand. Anyone else with brand access gets names, versions and state, with no text. The reason: brand access can be self-given (plan §16 R1), and a company voice is private writing.

*Writes.* Each one calls `requireBrandAccess` and then `requireGrant(ctx, userId, "voice:edit", brandId)` from UX-67. Without the grant nothing is written; the error is UX-67's `GRANT_REQUIRED`, which the Voice page shows as "You don't have access to change this brand's voice."
- `createProfile({ brandId, name, markdown })`: a new voice at version 1. It is not chosen.
- `addStartingChoice({ brandId, key })`: copies a labelled starting text into a new voice at version 1. It is not chosen. For this release there is one starting choice: for Corvo, the text of `voice-jake-personal` from `lib/domain.ts`, under the name "Jake Butler, personal". The placeholder entry is not offered. Other brands have none. Adding the same starting choice twice is refused: "That voice has already been added."
- `saveProfile({ profileId, name, markdown, expectedVersion })`: writes version `expectedVersion + 1`. If the current version is not `expectedVersion`, nothing is written: "This voice was changed somewhere else. Reload to see the latest version." After a save, the current version and the five before it are kept; older ones are deleted.
- `chooseVoice({ brandId, profileId })`: makes that voice the brand's chosen one. The voice must belong to that brand. Choosing the voice that is already chosen changes nothing.

*Limits.* Name: 1 to 80 characters after trimming, unique within the brand. Text: not empty after trimming, at most 40,000 characters. Each has a refusal in words and a test.

**Filled only by an explicit step.** No query, deploy step, migration or first visit creates a row. The table is empty until someone with the grant calls `createProfile` or `addStartingChoice`. Jake's personal voice becomes Corvo's chosen voice only if he adds it and then chooses it, as two separate acts.

**What the resolver is for.** Outline and drafting (UX-38, UX-39a) call `voiceForBrand` and refuse on `not-set-up`. A drafting run records the `profileId` and `version` it used; that is UX-39a's field, and this issue only guarantees that a version, once returned, stays readable through `getVersion` while it is among the kept ones.

**What does not move yet.** `app/api/llm/route.ts`, `components/ResearchApp.tsx` and `lib/voicePacks/index.ts` keep reading the constants, unchanged, until UX-37c.

## Acceptance criteria
- [ ] With an empty table, `voiceForBrand` for every brand returns `not-set-up`, and the table is still empty afterwards.
- [ ] After `addStartingChoice` for Corvo, with nothing chosen, `voiceForBrand("corvo")` is still `not-set-up`.
- [ ] After `chooseVoice`, `voiceForBrand` returns that voice's name, current version and text.
- [ ] A voice chosen for one brand is never returned for another, and `chooseVoice` with another brand's voice is refused.
- [ ] `saveProfile` increases the version by one. After seven saves, the current version and the five before it can be read with `getVersion`; the oldest two cannot.
- [ ] `saveProfile` with a stale `expectedVersion` writes nothing and returns the stated message.
- [ ] UX-67's shared test `expectGrantEnforced` passes on every write: a second signed-in person with the owner role and no grant, the granted person after removal, and a malformed setting each write nothing. The same with a grant for a different brand.
- [ ] `getProfile` and `getVersion` return no text to a caller without the grant; `listForBrand` still returns names and versions.
- [ ] Name and text limits: each refusal has a test.
- [ ] `addStartingChoice` twice with the same key: the second is refused. A key that does not exist for that brand is refused.
- [ ] With the voice constants replaced by different text in a test, the resolver's answer does not change: it reads the table only. `addStartingChoice` is the one function that reads a constant.
- [ ] `app/api/llm/route.ts` and `components/ResearchApp.tsx` are untouched, and `components/__tests__/ResearchApp.test.tsx` passes unchanged.

## Out of scope
- The Voice page: UX-37b.
- Writing Corvo's company voice: UX-68.
- Using the voice in an outline or a draft, and recording the version on a run: UX-38, UX-39a.
- Moving Research, "Draft it for me" and the old editor to the resolver: UX-37c.
- Deleting a voice, un-choosing a voice, or a voice shared by two brands.
- A voice per account.
- Removing the constants from `lib/domain.ts`.

## Depends on
- UX-34a (#250) (schema order; its schema change lands first and alone).
- UX-67 (#251) (`requireGrant` and the capability `voice:edit`).

## Definition of done
- Tests for the acceptance criteria are written first and fail before the change.
- `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass.
- The issue adds its own block of criteria to `verification/publishing-ux.manifest.json` and `npm run verify:feature -- publishing-ux` passes offline. It edits no other issue's block.
- No change to approval, sending or access behaviour beyond what this issue states.
- New Convex fields are optional and need no data migration; new tables and indexes are listed in the pull request.
- A new status, kind or delivery value is added together with every validator, label map, filter and reader that enumerates it.
- Interface copy uses the words of plan §4.2 and none of its barred words. This applies to every refusal message.
- Test voices are invented text. No real voice text is added to the repository by this issue.
- If this contract is wrong or cannot be met as written, stop and say so on the issue. Do not improvise around it.
- The pull request lists anything in this issue that was not done, and why.

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.10, §6, §7 A15, §15 B14, §16 R1, F4. Those sections are normative.
