# UX-28c · Connections: services

## Parent
#247 — Publishing UX overhaul. This is **UX-28c**, in M6 — Accounts and settings.

## Why
T4 asks for one page that says what works, what does not, when it was verified and what to do. The current `SocialConnectionsPanel` merges three web checks and renders setup-variable diagnostics in ordinary copy. It cannot explain a database-only Firecrawl failure, distinguish access from sending, or report email as not yet built.

## What to build
On `/settings/connections`, below the account rows from UX-27b, render capability results from UX-28a and UX-28b. Replace the old one-light-per-key card. Group by GitHub, Buffer, Drafting, Email, Firecrawl and Reddit, with each operation and runtime named in ordinary words where they differ. GitHub source reading, article PR creation (web and database), and PR date updates stay separate. Buffer finding accounts and sending stay separate. Drafting on the web and database stays separate. Reddit health never claims publish support.

Each row shows setup separately from its latest check: Not set up, Not checked, Verified at [local date/time], Needs attention, or Check unavailable, with a reason and next action. Failed checks may show “Last worked [time]” as historical evidence, never a current Connected light. Show times with timezone and a usable absolute time; do not invent a verification time from page load or key presence. During a check retain the prior result visibly dated; disable only the relevant action. Network failure on one runtime leaves other rows and the account list usable. Reload restores retained scoped results or honestly says Not checked; it never manufactures a pass.

“Check now” invokes just that row's safe test. Explain unsupported verification honestly. Email says “Email sending is not available yet” until UX-32b; reserve its eventual “Send me a test” action for that issue. No page load runs a test, no check sends/generates/crawls/imports, and no diagnostic result removes a publishing blocker. Respect server-returned backoff and permission decisions. A person without the necessary permission sees a clear restricted action, never an editable grant.

Use `environmentKind` for the instructions. For unknown environments ask the operator to identify the database connected to this site. Keep service settings inside the Settings **How to fix** exception. For `validation-not-approved`, explain separately that an authorized operator must approve database read-only checks via `LIVE_PROVIDER_VALIDATION_APPROVED` and then choose Check now. Approval alone does not enable crawling or sending. Test both refusal codes.

**Actionable Firecrawl help.** Ordinary copy: “Firecrawl is not set up on the database server. Add its key there, then check again.” The How to fix disclosure says: “For local development run `npx convex dashboard`. For the hosted database connected to this site open the matching Convex dashboard. Choose Settings → Environment Variables. Add or replace FIRECRAWL_API_KEY with your Firecrawl key and save. Return here and choose Check now. Setting this only in Vercel will not fix site crawling, competitor suggestions or keyword research.” For local use name the development database environment; for hosted use name the database environment connected to that app, without printing its raw deployment id or URL. If the user cannot identify it, offer “Ask the person who manages this app to update the database settings.” Do not guess production from a URL fragment. Settings names occur only inside How to fix. Feature switches and validation approval are described separately; do not instruct people to enable paid work or sending just to make a check pass.

Provide equivalent help for a rejected key, expired access, permissions, throttling, missing setup and unavailable tests, pointing to the runtime in the result. No key input, command containing a key, raw service response, internal identity or grant editor. Display friendly account labels/profile links only through authorized data. No raw organisation/channel/deployment ids in page, Details, screenshots or errors.

Correct the environment table and affected failure instructions in `docs/ops-runbook.md`: web Pioneer drafting; database Cortex/OpenAI series drafting; web GitHub ordinary PR creation; database GitHub visual export/date sync; separate database read-only GitHub source token; database Buffer sending/discovery; database Firecrawl and its separate feature switches; web Zernio health; email not yet implemented until UX-32b. Correct “future LinkedIn submission” and move `BUFFER_API_KEY` from the Vercel-only guidance to the database server. Do not rewrite unrelated runbook sections or claim historical validation is current proof.

## Acceptance criteria
- [ ] T4 journey `e2e/t4-connections.spec.ts`, on the mocked backend at 1360px and 390px, opens Settings → Connections and locates every account and service operation, setup, verification time, reason and next action without leaving the page.
- [ ] Shared fixture covers empty accounts, unavailable runtime, never checked, historical pass followed by failure, rejected key, denied check, unsupported test, active backoff and partial service success. Account controls remain usable when the web checks fail and vice versa.
- [ ] Central regression: web Firecrawl key present/database absent shows database Not set up and the exact help above. Reverse the configuration and prove no web failure falsely blocks the database capability. Buffer and drafting runtime differences behave likewise.
- [ ] Clicking one Check now calls only its selected safe check; repeated clicks while pending or backing off do not duplicate it. Keyboard focus and status announcements survive completion/failure; long labels/help wrap at 390px.
- [ ] No test opens a PR, sends a post/email, generates text, crawls or imports. A successful check leaves reviewed identities, durable recovery, capacity, approvals, attempts and send permissions unchanged.
- [ ] Render upstream secret-looking errors in fixtures and assert no secret/raw identifier appears anywhere, including disclosures and accessible names. Copy guard permits setting names only in How to fix.
- [ ] Runbook table matches named integrated consumers and explicitly distinguishes setup, read-only permission checks and actual delivery proof. PR screenshots include empty, error, restricted and runtime-mismatch states.

## Out of scope
- Email implementation/test delivery (UX-32b), live proof, account management APIs, key entry/storage and changes to source or sending permissions.
- Removing still-needed calendar rail controls (UX-15b).

## Depends on
- UX-10 (#290): Settings route/layout; UX-27b (#311): account rows and Details.
- UX-28a (#312) and UX-28b (#313): safe capability contract, checks and reusable fixtures.
- UX-67 (#251): grants remain authoritative. No dependency on UX-32b: show its unavailable state now, avoiding a cycle.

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
- Add table tests for each rule changed and a regression proving an existing post without an account keeps its route and behaviour. Use invented fixtures and mocked network calls; offline results never prove a live send or delivered email.

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.1, §4.2, §4.6, §5, §10, §17. Those sections are normative.
