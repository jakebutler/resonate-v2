# UX-25b · Accounts: inventory and creation

## Parent
#247 — Publishing UX overhaul. This is **UX-25b**, in M6 — Accounts and settings.

## Why
The effective LinkedIn mapping can replace the built-in defaults completely. Account creation must follow that mapping and saved verified physical identities, not a remembered brand list or a display-name guess. Existing posts must keep their current route.

## What to build

**Dry run.** Add `convex/accountInventory.ts`: `previewAccountInventory({ brandIds })` and `createConfiguredAccounts({ brandIds, expectedDigest })`. The preview is read-only: no provider calls, account writes, audits or post writes. Require signed-in ownership, editor access and the `accounts:manage` grant for every requested brand before reading its configuration or evidence. Reuse the effective mapping semantics of `resolvePublishRoute`; do not write a second mapping parser. Requesting an unknown, duplicate or unauthorized brand refuses the request.

Match each effective mapped channel name to its owner's saved `bufferDestinations` evidence. The integrated row is still keyed by user and brand. Require a routable LinkedIn channel, matching handle, nonempty organisation/channel ids, verified flags, fresh successful evidence and no `destinationHold`. Report `ready`, `already-added`, `shared`, `missing`, `ambiguous` or `conflict` per brand, with the fix in words. Bound the inventory; incomplete reads are not proof of uniqueness. Do not pick the first row when multiple records conflict. A brand omitted from an override is missing, even if a built-in mapping exists.

**Physical identity and defaults.** One verified tuple shared by several mapped brands becomes one account with those allowed brands, reported as shared. Distinct tuples with the same label remain distinct; several verified candidates for a single mapping are ambiguous. Duplicate existing account rows for one owner/tuple are a conflict. A verified account type must identify a page or profile; an unknown type is reported for correction, not guessed.

The preview includes a deterministic digest of the requested set, effective configuration, routability, evidence identities/versions/freshness inputs, existing matching accounts/revisions and usual-account assignments. Creation rechecks authorization, the complete inventory and the digest in one mutation, using current server time. If any requested row is unresolved, evidence expired, configuration changed or a usual account conflicts, write nothing. The fix is a new dry run. The caller never supplies authoritative destination facts.

For a clean preview, create missing Buffer accounts through UX-25a's shared invariants, reuse matching rows, and merge only explicitly requested allowed/usual brands. The initial label/profile link come from verified evidence. A brand with no usual account may take its unique matching account; never overwrite a different usual account, re-enable a disabled account or expand brands without the needed grants. Return the report and created/reused ids. A fresh repeated preview and apply changes nothing, including revisions and audits. Racing applies cannot create duplicates; a stale apply refuses cleanly. Writes are local account records and account audit entries only.

**Rollout.** This is an operator/server contract, without a new page or automatic startup job. Deploying it creates nothing. Accounts created here do not retarget any old post, and no post starts storing an account until UX-26c.

## Acceptance criteria
- [ ] Dry run on defaults, a complete override and a brand omitted from an override returns the expected rows and leaves the whole database unchanged; no provider request runs.
- [ ] Missing/stale/error evidence, non-routable channels, unknown account type, mismatched handle, conflicting saved rows and duplicate account tuples each report a specific blocker. Applying any such selected inventory writes nothing.
- [ ] Two mapped brands with the same verified tuple create one allowed/shared account; one brand with ambiguous tuples creates none. Delimiter-bearing ids and identical channel ids in different organisations remain distinct.
- [ ] Changing configuration, evidence, grant, account revision or usual assignment between preview and apply refuses without writes. Evidence expiring without any row update also refuses.
- [ ] Repeat a successful inventory/apply and race two applies. There is one row per tuple, no duplicated default and no extra audit on a no-op. A disabled account or conflicting usual account is never silently changed.
- [ ] Another user and a self-appointed owner without the exact grants cannot preview or apply. A grant removed for one requested brand aborts the entire apply.
- [ ] Existing posts, intents, series, approvals and sending behaviour are byte-for-byte unchanged after creation. No live service or production seed is required to test this issue.

## Out of scope
- Provider discovery and adding channels absent from configuration (UX-26a); Connections controls (UX-27a/27b); post assignment, backfill or sending.

## Depends on
- UX-25a (#303).
- UX-67 (#251) and UX-69 (#270), through UX-25a (#303).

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
- Add table tests for each rule touched and a regression proving an existing post without an account keeps its route and behaviour. Use invented fixtures and mocked services; offline checks do not prove live delivery.

## Routing
- Implement: **Astra 6.3**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.6, §7 (A2, A14), §8 (M6), §10, §16 (R1, R9), §17. Those sections are normative.
