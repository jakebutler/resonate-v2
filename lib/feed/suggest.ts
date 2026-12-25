export const ORIGINAL_REST_DAYS = 14;
export const REPEAT_REST_DAYS = 60;
const DAY = 86_400_000;

/** One time an article was promoted, or will be: published, in Buffer, or dated. */
export type Promotion = {
  articleId: string; at: number;
  /** By a post that was written to promote it once more. */
  repeat?: boolean;
  /** It was sent, but nobody has seen it published. It keeps its distance and is never called the last post. */
  unsure?: boolean;
  /** On the same person's other account. It keeps two weeks, and says nothing about when this account last did it. */
  elsewhere?: boolean;
  /** Its post here, and its copy on LinkedIn: one publication can be known as both. */
  ids?: readonly string[];
  /** The posts on the other account that it was written to go out together with. */
  goesWith?: readonly string[];
};
export type Candidate = {
  id: string;
  /** missed and undated: an existing post. promote: an article that needs a new draft. */
  kind: "missed" | "undated" | "promote";
  /** A post can promote more than one article. */
  articleIds: readonly string[];
  approved: boolean;
  /** Written to promote an article once more, so it keeps the long distance to its other posts. */
  repeat?: boolean;
  /** The posts on the other account that it was written to go out together with, so it needs no distance to those. */
  goesWith?: readonly string[];
  /** The missed date, the day an undated post was written, or the day the article went live. */
  at: number;
};
export type Suggestion = {
  at: number;
  candidateId: string;
  kind: Candidate["kind"];
  reason:
    /** Something posted by hand can be unknown, so this is not the same as never. */
    | { code: "no-known-post" }
    | { code: "missed"; at: number }
    | { code: "undated" }
    | { code: "last-promoted"; days: number };
};

const rank = { missed: 0, undated: 1, promote: 2 } as const;

function lastBefore(promotions: readonly Promotion[], { articleIds }: Pick<Candidate, "articleIds">, at: number) {
  return promotions
    .filter((p) => !p.unsure && !p.elsewhere && articleIds.includes(p.articleId) && p.at <= at)
    .reduce<number | null>((latest, p) => (latest === null || p.at > latest ? p.at : latest), null);
}

/**
 * Null when its articles are rested enough on that day, otherwise the first day
 * they will be. The long rest counts when either of two posts is a repeat on
 * the same account. Two accounts keep the short one, unless exactly these two posts belong together.
 */
export function restHold(
  candidate: Pick<Candidate, "kind" | "articleIds" | "repeat" | "goesWith"> & { id?: string },
  at: number,
  promotions: readonly Promotion[],
): number | null {
  const rest = ({ repeat, elsewhere }: Promotion) =>
    (!elsewhere && (repeat || candidate.kind === "promote" || candidate.repeat) ? REPEAT_REST_DAYS : ORIGINAL_REST_DAYS) * DAY;
  const together = ({ elsewhere, ids, goesWith }: Promotion) => elsewhere &&
    (candidate.goesWith?.some((id) => ids?.includes(id)) || (candidate.id !== undefined && goesWith?.includes(candidate.id)));
  // Look both ways: a post already dated for next week counts too. The half day
  // of slack keeps another time of day, or a clock change, from adding a day.
  const near = promotions.filter((p) => candidate.articleIds.includes(p.articleId) && !together(p) && Math.abs(p.at - at) < rest(p) - DAY / 2);
  return near.length ? Math.max(...near.map((p) => p.at + rest(p))) : null;
}

/** The posts on the other account that are too close to that day, each of them once. */
export function nearElsewhere(candidate: Parameters<typeof restHold>[0], at: number, promotions: readonly Promotion[]) {
  return promotions.filter((p) => p.elsewhere && restHold(candidate, at, [p]) !== null)
    .filter(({ ids }, index, all) => !all.slice(0, index).some((other) => other.ids?.some((id) => ids?.includes(id))));
}

/** Existing posts first, then articles. Inside each: no known promotion, then longest ago, then oldest. */
export function orderCandidates(candidates: readonly Candidate[], promotions: readonly Promotion[], now: number) {
  const last = (c: Candidate) => lastBefore(promotions, c, now) ?? 0;
  return [...candidates].sort(
    (a, b) =>
      rank[a.kind] - rank[b.kind] ||
      Number(b.approved) - Number(a.approved) ||
      last(a) - last(b) ||
      a.at - b.at ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Walks the open days in order, taking the first candidate that fits. Each
 * choice uses up its post and rests its articles, so later days are checked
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
    const last = lastBefore(input.promotions, candidate, input.now);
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
              ? { code: "no-known-post" }
              : { code: "last-promoted", days: Math.floor((input.now - last) / DAY) },
    });
    const repeat = candidate.kind === "promote" || candidate.repeat;
    promotions.push(...candidate.articleIds.map((articleId) => ({ articleId, at, repeat })));
  }
  return suggestions;
}
