# UX-26b · By account: capacity and reservations

## Parent
#247 — Publishing UX overhaul. This is **UX-26b**, in M6 — Accounts and settings.

## Why
The integrated code already has organisation and destination guards in `convex/queueDispatch.ts`, reservations by physical identity, and uncertainty holds in `convex/queuePlanning.ts`. Account scoping must retain those shared limits. An account id is a routing choice, not a separate supply of queue slots.

## What to build

**Shared capacity.** Extend `queueCapacity`, `buildQueuePlan`, `reserve`, `release` and `consumeReservation` in `convex/queuePlanning.ts`, and `dispatchCapacity`, `releasePin`, `allocateDispatch`, `reconcileAllocation` and `reviewReservationsHold` in `convex/queueDispatch.ts`. Use UX-26a's account evidence for an account route and unchanged brand evidence for a legacy route. Save optional account id/revision and delivery on relevant reservations, claims and pins; existing rows without these fields remain valid legacy evidence. New account rows must be Buffer LinkedIn routes with a valid tuple. Manual, invalid and explicit unassigned routes cannot reserve Buffer capacity.

Use the existing JSON-tuple `destinationIdentity` consistently for channel identity. The same physical tuple shares counts across brands, all owners’ reservations, allocations and claims without exposing any other owner’s details, and legacy/account routes. Different channels in one organisation still share the organisation ceiling. The same channel-id string in different organisations shares neither channel capacity nor daily limits. Reconcile by the original allocation/attempt, never the account's current metadata or a post's current default.

**Atomic decisions.** Reserving a slot and claiming a send each re-read complete evidence and participate in the existing organisation and physical-channel transaction guards. The last slot cannot be allocated twice by two accounts, brands, reservations or dispatches. Exclude a post's own valid reservation once, and consume it only with the matching accepted receipt. Count an unresolved allocation even if the account is disabled; count a provider receipt and its reflected claim/reservation only once. Releasing one reservation cannot release another post's or another tuple's slot. A local reservation reserves no remote Buffer slot.

The organisation ceiling is only the current complete provider observation, never `queueConstraints.organizationLimit`, an account setting or a cached plan. Retain five-minute count freshness, fifteen-minute destination freshness, current channel-limit confirmation, optional daily limits, future exact schedule checks and bounded-read refusal. Unattributed pending/ambiguous legacy attempts keep the conservative hold. Truncated evidence cannot yield free capacity. Conflicting current observations of one organisation’s ceiling or queue set require a common refreshed observation before allocation; never choose the more generous account snapshot. Share aggregate usage without leaking another brand's posts.

**Planning and pins.** A selected account's plan includes only that routing group, and a legacy plan includes only legacy posts. The returned projection accounts for all allocations on the physical destination and organisation, not just the filtered rows. A reservation, changed observation, limit revision, account revision/permission, payload, schedule or article evidence change invalidates the relevant pin. This issue supplies per-route calculations for UX-26d; it does not treat independently computed account projections as additive when their organisation is shared.

**Rollout.** Test account-backed posts through internal fixtures. Do not add public post assignment, create account attempts or relax the send/batch refusal before UX-26c/26d. Account reservations are internal-fixture only until UX-26c activates stored account choices; production creation still writes none at this layer.

## Acceptance criteria
- [ ] Race two reservations for the last free channel slot, two dispatch allocations, and one of each. Exactly one wins; the loser changes no approval, attempt, claim or reservation. Repeat with two owners on the same channel. Run the same races on different channels with one remaining organisation slot.
- [ ] Two brands on one account and a legacy/account pair on one physical tuple share capacity. One brand on two accounts shares only the relevant organisation limit. Identical channel ids in different organisations and delimiter-bearing tuples do not collide.
- [ ] A post's own reservation is not double charged; a matching receipt consumes it once. Replayed results/releases do not change counts or another allocation. Published, cancelled and uncertain outcomes retain the existing distinct allocation rules.
- [ ] Disabled/disallowed/manual/unassigned account requests, wrong-owner releases, stale evidence, absent live organisation limit, malformed limits and bounded-read overflow refuse without unauthorized writes. Operator organisation limits cannot turn an unknown projection into available capacity.
- [ ] Missing allocation attribution in legacy pending history holds capacity; a known allocation in another organisation does not hold this one. A receipt reflected in the current queue is counted once with its claim.
- [ ] Changing a reservation, evidence version, account eligibility or limit invalidates the pin. Existing no-account queue, daily-limit, reservation and recovery regressions pass unchanged in meaning.

## Out of scope
- Enabling account sends or new post assignment; mixed batch preparation/execution; Queue interface changes; changing the provider's queue.

## Depends on
- UX-26a (#305).
- UX-61 (#249), UX-17a (#261) and UX-19c (#280), for dispatch evidence, immutable in-flight posts and recovery; keep their protections.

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
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §3.5, §4.5–4.6, §8 (M6), §10, §16 (R9, F3), §17. Those sections are normative.
