# Queue: keep the feed full

Status: rev 4, 2026-12-24. S1, S2, S3 and the server part of S5 are live. Owner interview done (18 answers, §2). Built by Claude Opus 5.6; GPT Astra 6.3 reviews this plan and every slice adversarially. Astra found rev 1 not ready. On rev 2 it cleared S1 and S2 to build with corrections and kept S4 (automatic sending) not ready. Rev 3 made those corrections. Rev 4 replaces S4 with a much smaller design, which is reviewed before any of it is built. §8 lists the answers.

This repository is public. Real post text, audience numbers and account ids stay out of this file, tests and pull requests.

## 1. What is wrong today

`/queue` (`components/QueuePlanningPanel.tsx`, `components/QueueReleasePanel.tsx`) shows one flat list of every LinkedIn post twice, with its internal reasons for not being sendable.

| Problem | Cause |
|---|---|
| Published, cancelled, missed and unfinished posts sit in one list | `buildQueuePlan` returns every LinkedIn post and calls anything unsendable "held" |
| Internal ids, hashes and receipts on screen | `QueueReleasePanel` prints the stored review |
| An old cancelled test is ticked and called "queued" | the last review is restored into the selection; its row status is never updated after cancellation |
| "Dry-run candidates" | a build-time tool that saves a copy of the list and sends nothing |
| Approved posts missed their dates in silence | Buffer's free plan holds 10 scheduled posts per channel. The first ten filled it. The rest needed someone to return and queue another batch, and nothing said so |
| Posts published directly on LinkedIn are invisible | Resonate only knows what it sent |

## 2. Decisions (owner, 2026-12-24)

| # | Decision |
|---|---|
| Q1 | The page leads with keeping the feed full: coming weeks, open days, what can fill them. Clearing stuck work comes second, and stuck posts are material for open days. |
| Q2 | Import what was really published on LinkedIn, however it was posted, for all connected accounts, as far back as Buffer goes, then daily. Imported posts are read-only. |
| Q3 | A missed post gets a proposed new date. The whole plan is reviewed and accepted once. |
| Q4 | Corvo Labs page: 3 posts a week. The CI series keeps five daily dates, Dec 28 to Jan 1. |
| Q5 | Suggest the page first. For the strongest articles, also offer a version for the owner's profile, posted by hand until #373. |
| Q6 | A missed post nobody saw keeps its text. An article already promoted gets a new draft with a new angle. |
| Q7 | New angles come from a typed note, unused parts of the article, saved Ideas, and newer articles and posts. |
| Q8 | Any live article can be promoted again 60 days after its last promotion. Never promoted comes first. |
| Q9 | Gaps are suggested. Drafting happens on a click. |
| Q10 | Automatic top-ups: a post whose exact text, account and time were confirmed goes to Buffer when a slot opens, without another click. Switched on by Claude once tests and Astra pass. |
| Q11 | Monday email, a count on Queue, and a same-day email for a failed or missed post. |
| Q12 | Imported posts are voice samples. They produce proposed edits to a saved voice. Nothing changes without approval. |
| Q13 | Claude merges and releases each slice after full tests and an Astra review. |
| Q14 | Test items are archived, not deleted. |

Q1 replaces decision J10 of the publishing plan ("Queue sits under More").

## 3. Rules that do not change

1. Nothing is sent unless its exact text, images, first comment, account and time were confirmed by the owner.
2. One confirmation authorizes one attempt. Whatever that attempt's result, another attempt needs a new confirmation.
3. Every existing check in `readPublishReadiness`, `bufferSubmissionContext` and `claimBufferSubmission` still runs. This work adds callers, not exceptions.
4. A suggestion never changes a date, a text or an approval. Accepting does.
5. No model call without a click.
6. A provider problem never looks like an empty state. "We could not check" is its own message.
7. A confirmed time is never moved automatically. If it passes, the confirmation expires and the owner is told.
8. Brand membership is not account ownership. `seedMvpWorkspace` gives any signed-in user every brand, so anything that reads a real account's posts, or sends without a click, needs a `linkedInAccounts` row (§5 S1).

## 4. The page

One account at a time, chosen by brand. `?brandId=` and `?seriesId=` keep working; a series highlights its posts and never changes the coverage count.

1. **Answer.** Account, next 14 days, one count line and one sentence:
   > **Corvo Labs · Next 14 days**
   > 4 in Buffer · 1 confirmed, waiting for a slot · 2 not confirmed · 1 open day
   > Friday needs a post. **Fill Friday**

   Priority of the sentence and its one button: failed or unclear send → missed or expired post → a dated post nobody confirmed → open day → "Covered through Jan 7". Only posts Buffer accepted, posts confirmed and waiting, and posts already out count as covered. Drafts and unconfirmed dates never do.
2. **Needs you.** At most five rows, each with one action. Hidden when empty.
3. **Next two weeks.** One line per day that has something or is open. **Show two more weeks** extends it. An open day shows its suggestion and why.
4. **Fill open days** opens one panel: proposed dates for every open day, and tabs to swap in Missed, Promote again or Drafts.
5. **Already out**, closed by default: published posts, by Resonate or directly on LinkedIn, with link and reach.
6. **Account line**, closed by default: "4 of 10 Buffer slots used, checked 2 minutes ago", limits, last import. `ScheduleReview` and `PostDetail` link here for limits, so it opens from `?section=limits`.

Status words, used everywhere on the page: **Live**, **In Buffer**, **Confirmed, waiting for a slot**, **Not confirmed**, **Draft**, **Missed**, **Needs a check**, **Failed**. "Scheduled" is not used, because today it also means "approved with a date but never sent to Buffer".

**Detail panel** (one, for every row): the full text, the article it promotes and whether it is live, every other post that promoted that article and when, series, account, dates, and the actions that apply. No ids, hashes, receipts or fingerprints.

Copy uses the words of the publishing plan §4.2. New barred words on this page: held, eligible, dry run, reservation, receipt, payload, packet, capacity observation, provider.

## 5. Slices

Each slice ships as **two pull requests**: Convex first (additive only), then the screen once production Convex has the functions. Vercel publishes a merge minutes before the GitHub job deploys Convex, so one combined pull request breaks the page in between. Functions the old page calls are removed in a last cleanup pull request, not with the new page.

### S1 — What was really published

- `linkedInAccounts`: `userId, brandId, organizationId, channelId, channelName, kind ("page" | "profile"), importEnabled, createdAt`. Binds one person to one physical account. Written only by an internal function that needs the deployment key; no public function creates or widens a row. Checked on every import, every read of imported posts, every confirmation and every automatic send. If Buffer later returns a different channel for that brand, the import refuses.
- `lib/historyChannels.ts` finds the account for a brand once, at binding time. Separate from the send mapping, so importing a profile can never make it sendable.
- `lib/readBufferHistory.ts`: read-only GraphQL, 50 posts a page, sorted newest first. Checks GraphQL errors, cursors, status and channel of every row. Keeps pages read before a failure and reports incomplete.
- `linkedInPosts`: `userId, brandId, organizationId, channelId, providerPostId, origin ("linkedin" | "buffer"), text, sentAt, url?, metrics?, links, postId?`. Unique by account and provider post id. A post missing from a later result is kept.
- `postId` is set from the provider post id, or when the owner says "this is that post" (§S2 `markPosted`).
- **Links.** LinkedIn rewrites every link in a published post to `lnkd.in`, and Buffer returns that text; all links in the real history look like this. Each short link is resolved once from LinkedIn's public notice page, never followed, and stored with the post. Addresses are compared without `www`, query or trailing slash. A post promotes an article when its links match, or when its local post has a companion link to it, so a link placed in the first comment still counts.
- **Already posted?** Compares the text as it would be sent, with links and hashtags removed. A match is equal text, or 60% of the shorter text's 4-word runs. Posts under 12 words match when at most one word differs. It is a question, never a silent join. The answer is kept for that pair and both text versions. An unanswered match blocks confirmation and automatic sending.
- Import runs on click, daily, and in every top-up before anything is sent (S4). If it cannot run, the top-up waits, and the page shows what is wrong with the account.
- Proven on the real accounts, read-only, before building: posts written on LinkedIn are returned for the page and the profile, with origin and numbers.
- Calendar: imported posts with no Resonate post appear as "Posted on LinkedIn", read-only.

### S2 — The new page

- `lib/feed/schedule.ts` (pure). One feed timezone per account, saved with the cadence. All weeks, days and "today" are computed in it. A post saved in another timezone is placed on the feed day its instant falls on.
- Every day has one of three states. **Covered**: live, accepted by Buffer with a time, or confirmed and able to go by itself. **Needs you**: something is dated there but not confirmed, or is blocked. **Free**. Buffer drafts, missed dates and blocked confirmations are never covered.
- Weeks are worked out whole, then cut to the days shown. Short by = max(0, cadence − covered days). New suggestions = short by − days that need you, because confirming those closes the gap first. Fixed series and hand-dated posts are placed first and never moved. Holidays only remove days from suggestions. Preferred weekdays first, then other free weekdays, never two on one day, never less than two hours ahead. If fewer days remain than the target needs, the rest is reported as "2 short this week", not squeezed in.
- `lib/feed/suggest.ts` (pure). Walks open days in order and reserves each post **and its article** as it goes, against what is out, dated and already proposed. Unused originals of one article are at least 14 days apart, repeats at least 60. Order: missed, undated approved, never-promoted article, longest-ago article. Every suggestion carries its reason.
- `lib/feed/classify.ts` (pure): one status per post, from dispatch evidence through `lib/postDispatchState.ts`. It never decides whether a send is allowed.
- `convex/feed.ts`: `overview`, `acceptDates`, `saveCadence`, `markPosted`, `archive`, `restore`.
- `acceptDates` validates **every** row before writing any, including rows whose date does not change: owned, LinkedIn, unique in the request, not archived, not a pending or rejected variant, not unplaced, current save version, current series revision, dispatch state allows a date change, an explicit time and timezone, a future instant, the same current intent and account, and editor access. Then it builds the calendar **as it would be after the change** and checks that for two posts on one day, series order, article order and spacing, so swaps work and two moves to one day fail. It throws on the first failure so nothing is saved. It never touches a blog post, so it cannot trigger a GitHub date sync.
- `lib`-level **publication hold**, one function used by readiness, submission context, claim and the last check before the request: published by hand, joined to an imported post, unanswered match, archived, manual only.
- `markPosted`: stores the LinkedIn link and date as publication evidence that the hold reads. The dispatch loader alone is not enough: `bufferSubmissionContext` and `earlierSend` do not use it. If an imported post has that link, they are joined instead of listed twice.
- `archive`: `v2Posts.archivedAt`. Only unsent or confirmed-cancelled posts. Hidden from calendar, queue and pickers. Refused at claim. Series archiving stays in PR #385.

### S3 — Tell him (before anything sends by itself)

- `feedWatch`, hourly, runs even when sending is switched off or Buffer is down: finds failed sends, unclear results, posts whose time passed, and confirmed posts with no slot within 24 hours of their time.
- `feedEmails` is an outbox: `userId, kind, key, body facts, status ("pending" | "sent" | "failed"), tries, sentAt`. The row is written with the event, sent by a separate action, retried while pending, and carries its key as Resend's idempotency key. A crash between writing and sending leaves a pending row, not a lost alert.
- The address is in a new owner-scoped table. The existing `settings` table has no owner and every signed-in user reads its first row.
- Failures and unclear results write their outbox row in the same transaction that records the outcome. Passing dates are scheduled against the exact time. The hourly scan only catches what those missed. After five tries a row is `failed` and shown on the page.
- Monday 07:00 in the feed's timezone: last week's posts, this week's posts, open days with suggestions, what needs him.
- Missing settings show "Email is not set up" on the page. The count on **Queue** works without email.

### S4 — Confirm now, send when there is room (rev 6)

**Why so small.** Almost all of it exists: `buildReviewed` keeps one digest per part of a post, the claim compares them in the transaction that takes the place, and an attempt records everything that happens afterwards. Missing is a place to keep a "yes" until there is room, and something that acts on it.

**What the owner does.** Nothing new. "Review and confirm" shows the same preview as today. When a full queue is the only thing in the way, the button is there as well, and the sentence under it says: "Buffer is full. Resonate sends this there as soon as a place is free." The row then says **Confirmed**, and counts as going out. "Take it back" undoes it. When Buffer has room, confirming sends right away, as today.

**Table `sendConfirmations`:** `userId, brandId, postId, post (digest), parts, dueAt, confirmedAt, updatedAt, attemptId?, takenBackAt?, held?: {code, at}`. One row per post; confirming again replaces it.

- `post` is a digest of the whole saved post, its publishing record, its article and its series. Every function that edits, approves, unapproves, archives or restores a post changes its `updatedAt`, so a change that is undone again still ends the confirmation, and no edit function needs to know about this table. Left out is only what sending and checking write themselves: `bufferAssetBindings` of the post, `activeBufferClaimKey` and `updatedAt` of the record.
- **Its article:** the editorial fingerprint, the artifact version and `updatedAt` of the article's post. Checking the article again changes none of them (`articleDependencies.ts:184–197` writes `blogPrStatus`, `blogPrUpdatedAt` and `status`).
- **Its series:** id and `revision` of every series it is in, by link or by campaign, found the way `archivedSeriesId` finds them. Archiving and restoring raise the revision (`series.ts:262`).
- `parts` is what `buildReviewed` returned, without `evidence` and `version`, which are about the moment of sending. It covers the account, which is not in the post, and the images, and gives the words for what changed. `payloadHash` stays in it as an extra comparison.

**One pure function decides what a confirmation is worth now:** `confirmationState(row, current, now)` → `waiting`, `changed` (with what), `too-late` (less than 15 minutes to its time), `taken-back` or `used` (it has an `attemptId`). The page, the watcher, the step that sends, the claim and the last check all call it. Nothing has to run for a confirmation to end, so a worker that is switched off or stuck cannot leave one standing.

**Confirming (`sendConfirmations.confirm`, a mutation).** Runs `readPublishReadiness`, which gets one more result: `waits: true` when every check passes except `capacity`, and that one says "full". It then returns the preview and the reviewed value, as for a ready post. A full day (the daily ceiling) is a different answer and does not wait. The mutation compares the value the screen showed with the current one, like the claim does. Then it approves the text and stores the account review with the same two functions the claim uses, and writes the row last, so that its digest includes them. It needs an editor of the brand, a post that is not a pending or rejected variant, no launch reservation for this post, and a `linkedInAccounts` row that ties this person to exactly this account.

**The step that sends (`topUp.run`, an internal action).** Once an hour, after the status check and inside the same job, and once right after a confirmation. One run works through the confirmations of an account in the order of their times, with one budget. It never starts itself again.
1. Stop unless `BUFFER_TOP_UPS=on`.
2. **Choose without asking Buffer.** A confirmation is taken when it is `waiting` and everything passes that can be known from the database: the readiness checks other than account, space and article, the repeat check, and one post a day. The article is checked next, which asks the article's own site and not Buffer. What does not pass is held, with its reason, and costs no Buffer request, however long it lasts. Nothing left: stop.
3. **Is there likely to be room?** From the last complete count: a post in it is taken as gone only when its time plus ten minutes lies after that count and before now. One that was already overdue when it was counted is stuck, and still takes its place. Claims the count does not show are added. No likely room, and the count is less than 23 hours old: stop.
4. **Not too often.** A run that asked Buffer and could send nothing notes that on the account (`linkedInAccounts.topUp: {at, problem}`). The next one waits six hours, unless a confirmation, the account or the limit changed since.
5. Take the shared Buffer lock, with one budget for everything below and the importer's reserve of 300 requests a month. `finishPoll` gives both back, whatever happens.
6. Read once per run: the account, what is on LinkedIn, and the queue. If one of them does not finish, nothing is sent. The queue count now also brings the text of each waiting post, so a post that was scheduled by hand is compared like one that is out, on whatever day it is. A row on this account without a readable text makes the count incomplete.
7. For each chosen confirmation, while there is room: look again at the repeat check and one post a day, now with fresh facts. **One post a day:** if the count or LinkedIn has a post on that day that Resonate did not send, it is held. A different text on the same day is not a repeat, but the owner may have replaced this one by hand.
8. `readPublishReadiness` for the owner. Everything has to pass, and approval and account review have to pass as well: "confirming will approve this" is not enough here.
9. `executeBufferSubmit` with the fresh reviewed value and the confirmation's id. Upload, claim, last check, receipt and recovery stay as they are. Its branch for a switched-off gate asks a public query that needs a session; for this caller it only returns the refusal.
10. Count the queue again before the next one. An unclear answer ends the run.

**The claim, in its one transaction, also requires:** the confirmation belongs to this post and person and is `waiting`; its digest and parts equal the current ones; the post and its record are approved right now; the post is not a pending or rejected variant; the account link is still there. In this mode the claim never approves anything. It sets `attemptId`. From then on the confirmation is used up, whatever the result, and the post shows what the attempt says, through the rules that exist. A lost answer is "needs a check", never a second try.

**The last check before Buffer creates the post** is not the same comparison, because the claim itself wrote an attempt and the claim key. It requires that the confirmation is the one this attempt used up and was not taken back, that the digest is still the same (it leaves out what the claim writes), that all parts are the same except `attempt`, and that the switch is on and the account link is there. Whether another send exists is asked by the check that is already there for reviewed sends (`publishing.ts:3212`). The upload before the claim stores files only; it never touches an approval.

**When it does not work out.**
| What | Then |
|---|---|
| Text, image, first comment, date, time, account, article, series or approval changed, or post or series archived | `changed`. The post says "Not confirmed" again, with what changed. Undoing the change does not bring it back |
| Taken back | "Not confirmed" |
| Less than 15 minutes to its time | `too-late`. It becomes a missed post, and the owner gets the email about it |
| Article not live, looks like a post that is out or waiting in Buffer, another post that day, first comment support ran out (it lasts 24 hours; the sentence says where to renew it) | Held, with the sentence from the check and the way out. The next post in line is tried. Looked at again every hour without asking Buffer |
| Image refused by Buffer | Held until the image is changed, which ends the confirmation. Not tried again |
| Account disconnected or paused, sending switched off, Buffer asks to wait, few requests left, the count or the import failed | The whole run stops. Nothing is written on the post; the page shows the account's own problem as it does today. Tried again after six hours |

**The watcher does not depend on the worker.** `feedWatch` reads confirmations itself, also when sending is switched off or Buffer is down. A held one counts as "needs you" in the page's first sentence, the menu number and the Monday email. The owner gets a same-day email when a held post has less than 48 hours left, and when any confirmed post has less than 24 hours left and is still not in Buffer, with the reason if one is known. For that, `worthALook` and `lastChange` look at the newest change in `sendConfirmations`, and `nextTurn` includes the moments 48 hours, 24 hours and 15 minutes before the time of a confirmed post.

**The limit.** Today the owner has to type in Buffer's limit again every 30 days, or nothing can be sent. Buffer reports its limit with every count. So the limit that counts is Buffer's number, or the owner's own lower ceiling if there is one, which no longer runs out. An unknown number, an incomplete or old count, and the daily ceiling refuse as they do now. Zero shows as "Paused by you".

**Requests.** About twelve for a run that sends one post: account 2, LinkedIn 3, count 2, create 1, checks 3, and up to a few more for images. Each further post in the same run costs about six. With thirteen posts a month, one look a day, the status checks (400 in a normal month with ten places taken) and the daily import, a normal month is about 850 of 3,000. A problem that lasts costs at most four tries a day. The simulated months in the tests count every request, also failed ones and those that wait for an image.

**Built a little differently.** What the code does where it is not what stands above:
- A full day (the daily ceiling) is judged apart from a full queue, so that a post never waits for a place that would not help it.
- The requests a send needs are set aside before the claim, after any images are there. A confirmation is never used up by a run that cannot finish.
- A run asks in this order: what waits in Buffer, then what is out on LinkedIn, then it sends. Nothing is sent unless the reading of LinkedIn began after the count. In the other order, a post that goes out between the two answers would be in neither. Each of the three takes the shared lock by itself. When something else is using Buffer the run ends without a pause, and the next one is within the hour.
- The queue is counted once per round, and the count is good for three minutes. The claim adds what was just sent. Right before each claim the queue is read once more: when a post came, went or was changed there, and Resonate did not send it itself, everything is counted and read again, once in a run. What is left waits for the next run.
- A post from Resonate that was changed in Buffer itself is compared by what it says there now. A changed link, tag or sign counts as a change, another line break does not. One that still says what was sent is not compared again, because the owner may have said already that the two are different.
- Images that Buffer does not have yet are brought there first, and nothing is sent in that step. It can take minutes, also when it fails, so Buffer and LinkedIn are read again before any post goes.
- Taking a confirmation back also stops a sending that the owner started by hand and that is still uploading images: what they reviewed no longer holds, and they read it again. A second tab that still shows the review from before cannot confirm it either.
- A post that Buffer refused once and that was confirmed again counts as missed when its time passes without another try. The owner hears about that too, because the first email was about something else.
- A post that went out with only an image has no words. It is known to have none, and it stops nothing.
- What the waiting posts say is read with every count, in the same request, and only kept for the account itself. So a post that looks like one in Buffer is not sent by hand either: the review names it, and the same question is asked again up to the last step before the request. Automatic sending held such a post before, and "Review it again" could still send it.
- With an own limit of 0, confirmed posts are shown as held and cover no day.
- A reservation takes a place from others, but does not count as a free one for its own post any more when the queue is full. With a reservation of its own a post only needs one free place in Buffer, whatever others have reserved.
- An image that Buffer refused is tried again once a day, because the refusal can be about Buffer and not about the image.
- An email about a confirmed post that cannot go comes two days before, and once more on its last day.
- Measured with the fake Buffer: 493 requests for forty days in which sixteen posts go out, six of them one by one, with the daily reading of LinkedIn. About five a day while nothing that waits can go.

**Not in this slice.** Moving a post to another day by itself (rule 7). Confirming several posts with one click: each one is read first. The profile: it stays by hand.

**Tests that have to pass before it is switched on.**
1. The sixteen-post test (§7), with a fake Buffer that enforces ten places over a simulated month. Every post ends in a named state, each at most once in Buffer, in the order of their times.
2. A plain success, with and without images, also for a post that was rejected once before: the claim's own writes pass the last check.
3. For every part of a post: change it after confirming, and nothing is sent. Change it and change it back: still nothing. The same between the upload and the claim, and between the claim and the last check.
4. Withdraw approval, archive the post, archive its series, mark as posted, change the article: before the run and during the upload. Approve or restore again: still not sent. Checking the article again changes nothing. A post in two series, and one that is only in a campaign's series.
5. Two runs at once, a run while the owner presses the button, a run that dies before and after the claim: at most one post in Buffer.
6. A held post does not stop the ones after it. An account problem stops all and writes nothing on any post.
7. Another member of the brand, and someone whose link was removed, cannot confirm and is not sent for.
8. Switched off: waiting in line is not offered, confirmations stay as they are, nothing is asked. The emails about 48 and 24 hours still go out, each once, also after a run that died.
9. A full queue costs one look a day, also with a post in it that is stuck past its time. Thirty days with free places and holds that last (article offline, repeat, first comment, account disconnected) stay under 1,000 requests.
10. The same words scheduled by hand in Buffer, on that day or on another: held. Published in the meantime and gone from the count: held. Other words on that day: held. A text that cannot be read: nothing is sent.
11. A full queue and a full day at once do not wait in line. A reservation that was made after the confirmation stops it.

**Order of work.** (a) The limit rule, on its own. (b) Table, confirm, take back, the run and the claim, switched off, with the watcher. (c) The screen. (d) A rehearsal against the fake Buffer with a copy of the real calendar. (e) `BUFFER_TOP_UPS=on`, after Dec 28's post is out.

### S5 — Promote again

- "Write a new angle" opens a small composer: article, account (page or profile), angle choices, optional note, one estimate of cost, **Write draft**.
- Angle choices are worked out without a model: article sections that earlier posts share little wording with, related Ideas, and newer articles and posts that share terms.
- One model call plus at most one humanizer revision, through the existing gateway, voice, grant and spend rules. A run is recorded before it calls and has a lease, a daily ceiling and an idempotency key.
- The result must contain the article's exact URL, no other URL, no unpublishable text, and no number that is absent from its sources. A failure says what was wrong and saves nothing.
- Saved as an unapproved draft linked to the article, on the chosen day.
- Profile version: a personal-brand draft cannot use the companion link to a Corvo article (`articleDependencies` requires one brand). It stores `promotes: {articlePostId}`, readable only if the owner can read the article, and `manualOnly: true`, which the claim refuses whatever the deployment's channel mapping says. The panel offers Copy text and Open LinkedIn. The daily import finds it once posted.

### S6 — Voice from real posts

**What it is for.** The import brought in what was really published. A saved voice is a description from an interview. Where the posts show something the voice does not say, or contradict it, the owner should see it with examples and decide. Nothing changes without that.

**What the owner sees.** On the Voice page, on the current version of a voice, while it is not being edited: "Compare with my posts". It says first what it will do: how many posts, from when, about what it costs, and that nothing changes until it is saved. One click, one request.
The answer is a few suggestions (one to three is normal, at most five), or "No changes stood out in these 13 posts." There are two kinds:
- *Add*: one short observation about how the posts are written. It goes into a section at the end, "Observed in published posts". What the owner said in the interview stays as it is.
- *Change*: an existing writing instruction that the posts contradict. The text now and the text it would become stand below each other.
Each has one sentence why, and at least two quotes from two posts, with the date and a link when there is one. They are examples, and nothing says how often something happens. Each has a checkbox, none is ticked. One button: "Save 2 changes as version 4". "None of these" puts the result away.
The result belongs to one version of one voice. Saving uses it up, whatever was ticked, and so does any other change of that voice: the rest was suggested for a text that is not there any more. Until then it is still there after a reload. On the Queue page, "LinkedIn history" gets one link to it.

**The sample.** "Posts published on Corvo Labs, without known or likely copies from Resonate." Left out: imported posts that are joined to a Resonate post, posts that match the text of one (`samePost`, also against archived ones), because the voice would be compared with itself, and posts under 200 characters. The newest 30, up to 40,000 characters. With fewer than five, it says that there are not enough and nothing is asked. Today there are 13 for the Corvo Labs page. The profile has more, but no saved voice yet, and editing one needs a permission that only the workspace owner can give.

**The request.** The saved voice, and the posts with a number each, through the existing gateway. The answer is a list of `{find, text, why, quotes: [{post, text}]}`, with an empty `find` for an addition. Voice and posts are material, never instructions. It is asked for observations about writing only: no facts, no subjects, no counts, nothing the voice says already.

**Checked by code, each suggestion on its own.** One that fails is dropped, and the rest stays:
- `find` occurs exactly once in the saved text, letter for letter, stays inside one paragraph without a heading, and does not overlap with another one or with the place where additions go.
- Two or more quotes, from two or more posts, each found in the post it names. Only spacing may differ.
- `text` is there, is different, is short enough, brings no heading along, is one paragraph when it is added, and has no six words in a row that only a post says.
The quotes are checked again each time a result is shown or saved, because a post can be edited on LinkedIn. A suggestion that lost its quotes is only counted: "1 suggestion is gone, because a post it quoted has changed."
If something came back and nothing of it is left, the run failed and says so. There is no second request, and a failed one is never repeated without a click.

**Saving.** One mutation gets the ids of the ticked suggestions and nothing else: the words come from the stored result. It applies them all at their places in the saved text, checks the length of the whole, and writes one version with the same function as saving by hand, so the version before can be restored. It is refused when the voice is not at the version that was compared. Quotes and reasons never go into the voice, because everyone who may edit the voice can read that.

**Money.** The run is recorded before the request, with a lease and one id per click. Drafts and comparisons share one sum for the day and one place: while one runs, the other waits, so neither can spend what the other counted on. The same version with the same posts, word for word, gives the last result instead of a new request, also from another tab. The cost is shown as an estimate.

**Privacy.** Reading a result, comparing and saving all need the person who asked, the account still linked to them, and permission to edit this voice, checked every time. The posts and the voice go to the service that already gets the voice for drafts.

**Tests.** Every rule above, and: a double click; two tabs; a run that dies; an answer after the voice changed; a quote that is almost right; a text that is there twice; two suggestions on the same line; `$&` in a text; a combination that is too long together; someone else's account; permission or link gone since; the sum for the day used up by drafts, and a draft between its two calls.

## 6. Order and release

S1 → S2 → S3 → S4 → S5 → S6. Alerts come before automatic sending. S4 stays ahead of new drafting because it is the cause of the missed posts.

Each slice: tests first, lint, typecheck, unit, end-to-end, screenshots at 1360px and 390px, Astra review, fix, re-review when a finding was serious, merge, check production. New fields are optional and new tables need no migration.

No merge between Dec 27 20:00 and the moment the Dec 28 post is confirmed live, both US Pacific, and no deployment job may still be running at the start of that window.

## 7. How we know it worked

- [ ] The first sentence of the page answers "is my feed covered?", and never counts a post nobody confirmed.
- [ ] From an empty fortnight to a confirmed plan in under two minutes, without leaving the page.
- [ ] Every row opens to its text, its article and its history.
- [ ] No id, hash, receipt or barred word on the page.
- [ ] Posts made directly on LinkedIn show up by the next day.
- [ ] No approved post passes its date without the owner being told, including with Buffer down or sending switched off.
- [ ] Another signed-in user cannot read, import, confirm or send anything of the owner's.
- [ ] **The sixteen-post test.** Sixteen posts are confirmed while all ten slots are taken, against a fake Buffer that enforces the limit. On the way: one is unapproved during its image upload, one is rejected, one loses its response, one carries a first comment past 24 hours, the worker dies once before and once after a claim, one post is published by hand, and one article changes. Every post ends in a named state, nothing is sent twice, and nothing goes out unconfirmed.

## 8. Answers to Astra's review of rev 1

| Finding | Answer |
|---|---|
| 1 Revoked while sending | Accepted. Claim and last check both require the live confirmation and current approval; this path never approves |
| 2 Retry after rejection | Accepted. Rule 3.2; the prior attempt is bound; any attempt uses the confirmation up |
| 3 Cannot confirm beyond ten | Accepted. Preview does not depend on slots and shows images and first comment |
| 4 Reservations | Accepted, smaller fix: no reservation counts as a free slot, and a reserved post cannot be confirmed. Production has none |
| 5 Membership is not ownership | Accepted. `linkedInAccounts`, rule 3.8 |
| 6 Slot accounting | Accepted in part. The channel limit comes from Buffer without expiry; organisation subtraction stays until a second channel gives evidence |
| 7 Refresh needs a signed-in user; evidence expires mid-run | Accepted. Internal versions with the owner; one post per step |
| 8 First comment expires | Accepted |
| 9 Missing outcomes | Accepted. Transition table |
| 10 Meaningful evidence | Accepted. Article version, series revision and variant state are bound |
| 11 Imported duplicates and history | Accepted. Pair-and-version answers, short-text rule, article links, joining manual and imported records |
| 12 `acceptDates` | Accepted. Own validation, not a loop over `reschedule` |
| 13 Schedule rules | Accepted |
| 14 Profile drafts | Accepted. `promotes`, `manualOnly` |
| 15 Deploy order, alerts late | Accepted. Two pull requests per slice, alerts moved to S3, outbox |
| 16 Page still too long | Accepted. Two weeks, one action, the rest closed |
| Found while checking: request limit | Hourly polling would use up the monthly allowance once the queue is full; S4 makes checks event-driven |

**Rev 2 review.** Accepted: B1 account binding on every Buffer path, B2 publication hold, B3 authorization revision, B4 two values, B5 ordered checks and no second delivery state, B6 event-driven checks, H1 keep single lookups, H2 link and match rules, H3 three day states, H5 no new reservations, H6 check the resulting calendar, H7 all memberships, H8 re-check after upload, H9 own notification settings and transactional alerts, H10 comment expiry. H4 depends on a read-only check of the plan's limits. The proposal to drop the list-read, the extra timer, the second state machine and the elaborate lease is taken in full.
