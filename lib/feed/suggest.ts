export const ORIGINAL_REST_DAYS = 14;
export const REPEAT_REST_DAYS = 60;
const DAY = 86_400_000;

/** One time an article was promoted, or will be: published, in Buffer, or dated. */
export type Promotion = { articleId: string; at: number };
export type Candidate = {
  id: string;
  /** missed and undated: an existing post. promote: an article that needs a new draft. */
  kind: "missed" | "undated" | "promote";
  articleId: string | null;
  approved: boolean;
  /** The missed date, the day an undated post was written, or the day the article went live. */
  at: number;
};
export type Suggestion = {
  at: number;
  candidateId: string;
  kind: Candidate["kind"];
  reason:
    | { code: "never-promoted" }
    | { code: "missed"; at: number }
    | { code: "undated" }
    | { code: "last-promoted"; days: number };
};

const rank = { missed: 0, undated: 1, promote: 2 } as const;

function lastBefore(promotions: readonly Promotion[], articleId: string, at: number) {
  return promotions
    .filter((p) => p.articleId === articleId && p.at <= at)
    .reduce<number | null>((latest, p) => (latest === null || p.at > latest ? p.at : latest), null);
}

/** Null when the article is rested enough on that day, otherwise the first day it will be. */
export function restHold(
  candidate: Pick<Candidate, "kind" | "articleId">,
  at: number,
  promotions: readonly Promotion[],
): number | null {
  if (!candidate.articleId) return null;
  const rest = (candidate.kind === "promote" ? REPEAT_REST_DAYS : ORIGINAL_REST_DAYS) * DAY;
  // Look both ways: a post already dated for next week counts too. The half day
  // of slack keeps another time of day, or a clock change, from adding a day.
  const near = promotions.filter((p) => p.articleId === candidate.articleId && Math.abs(p.at - at) < rest - DAY / 2);
  return near.length ? Math.max(...near.map((p) => p.at)) + rest : null;
}

/** Existing posts first, then articles. Inside each: never promoted, then longest ago, then oldest. */
export function orderCandidates(candidates: readonly Candidate[], promotions: readonly Promotion[], now: number) {
  const last = (c: Candidate) => (c.articleId ? lastBefore(promotions, c.articleId, now) : null);
  return [...candidates].sort(
    (a, b) =>
      rank[a.kind] - rank[b.kind] ||
      Number(b.approved) - Number(a.approved) ||
      (last(a) ?? 0) - (last(b) ?? 0) ||
      a.at - b.at ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Walks the open days in order, taking the first candidate that fits. Each
 * choice uses up its post and rests its article, so later days are checked
 * against earlier suggestions as well.
 */
export function suggestForDays(input: {
  openAt: readonly number[];
  /** Best first, as orderCandidates returns them. */
  candidates: readonly Candidate[];
  promotions: readonly Promotion[];
  now: number;
}): Suggestion[] {
  const promotions = [...input.promotions];
  const left = [...input.candidates];
  const suggestions: Suggestion[] = [];
  for (const at of [...input.openAt].sort((a, b) => a - b)) {
    const index = left.findIndex((candidate) => restHold(candidate, at, promotions) === null);
    if (index < 0) continue;
    const [candidate] = left.splice(index, 1);
    const last = candidate.articleId ? lastBefore(input.promotions, candidate.articleId, input.now) : null;
    suggestions.push({
      at,
      candidateId: candidate.id,
      kind: candidate.kind,
      reason:
        candidate.kind === "missed"
          ? { code: "missed", at: candidate.at }
          : candidate.kind === "undated"
            ? { code: "undated" }
            : last === null
              ? { code: "never-promoted" }
              : { code: "last-promoted", days: Math.floor((input.now - last) / DAY) },
    });
    if (candidate.articleId) promotions.push({ articleId: candidate.articleId, at });
  }
  return suggestions;
}
