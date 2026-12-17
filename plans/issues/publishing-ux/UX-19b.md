# UX-19b · Schedule review in the editor

## Parent
#247 — Publishing UX overhaul. This is **UX-19b**, in M4 — First series: scheduling part 1.

## Why
To send one LinkedIn post today he must find and press, in the right order: Approve (`components/PersistedPublishingPanel.tsx:1541-1550`, and again in the drawer at `2006-2016`), "Review this destination and schedule" in a separate panel (`components/BufferDestinationPanel.tsx:10-16`, shown at `PersistedPublishingPanel.tsx:1876`), then "Submit to Buffer" (`1551-1562`, `2017-2029`). A disabled button gives one reason in a tooltip. On success the message says "Queued in Buffer for LinkedIn; publication is still pending." whenever the server said `submitted` (`734-738`), which is not the same as scheduled.

UX-18a, UX-18b, UX-19a and UX-19c built the server side of one action. This issue puts it on the screen.

## What to build

**A. `components/publishing/ScheduleReview.tsx`.** One component, built from the primitives of UX-07b (Panel, List, Notice, Field, StatusPill). It takes a post id and whether the editor has unsaved changes. Its states:

| State | Shows |
|---|---|
| Unsaved changes | "Save your changes before scheduling." and a Save button. It calls no server function. |
| Checking | "Checking the account and its free slots…" while `prepareForPublish` runs |
| Blockers | Every `fail` and `unknown` check at once. Each row: the sentence, and one button from the check's `fix`. An `unknown` row reads as not known ("We could not check…"), never as a stated cause. A server setting's name appears only inside a "How to fix" disclosure. |
| Review | The exact text that will be sent, with hashtags, as plain text that keeps its line breaks; the first comment; the account; the date, time and timezone. Then **Confirm and schedule** and Cancel. |
| Confirming | The button is disabled and cannot be pressed twice. |
| Outcome | One of the rows of part C |

The review text is `preview` from `getPublishReadiness`; the component does not assemble text itself. Confirm calls `confirmAndSchedule({ postId, reviewed })` with the `reviewed` value it was given, unchanged.

**B. Both places a send can start from.** In `PersistedPublishingPanel.tsx`, for a LinkedIn post on the live path (`showLiveBuffer`, `1493`):

- The list row: one **Schedule…** button replaces Approve (`1541-1550`), "Submit to Buffer" (`1551-1562`) and "Retry" (`1640-1660`).
- The detail drawer: the same button replaces Approve (`2006-2016`), "Submit to Buffer" (`2017-2029`) and the note about a missing channel (`2031-2036`), which becomes a blocker row.
- Both open the same component with the same post. `handleSubmit` and `handleRetry` (`718-815`) lose their live branches.
- In the drawer, `BufferDestinationPanel` no longer shows its review button for such a post. Its refresh, its first-comment confirmation and its "link in the text" choice stay, and blocker buttons lead to them. Anywhere else that panel is shown, it is unchanged.
- "Cancel in Buffer" (`1575-1585`, `2051-2062`) stays, shown only while cancelling is possible, as today.

Untouched: articles (Approve and Open pull request, `1597-1617`), other channels, the Queue screens, and the test-mode controls (`showSimulate`, `1494-1496`).

**C. Outcomes.** One sentence for each `outcome` of UX-19a:

| `outcome` | Sentence | Then |
|---|---|---|
| `scheduled` | "Scheduled for <day, date, time, timezone> on <account>." | Panel closes on Done |
| `stale-review` | "This post changed after you reviewed it: <what changed>. Review it again." | Review again |
| `refused` | The blockers state | Fix buttons |
| `cancelled-before-send` | "Nothing was sent. <reason>" | Review again |
| `rejected` | "Buffer did not accept this post: <reason>. Nothing was sent." | Review again |
| `held-as-draft` | "Buffer holds this as a draft. It is not scheduled." | Link to the account |
| `unknown` | "We could not confirm this went out. Check the account before trying again." | "I checked: it is not there", only when UX-19c allows manual settlement. With an id show Refresh status instead. No retry button. |

On open, reload or loss of the action response, read `recovery` from UX-19c before offering review. A pending send shows “Checking whether Buffer accepted this post” and rechecks at the server deadline. Never resend when reconnecting. For unknowns show the original account, date and time. The second confirmation names drafts, scheduled and published posts and passes the exact post and attempt ids. After settlement show any remaining hold with a link to the original account and attempt details. Offer Review again only when the server permits it, then start a fresh review. A stale or unavailable status leaves confirmation disabled.

The word "Scheduled", in this panel and in the message line of the page, appears only for `scheduled`. The old message at `734-738` goes.

**D. Layout.** Desktop: a panel inside the drawer, or a dialog from the list row. At 390px: full width, the text scrolls inside the panel, and Confirm and schedule stays in view. Focus moves into the panel when it opens and back to the Schedule… button when it closes; the outcome is announced to screen readers.

## Acceptance criteria
- [ ] With unsaved changes, pressing Schedule… shows the unsaved state and calls neither `prepareForPublish` nor `confirmAndSchedule`. After saving, it proceeds.
- [ ] A post with three blockers shows three rows at once, each with its button; an `unknown` check is worded as not known.
- [ ] The review shows text identical to `preview.text`, including a post with hashtags, a post with a first comment, and one with line breaks and an emoji.
- [ ] From the list row and from the drawer, the same post reaches the same review and the same confirmation call; one test each.
- [ ] For a LinkedIn post on the live path, no Approve, "Submit to Buffer" or "Retry" button is rendered in either place; for an article and in test mode, the existing controls are rendered as before.
- [ ] One test per row of table C. "Scheduled" is asserted absent for every outcome except `scheduled`, including a server answer of `held-as-draft`.
- [ ] Reload with a pending attempt, advance to its deadline and check both unknown cases. With an id only Refresh status is offered. Without one, when the server allows it, "I checked: it is not there" asks once more before calling `settleUnknownSend`. Neither case renders a retry control or sends on reload.
- [ ] Double-pressing Confirm and schedule makes one call.
- [ ] A viewer sees the blocker from the `access` check and no confirm button.
- [ ] The first-comment confirmation and the "link in the text" choice are still reachable from a blocker row.
- [ ] No barred word of plan §4.2 appears in the component's copy; a test in this issue checks its strings against that list.
- [ ] Keyboard only: open, move through blockers, confirm, close. Focus returns to the button.
- [ ] `e2e/buffer-foundations.spec.ts` and `e2e/destination-refresh-hold.spec.ts` are carried forward to the new control, offline, with the service faked.
- [ ] The T2 journey test from UX-45 (`e2e/t2-first-series.spec.ts`) is extended to its end: open part 1, Schedule…, read the review, Confirm and schedule, and the post shows Scheduled, offline with the service faked.

## Out of scope
- Any server rule (UX-18a, UX-18b, UX-19a, UX-19c).
- The editor's new layout, autosave and the account picker (UX-15a, UX-16, UX-17b, UX-29b).
- Batch scheduling and the Queue screens (UX-47a, UX-62b).
- The article flow (UX-20 onwards).
- Proving that a real service accepted a post (UX-65).

## Depends on
- UX-19a (#278), UX-19c (#280), UX-07b (#260).
- UX-45 (#279): its journey test is extended here.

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
- Screenshots cover every state of table A and every row of table C, at both widths.
- The component is added to the `/design` page.

## Routing
- Implement: **Sol 6.1**
- Code review: **Opus 5.5 + Fable 5.2**
- Shared rules: `plans/2026-12-17-publishing-ux-overhaul.md` (rev 3), §4.2, §4.3, §4.5, §5, §8 (M4), §10, §16 (R8). Those sections are normative.
