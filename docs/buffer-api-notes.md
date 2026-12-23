# Buffer API Notes (B.4 spike)

Date: 2026-06-06  
Sources: [Buffer API reference](https://developers.buffer.com/reference.html), [create scheduled post example](https://developers.buffer.com/examples/create-scheduled-post.html)

## Endpoint

- Single GraphQL endpoint: `POST https://api.buffer.com`
- Auth: `Authorization: Bearer <BUFFER_API_KEY>`
- Body: `{ "query": "...", "variables": { ... } }`
- GraphQL errors and mutation union errors both return HTTP 200; inspect `errors` and `... on MutationError`.

## Read path (already wired)

- `account { id name organizations { id name } }`
- `channels(input: { organizationId }) { id name displayName service isQueuePaused }`

Corvo production validation found LinkedIn channels `corvo-labs-us` and `the-lower-db` (see `docs/live-provider-validation.md`).

## Write path (B.4)

### Schedule a post

```graphql
mutation BufferCreatePost($input: CreatePostInput!) {
  createPost(input: $input) {
    ... on PostActionSuccess {
      post { id status dueAt shareMode }
    }
    ... on MutationError {
      message
    }
  }
}
```

Required `CreatePostInput` fields for queue-only validation:

| field | value |
| --- | --- |
| `channelId` | Buffer channel id for brand's LinkedIn account |
| `text` | Post body |
| `schedulingType` | `automatic` |
| `mode` | `customScheduled` |
| `dueAt` | ISO-8601 UTC timestamp |

Do **not** use `shareNow` for validation. Prefer `customScheduled` at least 24 hours out.

### Cancel / delete

```graphql
mutation BufferDeletePost($id: PostId!) {
  deletePost(input: { id: $id }) {
    ... on DeletePostSuccess { id }
    ... on MutationError { message }
  }
}
```

### Refresh status

```graphql
query BufferPost($id: PostId!) {
  post(input: { id: $id }) {
    id
    status
    dueAt
    shareMode
  }
}
```

`PostStatus` values observed in docs: `draft`, `needs_approval`, `scheduled`, `sending`, `sent`, `error`.

## Brand → channel mapping (MVP)

| v2 brand | Buffer channel `name` |
| --- | --- |
| `corvo` | `corvo-labs-us` |
| `lower-db` | `the-lower-db` |

Resolve full `channelId` at runtime via the channels query; never hardcode provider IDs in repo fixtures.

## Gating

| gate | env / flag |
| --- | --- |
| Read-only validation | `liveProviderValidationApproved: true` (runtime flag) |
| Live HTTP submission | `BUFFER_LIVE_SUBMISSION=approved` (server env) |

Human-gated retry remains unchanged (A.1.2): no automatic retries; explicit Retry action only.

## Risks

- `shareNow` would publish immediately — validation must use `customScheduled`.
- If `createPost` succeeds but response parsing fails, treat as `ambiguous` and require human review before retry.
- Channel lookup failure should be `permanent-failure` (misconfiguration), not retryable.

## LinkedIn images through Schedule review (LM-03)

Checked against Buffer’s [hosting guide](https://developers.buffer.com/guides/hosting-media.html)
and [GraphQL reference](https://developers.buffer.com/reference.html) on 2026-12-23.

1. Only a current, authorized Schedule review can start uploads. The server verifies the
   ordered files, hashes, descriptions and destination again before claiming. Queue,
   direct submission and retry direct the editor to Schedule review.
2. Use the reviewed destination’s organization. Send a bearer-authenticated JSON POST
   to the Buffer upload service on `uploads.buffer.com`, path `/uploads/url`, with
   `Prefer: wait=30`. The body contains `url` from Convex storage and
   `metadata: { filename, organizationId }`. The extension comes from the inspected
   image type. The source must be directly downloadable. Buffer fetching a Convex
   storage URL still needs a live check. Keep file links out of snapshots and logs.
3. A 200 response contains the asset. A 202 contains its `id` and `processing`
   status. Poll the pending IDs together with the following query, matching by ID.
   Wait 5 seconds, then double the delay to a maximum of 60 seconds.

   ```graphql
   query BufferAssets($input: AssetsInput!) {
     assets(input: $input) { edges { node { id status type } } }
   }
   ```

   Supply `{ organizationId, ids }` as the input. The credential needs
   `assets:write` and `assets:read`. Polls consume the GraphQL budget. Uploads
   have a separate limit. Stop on 429, missing or failed assets, or timeout.
   Up to five images upload concurrently within a shared three-minute deadline.
   No attempt exists yet, so a fresh confirmation is safe.
4. Claim only after all assets are ready. Cache their IDs and upload times in
   the claim transaction. Bind each to its media row, storage object, file hash
   and organization. Reuse for less than six days. Buffer deletes unattached
   assets after seven days. Revalidate the immutable snapshot just before create.
5. Send up to 20 images, each at most 10,000,000 bytes. Preserve the reviewed order
   in `assets` using `{ image: { id, metadata: { altText } } }`. Omit image metadata
   for decorative images and omit LinkedIn `linkAttachment` for all image posts.
   A lost create reply keeps the claim uncertain. Refresh can establish delivery
   status for the original receipt but cannot verify the remote image bytes.
