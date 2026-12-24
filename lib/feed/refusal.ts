type Refusal = { code?: string; message?: string; postId?: string };
const refusal = (error: unknown) => {
  const data = (error as { data?: Refusal } | null)?.data;
  return data?.code === "FEED_REFUSED" ? data : undefined;
};

/** A refusal is written for the owner. Any other fault gets a sentence of our own, never its own text. */
export const refusalText = (error: unknown) =>
  refusal(error)?.message ?? "That did not work. Nothing was changed. Try again.";
/** The one post in a batch that caused the refusal. */
export const refusalPost = (error: unknown) => refusal(error)?.postId;
