# Published LinkedIn posts

Resonate reads what was really published on a linked LinkedIn account, through Buffer, whether the post went out through Buffer or was written on LinkedIn itself. It is read-only: nothing here can create, edit or send a post.

| Part | Where |
|---|---|
| Which account belongs to which brand | `lib/historyChannels.ts` (separate from the send mapping in `lib/publishRoute.ts`) |
| Reading posts | `lib/readBufferHistory.ts` |
| Real address behind a `lnkd.in` link | `lib/linkedInLinks.ts` |
| Tables, access checks, saving | `convex/linkedInHistoryTables.ts`, `convex/linkedInHistory.ts` |
| Import now, daily import, linking an account | `convex/linkedInImport.ts` |

## Linking an account

Brand membership does not give access to a real account, because any signed-in user can join every brand. An account is linked to one person by the operator, with the deployment key. The app has no button for it.

```sh
npx convex run linkedInImport:linkAccounts '{"userId":"user_example","brandIds":["corvo"]}'
```

Each brand answers `linked`, `not-connected` or `ambiguous`. One account can be linked to one person and one brand. A brand's account cannot be swapped by running this again.

## Importing

A daily job at 12:40 UTC, or `linkedInImport.importNow` for one brand. Each run reads every sent post, because Buffer updates numbers later and drops posts after two years. Posts that disappear from Buffer are kept.

- A run that stops halfway keeps what it read and is not marked complete.
- It shares one lock and one "wait" time with the status checks.
- It stops when fewer than 300 requests are left in Buffer's 30-day window, so sending keeps working.
- LinkedIn replaces every link in a published post with `lnkd.in`. Each short link is looked up once on LinkedIn's public notice page, at most three times, and the address behind it is stored but never opened.

A post is joined to its Resonate post by Buffer's post id. Similar wording never joins two posts.
