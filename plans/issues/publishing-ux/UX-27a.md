# UX-27a · Connections: manage accounts

## Parent
#247 — Publishing UX overhaul. This is **UX-27a**, in M6 — Accounts and settings.

## Why
`components/BufferDestinationPanel.tsx` currently lists a connection per brand and shows physical identifiers. Accounts belong on the Settings page as distinct places to publish, with brands kept separate. The account model and its authorization belong to UX-25a; this issue exposes those operations without adding another account resolver or changing posts.

## What to build
Build the Accounts section of `/settings/connections` on the Settings frame from UX-10 and the shared primitives. Use `convex/publishingAccounts.ts` `listForBrand`, `getAccount` and `updateAccount` from UX-25a. Deduplicate accounts across the user's accessible brands; never infer identity from matching labels. Read only authorized data. The model is `publishingAccounts`: `userId`, `label`, `channelId`, `kind` (`page`/`profile`), `delivery` (`buffer`/`manual`), `enabled`, `allowedBrandIds`, `usualForBrandIds`, optional `organizationId`, `bufferChannelId`, `profileUrl`.

For each Buffer account show its label, LinkedIn page/profile, allowed brands, which brands use it as their usual account, and a safe profile link if known. Allow editing label, allowed brands, usual-for-brand selection and enabled state through `updateAccount`. Pass `expectedRevision` and `expectedDefaultsDigest` from `listForBrand` or `getAccount` to `updateAccount`. Test a concurrent change to the displaced usual account. Use its validation and `accounts:manage` grant for every affected brand, including removals and a displaced usual account; hiding a control is not authorization. A self-created owner role is insufficient. Do not add an app grant editor. A user with read access but no grant can view authorized account labels and a clear explanation of the restricted controls.

Changing the usual account affects future creation only. Existing posts and series keep their saved account or their original no-account route. A brand has at most one enabled, allowed usual account for a given channel; the server updates the choice atomically. Disabled/disallowed accounts remain visible to authorized readers with the problem stated, but cannot become a usual account. The account's physical identity and delivery type are not editable here. Do not delete or retarget a used account; disabling it retains all history and leaves cancellation/status recovery on the original identity.

Keep pending edits when a request fails. Show field validation, saving, saved and stale/denied results in place. On a changed or revoked account, reload authorized data and ask the person to review it; never overwrite a newer account with stale local edits. A no-op save has no side effects. Display “Changing the usual account applies to new posts. Existing posts keep their account.” Show “You need permission to manage accounts for this brand” when appropriate, without revealing other users' grants or hidden brands. Do not display raw account, organisation or channel ids in ordinary copy, Details or errors.

Empty state: “No accounts added yet”, with “Add account” leading to UX-27b's Buffer discovery once available. Before UX-27b lands, show “Ask the person who manages this app to add accounts.” with no link or button. UX-25b owns `previewAccountInventory` and `createConfiguredAccounts`; this issue does not duplicate inventory or create accounts itself. Manual account creation and its action arrive in UX-30a, not here.

## Acceptance criteria
- [ ] Fixture: one brand with two accounts; two brands sharing one physical account; duplicate labels with different identities; no accounts; disabled and disallowed saved accounts. Rows are distinct by saved account identity and access-scoped, not guessed by label or brand.
- [ ] Edit label, allowed brands, usual account and enabled state through the named API. Verify server validation, grant checks for all affected brands, stale save, failed save and no-op. Direct forged mutations are denied without writes for viewer, wrong owner, missing/revoked grant and a grant for only one of two affected brands.
- [ ] Concurrent changes cannot leave two usual accounts for one brand/channel. Disabling or removing a usual brand follows UX-25a validation atomically; no hidden fallback selects another account.
- [ ] Changing the usual account or labels leaves existing posts, series, destination reviews, approvals, claims, reservations, attempts and service identities unchanged. A no-account post retains its brand route; an explicitly unassigned post stays unassigned.
- [ ] Attempt to change physical identity/delivery through submitted extra fields is refused by UX-25a without partial updates. Used or disabled accounts retain original receipt lookup for cancel/status/recovery.
- [ ] At 1360px and 390px, labels, permitted brands, restricted state, pending save, empty and error states are readable; fields have names, keyboard order and announced results. No key or raw internal identity is rendered.
- [ ] Add account-management fixtures under `e2e/test-support/fixtures/` using the registry pattern. Extend server grant tests with `expectGrantEnforced` from `convex/__tests__/helpers/grantContract.ts` and add component tests for the page; no live discovery or send occurs.

## Out of scope
- Account model/resolver, configuration inventory, discovery/add, verification, plan limits and first-comment controls (UX-25a, UX-25b, UX-26a, UX-27b).
- Post/series account selection, manual account creation, removing the old rail and any sending behaviour.

## Depends on
- UX-10 (#290): Settings frame and working `/settings/connections` route.
- UX-25b (#304) (after UX-25a (#303)): configured accounts and the named account APIs; UX-67 (#251) supplies the server-held grant.
- UX-27b follows this section for status, discovery and Details. Do not gate this management section on the later send/picker work.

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
- Add table tests for each rule changed and a regression proving an existing post without an account keeps its route and behaviour. Use invented fixtures and mocked network calls; offline results never prove live delivery.

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.1, §4.2, §4.6, §5, §10, §17. Those sections are normative.
