# UX-26a · By account: lookups and discovery

## Parent
#247 — Publishing UX overhaul. This is **UX-26a**, in M6 — Accounts and settings.

## Why
`bufferDestinations`, `queueObservations` and `queuePlans` are currently read by user and brand. `bufferLive` already has separate brand and post refresh actions. Adding an account argument to a screen cannot safely reuse another account's last successful lookup.

## What to build

**Account-scoped evidence.** Extend `convex/bufferDestinations.ts` (`get`, `authorized`, `record`, `readPublishRoute`, `refreshContext`), `convex/queuePlanning.ts` (`record`, `plan`, `saveDryRun`, `lastPlan`, `confirmConstraint`), and `convex/bufferLive.ts`. Add optional `accountId` and suitable indexes on existing evidence/plan records. Destination records for an account are scoped by owner and account, rather than whichever brand refreshed last; observations, constraints and saved plans carry the physical identity. Preserve brand provenance and authorization. Legacy reads explicitly select rows without an account; account reads never borrow a brand row. Migrate no existing data. Extend the read paths of `seriesReview.packet` and `queueRelease.latest` to expose the account/route saved in each snapshot; never decorate a historic snapshot with another account’s current evidence. Until UX-26d, account rows remain held by their existing eligibility checks and do not become executable review rows.

`bufferDestinations.get` and queue plan queries accept `{ brandId, accountId? }` (with their existing optional post/series filters). A post id is authoritative; a supplied brand/account that disagrees is refused. Brand-only calls continue to mean the legacy brand route, never the brand's usual account. Public reads expose only accessible posts and settings; physical counts may include other brands without disclosing their titles, copy or identifiers.

Add `bufferLive.refreshAccountDestination({ brandId, accountId })` and `refreshAccountCapacity({ brandId, accountId })` for Connections. Reuse them through the existing post-aware refresh helpers once posts can carry accounts in UX-26c. Direct account management checks require ownership, editor access and `accounts:manage` for affected brands. Post preparation rechecks ownership, editor access and the brand's account permission; an account-management grant is not a new requirement for scheduling an already allowed post. Shared first-comment and plan-confirmation writes require management grants for every allowed brand they affect.

Use exact organisation/channel tuple matching in `resolveBufferLinkedInChannelId` for account reads. Preserve unique-name discovery for a legacy brand route. Invalidate a previous pass before each refresh; bind the response to account id, revision, tuple and refresh id. Starting another refresh, disabling the account, changing permissions or losing access makes an old response incapable of restoring a pass. A failed destination check stops the capacity check. Keep request budgets, global backoff, pagination limits and freshness rules.

**Discovery and addition.** In `convex/publishingAccounts.ts`, add `discoverBufferAccounts({ brandId })` and `addBufferAccount({ brandId, organizationId, bufferChannelId })`. Both need the exact management grant and editor access before any provider call; recheck before storing a result. Use `listBufferLinkedInChannels` and its bounded organisation discovery, not a new fetcher. Discovery returns verified page/profile candidates and whether each tuple already exists for this owner, including disabled rows. Malformed/incomplete discovery cannot authorize addition. Addition repeats current read-only discovery, requires exactly one matching tuple, and creates or returns the existing account under UX-25a's uniqueness rules. Caller-supplied ids choose a candidate; they are not evidence. New accounts allow the requested brand and do not replace an existing usual account. Adding another allowed brand to an existing shared row uses `updateAccount`, with grants for all affected brands.

**Limits and rollout.** The organisation queue ceiling comes only from the fresh complete `readBufferQueue` observation, as it does in current `queueCapacity`. The historical optional `queueConstraints.organizationLimit` is not a fallback. Keep the old argument compatible if needed but never make it authoritative. Only per-channel and optional daily limits are operator-confirmed. Account plan reads can show evidence, but must report account dispatch/reservation as not ready until UX-26b/26c. No account fields are written on posts or series, and no send is enabled here.

Deployment-wide Buffer discovery and channel diagnostics require `accounts:manage` for every mapped Buffer brand as well as the selected brand. Verify the full set on the server before a request and again before disclosing results or adding an account. Fail closed on unresolved mapping scope. Existing single-post checks keep their own access rules.

## Acceptance criteria
- [ ] With grants on one of two mapped brands, make zero discovery calls and expose no channel or mapping details. Revocation during discovery discards the response.
- [ ] One brand with two accounts and two brands sharing one account read the correct destination, observation and saved plan. No legacy brand result is reused for an account or vice versa; foreign ids and conflicting post arguments refuse.
- [ ] Exact-tuple discovery distinguishes duplicate names and the same channel id in different organisations. Incomplete discovery, unknown type or flags, missing/ambiguous tuples and forged addition ids create nothing. Racing additions produce one account.
- [ ] Missing/revoked grants and viewer or foreign ownership cause no discovery request or write. Revocation between provider read and persistence prevents addition. A scheduling editor need not manage account metadata to refresh an allowed post.
- [ ] Race refresh A and refresh B, then disable/remove permission or change revision before A returns. A cannot clear B's blocker or refresh another account. Failed destination lookup never starts capacity lookup or revives a previous pass.
- [ ] Missing organisation limit, incomplete pagination, stale observations and rate limiting keep capacity unknown even if an operator supplied an organisation limit previously. Confirming first-comment/channel limits for account A never changes B's tuple.
- [ ] Existing brand-only and post-aware refresh tests pass. Sends, claims, reservations and old batch reviews remain blocked for accounts; legacy no-account send and recovery behaviour is unchanged.

## Out of scope
- Capacity allocation and reservation activation (UX-26b); post assignment and sends (UX-26c); Connections interface (UX-27a/27b).

## Depends on
- UX-25b (#304).
- Existing UX-18a (#274), UX-18b (#276), UX-19c (#280) and UX-69 (#270) supply the readiness, refresh and recovery seams being extended.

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
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.5–4.6, §7 (A14), §8 (M6), §10, §16 (R9, F2), §17. Those sections are normative.
