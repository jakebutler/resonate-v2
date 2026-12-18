# Humanizer pass and upstream watcher

**Date** 2026-12-18 · **Status** approved by Jake for build · **Tracks** UX-65 live-proof feedback (#282)

## Problem

Series drafting makes one model call per post and ships its output as is. The only
editorial safeguards are prompt guidance and one regex (`lib/corvoWriting.ts`). The
campaign "Humanizer pass" panel and `computeBotLikelihood` in `lib/cohesion.ts` are
placeholders. Jake's 42-minute live run found the five drafts "subpar" and full of
stock AI phrasing. We are building our own humanizer, adapted from two MIT projects,
and watching them for improvements.

## Upstream sources (MIT, attribute in file headers and `NOTICE`)

| Repo | Pinned SHA | Use |
| --- | --- | --- |
| blader/humanizer | a7d8ee075f06 (resolve full SHA) | Pattern catalog based on Wikipedia's "Signs of AI writing" |
| harshaneel/humanize | 9c3dec34dc8e (resolve full SHA) | Compare its rules and rewrite approach; take anything not covered above |

Re-implement the rules in TypeScript. Do not vendor their files. Record pins in
`lib/humanizer/upstream.json` as `{repo, sha, reviewedAt, notes}`.

## Design

### 1. Detector — `lib/humanizer/` (pure, deterministic, no network)

- `patterns.ts`: a catalog of rules `{id, family, severity, description, find(text) => Finding[]}`.
  Each finding has `{ruleId, severity, start, end, excerpt, suggestion}`.
  Severity is `block` (must not ship), `revise` (send to the rewrite pass) or `note` (show only).
- Families, at minimum:
  - AI vocabulary (delve, tapestry, testament, pivotal, crucial, landscape, realm, robust,
    seamless, foster, underscore, showcase, navigate, elevate, harness, unleash, ...)
  - Inflated significance ("stands as a testament", "plays a pivotal role", "marks a turning point")
  - Promotional language (revolutionary, cutting-edge, world-class, game-changing)
  - Superficial -ing tails (", highlighting / underscoring / ensuring / reflecting ...")
  - Negative parallelism ("it's not just X, it's Y", "not X, but Y")
  - Rule-of-three stacking (repeated triads per piece)
  - Copula avoidance ("serves as", "stands as", "boasts")
  - Stock openers and signposting ("Here's the thing", "Let's dive in", "In today's ...", "It's worth noting")
  - Vague attribution ("experts say", "studies show" with no source)
  - Chatbot artifacts ("Great question", "I hope this helps", "Certainly!")
  - Generic conclusions ("The future looks bright", "Only time will tell")
  - Em dash density above a configurable threshold
  - Emoji bullets, bold inline headers in lists, Title Case headings
  - Rhythm: sentence-length and paragraph-length uniformity (move the useful part of `computeBotLikelihood` here)
- `brandRules.ts`: per-brand overlays. Corvo keeps today's behavior: "game-changing"
  and variants are `block`, jargon such as "leveraging" is `revise`. `corvoWritingIssue`
  becomes a thin wrapper over the detector so existing callers and tests keep working.
- `score.ts`: `summarize(findings)` returns counts by severity and family plus a 0–100 score.
  The score is a ranking aid only. Never present it as an AI-detection probability.
- Export `HUMANIZER_RULES_VERSION`.

### 2. Rewrite pass — series drafting

- After each part's draft passes the existing citation validation in `convex/seriesDrafting.ts`,
  run the detector. If any `block` or `revise` findings exist, make **one** structured-output
  revision call with the same configured provider, model and voice profile. Cap: one revision
  per part.
- Input: the draft, the findings (rule ids and excerpts), the voice profile and these constraints:
  keep every number, unit, URL, hashtag, named entity and cited passage. Add no claims or
  experience. Keep length within ±15%. Change only what the findings need, plus nearby
  sentences for flow.
- Output schema: `{text, changes: [{ruleId, before, after}]}`.
- Guard (`lib/humanizer/guard.ts`, pure): accept the revision only if
  (a) the multiset of numbers with units, URLs and hashtags is identical,
  (b) the length is within bounds,
  (c) the detector shows zero `block` findings and no more `revise` findings than before, and
  (d) existing citation and anonymization checks still pass.
  Otherwise keep the original draft and record why. Never save a partial set. Keep today's
  all-or-nothing semantics for `storeDrafts`.
- Budget: include the potential revision calls in the cost estimate shown before drafting
  (worst case one per part) and in `authorizeDraftCall` ceilings. Show the preview estimate
  honestly.
- Persist per part: `humanizer: {rulesVersion, applied, rejectedReason?, before: Summary, after: Summary, changes}`.
  This needs a schema-compatible optional field.
- The progressive preview rows show a second state per part: "Drafted" → "Edited for AI patterns"
  (or "Kept original: <reason>").

### 3. Author text is never rewritten silently

- Text a person typed or edited is never sent through the rewrite pass automatically.
- In the focused part review and the post editor, run the detector live and show findings
  as inline highlights with suggestions. Add an explicit "Suggest edits" action later
  (out of scope here).
- Replace the placeholder campaign "Humanizer pass" panel copy with real detector findings
  (detector only, no model call).

### 4. Upstream watcher — `.github/workflows/humanizer-upstream.yml`

- Run on a weekly cron (Monday 15:00 UTC) and on `workflow_dispatch`. Permissions:
  `contents: read`, `issues: write`. Use `GITHUB_TOKEN` only.
- For each entry in `lib/humanizer/upstream.json`, read the default-branch HEAD. If it differs
  from the pinned SHA, open or update one issue per repo labeled `humanizer-upstream`. Do not
  create duplicates. Search open issues by label and title. Include a compare link and the
  changed file list from `GET /repos/{r}/compare/{pinned}...{head}`.
- Also query `topic:ai-humanizer` repos with more than 1,000 stars. List any that are not in
  `upstream.json` or `ignored` in a single "Humanizer upstream: new candidates" issue, updated
  in place.
- Integrating an upstream change means a normal PR that ports the rule, adds fixtures and
  bumps the pin and `reviewedAt`. That PR closes the issue.
- Put the logic in a small Node script (`scripts/humanizer-upstream.mjs`) so it can be tested
  without Actions. Unit-test the diff and dedupe logic with mocked fetch.

## Tests and fixtures

- `lib/humanizer/__tests__/`: per-rule positive and negative fixtures. Every fixture is
  **invented**. No private source text, voice text or production drafts.
- Include a false-positive suite of clean, human-sounding invented passages, with no findings
  above `note`.
- Guard tests cover a dropped number, an altered percentage, an added claim sentence that
  changes length, a new `block` finding, and the accepted path.
- Drafting tests cover: no findings means no extra call; a revision is accepted; a revision
  is rejected and the original is kept; the budget ceiling blocks the revision; a voice or
  access change mid-run behaves like today with no partial save; the cost preview includes
  revisions.
- Workflow script tests cover an unchanged pin, a changed pin with no existing issue, an
  existing issue that gets updated, and a new candidate.

## Out of scope

- The campaign drafting path (`lib/campaignDrafting.ts`) rewrite pass. Its detector findings
  are in scope.
- The user-triggered "Suggest edits" for author text.
- Any production voice change or production data change.
