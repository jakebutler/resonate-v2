type Refusal = { code?: string; message?: string; postId?: string; running?: boolean };
const refusal = (error: unknown) => {
  const data = (error as { data?: Refusal } | null)?.data;
  return data?.code === "FEED_REFUSED" ? data : undefined;
};

/** A refusal is written for the owner. Any other fault gets a sentence of our own, never its own text. */
export const refusalText = (error: unknown, otherwise = "That did not work. Nothing was changed. Try again.") =>
  refusal(error)?.message ?? otherwise;
/**
 * Writing takes long enough to lose the connection. Then nobody knows yet what
 * came of it, so the same order has to be repeated and not a new one.
 */
export function writingFailure(error: unknown): { state: "unclear" | "failed"; problem: string } {
  const known = refusal(error);
  return known?.message ? { state: known.running ? "unclear" : "failed", problem: known.message }
    : { state: "unclear", problem: "No answer came back, so it is not clear whether the draft was saved. Try again: if it was, you get that one." };
}
/** The one post in a batch that caused the refusal. */
export const refusalPost = (error: unknown) => refusal(error)?.postId;
