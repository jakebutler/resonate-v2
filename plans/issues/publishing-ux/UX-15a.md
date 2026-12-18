# UX-15a · Calendar on the new model

## Parent
#247 — Publishing UX overhaul. This is **UX-15a**, in M5 — Calendar, editor and navigation.

## Why
The integrated calendar is now `components/publishing/PublishingCalendar.tsx`, with state in `useCalendarState.ts`, date helpers in `calendarView.ts` and filters in `PublishingFilters.tsx`. It still has month/week controls, six summary counters, raw approval/service badges and tiny day dots. Unscheduled drafts are a section beneath the grid. There is no independent weekly work query. UX-01 (#248) already fixed today's anchor and hidden-post lookup; UX-02 (#253) already creates a draft from a day. Keep those behaviours.

## What to build
**Calendar and filters.** Replace the six counters with one “Needs you” line. Use the primitives from UX-07c and the single status function from UX-13. One horizontal filter bar has brand, channel, status and series. Defaults include everything except cancelled. “Show cancelled” includes removed posts through the shared Cancelled status. An empty selection means no matches, never all records. Keep Reset filters, unavailable-series feedback and the existing `?postId=`/`?seriesId=` entry paths. An open post remains open if filters hide it, with the existing notice and `publishing.getCalendarItem` lookup.

Each post has a two-line chip: channel and title; time, shared status and the account label when it differs from the brand's usual one. Read route evidence through UX-69 (#270); do not infer or assign an account. A post without an account keeps its brand route. No raw ids on chips. Overflow opens a list of every post for that day, rather than leaving “+N more” inert. Every chip and day “+” opens/creates the exact post, keeping UX-02's access/default rules.

**Views.** Month, Week, List and Unscheduled. List is a chronological agenda for the anchor month; Previous/Next move a month. Week moves seven days. Month and List use the same anchor month. Unscheduled lists every matching ordinary calendar post without a date, independent of the anchor; it does not include sequence parts marked `placement: "unplaced"`. Below 768px choose List on first entry; at wider widths choose Month. An explicit choice survives resizing during the visit. Loading, empty calendar, empty filter result, unavailable series and query error each have distinct feedback and a useful action. A failed query never says there is no work.

**Time.** Show the IANA display timezone. Today, week boundaries and the current-week query use that zone, not UTC or the viewed month. Weeks run Sunday 00:00 through the following Sunday, exclusive. For a post with an exact valid time, group and sort by its instant converted to the display zone; show that zone with its displayed time, and retain the stored local time and zone in the editor/review. A date-only planned post stays on its stored date, labelled “Time not set”; no fabricated midnight. Missing or invalid schedules remain visible with a correction action and never become eligible to send. Display changes write no schedule fields. Recompute Today and the weekly line at local midnight, including daylight-saving changes.

**Independent work query.** Add `publishing.getWeeklyNeedsYou({ timezone, cursor? })`, authenticated and restricted to accessible posts. It ignores calendar filters and anchor. Include current-week posts awaiting review (unapproved, unsent dated posts), posts that did not go out or need attention according to UX-13, and due “You post” work when that delivery contract exists. Include undated ordinary posts awaiting review or needing attention, identified as “No date”. Exclude cancelled, test-only successes, already published posts and unplaced setup parts. An item in several categories appears once, with Needs attention before You post before Awaiting review. Sort dated work by displayed date/time, then undated work, breaking ties by post id. Use bounded pages and expose continuation; neither silently truncate the work nor announce a complete count from a partial page. Do not create reminders or manual-delivery records here. Every item opens by id even when hidden by filters. Keep the current week's label when the calendar pages elsewhere.

**Reachability and fixtures.** Move filter controls only. Keep service checks, destination refresh, first-comment evidence, body-link choice and queue recovery reachable in the existing auxiliary area until UX-15b supplies their replacements. Add `e2e/t3-weekly-attention.spec.ts`, using invented posts and the offline authenticated fixture. Extend the existing dashboard and series URL tests; do not duplicate creation or status-rule tests owned by UX-01/02/13.

Until UX-32a stores a preference, pass `Intl.DateTimeFormat().resolvedOptions().timeZone` to `getWeeklyNeedsYou`. Validate the zone on the server and calculate week boundaries in that zone.

## Acceptance criteria
- [ ] Use a non-UTC browser zone with a local Sunday that is already Monday UTC. Check both the exact post and series deep links.
- [ ] At 1360px Month opens on today; at 390px List does. Today is marked. A reactive status update never moves the anchor. Explicit Week survives a resize.
- [ ] Month, Week, List and Unscheduled show the same eligible records and statuses; day overflow makes the fourth and later posts reachable. A date-less ordinary draft appears only in Unscheduled; an unplaced sequence part appears in neither view nor weekly work.
- [ ] Each filter and reset works; zero selected brands gives zero matches. A hidden post opened through Needs you or `?postId=` remains editable without changing filters or anchor.
- [ ] With the clock frozen, weekly work includes one item per relevant post and undated review work, excludes cancelled/published/test-only records, and is unchanged by paging or filtering. Inaccessible records are absent. A multi-page fixture can reach every item and shows no false total.
- [ ] Zone tests cover UTC midnight while Los Angeles is still yesterday, a Tokyo post whose displayed date differs, both daylight-saving transitions, Sunday boundaries and local midnight rollover. Viewing a different zone causes no mutation.
- [ ] Invalid or incomplete times stay visible and cannot acquire a fabricated schedule. Stored timezone survives open/close and review.
- [ ] Every phone chip, day add, overflow and navigation control has an independently clickable area at least 44 by 44 CSS pixels; areas do not overlap. Keyboard users can open each post and return focus.
- [ ] T3 runs offline at both widths: weekly line is visible without a click, hidden-filter and undated items open by id, and empty/error states have the promised actions. Creation retains UX-02's focused text field.
- [ ] Existing auxiliary safety controls remain reachable, and a post without an account still takes its existing route.

## Out of scope
- Editor layout/autosave (UX-16/17b), navigation (UX-10/22), account assignment (UX-29b), reminder generation and new delivery types.
- Replacing auxiliary service controls (UX-15b), changing status precedence (UX-13), sending or approval rules.

## Depends on
- UX-07c (#286) and UX-13 (#294).
- UX-19b (#281), after UX-14 (#258), UX-01 (#248) and UX-02 (#253).
- UX-69 (#270) supplies the route contract; UX-35b (#266) supplies unplaced exclusion. Preserve those integrated contracts.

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
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.1–§4.4, §5, §8 (M5), §9, §10, §17. Those sections are normative.
