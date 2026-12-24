import { useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

export type Detail = NonNullable<FunctionReturnType<typeof api.feed.detail>>;

/**
 * Everything about one post, and whether the newest read of it failed. A read
 * that fails for a moment must not throw away what was read or typed before.
 * The post is null when it is gone, and undefined until it was read once.
 */
export function usePostDetail(id: string) {
  const queries = useMemo<RequestForQueries>(() => ({ post: { query: api.feed.detail, args: { id } } }), [id]);
  const live = useQueries(queries).post as Detail | null | Error | undefined;
  const failed = live instanceof Error;
  const read = failed ? undefined : live;
  const [kept, setKept] = useState<{ id: string; post: Detail | null }>();
  if (read !== undefined && (kept?.id !== id || kept.post !== read)) setKept({ id, post: read });
  return { failed, post: read !== undefined ? read : kept?.id === id ? kept.post : undefined };
}
