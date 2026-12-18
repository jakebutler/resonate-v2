# UX-35d · Sequence checks

## Parent
#247 — Publishing UX overhaul. This is **UX-35d**, in M3 (First series: from an issue link to drafts on the calendar).

## Why

The checks that exist cannot be run on a sequence of posts.

- They are written for an article layout: exactly one lead piece, exactly one closing ask, supporting pieces that refer back to the lead (`lib/cohesion.ts:90-178`). A sequence has none of these roles.
- Running them changes things. The server routine inserts a LinkedIn post with placeholder text (`convex/cohesion.ts:81-152`) and rewrites an opening, returning the post to draft (`:153-185`).
- They block on matters of style. For a sequence only three things may block: empty text, placeholder text, and a leftover source marker (plan §4.8, step 4).

UX-35a makes the old routine refuse a sequence. This issue gives a sequence its own checks: a function that reads the parts and returns notes, and does nothing else.

## What to build

One new file, `lib/sequenceChecks.ts`, exporting `checkSequence(parts, context)` and its types. No other file's behaviour changes.

**Input.**

- `parts`: the parts as they are now, each `{ partId, seq, title, content, firstComment?, citations }`. `citations` are the citations stored for the part's post (`v2Posts.sourceExcerptIds`), not the ones it was offered.
- `context`: `{ sourced: boolean }`. True when the series has at least one source attached. False when he is writing the posts himself.

**Output.** `{ notes, blocked }`. Each note is `{ partId, code, blocks, message }`. `blocked` is true when any note blocks. Notes come back in a fixed order: by `seq`, then by the order of the codes below. The same input always gives the same output.

**Notes that block.** There are exactly three. Nothing else may ever block.

| Code | Trigger | Message |
|---|---|---|
| `empty-text` | `content` is empty or only white space | "Part {n} has no text yet." |
| `source-marker` | `findUnpublishable` (#197, `lib/publishableText.ts`) reports a `source-marker` finding in `content` or `firstComment` | "Part {n} still contains a source marker. Remove it before this goes on the calendar." |
| `placeholder-text` | `findUnpublishable` reports an `unfilled-placeholder` finding, or the text has a bracketed capital token (`containsPlaceholderTokens`, `lib/campaignDrafts.ts:132-138`), in `content` or `firstComment` | "Part {n} still contains placeholder text." |

The bracketed-token pattern also matches the `[EVIDENCE: …]` and `[SOURCE: …]` markers that the series review warns about today (`convex/seriesReview.ts:120-121`). Decide `source-marker` first; a bracketed token that produced a `source-marker` finding does not also get `placeholder-text`. Use #197's function for findings. Do not write a second finder and do not copy its patterns.

**Notes that do not block.**

| Code | Trigger | Message |
|---|---|---|
| `repeated-opening` | Two parts start the same way, as `framingOpener` defines it (`lib/cohesion.ts:48-59`). The note goes on the later part. | "Part {n} opens the same way as part {m}." |
| `no-passage-cited` | `context.sourced` is true and the part has text and no stored citation | "Part {n} does not draw on any passage from the sources." |
| `cannot-be-sent` | `findUnpublishable` reports any other kind of finding (a path from a computer, a private address) | "Part {n} contains something that cannot be sent as it is: {kind, in words}." |

The last note does not block placement. The Schedule review refuses such text later (#197, UX-62a); this note tells him early.

**Source rules, kept apart.**

- **Sourced series.** A part with no citation gets the note above. It never blocks: a part he rewrote by hand is allowed to stand.
- **Hand-written series.** No note about sources is ever returned, whatever `citations` holds.
- Whether a passage may be used at all is decided by UX-36b, not here. This function is given stored citations and does not look anything up.

**It never writes.**

- `lib/sequenceChecks.ts` imports nothing from `convex/` and nothing that reads the clock, the network or the environment.
- It does not change the objects it is given.
- It returns no fixes and no replacement text. There is no "apply" path.

## Acceptance criteria

- [ ] A table test covers each code: present, absent, and at its edge (white space only; a marker in the first comment only; a marker and a placeholder token in one part; a `[SOURCE: …]` token around a `corpus://` reference gives one note, not two; three parts sharing an opening give two notes, on parts 2 and 3).
- [ ] With `sourced: true`, a part with text and no citation gets `no-passage-cited` and `blocked` stays false. With `sourced: false`, the same parts get no source note.
- [ ] An empty part in a sourced series gets `empty-text` only, not `no-passage-cited`.
- [ ] Five clean parts return no notes and `blocked: false`.
- [ ] Only `empty-text`, `source-marker` and `placeholder-text` ever set `blocks`. A test fails if a new code is added with `blocks: true`.
- [ ] Calling the function with deeply frozen input does not throw, and the input is equal before and after.
- [ ] The same input in a different array order returns the same notes in the same order.
- [ ] A test reads the file's imports and fails on any import from `convex/`.
- [ ] Every message uses the words of plan §4.2 and none of its barred words.
- [ ] `lib/cohesion.ts`, `convex/cohesion.ts` and their tests are unchanged.

## Out of scope

- Calling the function. UX-35b calls it at placement; UX-39a returns its notes with the drafted parts; UX-44 shows them.
- Any stored record of a check run. Notes are worked out when asked for.
- Checks for the article format (UX-48a). The advisory passes `computeSeoAeo` and `computeBotLikelihood` (`lib/cohesion.ts:247`, `:278`), which move in UX-49c.
- Deciding which passages are usable, and marking parts whose source was removed (UX-36b, UX-36d).
- Finding or removing markers, and refusing text at approval or at the send (#197, UX-62a).

## Depends on

- UX-35a (#254) (sequence plans).
- #197: this issue uses `findUnpublishable`.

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

## Routing

- Implement: **Sol 6.1**
- Code review: **Opus 5.5**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.8 Pure checks and step 4, §15 B4. Those sections are normative.
