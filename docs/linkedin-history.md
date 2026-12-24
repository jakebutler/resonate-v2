# Published LinkedIn posts

Resonate reads what was really published on a linked LinkedIn account, through Buffer, whether the post went out through Buffer or was written on LinkedIn itself. It is read-only: nothing here can create, edit or send a post.

| Part | Where |
|---|---|
| Which account belongs to which brand | `lib/historyChannels.ts` (separate from the send mapping in `lib/publishRoute.ts`) |
| Reading posts | `lib/readBufferHistory.ts` |
| Finding and comparing links | `lib/linkedInLinks.ts` |
| Real address behind a `lnkd.in` link | `lib/linkedInShortLink.ts` |
| Tables, access checks, saving | `convex/linkedInHistoryTables.ts`, `convex/linkedInHistory.ts` |
| Import now, daily import, linking an account | `convex/linkedInImport.ts` |

## Linking an account

Brand membership does not give access to a real account, because any signed-in user can join every brand. An account is linked to one person by the operator, with the deployment key. The app has no button for it.

```sh
npx convex run linkedInImport:linkAccounts '{"userId":"user_example","brandIds":["corvo"]}'
```

Each brand answers `linked`, `not-connected` or `ambiguous`. One account can be linked to one person and one brand. A brand's account cannot be swapped by running this again.

The link belongs to the exact membership it was made with. Someone who leaves a brand and joins again sees nothing until the operator links them again.

## Importing

A daily job at 12:40 UTC, or `linkedInImport.importNow` for one brand. Each run reads every sent post, because Buffer updates numbers later and drops posts after two years. Posts that disappear from Buffer are kept.

- A run that stops halfway keeps what it read and is not marked complete.
- It shares one lock and one "wait" time with the status checks. Only the run that took the lock can release it.
- It stops at 300 requests left in Buffer's 30-day window, so sending keeps working. The last known number is remembered, so a refused run costs no request. If Buffer does not report the number, a run stops after its two account lookups and the next one waits an hour. Linking an account uses the same lock and limit.
- A value missing from a later answer never erases one we already have.
- LinkedIn replaces every link in a published post with `lnkd.in`. Each short link is looked up on LinkedIn's public notice page until it answers, at most three times for each post that uses it. The address behind it is stored but never opened.

A post is joined to its Resonate post by Buffer's post id. Similar wording never joins two posts.
