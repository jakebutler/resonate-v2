# UX-25a · Accounts: model, access, resolver

## Parent
#247 — Publishing UX overhaul. This is **UX-25a**, in M6 — Accounts and settings.

## Why
The integrated route contract exists in `lib/publishRoute.ts`. `convex/bufferDestinations.ts` now owns `serverRoute`, `readPublishRoute` and post-aware `refreshContext`. An account-bearing input is deliberately refused. Build the account model behind this contract without enabling any existing send, refresh, reservation or batch path early.

## What to build

**Model and names.** Add `publishingAccounts` in `convex/schema.ts` and server functions in `convex/publishingAccounts.ts`. Each account has `userId`, `label`, `channelId`, `kind` (`page` or `profile`), `delivery` (`buffer` or `manual`), `enabled`, `allowedBrandIds`, `usualForBrandIds`, `revision`, timestamps, and optional `profileUrl`, `organizationId`, `bufferChannelId`. Buffer accounts require LinkedIn and both physical ids. Manual accounts have neither physical id. Labels must be trimmed, nonempty and at most 120 characters; Buffer profile links use `safeLinkedInUrl`. Reject duplicate/unknown brand ids and an empty allowed-brand set. No credentials belong in this table. Manual is representable but cannot be created or selected until UX-30a.

Use `destinationIdentity({ organizationId, channelId: bufferChannelId })` from `lib/bufferContracts.ts`, which already returns a JSON tuple. Labels, handles and concatenated strings are not identity. Within one owner there is at most one Buffer account per physical tuple, even if disabled; several brands can use that row. Same channel id in another organisation is a different tuple. Physical ids, channel and delivery are not editable through this release's metadata mutation. To point elsewhere, create another account. Do not delete account rows referenced by history.

**Access and metadata.** Provide `listForBrand({ brandId, includeDisabled? })`, `getAccount({ brandId, accountId })`, `updateAccount({ accountId, expectedRevision, expectedDefaultsDigest, label, profileUrl?, enabled, allowedBrandIds, usualForBrandIds })`, and internal `requireAccountForPost(...)`. Reads check signed-in ownership and brand access; disabled records can still be read for a post's history. Listing disabled management choices requires the management grant. Choices for a new post contain only enabled accounts allowed for its brand and channel.

Every management write checks editor access and `requireGrant(ctx, userId, "accounts:manage", brandId)` for the union of old and proposed allowed/usual brands, before writes. A self-assigned workspace owner role is insufficient. Usual brands must be a subset of allowed brands on an enabled account. Setting a new usual account atomically removes that brand from the previous usual row for the same owner/channel, retaining its other defaults. Include displaced rows in the affected-brand grant check and revision validation. `listForBrand`/`getAccount` return `defaultsDigest` for the affected usual-account assignments and their revisions; `updateAccount` compares `expectedDefaultsDigest` before displacing any row. A concurrent default change refuses instead of overwriting it. At most one usual account may exist per owner, brand and channel. Disabling requires clearing its usual-brand choices in the same mutation. A revision mismatch refuses without writes. Revocation, disablement and brand removal stop future use; they never erase attempts, receipts or allocations. This issue creates no public arbitrary-id account insertion endpoint; UX-25b and UX-26a own verified creation.

**Resolver seam.** Extend the pure `resolvePublishRoute` input with a server-loaded account and explicit `accountSelection: "unassigned"` support. This marker is not stored on posts until UX-26c. Its three cases are:

| Stored selection | Result |
|---|---|
| No account id and no explicit marker | Existing `brand-route` or `unassigned`, using the effective mapping exactly as today. Never consult a usual account. |
| Account id | `kind: "account"`, carrying the id, revision, delivery and verified physical tuple when valid. Missing, foreign, disabled, brand-disallowed or wrong-channel accounts stay blocked account routes with a reason; never fall through. |
| Explicit unassigned marker, no id | `kind: "unassigned"`, even for a mapped brand. An id plus the marker is invalid. |

The server loads owned records and checks brand access; a browser-supplied account object confers no authority. A successful choice or send also requires current editor access. Extend `readPublishRoute` without sharing one brand's cached evidence across accounts. Keep `routeRefusal` and all current consumers refusing account delivery with `ACCOUNTS_NOT_READY` until their owning later issue. Preserve the brand's voice, content ownership and series membership.

## Acceptance criteria
- [ ] Table tests cover all three route cases, override mappings, explicit unassigned on a mapped brand, conflicting selection fields, and each invalid-account trigger. No invalid case resolves to a brand route.
- [ ] A different owner, viewer, missing/revoked grant, stale revision, or grant for only one of two affected brands cannot manage an account. Use `convex/__tests__/helpers/grantContract.ts`; assert no account, audit or post writes.
- [ ] Concurrent attempts to set two usual accounts leave at most one; adding an existing physical tuple cannot create a second row. Test tuples `['a:b','c']` and `['a','b:c']`, and the same channel id in different organisations.
- [ ] Disabling an account or removing a permitted brand blocks a synthetic account selection and retains all delivery history. A physical-id edit is refused, including after a post has used it.
- [ ] Metadata edits change no existing post, intent, approval, reservation, claim or receipt. A legacy post keeps its brand route when a usual account is added or changed.
- [ ] Existing route, readiness, send, queue and recovery regressions pass. Synthetic account inputs are still refused before provider calls by all paths not yet enabled.

## Out of scope
- Creating accounts from configuration or Buffer; adding account fields to stored posts or series; account pickers; manual delivery; enabling sending.

## Depends on
- UX-19c (#280), including the integrated recovery functions it protects.
- UX-67 (#251), for grants; UX-69 (#270), for the existing shared route contract.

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
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.5–4.6, §7 (A14), §8 (M6), §10, §16 (R1, R9), §17. Those sections are normative.
