# UX-09a · Design guard

## Parent
#247 — Publishing UX overhaul. This is **UX-09a**, in M2 — Design foundations.

## Why
`components/ui/__tests__/Tokens.test.tsx` already guards UI primitive tokens, but screens can still add hard-coded colours, sizes and raw controls. The publishing panel has already been split into `components/publishing/`; a guard written around the old monolith would miss the current files. Plan §5 requires a measured allowance that can shrink and can move during extraction, but cannot grow.

## What to build
Add `scripts/check-design.ts`, committed per-file baseline `verification/design-baseline.json`, fixture tests in `scripts/__tests__/design-guard.test.ts` and invented inputs in `scripts/__tests__/fixtures/design-guard/`. Add `npm run check:design`, run it in `.github/workflows/test.yml` on pull requests, and document local invocation and the split procedure in `DESIGN.md`. Tests run offline using temporary Git repositories; they never depend on the developer's current branch.

Scan production `.tsx`, `.ts` styling helpers and CSS under `app/` and `components/`. Count each occurrence by file and category, with source locations:
- Non-token colour and font-size utilities, including palette classes, hex/function literals, arbitrary colour/size values and legacy brand variables; responsive, state and dark variants do not hide them. Accept UX-06 `rs-*` colour/type tokens and their shadcn aliases. Font families follow the documented Geist rule.
- Arbitrary utilities except layout values (dimensions, position, spacing, grid/flex layout, breakpoints and transforms). Styling outside that enumerated layout allowlist is counted or explicitly reported for review, never silently allowed. Arbitrary typography and colour are never layout.
- Each inline `style` attribute and equivalent style object application; CSS declarations with non-token colour/type values. The normative `--rs-*` definitions in `app/globals.css` are token definitions, not violations. This exception is limited to those definitions; it cannot license literal declarations elsewhere. A computed gallery token swatch is reviewed styling, not an exemption for all gallery styles.
- Each opening native `button`, `input`, `select`, `textarea` JSX tag, including self-closing tags, once. Only this native-control category exempts tests, fixtures and `components/ui/`; colour/type/style categories continue to apply in primitives. Exclude non-shipping tests/fixtures from production styling counts, but exercise the scanner against them as input fixtures.

Read static class strings in JSX, `cn`, `cva`, object/variant maps and template literals, including locally resolvable alternatives. Comments and text content are not classes. Count a shared declaration once at its source, not once per caller. Report unresolved styling expressions separately with file/line and a narrow reviewed entry; adding unresolved styling cannot bypass the zero rule. Do not treat a parse failure as zero.

**Comparison contract.** Determine the actual merge base with the pull request target, not HEAD's parent or always `main`. Fetch enough history in CI. Missing base is an explicit failure (**Cannot compare design changes: merge base is unavailable.**), never a pass against an empty tree. Initial adoption measures the merge-base tree with the new scanner, commits that measured baseline and permits no net increase in its own PR. Later runs use the base's committed allowance and measured counts: an edited baseline in the PR cannot raise it; decreases become the new committed ceiling. A new file starts at zero. Parked UX-60 (#283) files retain their measured allowance, with no blanket directory exemption.

Per-file category allowances cannot be pooled across unrelated files. A declared extraction/rename may move existing violations from named donor files to named recipient files only: show source locations, verify donor reductions, and require each category's combined total not to rise. A split never permits a new colour category to be paid for by deleting a raw button. Declare transfers in `verification/design-baseline.json`; validate against both trees, not Git's rename guess alone. A rejected transfer fails with the relevant files and counts. After adoption, a screen issue brings the files it rewrites to zero; the PR documents rewritten files and the baseline records their zero ceiling. Pure moves/extractions use the transfer rule instead. UX-56a/b/c own the remaining cleanup.

Replace the narrower token test's scanner with this shared implementation while keeping its stricter zero assertion for `components/ui`. No assertion is weakened. Output is developer-facing: paths, category, old/new counts, examples and correction; no product UI is added.

Use `scripts/guard-comparison-base.mjs` for both guards. The first issue to land creates it. Serialize the edits to `package.json` and `.github/workflows/test.yml`. In job `verify`, fetch the PR base SHA from the event and compare the target merge base to the head SHA. On pushes to main compare the event’s before and after SHAs directly. For a manual run use an explicit comparison SHA. Fail on missing history. Preserve the existing workflow filters. Existing occurrences in files touched by UX-04 or UX-05 can remain within their recorded allowances. New occurrences are forbidden.

## Acceptance criteria
- [ ] Exercise push, manual and PR comparison paths including the existing non-main release target. Test a grandfathered file edit that holds its allowance steady.
- [ ] Fixtures detect JSX/cn/cva/template/variant-map violations, CSS equivalents, opacity/state variants, legacy variables, inline styles and unresolved expressions. Token classes and enumerated layout values pass; colour/type arbitrary values fail. A malformed file fails explicitly.
- [ ] Native opening tags count once; closing tags do not count. Primitives are exempt only from native-control counts. Tests and fixtures are excluded from shipping inventory and still test the scanner.
- [ ] Temporary-repository tests cover non-main PR targets, multiple intervening commits, missing/shallow history, baseline self-increase, new-file violations, lowered ceilings, deletion/reintroduction, parked files, valid extraction, over-budget extraction and unrelated-file pooling. The initial-adoption branch also fails if it adds drift over its merge base.
- [ ] A transfer cannot duplicate old violations, raise any category or conceal unresolved styling. Lowering another category does not pay for an increase.
- [ ] A deliberate new palette class in `components/publishing/PostDetail.tsx` or a primitive fails both the local command and PR job; removing it passes without regenerating an allowance. Baseline output is stable across file ordering and runs.
- [ ] Existing first-batch token/style tests still pass, including gallery examples and sheet overlays. No production screen or primitive is restyled just to land the guard. This issue's own new code starts at zero.
- [ ] `verification/publishing-ux.manifest.json` records the offline scanner and Git-comparison fixtures in UX-09a's block; CI enforces the guard in the same PR, not in a later cleanup ticket.

## Out of scope
Vocabulary (UX-09b), bulk restyling, screen rewrites, removal of old components (UX-56a/b/c, UX-60 #283), and regenerating higher allowances to make checks green.

## Depends on
UX-07a (#257) and UX-14 (#258), both already integrated here. UX-06 (#252) defines accepted tokens; follow the current token declarations and `DESIGN.md`. UX-07c (#286) is not a prerequisite: its additions must satisfy the guard when it lands. Coordinate baseline file ownership with UX-09b; each owns a separate baseline.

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
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §5 (guard 1 and comparison rules), §10, §15 (slicing), §17. Those sections are normative.
