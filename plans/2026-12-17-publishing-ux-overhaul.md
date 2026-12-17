# Publishing UX overhaul

Date: 2026-12-17 · Revision 3 with issue review edits · Base: `origin/main` at `9c118e3`
[Epic #247](https://github.com/jakebutler/resonate-v2/issues/247) · [Filed issues](issues/publishing-ux/README.md) · [Mockup](../prototypes/70-publishing-ux/index.html)
Review history and the answer to every review finding: §14 to §17.

## 1. Outcome

Jake opens Resonate, starts a five-part LinkedIn series for Corvo Labs from a GitHub issue, reads the drafts, and schedules part 1. He does it in one sitting, without leaving the app, reading documentation, or meeting a screen with no way forward.

Today that job cannot be done at all. Section 3 shows why.

### How "9 out of 10" is judged

Two measures, both recorded in the live proof (UX-59).

**Five tasks, done by Jake on production, unaided.**

| # | Task | Passes when |
|---|---|---|
| T1 | Write and schedule one LinkedIn post | From any primary page to a typing cursor in two clicks. One review step before it is scheduled. |
| T2 | Start a series from a GitHub issue | Issue link in, five drafts on the calendar, part 1 scheduled. No screen without a next action. |
| T3 | See what needs attention this week | The calendar opens on today and names what is waiting on him this week without a click. |
| T4 | Tell whether every account and service works | One page. Each row says what works, what does not, when it was last verified and what to do. |
| T5 | Publish a post Resonate cannot send | The morning email arrives, the guide takes him through it, and the post shows as published. |

T2 is proved first, on its own, as soon as the two First series milestones land (§9). The other four follow.

**Heuristic score** (Nielsen's ten, 0–4 each). The current column is my reading of the code; the target column is the bar for sign-off.

| Heuristic | Now | Target | What moves it |
|---|---|---|---|
| 1 Visibility of system status | 1 | 4 | One status per post, saving indicator, "Needs you" line |
| 2 Match with the real world | 0 | 4 | Plain vocabulary (§4.2), enforced by a test |
| 3 User control and freedom | 1 | 3 | Autosave, reversible plans, cancel before send, stable month |
| 4 Consistency and standards | 1 | 4 | One design system, one frame, one brand picker |
| 5 Error prevention | 2 | 4 | Blockers shown before the click, not after |
| 6 Recognition rather than recall | 1 | 4 | Steppers, next actions in every empty state |
| 7 Flexibility and efficiency | 1 | 3 | New from anywhere, batch schedule, day "+" |
| 8 Aesthetic and minimalist design | 1 | 4 | Internals behind "Details", six counters become one line |
| 9 Help with errors | 1 | 4 | Each blocker names the problem and offers the fix |
| 10 Help and documentation | 0 | 3 | Help lives in the screen: empty states, "How to fix" |
| **Total** | **9 / 40** | **37 / 40** | |

## 2. Decisions from the interview (fixed requirements)

| # | Decision |
|---|---|
| J1 | Resonate does the drafting. He points it at source material; it proposes an outline and drafts each part in the brand's voice; he edits, approves and schedules in the app. |
| J2 | Series and Campaigns merge into one concept called **Series**. The campaign machinery runs underneath. "Campaigns" leaves the navigation. |
| J3 | This work ships first, on today's `main`. Epic #196 (content bundles) is revisited afterwards and trimmed. |
| J4 | Routing: Fable plans and writes tightly scoped issues; GPT-6.3 Astra reviews plan and issues; Astra 6.3, Sol 6.1 or Terra 6.1 implement by complexity, through the Codex subscription in T3; Opus 5.5 or Fable 5.2 review code. |
| J5 | The LinkedIn account is chosen per series and per post. A brand can use several accounts. |
| J6 | An account that cannot be linked can still be scheduled to. He posts those himself and gets an email that morning which walks him through it. |
| J7 | Posts on different accounts must support cross-promotion later: a second account reposting with its own commentary. Built as the last milestone. |
| J8 | Source import: a GitHub issue link, including private repositories, pulling the issue body and its comments. |
| J9 | Publishing: one button. Resonate runs every existing check itself, shows one review of the exact text, account and time, and stops only if a check fails, with the fix beside it. |
| J10 | Navigation: Calendar, Series, Ideas and Research are primary (weekly). AEO/SEO (monthly) and Queue (ad hoc) sit under "More". Connections and Verification move to Settings. |
| J11 | Email goes through his existing Resend account. |
| J12 | Drafting uses the brand's voice profile, which becomes viewable and editable in Settings. |
| J13 | Keep the existing visual character. Build a design system with tokens and apply it everywhere, with guards that stop drift returning. |

## 3. What the audit found

Read from `origin/main`; nothing was run. Paths are relative to the repository root. `PPP` is `components/PersistedPublishingPanel.tsx`. Revisions 2 and 3 correct statements here after review (§15 and §16).

### 3.1 Five ways to start content, none of which fits

| Surface | What it is | Why it fails the job |
|---|---|---|
| Series | Groups posts that already exist | Attaching an entry by hand requires a blog post as its anchor (`convex/series.ts:29`), and the schema requires an article on every entry (`convex/schema.ts:210`). No control creates a post. Only Corvo has a blog (`lib/domain.ts:226-231`). |
| Campaigns | Source material to drafts | Three fixed plans, each exactly one blog article plus mixed posts (`lib/campaignShapes.ts:43-83`). A check enforces one "pillar" and one "CTA" (`lib/cohesion.ts:102-176`). |
| Ideas | Note inbox | Outside the shared shell (`app/ideas/page.tsx:58-76`). Two draft buttons write a legacy table the calendar never reads (`convex/posts.ts:181`). |
| Research | Source discovery to long-form draft | Labelled "Prototype spike". It saves long-form drafts and creates variants (`components/ResearchApp.tsx:117-126, 395`), but one of its endings is "Copy this draft into your CMS" (`:1172-1178, 1733`). |
| Calendar | The schedule | Create buttons render only when the calendar is empty (`PPP:1147-1184`). |

A campaign creates a series behind the scenes when its drafts are added to the calendar and links are missing (`convex/campaignSeries.ts:80-98`); a campaign with no drafts has none. The two concepts overlap in data as well as in name. The campaign "research inbox" searches the legacy `ideas` table (`convex/campaigns.ts:468-471`) while the Ideas page writes `capturedIdeas`, so nothing captured ever appears there.

**A hidden rule blocks any LinkedIn-only series.** `companionSubmissionHold` (`convex/articleDependencies.ts:36-51`) holds every post that belongs to a series and has no link to a parent article. It runs at submission and revalidation (`convex/publishing.ts:2099, 2974`), planning (`convex/queuePlanning.ts:449`) and review (`convex/seriesReview.ts:181`). A sequence of LinkedIn posts would reach the calendar and then refuse to send.

### 3.2 Dead ends

- **Campaign with no source.** The attach control renders only when the brand already has a saved source (`components/campaigns/CampaignSession.tsx:117-123, 356`). The copy says "attach a version here" (`:391-396`). The "corpus v1" badge is a fallback value (`:352-354`). New campaigns always start with none attached (`convex/campaigns.ts:67`).
- **"Sample content — offline"** is hardcoded (`CampaignSession.tsx:418-420`). Idea suggestions come from five canned templates, filtered by the evidence available (`convex/campaigns.ts:171-175`, `lib/campaignSuggestions.ts:36-52`).
- **No voice.** The drafting prompt contains no brand or voice content (`lib/campaignDrafting.ts:170-179`). Voice profiles are constants in `lib/domain.ts:371-390`, used by Research and the legacy editor (`components/EditorChat/EditorChat.tsx:157`). Corvo's default profile is Jake's personal voice; the only other Corvo profile is a placeholder.
- **Plans cannot be revised.** An accepted plan cannot be reopened and its drafts cannot be regenerated (`convex/shapes.ts:95-99, 208-210`; `convex/draftGeneration.ts:206-214`), though an accepted part can still lose its linked idea (`convex/campaigns.ts:363-375`).
- **Generated drafts cannot be edited until they are on the calendar.** Drafting creates posts without a schedule record (`convex/draftGeneration.ts:307-355`), and the editor refuses to save a post that has none (`convex/publishing.ts:1265-1266`).
- **The series checks change content.** The check run inserts a placeholder LinkedIn post and can rewrite a post's opening (`convex/cohesion.ts:81-146, 156-179`).
- **Source markers can reach published copy.** Drafts must embed `[corpus://…]` strings (`lib/campaignDrafting.ts:175`) and nothing removes them. Filed as #197. No published post was checked for one.
- **Calendar month.** The first view is anchored to the first dated post in the visible list (`PPP:511-519`), and the server orders that list by last update (`convex/publishing.ts:680`). A background status refresh moves it.
- **Posts vanish.** Default filters show one brand and three channels and omit approved, failed and unavailable, while including cancelled and removed (`PPP:403-415`); the open post is drawn from the filtered list (`PPP:566-569`).
- **Publishing.** "Submit to Buffer" renders only when a server switch is on (`PPP:1493`). With it on, a post still needs: an exact future time, approval, a destination refresh that expires after 15 minutes, a destination review, a capacity refresh on another page that expires after 5 minutes, and a recorded plan limit (`convex/publishing.ts:2020-2199`, `lib/bufferContracts.ts:3,8`, `lib/queueCapacity.ts:72-86`). Approval, date, mapping, the service's state and a busy state disable the button, and an account hold can be visible beforehand (`PPP:1498-1504`, `components/BufferDestinationPanel.tsx:12-15`); the rest appear as a message after the click, one at a time (`lib/approvalGate.ts:16-21` returns the first failure only). When the live switch is off, Submit records a simulated send (`PPP:724-736`).
- **Editing.** The editor is squeezed beside the calendar (`PPP:1068, 2350`). No autosave, no unsaved-changes guard (`PPP:1306, 1318`). Every save resets approval, even when nothing changed (`convex/publishing.ts:1249-1316`).

### 3.3 Connections

- Not a page. The link is `/#connections`, a card in the calendar's 280px rail (`components/shell/Shell.tsx:76`, `PPP:1059-1061`).
- **The Firecrawl check reads the wrong place.** The card reads the web server's settings (`app/api/providers/validate/route.ts:19,29`); the features that use the key read the database server's (`convex/aeoCrawl.ts:59-63`, `convex/keywordResearch.ts:295-300`). Buffer has the same split (`convex/bufferLive.ts:23-30`).
- "No Buffer LinkedIn channel mapping exists for brand personal" is not an error. Two brands have a built-in mapping, which a server setting can replace (`lib/domain.ts:59-92`); the other two are simply not set up.
- `components/BufferDestinationPanel.tsx:12-14` can print the same error twice and shows raw channel and organisation ids and an audit note. The overlapping label row is a three-column grid inside the narrow rail (`components/SocialConnectionsPanel.tsx:157-191`).
- No key is stored in the app; every one is a server setting.

### 3.4 Vocabulary and visual drift

- Four status types in `lib/domain.ts:22-57`, plus attempt state and blog pull-request state stored elsewhere. Each calendar card prints the channel, the raw approval value and the raw service status (`PPP:1409-1414`). The six counters include two that are internal ("Legacy unverified", "Simulated").
- `docs/glossary.md:17-20` already forbids some internal terms in the interface. The interface shows many more: corpus, excerpt, ingest, slot, shape, working set, cohesion gate, pillar, satellite, canonical composer, packet, dry-run, commit, payload SHA-256, provider, Convex.
- Two visual generations: Calendar uses 33 raw buttons in several treatments on a cool canvas (`components/shell/WorkspaceLayout.tsx:19`); Series and Campaigns use the shared `Button`, whose default is tangerine with a glow (`components/ui/button.tsx:13-14,45`), on a warm canvas (`Shell.tsx:27`).
- Several page widths, header patterns, brand pickers and sub-navigation patterns. The counts in revision 1 were read from source, not measured in a browser.
- Two competing `body` font rules (`app/globals.css:97-99, 143-148`); the unlayered one wins over the layered one that applies Geist. Inter is loaded and never used.

### 3.5 What is sound and stays

The protections behind publishing are kept: approval bound to the exact text, the duplicate-send guard, destination identity, submission snapshots, queue capacity counted by physical channel and organisation, visual signatures, the hourly delivery check, brand access checks and the audit trail. This plan changes when and how they are shown, never whether they run. Saved sources already support several documents (`convex/corpora.ts:339-369`). The server fetch for source links already validates every redirect hop (`app/api/campaigns/ingest-document/route.ts:53-123`).

Two gaps found in review are closed, not kept. Any signed-in account can give itself the owner role with a direct call to the database (`convex/publishing.ts:181-199, 355-361`); the email allowlist is enforced only by the web server (`proxy.ts:122-171`). And today's Submit can fall back to a simulated send and report success (`PPP:724-736`).

## 4. Design

### 4.1 Structure

```
Calendar · Series · Ideas · Research          More ▾ (AEO/SEO, Queue) · Settings · [+ New]
```

| Route | Purpose |
|---|---|
| `/` | Calendar. Opens on today. |
| `/series`, `/series/new`, `/series/[id]` | List, guided setup, one series. |
| `/ideas` | Capture and turn ideas into posts. Inside the shell. |
| `/research` | Source discovery to long-form draft. |
| `/aeo/*`, `/queue` | Unchanged in function; reached from More. |
| `/settings/connections`, `/voice`, `/reminders`, `/about` | Accounts and services; brand voice; reminder email; build and verification report. |
| `/campaigns*`, `/#connections` | Redirect to their new homes once those exist. |

A navigation entry appears only when its destination works. **New** offers "Post" and "Series".

**Creating a post (T1).** No dialog.

- Brand: the one brand selected in the calendar filter; otherwise the brand of the post he created last; otherwise the first brand he can edit.
- Channel: LinkedIn. Account: the brand's (§4.6).
- Date: the day whose "+" he clicked; none from the shell's New button, so the post is unscheduled until he picks a time.
- The app opens the new post by its id with the cursor in the text. Closing returns him to the page he came from.

### 4.2 Vocabulary

Added to `docs/glossary.md` (UX-09b).

| Word in the interface | Meaning | Internal words it replaces |
|---|---|---|
| Post | One piece on one channel | item, companion, variant |
| Series | Related posts published in order | campaign |
| Part | One step of a series; a lead post and any supporting posts | entry, slot, installment |
| Source | Material a series draws on | corpus, corpus version, document |
| Passage | A piece of a source | excerpt |
| Outline | The parts and their angles | shape, working set |
| Account | Where a post goes out | destination, channel mapping |
| You post | An account Resonate cannot send to | manual delivery |
| Boost | A second account reposting with commentary | — |
| Voice | How a brand writes | voice pack |
| Check | Something verified before sending | gate, hold |

**Barred from interface copy:** every word in the right-hand column, and: ingest, materialize, provider, intent, receipt, packet, canonical, payload, fingerprint, SHA, idempotency, Convex, Clerk, legacy, simulated, dry-run, commit, spawn, MVP, operator, pillar, satellite, cohesion. Names of server settings appear only inside a "How to fix" disclosure in Settings.

### 4.3 Post status

One function, `lib/displayStatus.ts` (UX-13), reduces every stored state to one status. Every surface uses it. The first matching row wins.

| # | Stored state | Shown |
|---|---|---|
| 1 | Removed, or cancelled at his request and confirmed by the service | **Cancelled** (hidden unless "Show cancelled" is on) |
| 2 | A send whose outcome is unknown: no clear answer from the service, or a lost response | **Needs attention**: "We could not confirm this went out. Check the account before trying again." Never offers a blind retry. |
| 3 | Failed, rejected by the service, did not go out, or cancelled by the service without his asking | **Needs attention**, with one sentence saying why |
| 4 | Saved in the service as a draft, not scheduled | **Needs attention**: "Buffer holds this as a draft. It is not scheduled." |
| 5 | A real receipt exists, and the text was edited afterwards | **Needs attention**: "This went out, or is going out, as an earlier version." |
| 6 | Cancellation requested, not yet confirmed | **Cancelling** |
| 7 | A simulated send from test mode | **Test only**. Never shown as Published, Scheduled or Sending. |
| 8 | Confirmed live: the service reports it published, or he marked it posted with a link, or the article is verified live | **Published** |
| 9 | Handed to the service and in progress; or an article merged and not yet verified live | **Sending** |
| 10 | Accepted by the service for a future time | **Scheduled** |
| 11 | Article pull request open | **In review**, with the planned date marked as planned |
| 12 | On a "you post" account, with a current review and a time | **You post**; on the day **Post today**; past due **Overdue** |
| 13 | Approved, not yet handed to a service | **Approved** |
| 14 | Anything else | **Draft** |

When the last status refresh failed, the last known status stays and gains "Last checked …". UX-13 carries a table test over every combination of the stored values, and every reader (calendar chip, series part, editor, email) is given the same evidence to decide from. The stored values do not change.

### 4.4 Calendar (mockup screen 1)

- Opens on today. A Today button. Today is marked.
- One horizontal filter bar (brand, channel, status, series) replaces the left rail. Defaults show everything except cancelled.
- A "Needs you" line names this week's work: posts to publish yourself, posts that did not go out, and posts waiting for his review. It comes from its own query for the current week in his timezone, so it does not change when he pages to another month. Each item links to the post, including posts the filters hide and posts with no date.
- Each post is a two-line chip: channel and title; time, status, and the account when it is not the brand's usual one.
- "+" on each day creates a draft on that date (§4.1).
- Month, Week and List views, and an "Unscheduled" list. Below 768px the default is List.
- The rail's controls (destination review, first-comment evidence, the body-link alternative, service checks, queue recovery) stay reachable until their replacements ship (UX-15b).

### 4.5 Post editor (screens 2–4)

- Opens as a sheet over the calendar, up to 1000px wide; full screen on a phone.
- Header: title, status, then three controls: account, date and time, series.
- Body: text on the left with a character count; a preview on the right, labelled approximate. It claims no follower count and no exact truncation point.
- **Saving.** Saves as he types. An approved post asks once before it accepts an edit, because the edit returns it to draft. Underneath (UX-17a): a save that changes nothing writes nothing; every save carries the version it was based on and is refused if the post changed elsewhere; text, settings and date are separate writes; nothing can be edited once a send has been claimed, including in the moment between the claim and the service's answer. A stale no-op gives no authority to a later write. Changed blog metadata needs the same approval warning. A date-only change for a clean open article pull request keeps its guarded GitHub sync. A Buffer receipt never gets that exception.
- **One primary action, Schedule…** (UX-18a to UX-19b).
  1. Resonate gathers every check at once: the server switches, credentials, an exact future time, non-empty assembled text, account, capacity, first-comment support, and article evidence where it applies. It refreshes the two that expire, account first and capacity second, and stops the second if the first fails. A failed refresh never reuses an older passing result. A check that could not be determined says so. Each input that expires has either a refresh or a stated manual step. Review is refused while the editor holds unsaved changes.
  2. If any check fails, the panel lists every blocker at once, each with a sentence and a button that fixes it or goes to where it is fixed. Only causes Resonate has verified are stated.
  3. If all pass, the review shows the **exact text that will be sent**, including hashtags and the first comment, with the account, the time and the timezone.
  4. **Confirm and schedule** sends the reviewed version's identity to the server. The existing claim step is extended, so there is still one claim and one attempt: it first compares the reviewed identity with the stored post, text, first comment, account, time and evidence; if all match it approves, pins the account and claims the send together. If anything changed since the review it writes nothing, not even the approval, and asks him to review again. The existing check immediately before the send still runs.
  5. Outcomes are told apart: cancelled before the send, refused before the send, rejected by the service, interrupted before the service answered, and unknown. A post counts as scheduled only on a real receipt for the intended channel and time; a simulated send is never offered on this path. Require Buffer’s own channel and time. After interruption, restore the outcome on reload (UX-19c). Check status for a known id and reserve manual reconciliation for missing ids. Only proven non-dispatch or a definitive rejection without an id permits a new attempt after fresh review.
- Cancel appears only while cancelling is possible.
- Sources, delivery history and identifiers sit under one "Details" disclosure.
- A blog article follows the same pattern: a checklist of missing fields, then **Open pull request**.

### 4.6 Accounts and connections (screen 11)

**Brand and account are separate.** A post keeps its brand for voice, series and access. Its account decides where it goes out. A Corvo Labs post published from Jake's profile is still a Corvo Labs post.

- New table `publishingAccounts`: label, channel, kind (page or profile), delivery (`buffer` or `manual`), the Buffer organisation and channel when linked, profile link, the brands allowed to use it, and which brands it is the usual account for.
- **Existing posts are not touched.** A post created before accounts exist has no account and keeps today's brand route for its whole life, unless he assigns one. Every post created afterwards stores its account when it is created. Changing a brand's usual account therefore never moves an existing post.
- **One route contract.** Today the route from brand to channel is worked out separately in the panel, the send and its re-check, both refreshes, queue planning and the adapter. UX-69 puts one contract behind all of them, carrying the physical identity from check to review to claim to send. It knows three kinds of post: one on today's brand route, one with an account, and a draft with neither, which can be written but not sent.
- Accounts become selectable only when every path that would send through them is ready: posts start to store an account in UX-26c, the picker arrives in UX-29b, and "I post to this account myself" arrives with UX-30a.
- Managing accounts needs the grant of UX-67.
- An account's physical identity (organisation and channel) cannot be changed once a post has used it. To point somewhere else he adds another account.
- The server checks every account choice: ownership, editor access, the brand's permission to use the account and the channel. An invalid account stops the post; it never falls back to another route.
- **Accounts are created from what is actually configured** (UX-25b): the effective mapping, including the server-setting override, matched to verified organisation and channel identities. Missing, ambiguous and duplicate matches are reported, not guessed. There is a dry run.
- **Sending by account** is five changes, each reviewed twice (UX-26a to UX-26e): account lookups and discovery; capacity, which stays counted by physical channel and organisation so two brands sharing an account cannot double-book it; the send itself, with the reviewed account bound into the snapshot and the claim; and batch review and the Queue screens, which split a mixed selection by account. Cancelling and status checks keep using the original receipt even if the account is later disabled.
- **Changing a post's account** (UX-29a) clears both approvals, the account review and any batch review that included it. It is refused once a reservation, claim, attempt or receipt exists.
- **Connections page.** Accounts: one row each with Connected, Needs attention, You post or Not set up; when it was last verified; details behind a disclosure. "Add account" offers the Buffer channels not yet added, or "I post to this account myself".
- **Services are shown by what they can do**, not one light per key (UX-28a to UX-28c): GitHub (read source issues; open article pull requests; update a pull request's date), Buffer (find channels; send), Drafting, Email, Firecrawl, Reddit. Each row separates "set up" from "verified at …", offers a safe test, and gives the fix for the server that actually uses the key. No secret value is ever shown or placed in a command.
- **Keys stay server settings** (A2).

### 4.7 Posts you publish yourself (screen 12)

- A post on a "you post" account is scheduled through the same review. Confirming sets a time and a reminder; nothing is sent. It is stored with its own delivery type and never has a Buffer id or attempt. Every Buffer entry point refuses it on the server (UX-30a).
- The confirmation is stored: the exact text, account, time and timezone he reviewed. Changing any of them clears it. The guide, the email and Mark as posted all need a current review, so an approved post with a date is never mistaken for one he agreed to be reminded about.
- On the day the post shows **Post today** and offers a guide: the account to post from, the exact final text to copy, open LinkedIn, the first comment when the post has one, paste the link to the live post, **Mark as posted**. The guide works on a phone.
- Marking it posted records a confirmed time and a link that is validated for the channel, and shows Published everywhere, including series progress (UX-30b). Correcting the link is a separate, recorded action.
- **Morning email** through Resend (UX-33).
  - Sent at 07:00 in his timezone by default, to a verified address (A7), once per local date, only on days with something due. A clock change never produces two emails or none.
  - Lists each post due that day with its time, account and opening lines (A12), and a signed-in link to the guide. It contains approved posts only and says nothing about drafts.
  - Approval is checked again at the moment of sending. Each send is claimed before it goes and carries a key Resend can use to drop a duplicate; a failed send is retried within the morning and then reported in Connections.
  - A post moved to another day after the email went appears in that day's email. A post moved into today after the email went, and a boost that becomes due later the same day, appear in "Needs you" and are not emailed. A retry sends the content the first attempt claimed, even if the list has changed since.
- This works for any channel, so Reddit and X can be scheduled as "you post" before they have a service behind them.

### 4.8 Series (screens 5–10)

**List.** Each row: title, brand and format, account, a marker per part showing its status, the next date. Rows still in setup say which step and offer Continue. The prepared-files importer stays and moves behind a link with its documentation and an example to download.

**Setup**, five steps, resumable at any point. The series exists as a row from step 1, so nothing is lost by leaving.

1. **Basics.** Title, brand, format, number of parts (2–12), account. It shows the brand's voice with a link to read, edit or choose it; drafting stays disabled until one is chosen. Formats: "LinkedIn posts in sequence" and, later, "One article with supporting posts" (UX-48a, UX-48b).
2. **Sources.** Add one or more: a GitHub issue link first; a file or pasted text follow in UX-42c. Each shows how many passages were found. A source containing a secret is refused, with the place named. Passages that mention file paths on his computer are not sent to the drafting model. Reviewing passages is optional. Removing a source after drafting marks the parts whose stored citations used it (UX-36d). "Skip this, I'll write the posts myself" creates the parts empty.
3. **Outline.** Resonate proposes the parts: a title and an angle each, in the brand's voice, with the passages each draws on. He edits, reorders, adds, removes, or asks again. The estimated cost of drafting is shown before he continues.
4. **Drafts.** Each part is drafted knowing its place in the sequence. He can open and edit any part straight away. Checks appear as notes; only empty text, placeholder text or a leftover source marker blocks. Checks never change his text and never add a post.
5. **Schedule.** "One part every week on Tuesday at 9:00 AM starting Dec 22", the account, and a preview of the dates. Parts land on the calendar as drafts. Nothing goes out until he schedules it.

**Detail.** Parts in order with date and status; open, add a part, reorder; select several and **Schedule selected**, which runs the same review for all of them; sources.

**Underneath.** A series made from sources owns a campaign row, its sources, a plan and its drafts. The tables stay; their words never reach the interface. These contracts make it work:

- **Membership** (UX-34a). A series has a kind, `article` or `sequence`, and so does each entry. An article entry has its lead article and supporting posts, as today; existing entries are read as this kind. A sequence entry has exactly one post and a part id, and no article. The parent-article rule looks at every series a post belongs to and exempts it only when every membership is a well-formed sequence part with matching owner, brand and reverse link. Anything malformed is held. Article-only actions (attach, move, add a supporting post) are refused on a sequence. The date check always runs.
- **Sequence plans** (UX-35a). N parts on one channel. Each part has an id that does not change when the order does. A part does not need a linked idea. Every outline has a revision number from the start. The old drafting and check routines refuse a sequence.
- **Parts before the calendar** (UX-35b).
  - A drafted part gets a schedule record with no date and an explicit "not yet placed" marker. Ordinary drafts without a date are not affected and stay where they are.
  - A part that is not yet placed is opened through its own editor query, so it does not need to be on the calendar to be edited.
  - It stays out of calendar lookups and the series picker. It cannot join another series, reserve capacity, enter a batch or be approved. Approval happens when he schedules it.
  - The generic date change and the old add-to-calendar refuse it. Only placement gives it a date.
  - Placement is its own step for sequences: it needs no linked ideas and no rewriting check, re-runs the pure checks on the parts as edited, creates the series entries and links, and sets the post and its schedule record together. It gives a date to every part that has none and leaves dated parts alone; a half-placed set can be finished; running it twice changes nothing.
- **Pure checks** (UX-35d). A function that reads the parts and returns notes. It never writes. The existing check that inserts a post and rewrites openings keeps running only for the three existing article plans.
- **Drafting** (UX-38, UX-39a).
  - One run per series is claimed before any model call, and is released if the run is interrupted.
  - Store a digest of the complete ordered input, including brand, title, channel, outline, part ids, passage text and sensitivity, and voice version. The proposed input limits are 200,000 UTF-8 bytes per request and 1,000,000 per run, counting repeated context. Refuse larger inputs before spending. Verify ownership, editor access, grant, lease, digest and absence of drafts before each paid request and at storage. Stop on any change.
  - Show an explicit retry on lease expiry. Before any draft exists and with no active run, a writer can return to the outline without resetting spend. Invalidate late results.
  - Failed and discarded calls count toward the cost ceiling.
  - "Ask again" on the outline is protected the same way.
- **Changing a plan after drafting** (UX-35c, UX-35e, after the first proof). A plan can be reopened only while every part is unsent; reopening keeps dates and says which approvals it will clear before it clears them. Reordering and removing parts update the series links to match. Until this lands, a plan is drafted once.
- **Voice.** Outline and drafting need a voice he has chosen for the brand (§4.10). When drafting is not set up the step says so; there is no canned sample content.

**What happens to each thing Campaigns does today** (UX-49c):

| Today in Campaigns | Afterwards |
|---|---|
| Browse saved sources | Series detail → Sources |
| Edit, split and merge passages | Sources step → "Review passages" (optional) |
| Choose which ideas are in play | Outline step: parts and the passages each draws on |
| Undo in the working set | Outline edits are reversible until drafting; reopening afterwards per UX-35c |
| Advisory review passes | Notes on each part in the Drafts step |
| Approval queue | Series detail → select parts → Schedule selected |
| Prepared-files importer | Kept, behind a link on the Series list |
| Old campaign links | Redirect to the series they became |

Existing campaigns and series are migrated in place by a relationship-only migration (UX-49a, UX-49b): a read-only inventory first, then an idempotent write with a dry run, whose second run writes nothing. Dates, approvals, receipts and ids are never changed (A4).

- Each campaign lands on a setup step: empty on Sources, with sources on Outline, with an accepted plan on Drafts, with drafts on Schedule, already on the calendar as a finished series. Its sources and chosen ideas come with it. A rejected or conflicting one is listed for him and left alone.
- Groupings are archived, not deleted, so the old bridge cannot recreate them, and their reservations stay.
- At cutover (UX-49d) new campaigns can no longer be created and the migration runs once more to catch any made since.

### 4.9 Sources from GitHub

- Input: `https://github.com/{owner}/{repo}/issues/{n}`, parsed strictly. Resonate rebuilds fixed requests to `api.github.com`; it does not pass the link to the general link fetcher. Redirects are refused. A pull request at that number is refused.
- Limits: 100 comments, 400 KB, a time limit, bounded page count. When a limit cuts the source short the screen says what was left out.
- **Who may import.** A grant held on the server (UX-67) names the signed-in person and the repositories they may import from. It cannot be given from inside the app, and the owner role the app hands out automatically does not count. For this release it names one person. It is checked before the fetch, again when a background import finishes, and wherever a GitHub source is listed, previewed, attached, reviewed or sent to a model, including through the existing source screens.
- UX-36a protects existing readers and writers before the first import. Only the reader can mark a source as coming from GitHub; the public upload paths cannot claim it.
- **Token.** `GITHUB_SOURCE_TOKEN`, read-only, separate from the token that opens pull requests. No fallback to the publishing token. A failure names the repository it could not read.
- Each comment keeps its author and date. Bodies and tokens are never logged.
- **Source safety** (UX-36b) applies to every in-app source, before anything is stored or sent to a model: secrets in text or provenance refuse the source; passages with local paths are excluded from model input and from citations, including after a passage is split, merged, edited or reclassified. Model input is built only from the eligible passages attached to that series; text derived from an excluded passage (an idea, a summary, a title) is excluded with it. The citations the model actually returns are checked against that set and stored, so "which parts used this source" is a fact, not a guess. This limits what the model is given; it does not prove a draft is accurate.

### 4.10 Voice

- `voiceProfiles` table with versions. It is filled by an explicit setup step, never by a read. Research and the old editor keep reading the constants in `lib/domain.ts` until UX-37c moves them. A brand with no profile shows "No voice set up yet"; it never borrows another brand's. Editing a voice needs the grant of UX-67.
- Corvo's current default is Jake's personal voice. It is kept as a labelled starting choice, "Jake Butler, personal". **Outline and drafting never fall back to it. Before the first outline, Corvo Labs gets a company voice of its own, written through an interview with him (UX-68) and saved on the Voice page.**
- Settings → Voice: view and edit as Markdown. Every save is a new version; the previous five are kept.
- One resolver, `voiceForBrand`, returns the profile and its version. Used by outline, drafting, "Draft it for me", Research and the legacy editor. Each drafting run records the version it used. The account does not change the voice.

### 4.11 Ideas and Research

- **Ideas** is the one place for capture. The two legacy draft buttons are removed. "Turn into a post" opens the editor with the idea's notes; "Draft it for me" writes a first draft in the brand's voice.
- Saved ideas can be pulled into a series outline.
- **Research** keeps only the research flow. Saved research and drafts waiting for review stay reachable before any tab is removed (UX-53a). Its defaults come from the selected brand, and the last step gains "Create a draft post".

### 4.12 Boosts (last milestone)

A boost is a "you post" task tied to another post: a different account, commentary drafted in advance, due a set number of hours after the original goes live. It is off unless he turns it on for a post or a series. Its commentary is approved on its own. It waits until the original has a live link and a time it went live; if either is missing he is asked for it. LinkedIn reposts cannot be scheduled through Buffer, so a boost is always posted by hand, even from an account that otherwise sends through Buffer.

## 5. Design system

Mode: a tool he works in. Familiar patterns, restraint, one accent. The existing character is kept: teal for action, warm off-white canvas.

**Tokens** (CSS custom properties in `app/globals.css`, exposed to Tailwind through `@theme`; the mockup's `:root` block is the reference).

| Token | Value | Use |
|---|---|---|
| `--rs-canvas` | `#f7f7f4` | Page background, every page |
| `--rs-surface` | `#ffffff` | Panels, sheets, inputs |
| `--rs-sunken` | `#efefe9` | Table headers, wells, previews |
| `--rs-ink` / `-muted` / `-subtle` | `#111827` / `#4b5563` / `#646b79` | Text |
| `--rs-line` / `-strong` | ink at 12% / 22% | Borders |
| `--rs-action` / `-hover` / `-soft` | `#15616d` / `#104d56` / `#e4f0f1` | Primary buttons, selection, links |
| `--rs-attention` / `-soft` / `-mark` | `#8a4b00` / `#fff3e2` / `#e06c00` | Needs attention. Tangerine is no longer a button colour. |
| `--rs-danger` / `-soft`, `--rs-success` / `-soft` | `#a32318`, `#17663a` | Destructive, confirmed |
| `--rs-yours` / `-soft` | `#4a3a8c` / `#ece9f7` | "You post" status only |
| Radius | 8px controls, 12px panels | |
| Type | Geist; 12, 13, 14 (body), 16, 20, 24 | No other sizes |

The shadcn variables (`--primary`, `--ring`, `--border`, …) are pointed at these tokens.

**Primitives** in `components/ui`: Button (primary, secondary, ghost, danger), InlineSelect, StatusPill, Panel, List, PageContainer, PageHeader (a title and an actions slot; no label above the title), EmptyState (always carries an action), Notice, Toast, Stepper, Sheet, Field, BrandPicker, Skeleton. AccountPicker arrives with accounts (UX-29b).

**Records.** `DESIGN.md` at the root documents tokens, primitives and rules. `PRODUCT.md` records who the product is for and the five tasks. A `/design` route shows every primitive in every state.

**Guards against drift.** Two tests with committed baselines.

1. *Design guard* (UX-09a).
   - Counts, per file in `app/` and `components/`: colour and font-size utilities that are not tokens, arbitrary values other than layout ones, inline styles, and the equivalent in CSS. It reads static class names in JSX, `cn`, `cva`, variant maps and templates; styling it cannot read is listed for review.
   - Counts opening tags of `button`, `input`, `select` and `textarea` in JSX, once each. Tests, fixtures and the primitives themselves are exempt from this rule only.
   - The colour and size rules apply inside `components/ui` too, so one primitive cannot bring drift back everywhere.
2. *Vocabulary guard* (UX-09b). Checks text a person can read: visible strings, accessible names, options, notices, toasts and error messages mapped to the interface. It matches whole words and phrases from the barred list in §4.2. Identifiers, URLs and his own content are excluded. "How to fix" disclosures are the one named exception. A rendered check covers errors that arrive at run time.

Both are enforced from the pull request that lands them, and compare against the merge base, so a pull request cannot raise its own allowance. Files parked for UX-60 keep their baseline. A new file starts at zero. When a pull request splits a file, existing counts may move to the new files as long as the total does not rise. Each interface issue after that brings the files it rewrites to zero; UX-56a to UX-56c clear what is left.

## 6. Data model summary

All additions are optional fields or new tables. No destructive migration. `seriesEntries.articlePostId` becomes optional (UX-34a); existing rows keep theirs.

| Change | Issue |
|---|---|
| `lib/postDispatchState.ts`: one "unsent" rule and one table of allowed state changes | UX-61 |
| Access grants held on the server | UX-67 |
| Reviewed attempt identity, returned channel and time, durable outcome and reconciliation evidence | UX-19a, UX-19c |
| `publishingAccounts` (new); `v2Posts.accountId`; `postSeries.accountId`; account on destinations, observations, plans and review snapshots | UX-25a, UX-26a to UX-26e |
| Delivery type `manual`; stored review of text, account and time; confirmed publication time and validated link | UX-30a, UX-30b |
| `userSettings` (verified reminder address, hour, timezone, on/off); `reminderSends` (user, local date, claim) | UX-32a, UX-33 |
| `postSeries`: `kind`, `campaignId`, `channelId`, `setupStep`, `cadence`; entry kind and part id on entries | UX-34a, UX-40 |
| Plan type `sequence`; stable part ids; parts without linked ideas; outline revision number; drafting run claim (`seriesDraftRuns`) | UX-35a, UX-38 |
| "Not yet placed" marker on a part's schedule record | UX-35b |
| Source kind `github-issue`; passage eligibility; citations actually used, per draft | UX-36a, UX-36b |
| `voiceProfiles` with versions (new) | UX-37a |
| `boosts` (new) | UX-54 |

## 7. Assumptions

| # | Assumption | State |
|---|---|---|
| A1 | Confirming the schedule review approves the exact text shown. No separate Approve click for a single post. Batch approval remains for series. | Approved by Jake, 2026-12-17 |
| A2 | Keys stay as server settings. The app shows the exact steps to set one; it does not store keys. | Approved by Jake, 2026-12-17 |
| A3 | `/legacy` and `/setup` stay untouched. Removing them is UX-60, created with the others and left parked until Jake starts it. | Approved by Jake, 2026-12-17 |
| A4 | Existing series, campaigns and posts are migrated in place. Nothing is re-approved, rescheduled or re-sent. | Reviewer agrees |
| A5 | #197 and #198 are **amended**, then built first. #197 is narrowed and its other parts become UX-62a, UX-62b, UX-63 and UX-64; the shared rule both need becomes UX-61. | Approved by Jake, 2026-12-17 |
| A6 | "LinkedIn essay" means a long LinkedIn post. LinkedIn Articles and newsletters stay out of scope. | Reviewer agrees |
| A7 | The reminder email goes at 07:00 America/Los_Angeles to his sign-in address until he changes either in Settings. | Approved by Jake, 2026-12-17 |
| A8 | The switches that allow live sending stay as server settings. They are checked and set with him before the first proof (UX-65), not at the end. | Changed in rev 2 |
| A9 | One voice per brand. An account never changes the voice. | Reviewer agrees |
| A10 | Capture lives only on the Ideas page. Research keeps access to saved work and waiting drafts. | Reviewer agrees |
| A11 | His profile is treated as "you post" unless Buffer lets it be connected and a test send succeeds. Nothing assumes a spare channel. | Changed in rev 2 |
| A12 | The reminder email shows the opening lines of each post, not the full text. | Approved by Jake, 2026-12-17 |
| A13 | The first series (T2 proof) goes out from the Corvo Labs company page through today's route, scheduled with the new Schedule action. Choosing his profile arrives with Accounts and "You post". | Approved by Jake, 2026-12-17 |
| A14 | GitHub import, voice edits and account management need a grant held on the server that names the person. For this release it names Jake only. | Changed in rev 3 |
| A15 | Corvo Labs gets its own company voice, written through an interview with Jake (UX-68) and separate from his personal voice, with which it overlaps a good deal. It is in place before the first outline. | Decided by Jake, 2026-12-17 |
| A16 | A part cannot be approved before it is on the calendar. Approval happens when he schedules it, one at a time or several together. | New in rev 3 |

## 8. Proposed issues

113 issues, including 111 new ones and two amendments. Each code issue is one pull request. **Model**: T = Terra 6.1, S = Sol 6.1, A = Astra 6.3. **Review**: O = Opus 5.5; F = Fable 5.2 in addition, for publishing, accounts, access, tokens and anything sent outside. Ids keep their revision 1 numbers; a letter marks a split; UX-61 to UX-69 are new. UX-03, UX-24 and UX-66 were merged into other issues in revision 3.

Fixtures for the mocked backend are added by the first issue that needs them.

### M0 — Immediate relief (on the current screens)

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-01 | Calendar opens on today; posts never vanish | Anchor on today; Today button; mark today. Default filters show every brand, channel and status except cancelled; the open post stays open when filters exclude it. Freezes the test clock and fixes date fixtures. | — | S | O |
| UX-02 | New post from the calendar | Header button and a "+" per day; the creation rules of §4.1; opens the created post by id with focus in the text. | 01 | S | O |
| UX-04 | Campaign dead end | Interface only: show the existing "Add source" and attach controls when a campaign has no source; offer existing sources to choose from, never attach one automatically; remove the fallback badge; correct the next-step message. No change to who may add or attach what. | — | S | O+F |
| UX-05 | Connection card defects | Brand in the title; error once; no overlap; ids under Details. | — | T | O |

### M1 — Shared safety rules

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-61 | One "unsent" rule | `lib/postDispatchState.ts`: `isUnsent` and the table of allowed state changes. Tested on records with and without a date that carry a reservation, an active claim, a pending or unknown attempt, a successful GitHub export, a service receipt, or a "you post" receipt. A missing date never makes a record safe to change. No behaviour change. | — | A | O+F |
| #198 | "Add to calendar" never resets approved or scheduled posts | Amended: a per-post table of what happens in each state, reading the same schedule record publishing reads, with all refusal checks before any bridge write and relationship-only backfill on success for legacy sets missing links; a dated record is preserved whatever its display status; protected or inconsistent records are refused; a second run is a no-op; a half-placed set can be finished. | 61 | A | O+F |
| #197 | Clean source markers before review | Amended and narrowed: markers are moved out of the text before the freshness check is taken; the three approval paths refuse text with findings; success fixtures that contain markers are replaced with clean ones (`campaignFixture.ts`, `campaignSeriesBridge.test.ts`, `campaignVerification.test.ts`, `seriesReview.test.ts`) and the refusals are kept. | 61, #198, 34a, 36b | A | O+F |
| UX-14 | Split the publishing panel | Behaviour-neutral extraction into calendar, filters, editor, blog fields, actions and hooks. Unchanged: the public component, query references, lifetime of local state, DOM order, accessible names, control counts. No new queries or providers. Existing assertions pass unchanged. | 02 | S | O |
| UX-17a | Safe saves | No-op detection; expected-version checks covering approval, send state and an active claim; text, settings and date as separate writes that return the new version; an edit to an approved post must say so. Includes the callers: the editor pins the original version and advances only on a successful change; the parent-article panel, the body-link alternative and the other paths that change text or dates get the same guards. Test: an edit after a claim and before the service answers is refused. | 61, #197, 14 | A | O+F |
| UX-67 | Who may read private sources and change shared settings | A server-side grant that names a signed-in person and what they may do: import from a named repository, edit a brand's voice, manage accounts. It cannot be given from inside the app, and the workspace's automatic owner role does not confer it. Tests: a second signed-in person and a revoked grant cause no fetch, no stored source and no model call. | — | A | O+F |

### M2 — Design foundations

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-06 | Tokens, fonts, DESIGN.md, PRODUCT.md | §5 tokens; shadcn variables mapped; Geist applied; Inter and the blocking Forum import removed from shell pages. | — | S | O |
| UX-07a | Existing primitives on tokens | Button default becomes teal; existing `components/ui` on tokens. Screenshots of every route, because this changes every screen. | 06 | S | O |
| UX-07b | Primitives, first set, and the `/design` page | What series setup and the review need: Stepper, Field, Panel, List, Notice, EmptyState, PageContainer, PageHeader, StatusPill. The gallery page starts here and grows with each primitive. | 07a | S | O |
| UX-07c | Primitives, second set | Sheet, Toast, InlineSelect, BrandPicker, Skeleton; added to the gallery. | 07b | S | O |
| UX-08 | One way to give feedback | Toast and Notice at shell level; campaign toasts migrated. | 07c | T | O |
| UX-13 | One status | `lib/displayStatus.ts` per §4.3 as a pure function with the full table test; brand and channel label helpers. Changes no rule about what may be sent. | — | S | O |
| UX-09a | Design guard | §5 guard 1, with merge-base comparison and the split rule. Enforced from the pull request that lands it. | 07a, 14 | S | O |
| UX-09b | Vocabulary guard and glossary | §5 guard 2; §4.2 in `docs/glossary.md`. | 14 | S | O |

### M3 — First series: from an issue link to drafts on the calendar

Built on the current shell with the new primitives.

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-34a | Series kinds and the parent-article rule | §4.8 Membership: two kinds of entry; the exemption checks entry, reverse link, owner, brand and role; malformed memberships hold; article-only actions refused on a sequence; every reader of entries handles both kinds. Tests: a five-part sequence reaches a mocked Buffer create; article, mixed and malformed memberships are held; read and detach work for both kinds. | — | A | O+F |
| UX-35a | Sequence plans | Plan type `sequence`, 2–12 parts, stable part ids, parts without linked ideas, an outline revision number. The old drafting and check routines refuse a sequence. | 34a | A | O+F |
| UX-35b | Parts before the calendar | §4.8: an explicit "not yet placed" marker; its own editor query; no reservation, release or approval while unplaced; the generic date change and the old add-to-calendar refuse it; a placement step for sequences that needs no linked ideas and no rewriting check, creates the series entries and links, and sets post and schedule record together. Also creates the empty parts for a series written by hand. Tests: a set that is half placed, a second no-op, two placements at once. | 35a, 35d, #198, 17a, 01 | A | O+F |
| UX-35d | Sequence checks | A pure function returning notes, run against the parts as they are now; separate source-sufficiency rules for sourced and hand-written series. Never writes. | 35a, #197 | S | O |
| UX-36a | GitHub issue reader | §4.9: strict parsing, fixed requests, limits with streaming, read-only token, the grant of UX-67 checked before fetching and again when a background import finishes, provenance that only the reader can set, no logging of bodies. All existing readers and writers enforce source access in this issue. | 67, 36b | A | O+F |
| UX-36b | Source safety | §4.9: scan before storage or model use; secrets refuse; excluded passages never reach the model through text, metadata, summaries or ideas, on creation, edit, split, merge and reclassification; the citations the model actually returned are validated and kept, including title citations. | 67, 34a | A | O+F |
| UX-36c | Attach sources to a series | Attach and combine several sources on the existing tables, and take one off again while the series has no drafts, under the grant, at every point a source is listed, previewed, attached, reviewed or used. | 36a, 36b | A | O+F |
| UX-37a | Voice profiles and resolver | §4.10 table, versions, explicit setup, resolver for outline and drafting, "not set up" state; edits need the grant. | 67, 34a | S | O+F |
| UX-37b | Voice page | `/settings/voice`: view, edit, choose a brand's voice. Stands alone until the Settings area wraps it. | 37a, 07b | S | O |
| UX-38 | Outline in the brand's voice | Model call with eligible passages and a voice he has chosen for the brand; no fallback voice. Cost ceiling and estimate; clear refusal when not set up; "ask again" discards a response that is no longer current. | 35a, 36c, 37a | A | O+F |
| UX-39a | Drafts in the brand's voice | §4.8 Drafting: one run claimed before any model call, with recovery if interrupted; the run is tied to the exact outline, part ids, eligible passages, voice version, his grant and the absence of drafts, and all of that is compared in the step that stores the result; failed and discarded calls count toward the ceiling; markers per #197. | 38, 35b, 35d, #197 | A | O+F |
| UX-40 | Cadence | Dates from a rhythm; never two cadence placements on one physical channel on one day, checked in the placement step; posts that already have a date are left alone; preview. Uses the route from UX-69. | 35b, 69 | A | O+F |
| UX-68 | Corvo Labs voice, with Jake | An interview with him to write a Corvo Labs company voice, separate from his personal voice and starting from what the two share. The result is saved on the Voice page as Corvo's chosen voice. No code. | 37b, 67 | — | — |
| UX-42a | Setup: frame and Basics | Stepper; the series row exists from step 1; a visible entry and Continue on today's Series page; shows the brand's voice and links to the Voice page; drafting stays disabled until a voice is chosen. | 07b, 34a, 35a, 37b | S | O+F |
| UX-42b | Setup: Sources | A GitHub issue link; passage counts; refusals and exclusions in words. | 42a, 36c | S | O+F |
| UX-43 | Setup: Outline | Edit, reorder, add, remove or propose again. Finish saves before moving on. Offer recovery for accepted outlines without drafts. | 42b, 38, 39a | S | O |
| UX-44 | Setup: Drafts | Progress, read, open and edit a part before it is on the calendar, notes from the checks. | 43, 39a | S | O |
| UX-45 | Setup: Schedule | Rhythm, preview, add to calendar, then a direct next action: open part 1. Adds the T2 journey test. | 44, 40 | S | O+F |

### M4 — First series: scheduling part 1

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-62a | Refuse unclean text: Buffer | A Buffer send refuses text with findings. | #197, 17a | A | O+F |
| UX-69 | One route contract | `resolvePublishRoute`, and every place that works out a post's route moved onto it: the panel, the send and its re-check, the test-mode send, both refreshes, queue planning, series review and the adapter (§4.6). Includes the single-item query and post-aware refresh. | 62a, 01 | A | O+F |
| UX-18a | Readiness: every check at once | `getPublishReadiness`: independent checks from the same rules as today's send, each with its fix; approval and account review are "confirmed by this review", not blockers; unknown is its own result. Returns the exact preview and the identity that UX-19a compares. | 69 | A | O+F |
| UX-18b | Refresh before review | One action: account, then capacity; stops on failure; never reuses an older pass; never a simulated send, including on retry. A refresh or a stated manual step for every input that expires: account, capacity, plan limit, first-comment support, article evidence. Backs off when the service asks. | 18a | A | O+F |
| UX-19a | Confirm what was reviewed | §4.5 step 4, by extending the existing claim step so there is still one claim and one attempt: it checks the reviewed version first and then approves, pins and claims, or writes nothing. Validate service-returned identity and time before recording success or confirming capacity. Test: a stale confirmation changes no approval, pin, schedule record, attempt or capacity. | 18b | A | O+F |
| UX-19c | Recover an interrupted schedule without sending twice | Restore the outcome on reload. Reconcile only the matching claim and allocation. Handle late responses and require fresh review for any eligible retry. | 19a | A | O+F |
| UX-19b | Schedule review in the editor | The review and blocker panels as one component, wired into today's editor wherever a post can be sent from, in place of the separate approve, review and submit controls. Refuses to review unsaved changes. A send counts as scheduled only on a real receipt for the intended channel and time. Extends the T2 journey test to "part 1 scheduled". | 19a, 19c, 45, 07b | S | O+F |
| UX-65 | First-series readiness, with Jake | Set and verify with him: his grant and source token; the drafting key; the live-sending switches; that the Corvo Labs page is the channel the app will use, with its permissions, free capacity, both queue limits and first-comment support. Then T2 on production with a post he means to publish, ending in a real receipt. | 45, 19b, 19c, 68 | — | — |

### M5 — Calendar, editor and navigation

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-15a | Calendar on the new model | Chips, filter bar, the weekly "Needs you" query, List and Unscheduled views, phone default (§4.4). Adds the T3 journey test. | 07c, 13, 19b | S | O |
| UX-16 | Editor sheet | Sheet over the calendar; header controls; write and preview panes; hosts the review component. | 15a | S | O |
| UX-17b | Autosave | Saves in order per post; keeps his text on a conflict; flushes before review and navigation; handles a failed close. | 16 | A | O+F |
| UX-62b | Refuse unclean text: articles and batches | Article exports refuse text with findings. For a batch, posts that cannot go are left out before capacity is worked out and before the review is stored; they are listed with reasons; he confirms the remaining selection; an empty selection is handled. The existing stop when evidence changes stays. | 62a | A | O+F |
| UX-63 | Repair posts already stored | Report of stored posts with findings; "Clean and review again" for unsent ones, by UX-61. | #197 | S | O+F |
| UX-20 | Blog article in the same pattern | Missing-field checklist, then Open pull request; states per §4.3. Visual approval, export claims and date sync keep their rules. | 17b, 13, 62b | A | O+F |
| UX-21 | Details disclosure | Delivery history, identifiers and attempts behind one disclosure; the parent-article card only where it applies. | 20 | T | O |
| UX-10 | Navigation and Settings area | Grouped, data-driven nav showing only destinations that exist; More; active states; phone menu; skip link. Settings layout, routes, redirects and About. | 07c | S | O |
| UX-11a | One page frame | Series, Queue, Campaigns, Research and Verification use PageContainer and PageHeader. | 07c | S | O |
| UX-11b | AEO sub-navigation as tabs | AEO pages on the frame with one tab pattern. | 11a | S | O |
| UX-12 | Ideas inside the shell | `/ideas` renders in Shell; own header and "Reconfigure" removed; sign-in and test entry behaviour kept. | 10, 11a | T | O |
| UX-22 | New from anywhere | Shell New menu: Post and Series. Test: two clicks to a focused editor from every primary route. Adds the T1 journey test. | 10, 12, 16, 42a | S | O |

### M6 — Accounts and settings

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-25a | Accounts: model, access, resolver | §4.6 table and rules behind the route contract; the three kinds of post; server-side checks; invalid accounts stop the post. Stores nothing on posts yet and changes no send. | 19c, 67 | A | O+F |
| UX-25b | Accounts: inventory and creation | Read-only inventory from the effective configuration; idempotent creation; report of missing, ambiguous and duplicate matches; dry run. | 25a | A | O+F |
| UX-26a | By account: lookups and discovery | Account-scoped reads of destinations, observations, plans and review snapshots. | 25b | A | O+F |
| UX-26b | By account: capacity and reservations | Physical channel and organisation locking kept. Tests: the last free slot taken twice at once; two brands on one account; one brand on two accounts. | 26a | A | O+F |
| UX-26c | By account: sending and results | The adapter sends through the reviewed account; account, delivery type and physical identity bound into snapshot and claim; cancel and status checks use the original receipt. New posts begin to store their account here, on every path that creates one: drafting, the prepared importer, Ideas, Research and ordinary drafts. | 26b | A | O+F |
| UX-26d | By account: batch review | Mixed selections split by account and delivery type; one refresh per account; reviews made before the change are refused cleanly. | 26c, 62b | A | O+F |
| UX-26e | By account: the Queue screens | The two Queue panels on the account-aware queries. | 26d | S | O+F |
| UX-27a | Connections: manage accounts | List, label, allowed brands, usual account, for accounts that send through Buffer. Needs the grant. | 10, 25b | S | O+F |
| UX-27b | Connections: account status | Verified state, Check now, add from Buffer channels, plan limit and first-comment support under Details. | 27a, 26a | S | O+F |
| UX-28a | Service checks: web server | Capability checks for what runs on the web server; each reports set up, verified at, and failure in words. | — | S | O+F |
| UX-28b | Service checks: database server | The same for what runs on the database server, including Firecrawl, Buffer, drafting and email. | — | S | O+F |
| UX-28c | Connections: services | §4.6 capability rows, safe test, the fix for the right server, no secret in any instruction; runbook table corrected. Adds the T4 journey test. | 10, 28a, 28b, 27b | S | O+F |
| UX-29a | Change a post's account | §4.6 rules on the server: what it clears and when it is refused. | 26d, 17a | A | O+F |
| UX-29b | Account pickers | AccountPicker in the editor, series Basics and the schedule step. | 29a, 16, 45 | S | O+F |
| UX-15b | Retire the calendar rail | Remove the rail once every control in it has a replacement. | 15a, 27b, 28c, 21 | S | O |
| UX-23 | Phone, keyboard and contrast | Calendar, editor and review at 390px; tab semantics; focus; 40px targets; AA contrast; recovery states. | 15b, 20, 29b | S | O |

### M7 — Posts you publish yourself

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-30a | "You post": state and eligibility | §4.7 delivery type across validators, creation paths, queue and review eligibility; a stored review of the exact text, account, time and timezone, cleared when any of them changes; every Buffer entry point refuses it; the hourly check still ignores it. Adds "I post to this account myself" to Connections. | 13, 26d, 29a | A | O+F |
| UX-30b | "You post": marking as posted | Needs a current review; confirmed time and validated link; correction as its own recorded action; summaries, series counts and deletion rules agree. | 30a | A | O+F |
| UX-31 | Posting guide | §4.7 guide, phone first; needs a current review; entry in "Needs you". | 15a, 29b, 30b | S | O+F |
| UX-32a | Reminder settings | `userSettings`; Settings → Reminders; address verification. | 10 | S | O+F |
| UX-32b | Email sending | Resend adapter; "Send me a test"; service row. | 32a, 28c | S | O+F |
| UX-33 | Morning email | §4.7: hourly job, local-date claim, duplicate key, clock changes, retry with the content it claimed, approval and review re-check, signed-in links, the rule for posts moved into today. Adds the T5 journey test. | 31, 32b | A | O+F |

### M8 — Series, complete

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-34b | Series upkeep | Rename; delete the grouping, with its reservations released or refused by rule; progress from §4.3. | 35b, 13 | A | O+F |
| UX-35c | Changing a plan after drafting | §4.8: reopen rules, what is preserved, explicit clearing of approvals, refusal once anything is claimed, reserved or sent. | 39a | A | O+F |
| UX-35e | Keep series links in step | Reordering and removing parts reconcile the links; no orphans, no duplicate draft set. | 35c | A | O+F |
| UX-39b | Another take | Redraft one part with a note, under the rules of UX-35c. | 35c | A | O+F |
| UX-36d | Remove and page through sources | Removing a source marks the parts whose stored citations used it; paging for long source lists. | 36c, 35c | A | O+F |
| UX-42c | Setup: files, pasted text and writing by hand | The other two source kinds, under the same safety rules, and "Skip this, I'll write the posts myself". | 42b, 35d | S | O+F |
| UX-41 | Series list | §4.8 list; importer behind a link with docs and an example. | 07c, 34b | S | O |
| UX-46a | Series detail | Parts with date and status; open; sources. | 41, 45 | S | O |
| UX-46b | Reorder and add parts | From the detail page, on UX-35c and UX-35e. | 46a, 35e, 40 | A | O+F |
| UX-47a | Approve several parts | Batch approval of selected parts; text with findings refused. | 46a, 62b | A | O+F |
| UX-47b | Schedule several parts | One review for a selection across accounts and "you post"; a reviewed account pin for each Buffer part; per-part result by delivery type; partial completion stated. | 47a, 26d, 29b, 30b, 31 | A | O+F |
| UX-64 | Reconcile a held article export | List of held exports; reconcile after the pull request is closed; a new export identity while history is kept. From #197. | 62b | A | O+F |
| UX-48a | Article format: plans and checks | Which plans are offered, on which brands and channels, and how the call to action is handled, written into the issue with Jake's answers before it starts; article checks that do not write; the prepared importer untouched. | 35d, 20, 64 | A | O+F |
| UX-48b | Article format: setup and accounts | The format in series setup; accounts for supporting posts. | 48a, 42a, 29b | S | O+F |
| UX-49a | Campaigns: inventory | Read-only report of every campaign and where it would land: empty, partial, accepted, rejected, conflicting. | — | S | O+F |
| UX-49b | Campaigns: migration | Relationship-only, idempotent, dry run, second run writes nothing; each state mapped to a setup step with its sources and chosen ideas; groupings archived, not deleted, so nothing recreates them; reservations kept. | 49a, 35e | A | O+F |
| UX-49c | Campaigns: parity for sources and outline | The source and outline rows of the §4.8 table in place. | 49b, 36d, 46b | S | O+F |
| UX-49d | Campaigns: parity for review, and cutover | The review rows of the §4.8 table; new campaigns can no longer be created; one last reconciliation; old links redirect, under test. | 49c, 47b, 48b | S | O+F |
| UX-49e | Campaigns: removal | Campaign screens and their tests removed; verification manifest updated; nav entry gone. | 49d | S | O |

### M9 — Ideas and Research

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-37c | Research and the old editor use the voice resolver | The remaining readers of the voice constants move to `voiceForBrand`. | 37a | S | O |
| UX-50 | Idea to post | Remove the legacy buttons; "Turn into a post"; plain copy. | 12, 16 | S | O |
| UX-51 | Draft it for me | One action in the editor and on an idea; brand voice; same cost and safety rules as series drafting. | 50, 39a | S | O+F |
| UX-52 | Saved ideas feed outlines | The outline step can pull from `capturedIdeas`; adding one counts as an outline change. | 43, 50, 35c | S | O |
| UX-53a | Research: keep saved work reachable | Saved research and drafts waiting for review get a home before any tab goes. | 11a | S | O |
| UX-53b | Research is research | Drop the duplicate tabs and the prototype label; brand defaults; "Create a draft post". | 53a, 16, 37c | S | O |

### M10 — Boosts

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-54 | Boost model | §4.12: off by default; own approval; waits for the live link and the time it went live, and asks for either when missing; always by hand. | 30b, 29a | A | O+F |
| UX-55a | Create a boost | From a post and in the series schedule step. | 54, 31, 45 | S | O |
| UX-55b | Boosts on the calendar and in the email | Calendar chip, "Needs you", morning email. | 55a, 33 | S | O+F |

### M11 — Finish

| ID | Title | Scope | Depends | Model | Review |
|---|---|---|---|---|---|
| UX-56a | Guards to zero: publishing | Calendar, editor, series and settings files. | 09a, 09b, 23, 49e, 55b | S | O |
| UX-56b | Guards to zero: Ideas and Research | The Ideas and Research files. | 09a, 09b, 51, 52, 53b | S | O |
| UX-56c | Guards to zero: AEO and Queue | The AEO and Queue files. Files parked for UX-60 keep their baseline. | 09a, 09b, 11b, 26e | S | O |
| UX-57 | Journey tests, final pass | T1–T5 together on the mocked backend at 1360px and 390px, built on the journey tests added along the way. | 22, 28c, 29b, 33, 45, 15b | S | O |
| UX-58 | Documentation | Glossary, runbook, README, a short spec addendum; stale references removed. Covers every issue except UX-60. | 56a, 56b, 56c, 57, 04, 05, 08, 63, 39b, 42c | T | O |
| UX-59 | Live proof, with Jake | T1–T5 on production against a release candidate; the heuristic score. Uses the receipts of posts he really means to publish; nothing is sent only to score the proof. | 57, 58, 65 | — | — |
| UX-60 | Remove legacy surfaces (parked) | `/legacy`, `/setup`, the kanban, the content library and their dependencies, after an inventory of what depends on them. Starts only when Jake says so. | 59 | S | O |

## 9. Sequencing

```
Wave 0  UX-01 → 02 → 14                  (one chain: the publishing panel and its tests)
        UX-04, UX-05                     (independent)
Wave 1  safety rules   UX-61 → #198 → #197 → UX-17a  (#197 also waits for 34a and 36b)
        design         UX-06 → 07a → 07b
        series server  UX-34a → 35a; UX-34a + UX-67 → 36b → 36a → 36c
                       UX-34a + UX-67 → 37a → 37b → 68 (voice interview with Jake)
Wave 2  first series   UX-35d → 35b; UX-38 + 35b → 39a; 35b + 69 → 40
                       UX-42a → 42b; 42b + 39a → 43 → 44; 44 + 40 → 45
        scheduling     UX-62a → 69 → 18a → 18b → 19a → 19c → 19b (also waits for 45)
        ── PROOF 1: UX-65, T2 on production with Jake ──
Wave 3  design, rest          UX-07c, 08, 09a, 09b, 13
        calendar and editor   UX-15a → 16 → 17b → 20 → 21; 62b; 63; 10 → 12, 22; 11a → 11b
        accounts              UX-25a → 25b → 26a → 26b → 26c → 26d → 26e; 27a → 27b; 28a, 28b → 28c; 29a → 29b
Wave 4  you post              UX-30a → 30b → 31; 32a → 32b → 33
        series, complete      UX-34b, 35c → 35e, 39b, 36d; 42c; 41 → 46a → 46b; 47a → 47b; 64 → 48a → 48b; 49a → 49b → 49c → 49d → 49e
        UX-15b, UX-23
        ── PROOF 2: T1, T3, T4, T5 with Jake ──
Wave 5  UX-37c, 50 … 53b; UX-54 … 55b
Wave 6  UX-56a … 59; UX-60 when Jake starts it
```

**Thirty-six issues come before the first proof** (UX-65): three on the calendar, the five safety rules, three for the design base, eighteen for the series, including the voice interview, and seven for scheduling. Revision 2 said twenty-five; review 2 showed that today's scheduling steps and today's access rule are not safe enough to prove anything on, so the new Schedule action and the access grant are now on that route.

**Shared files are worked in order, not in parallel.**

- The publishing panel and its tests: 01 → 02 → 14 → 17a → 69 → 18b → 19b → 15a → 16 → 17b → 20 → 21.
- `convex/publishing.ts`: 61 → #198 → #197 → 17a → 62a → 69 → 18a → 18b → 19a → 19c → 25a → 26c → 29a → 30a.
- Approval, series review and the campaign tests: 34a → #197 → 35b.
- Queue planning and release: 35b → 62b → 26b → 26d → 47a → 47b.
- Research: 11a → 37c → 53a → 53b.
- `convex/schema.ts`: additive edits merge in issue order. UX-34a's change of a required field to optional lands alone, with its readers, before any other schema edit in Wave 1.
- `verification/publishing-ux.manifest.json`: each issue adds its own block; nobody edits another's.

## 10. Verification

- Every issue: tests written first; `npm run lint`, `npm run typecheck`, `npm run test:ci` and `npm run test:e2e` pass; neither guard rises; desktop (1360px) and phone (390px) screenshots in the pull request for any interface change, including the states the mockup does not show.
- `verification/publishing-ux.manifest.json` gains the acceptance criteria of each milestone; `npm run verify:feature -- publishing-ux` passes offline.
- Issues marked F add a table test for every rule they touch and a regression test proving an existing post without an account behaves as before.
- An offline journey test cannot prove that Buffer accepted a post or that an email arrived. Those are proved in UX-65 and UX-59 with real receipts.

**Existing tests that change, and who carries them forward.** Each owning issue replaces the assertions it invalidates in the same pull request.

| Owner | Existing coverage |
|---|---|
| UX-01, 02, 14 to 23 | `components/__tests__/PersistedPublishingPanel.test.tsx`; `e2e/dashboard.spec.ts`, `series-url-filters.spec.ts`, `blog-export.spec.ts`, `editorial-visuals.spec.ts` |
| UX-10 to 12, 37c, 50 to 53b | `ShellAeoNav.test.tsx`, `IdeasPage.test.tsx`, `ResearchApp.test.tsx`; `e2e/authenticated-session.spec.ts` |
| UX-17a to 19c, 62a, 62b, 25a to 30b, 47a, 47b | `convex/__tests__/publishing.test.ts`, `queueRelease.test.ts`; `e2e/buffer-foundations.spec.ts`, `destination-refresh-hold.spec.ts`, `queue-planning.spec.ts`, `queue-release.spec.ts` |
| #197, UX-34a to 49e | `convex/__tests__/helpers/campaignFixture.ts`, `campaignVerification.test.ts`; `CampaignSession.test.tsx`, `ApprovalQueue.test.tsx`, `SeriesWorkspace.test.tsx`; `convex/__tests__/campaignSeriesBridge.test.ts`, `draftGeneration.test.ts`, `cohesion.test.ts`, `queue.test.ts`, `seriesReview.test.ts`; `e2e/campaign-loop.spec.ts`, `prepared-import.spec.ts`, `series-review.spec.ts`, `article-dependencies.spec.ts` |
| UX-49e | `verification/campaigns.manifest.json` |

## 11. Risks

| Risk | Mitigation |
|---|---|
| Send-by-account changes the publishing path | Seven issues, in order, each with Astra implementing and both Opus and Fable reviewing. Posts without an account take today's path, under test. |
| One Schedule action approves or sends the wrong version | The existing claim step compares the reviewed version before it approves, pins and claims (UX-19a). Unknown outcomes are never retried automatically. |
| Autosave interacts with approval | The server rules land first (UX-17a); the client follows (UX-17b). |
| A late drafting response overwrites newer work | Requests are tied to the outline revision, sources and voice version; a stale response is discarded (UX-39a, UX-35c). |
| Private source material leaks | A grant that cannot be self-given, a read-only token, a scan before storage and before any model call, and model input built only from eligible passages (UX-67, UX-36a, UX-36b). |
| Splitting a 2,651-line file | A strict extraction contract and its existing tests, done before any redesign of it (UX-14). |
| Migrating existing campaigns and series | Inventory, then relationship-only writes with a dry run; a second run writes nothing; a last reconciliation at cutover (UX-49a, UX-49b, UX-49d). |
| The size of the work: 113 issues | T2 after 36; each wave ends in something he can use. Wave 5 can be cut or deferred without undoing earlier work. |
| Review rounds that never converge | Two whole-plan reviews have each gone a level deeper. From here the detail belongs in issue bodies, reviewed milestone by milestone, starting with the 36 on the route to T2 (§12). |
| Model cost in outline and drafting | The existing run ceiling; the estimate shown before drafting; one run per series at a time. |
| Resend sending domain not verified | "Send me a test" in Settings; the service row reports the failure in words. |
| The repository is public | Mockup and fixtures use invented content; no real issue text, notebook or key is committed. |

**Not verified by anyone yet:** the state of the live Buffer account, the production server switches, and whether any published post contains a source marker. UX-65 checks the first two with Jake. Whether a second person can sign in to production today is also unverified; UX-67 does not depend on the answer.

## 12. Roles and model routing (J4)

1. Fable wrote the plan and initial drafts. While Claude quota is unavailable, Astra 6.3 coordinates work in T3. Use Sol 6.1 or Terra 6.1 for routine drafting and edits. Reserve Astra for decisions that need its reasoning.
2. Astra 6.3 reviews the issue bodies at medium effort, milestone by milestone. Jake chose to skip further whole-plan review. The first batch covers 36 prerequisites and the proof itself. The [issue index](issues/publishing-ux/README.md) links the filed tickets and their local copies.
3. Jake approves. Nothing is built before that.
4. Each issue is implemented by the model in its row, in its own worktree and pull request, from the issue text alone.
5. Opus 5.5 reviews every pull request. Fable 5.2 also reviews those marked F.
6. Jake merges, or delegates merging per milestone.

## 13. Out of scope

Content bundles and the command-line push (#196); LinkedIn Articles and newsletters; short video, carousels and image generation changes; new services for Reddit or X; in-app storage of keys; analytics; multi-user roles beyond what exists; redesign of the AEO/SEO flows beyond the shared frame and primitives.

## 14. Review history

| Rev | Date | Reviewer | Verdict |
|---|---|---|---|
| 1 | 2026-12-17 | GPT-6.3 Astra | Not ready. 15 findings to settle before building, 10 to fix, a slicing table, 13 corrections to §3, verdicts on A1–A12. |
| 2 | 2026-12-17 | GPT-6.3 Astra | Not ready. 13 findings to settle before building, 8 to fix, changes to the issue list. Judged the shorter route credible and the four slicing differences sound or conditionally sound; withdrew its B12 claim. |
| 3 | 2026-12-17 | — | Answers every finding of review 2 (§16). Jake chose to skip a third plan review and review the issue bodies instead. |

## 15. Review 1: findings and answers

Issue ids in this section are those of revision 2; §16 lists what changed afterwards.

I read the code behind B1, B2, B4, B8, B9 and B11 myself and confirmed each. One claim in B12 is wrong and is noted there. Everything else is accepted on the reviewer's evidence.

### Before build

| # | Finding | Answer | Where |
|---|---|---|---|
| B1 | A LinkedIn-only series is still held by the parent-article rule | Accepted. Confirmed in `convex/articleDependencies.ts:36-51`. | §3.1, §4.8 Membership, UX-34a |
| B2 | Generated drafts have no schedule record, so they cannot be edited; hand-written series fail the completeness check | Accepted. Confirmed in `convex/publishing.ts:1265-1266`. | §4.8, UX-35a, UX-35b, amended #198 |
| B3 | Reopening, redrafting and reordering can corrupt a series; a late response can overwrite newer work | Accepted. | §4.8, UX-35c, UX-35e, UX-39a |
| B4 | The existing checks insert a post and rewrite text | Accepted. Confirmed in `convex/cohesion.ts:81-179`. | §4.8 Pure checks, UX-35d, UX-48a |
| B5 | "No account means the brand's default" silently retargets posts | Accepted. Posts without an account keep today's route; new posts store one. | §4.6, UX-25a, UX-25b |
| B6 | Send by account also changes queue, capacity and batch review | Accepted. One issue became four. | §4.6, UX-26a to UX-26d |
| B7 | Readiness needs more than two refreshes; approval cannot be a blocker in a review that grants it | Accepted. | §4.5 step 1, UX-18a, UX-18b |
| B8 | Three calls in a row can approve or send a version he did not review | Accepted. Confirmed: the pin stores the schedule from the database, not the reviewed one (`convex/bufferDestinations.ts:29-33`). | §4.5 steps 4–5, UX-19a |
| B9 | Autosave can silently revoke approval or desynchronise a queued post | Accepted. Confirmed in `convex/publishing.ts:1249-1316`. | §4.5 Saving, UX-17a, UX-17b |
| B10 | "You post" needs an explicit delivery contract | Accepted. | §4.7, UX-30a, UX-30b |
| B11 | #197 and #198 cannot ship unchanged | Accepted. Confirmed: #197 forbids approving text with a marker and also requires `seriesReview.test.ts:597-640`, which approves one, to pass unchanged. | A5, UX-61, #198, #197, UX-62a, UX-62b, UX-63, UX-64 |
| B12 | GitHub import needs an authorisation and fetching boundary | Accepted, with one correction: the existing link fetcher does validate every redirect hop (`route.ts:53-83`); it does not follow redirects blindly. The conclusion stands, and the reader does not use that fetcher. | §4.9, A14, UX-36a, UX-04 |
| B13 | The existing scan does not keep flagged passages out of the model | Accepted. Flagged passages are now excluded, not "kept for context". | §4.9, UX-36b, mockup |
| B14 | The seeded voice would write a company series in a personal voice | Accepted. | §4.10, A15, UX-37a, UX-37b |
| B15 | The campaign migration cannot reuse the existing bridge | Accepted. | §4.8, UX-49a to UX-49d |

### Should fix

| # | Finding | Answer | Where |
|---|---|---|---|
| S1 | Status precedence is undefined | Accepted. | §4.3, UX-13 |
| S2 | T1 and T3 need a creation and navigation contract | Accepted. | §4.1, §4.4, UX-02, UX-15a, UX-22 |
| S3 | T4 needs capability checks | Accepted. | §4.6, UX-28a to UX-28c |
| S4 | Reminder and boost timing | Accepted. | §4.7, §4.12, UX-33, UX-54 |
| S5 | Retiring Campaigns loses functions; the rail and Research hold controls with no replacement yet | Accepted. | §4.8 table, UX-15b, UX-49c, UX-53a |
| S6 | The guards as written miscount and block the file split | Accepted. Also fixed: revision 1's table barred "post" and "series" by mistake. | §4.2, §5 |
| S7 | The split is feasible under a strict contract | Accepted. | UX-14 |
| S8 | Test replacement needs owners | Accepted. | §10 |
| S9 | The mockup promises more than the data supports | Accepted for every listed line; the mockup is corrected. Screens for Basics, voice editing, the phone list and the recovery states are not added; each interface issue carries screenshots of them. | mockup, §10 |
| S10 | The live rehearsal comes before its prerequisites | Accepted. | UX-65, §9, A8 |

### Slicing

Every row of the reviewer's table is applied in §8, with four differences:

- **UX-09a, UX-09b.** The guards run after the file split (UX-14) and also allow counts to move when a file is split, so they do not block it.
- **UX-18a.** It does not wait for accounts. It reads the route through one resolver that UX-25a later replaces, which keeps the route to T2 short.
- **UX-19b.** The review panel is built once as a component in today's editor and re-hosted by the sheet (UX-16).
- **UX-35c, UX-35e, UX-39b.** They follow the first proof. Until then a plan is drafted once, as it is today, with the stale-response check already in UX-39a.

The shorter route to the original job is adopted as M1 and M3.

### Corrections to §3

All thirteen are applied in §3: C1 blog lead (series attach and schema, not the bridge); C2 a series is created at the calendar step; C3 suggestions are templates filtered by evidence; C4 the legacy editor also reads voice; C5 marker leakage is possible, not observed; C6 the calendar anchor; C7 default filters; C8 which blockers already disable the button; C9 the mapping can be overridden; C10 refresh failures; C11 status types; C12 the glossary's existing rule; C13 button treatments.

### Assumptions

| # | Reviewer | Result |
|---|---|---|
| A1, A12 | Needs the owner | Jake approved both on 2026-12-17. |
| A2, A3, A4, A6, A8, A9, A10 | Agree | Kept. A3 no longer says "unlinked". A8 moves the setup earlier. |
| A5 | Disagree | Changed: both issues are amended. |
| A7 | Needs the owner | Jake approved it on 2026-12-17. |
| A11 | Disagree | Changed: nothing assumes a spare Buffer channel. |

## 16. Review 2: findings and answers

I confirmed R1 and R8 against the code myself. All thirteen findings are accepted. Where an answer differs from what the reviewer proposed, it says so.

### Before build

| # | Finding | Answer | Where |
|---|---|---|---|
| R1 | The role check does not protect private repositories: any signed-in account can give itself the owner role | Accepted. Confirmed in `convex/publishing.ts:181-199, 355-361`; the email allowlist is in `proxy.ts` only. A grant that cannot be self-given replaces "owners and editors", and covers voice and accounts too. | §3.5, §4.9, A14, UX-67, UX-36a to UX-36c |
| R2 | A part without a date needs an explicit state across every reader and writer | Accepted. An explicit marker, its own editor query, no reservation, batch or approval until placed. | §4.8, A16, UX-35b, UX-61 |
| R3 | Making the article optional breaks existing readers of series entries | Accepted. Two kinds of entry, each validated; article-only actions refused on a sequence. | §4.8, UX-34a |
| R4 | #198 and first placement are not yet executable | Accepted. A per-post table in #198; a separate placement step for sequences in UX-35b. | #198, UX-35b |
| R5 | Outline and source version numbers are not enough to detect a stale drafting response | Accepted. The run is claimed first and tied to the passages' content and sensitivity, not a version number. The minimum moves into UX-35a and UX-39a. | §4.8 Drafting, UX-35a, UX-38, UX-39a |
| R6 | Excluded passages can survive through derived text; stored citations are what was offered, not what was used | Accepted. | §4.9, UX-36b, UX-36d |
| R7 | Safe saves cannot be server-only | Accepted. UX-17a includes the callers and the other paths that write, and now follows the panel split. | §4.5, UX-17a, UX-19b |
| R8 | Today's scheduling steps are not a safe proof: no reviewed version, a simulated fallback, success reported without a real receipt | Accepted. Confirmed in `PPP:724-736`. Of the two options offered, I took the first: the new Schedule action moves onto the route to T2, because temporary safeguards on screens that are about to be replaced would be built twice. | M4, UX-65, §9 |
| R9 | There is no single place where a post's route is worked out | Accepted. UX-69 creates the contract and moves every consumer onto it. | §4.6, UX-69, UX-25a, UX-26c |
| R10 | The confirm step must extend the existing claim, and recovery must be specified | Accepted. | §4.5 steps 4–5, UX-19a |
| R11 | Held posts must be left out before capacity is worked out and before the review is stored | Accepted. | UX-62b, UX-47b |
| R12 | "You post" needs a stored review of what was confirmed | Accepted. | §4.7, UX-30a, UX-30b, UX-31 |
| R13 | The campaign migration needs mapping and cutover rules | Accepted. | §4.8, UX-49a to UX-49d |

### Should fix

| # | Finding | Answer | Where |
|---|---|---|---|
| F1 | Status precedence still overlaps and omits states | Accepted. Test mode now sits above Published; the two kinds of cancellation are separated; service drafts and edited-after-sending are added. | §4.3 |
| F2 | Freshness rules for every expiring input | Accepted. | §4.5, UX-18b |
| F3 | Cadence promised a per-account rule before accounts exist | Accepted. The rule is per physical channel, applies to cadence placement only, and is checked in the placement step. | UX-40 |
| F4 | Choose the voice before the outline, not before the drafts | Accepted. | §4.10, A15, UX-38, UX-42a |
| F5 | Reminder and boost timing gaps | Accepted. | §4.7, §4.12, UX-33, UX-54 |
| F6 | More fixtures assume approval of marked text | Accepted. | #197, §10 |
| F7 | The article format leaves product decisions to the implementer | Accepted. UX-48a's issue is written with Jake's answers before it starts. | UX-48a, UX-48b |
| F8 | Remaining corrections to §3 and the mockup | Accepted, with one exception: the heuristic table's current column does total 9, not 8 (1+0+1+1+2+1+1+1+1+0). The false "Saved" claim is withdrawn; I could not reproduce it either. All eight mockup lines are corrected. | §3, mockup |

### Issue list

Applied as proposed: UX-01 and UX-03 merged; UX-10 and UX-24 merged; UX-07b split so the first series needs only its own controls; UX-13 lowered to Sol with one review; UX-26d, UX-36c, UX-48 and UX-49c split; the first-series subset of sources, voice and setup separated from the rest (UX-36d, UX-37c, UX-42c); "add a part" moved to UX-46b; the ordering on shared files written into the dependency columns; review marks raised where an issue touches access, accounts or public text; UX-59 now depends on every issue except UX-60.

Different from what was proposed:

- **UX-04** stays independent of the safety work. It is reduced to showing controls that already exist and changes nothing about who may add or attach a source.
- **UX-66** is removed. Fixtures are added by the first issue that needs them.
- **UX-42b and UX-43** stay separate.
- **UX-14** moves into the safety milestone, because UX-17a now changes the panel's callers and should do so after the split.

Before the issue review, revision 3 had 35 prerequisites for the first proof: 33 for the reasons in R1 and R8, the voice interview Jake asked for (UX-68), and the route contract split out of UX-18a when the issue text was written (UX-69).

## 17. First issue review, 2026-12-17

Astra 6.3 at medium effort reviewed 36 drafts against `9c118e3`. Verdict **Ready with changes**. The edits below include one split, UX-19c. The resulting batch has 37 drafts including the production proof. The review assessed specifications and code. It did not test production or verify a live send.

| Finding | Change to the drafts |
|---|---|
| 1 | UX-36a enforces access before storing private sources. UX-36c adds series operations. |
| 2–3 | UX-36b, UX-38 and UX-39a exclude derived material with ineligible grounding, limit total input, and recheck the grant and digest before each request. |
| 4–5 | UX-61 and UX-17a check all claims and independent receipts, preserve guarded article date sync, and intersect placement rules with dispatch protections. |
| 6 | #198 and #197 check the entire set before any bridge write. Only a successful run may fill missing links. |
| 7 | UX-17a pins edit versions across reactive updates and covers approval loss on metadata edits. |
| 8–9 | UX-19a requires returned evidence. UX-19c owns durable recovery, shared with readiness and the editor. An editor’s negative search alone cannot authorize a duplicate. |
| 10–11 | UX-35a, UX-38, UX-39a, UX-43 and UX-44 enforce field limits and save ordering, expose expired runs, and allow correction before any drafts exist. |
| 12 | UX-35b excludes unplaced parts from ordinary lookup and attachment. |
| 13–14 | UX-45 scopes copy tests to new controls. UX-65 uses an unsent two-part preflight, checks permission in Buffer and reconciles any earlier attempt. |
| Suggestions 1–3 | UX-36b owns path matching and citation validation. #197 owns cleaning and keeps the proposed no-override policy. UX-06 and the prototype use darker subtle text. UX-34a precedes the source and voice schema work. |
| Suggestions 4–5 | UX-36c and UX-42b use live eligibility and paged previews. UX-42a and both paid actions check editor access to the target brand. |
| Suggestions 6–7 | UX-69 covers the single-item query and post-aware refresh before UX-40. UX-68 verifies the chosen voice on the Voice page and checks disclosure locally. |
