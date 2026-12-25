import {
  createBufferGraphqlClient,
  type ProviderAdapterContext,
} from "./providerAdapters";
import { BufferRequestBudgetError, safeLinkedInUrl } from "./bufferContracts";

export const historyMetrics = [
  "impressions",
  "reach",
  "views",
  "reactions",
  "comments",
  "shares",
  "engagementRate",
] as const;
export type HistoryMetrics = Partial<Record<(typeof historyMetrics)[number], number>>;

export type HistoryPost = {
  providerPostId: string;
  channelId: string;
  /** "linkedin": written on LinkedIn itself. "buffer": went out through Buffer. */
  origin: "linkedin" | "buffer";
  /** Missing when Buffer did not return it, or says that there is none: a post can have only an image. */
  text?: string;
  sentAt: number;
  url?: string;
  metrics?: HistoryMetrics;
};

export type HistoryRead = {
  /** True only when every page was read and every row was understood. */
  complete: boolean;
  posts: HistoryPost[];
  error?: "provider" | "request-limit" | "too-many" | "unreadable-rows";
};

const query = `query BufferHistory($input: PostsInput!, $after: String) {
  posts(first: 50, after: $after, input: $input) {
    edges { node { id channelId status via text sentAt externalLink metrics { type value } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

function readMetrics(value: unknown): HistoryMetrics | undefined {
  if (!Array.isArray(value)) return undefined;
  const metrics: HistoryMetrics = {};
  for (const row of value) {
    const type = historyMetrics.find((name) => name === row?.type);
    if (type && typeof row.value === "number" && Number.isFinite(row.value) && row.value >= 0)
      metrics[type] = row.value;
  }
  return Object.keys(metrics).length ? metrics : undefined;
}

function readPost(node: Record<string, unknown> | undefined, channelIds: ReadonlySet<string>) {
  const sentAt = typeof node?.sentAt === "string" ? Date.parse(node.sentAt) : NaN;
  if (
    !node ||
    typeof node.id !== "string" ||
    !node.id ||
    typeof node.channelId !== "string" ||
    !channelIds.has(node.channelId) ||
    node.status !== "sent" ||
    !Number.isFinite(sentAt)
  )
    return null;
  const url = safeLinkedInUrl(node.externalLink);
  const metrics = readMetrics(node.metrics);
  return {
    providerPostId: node.id,
    channelId: node.channelId,
    origin: node.via === "network" ? "linkedin" : "buffer",
    ...(typeof node.text === "string" ? { text: node.text } : {}),
    sentAt,
    ...(url ? { url } : {}),
    ...(metrics ? { metrics } : {}),
  } satisfies HistoryPost;
}

/** Read every sent post of the given channels. Read-only; keeps what it read before a failure. */
export async function readBufferHistory(
  { organizationId, channelIds }: { organizationId: string; channelIds: readonly string[] },
  context: ProviderAdapterContext,
  maxPages = 40,
): Promise<HistoryRead> {
  const posts = new Map<string, HistoryPost>();
  const wanted = new Set(channelIds);
  const stop = (error?: HistoryRead["error"]): HistoryRead => ({
    complete: !error,
    posts: [...posts.values()],
    ...(error ? { error } : {}),
  });
  if (!wanted.size) return stop();
  let after: string | undefined;
  let unreadable = false;
  const cursors = new Set<string>();
  try {
    const client = createBufferGraphqlClient(context);
    for (let page = 0; page < maxPages; page++) {
      const { response, data } = await client.graphql(query, {
        input: {
          organizationId,
          filter: { status: ["sent"], channelIds: [...wanted] },
          sort: [{ field: "dueAt", direction: "desc" }],
        },
        ...(after ? { after } : {}),
      });
      const result = (data.data as { posts?: unknown } | null | undefined)?.posts as
        | {
            edges?: { node?: Record<string, unknown> }[];
            pageInfo?: { hasNextPage?: unknown; endCursor?: unknown };
          }
        | undefined;
      if (
        !response.ok ||
        (Array.isArray(data.errors) && data.errors.length) ||
        !Array.isArray(result?.edges) ||
        typeof result.pageInfo?.hasNextPage !== "boolean"
      )
        return stop("provider");
      for (const edge of result.edges) {
        const post = readPost(edge?.node, wanted);
        if (post) posts.set(post.providerPostId, post);
        if (!post || (post.text === undefined && edge.node!.text !== null)) unreadable = true;
      }
      if (!result.pageInfo.hasNextPage) return stop(unreadable ? "unreadable-rows" : undefined);
      const cursor = result.pageInfo.endCursor;
      if (typeof cursor !== "string" || !cursor || cursors.has(cursor)) return stop("provider");
      cursors.add(cursor);
      after = cursor;
    }
    return stop("too-many");
  } catch (error) {
    return stop(error instanceof BufferRequestBudgetError ? "request-limit" : "provider");
  }
}
