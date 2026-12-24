type Refusal = { code?: string; message?: string; postId?: string; running?: boolean };
const refusal = (error: unknown) => {
  const data = (error as { data?: Refusal } | null)?.data;
  return data?.code === "FEED_REFUSED" ? data : undefined;
};

/** A refusal is written for the owner. Any other fault gets a sentence of our own, never its own text. */
export const refusalText = (error: unknown) =>
  refusal(error)?.message ?? "That did not work. Nothing was changed. Try again.";
/**
 * Writing takes long enough to lose the connection. Then nobody knows yet what
 * came of it, so the same click has to be repeated and not a new one.
 */
export function writingFailure(error: unknown) {
  const known = refusal(error);
  return known?.message ? { message: known.message, settled: !known.running }
    : { message: "The connection was lost, so it is not clear whether the draft was saved. Press the button again: if it was, you get that one.", settled: false };
}
/** The one post in a batch that caused the refusal. */
export const refusalPost = (error: unknown) => refusal(error)?.postId;
