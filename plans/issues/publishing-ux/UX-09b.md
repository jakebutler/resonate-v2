# UX-09b · Vocabulary guard and glossary

## Parent
#247 — Publishing UX overhaul. This is **UX-09b**, in M2 — Design foundations.

## Why
`docs/glossary.md` still describes the earlier vocabulary. New setup/review surfaces already share `e2e/test-support/publishingWords.ts`, but its substring exclusions and per-surface checks do not enforce a merge-base allowance across the app or catch every runtime error. Old copy must shrink without forcing the parked screens to be rewritten in this issue.

## What to build
Add the complete plan §4.2 table and barred list to `docs/glossary.md`, reconcile older conflicting guidance, and preserve unrelated definitions. Keep **Post**, **Series**, **Part**, **Source**, **Passage**, **Outline**, **Account**, **You post**, **Boost**, **Voice**, **Check** as the product words. Do not accidentally bar “post” or “series”. Both the table's internal replacements and the additional barred words are enforced.

Add one shared matcher/source of vocabulary truth, `lib/publishingVocabulary.ts`; have `e2e/test-support/publishingWords.ts` use it so existing setup/review tests retain their scope. Add `scripts/check-vocabulary.ts`, `verification/vocabulary-baseline.json`, `npm run check:vocabulary` and a PR step in `.github/workflows/test.yml`. Static fixtures live in `scripts/__tests__/fixtures/vocabulary-guard/`; comparison tests in `scripts/__tests__/vocabulary-guard.test.ts` use temporary Git repositories.

- Scan readable application copy in `app/`, `components/`, and imported copy/label/error maps in `lib/` and `convex/` that reach the interface. Include JSX text, string props, accessible names, labels/options/placeholders, notices, toasts and error mappings. Inspect static strings in templates/conditionals; report unresolved copy paths for review and cover them in rendered checks. Do not scan all backend identifiers or error strings as if they are necessarily shown.
- Match whole words/phrases, case-insensitively, with whitespace and punctuation boundaries. Include ordinary plurals of the listed nouns (items, campaigns, entries, corpora, excerpts, etc.) explicitly; do not rely on substring matching or indiscriminate stemming. Overlapping “corpus”/“corpus version” is one occurrence using the longest match. “Campaign” fails; “campaigning”, a variable named `campaignId`, URLs and a user's quoted campaign title do not.
- Exclude identifiers, URLs and precisely identified authored/source content nodes or interpolation values. Never exempt a whole panel containing a source or delete arbitrary matching text from surrounding UI copy. A user title containing “provider” must not mask a nearby application error containing “provider”. Attributes carrying ids/test hooks are not accessible names.
- The only diagnostic-copy exception is content inside a **How to fix** disclosure in Settings. An ordinary Details disclosure, a matching string elsewhere, or a user-authored heading is insufficient. Cover closed and open disclosure states. Keys/secrets remain forbidden regardless of vocabulary exceptions.
- A rendered Playwright check inspects visible text and accessible names, including errors arriving after requests, selections, save/attach failures and scheduling refusals. Extend the existing helper rather than make a second incompatible barred list. Inject invented failures; test that mapped product copy passes and an unmapped **Provider payload failed** fails. The first-batch setup and schedule-review surfaces stay at zero; do not weaken their tests or widen their scope to every old page (§17).

**Baseline contract.** Per-file known occurrences, not only an app-wide number, include enough context to detect a changed/new occurrence. Initial adoption measures the merge-base tree, commits its measured allowance and refuses additions in its own PR. Later checks compare the actual PR-target merge base using that base's allowance; changing the head baseline cannot increase it. New files start at zero, missing base fails explicitly, parked UX-60 (#283) files keep only their existing allowance. Decreases ratchet down. A declared split/rename may transfer occurrences from named donors to recipients with proof of removal and no total rise; it cannot fund unrelated new copy. Reuse UX-09a's comparison helper if already present, but this issue must work independently. Screen rewrites bring their files to zero; pure extraction uses the transfer rule. Runtime fixtures enumerate grandfathered copy by surface/state and occurrence, so a global numeric allowance cannot hide a new error on another screen.

Use `scripts/guard-comparison-base.mjs` for both guards. The first issue to land creates it. Serialize the edits to `package.json` and `.github/workflows/test.yml`. In job `verify`, fetch the PR base SHA from the event and compare the target merge base to the head SHA. On pushes to main compare the event’s before and after SHAs directly. For a manual run use an explicit comparison SHA. Fail on missing history. Preserve the existing workflow filters. Existing occurrences in files touched by UX-04 or UX-05 can remain within their recorded allowances. New occurrences are forbidden.

## Acceptance criteria
- [ ] Exercise push, manual and PR comparison paths including the existing non-main release target. Test a grandfathered file edit that holds its allowance steady.
- [ ] Glossary and shared list contain every §4.2 replacement and barred word, with matching preferred labels; tests fail if either diverges. Existing setup/review copy checks still cover only their intended new controls.
- [ ] Fixtures cover upper/lower case, plural forms, hyphenated dry-run, punctuation, multiline phrases, JSX/labels/options/title/alt/placeholder, mapped backend errors, template strings, URLs and identifiers. Ordinary words containing a barred substring pass.
- [ ] An authored source/title containing barred words passes only for that content. Adjacent product instructions, a label on the same panel and a runtime error still fail. Hidden diagnostics fail when opened unless they are inside the authorized Settings How to fix disclosure.
- [ ] Git fixtures prove initial adoption cannot add copy, head allowance increases fail, new files start at zero, decreases persist, missing base fails, and valid extraction works while duplicate/unrelated transfers fail. Test a PR targeting a branch other than main.
- [ ] Add `e2e/vocabulary-guard.spec.ts` with invented states in `e2e/test-support/fixtures/vocabularyGuard.fixture.ts`; verify visible and accessible error copy after an async failure, including a controlled negative fixture that makes the matcher fail. Use the existing sync fixture registry, not real services. Existing `e2e/schedule-review.spec.ts`, `series-setup.spec.ts` and `t2-first-series.spec.ts` remain strict.
- [ ] A PR adding one barred product word fails locally and in CI even if it edits the baseline. No bulk screen rewrite or backend renaming is needed to land the guard; every newly introduced UI string is zero.

## Out of scope
Domain renaming, storage/status changes, censoring source or authored text, rewriting all historic copy, design-token checks (UX-09a), and cleanup assigned to UX-56a/b/c or UX-60 (#283). No exception for every error or every Details disclosure.

## Depends on
UX-14 (#258). UX-09a (#288) is not a dependency; use separate baselines and coordinate any shared comparison-helper edit. Preserve the scoped publishing-copy checks introduced by UX-45 (#279), UX-19b (#281) and amended by plan §17.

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
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §5 (guard 2 and comparison rules), §10, §15 (slicing), §17. Those sections are normative.
