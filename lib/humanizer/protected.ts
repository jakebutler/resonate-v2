// Sort without deduplicating. Match URLs first so a numeric path or fragment
// cannot be traded for a measurement or hashtag elsewhere in the copy.
export const linkOrTag = /\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>"“”]+|#[\p{L}\p{M}\p{N}_]+/u;
const number = /[+\-−]?(?:\p{Sc}[ \t]?)?(?:\p{Nd}+(?:[.,:/]\p{Nd}+)*|[.,]\p{Nd}+)(?:[eE][+\-]?\d+)?/u;
// Treat the adjacent count noun or unit as significant, including compound
// rates. A closed unit list silently permits changes to unfamiliar measures.
const unit = /[ \t\u00a0\u202f]?(?!to\b|and\b|or\b|in\b|from\b|at\b|by\b|of\b|on\b|for\b|[a-z][a-z0-9+.-]*:\/\/|www\.)(?:°[CF]|[%‰°℃℉\p{Sc}]|°?[\p{L}\p{M}²³]+(?:[/·][\p{L}\p{M}²³]+)*)/u;
const protectedToken = new RegExp(linkOrTag.source + "|" + number.source + "(?:" + unit.source + ")?", "giu");

export function protectedTokens(text: string) {
  const tokens = text.match(protectedToken) ?? [];
  return JSON.stringify(tokens.map(t => t.replace(/[.,;!?)]+$/, "")).sort());
}
