"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { dateWords } from "@/lib/feed/words";
import { usePin } from "./usePin";
import { usePostDetail, type Detail } from "./usePostDetail";
import { useSave } from "./useSave";

type Props = {
  postId: Id<"v2Posts">;
  /** Why this is shown, when nothing around it says so. */
  sentence?: string;
  onAnswered?: () => void;
  onBusy?: (busy: boolean) => void;
  /** Something else about this post is being saved. */
  blocked?: boolean;
};

function Text({ label, text, url }: { label: string; text: string; url?: string | null }) {
  return <div className="min-w-0 space-y-1">
    <p className="text-rs-sm text-rs-ink-muted">{label}{url && <> · <a className="text-rs-action underline" href={url} target="_blank" rel="noreferrer">Open it</a></>}</p>
    <p className="max-h-64 overflow-y-auto rounded-control border border-rs-line p-3 text-rs-sm break-words whitespace-pre-wrap">{text}</p>
  </div>;
}

/** The two texts side by side, for a screen that already holds the post. */
export function CompareCopies({ postId, post, sentence, onAnswered, onBusy, blocked }: Props & {
  post: Pick<Detail, "question" | "receipt" | "text" | "timezone" | "canEdit">;
}) {
  const markPosted = useMutation(api.feed.markPosted);
  const keepSeparate = useMutation(api.feed.keepSeparate);
  const undoPosted = useMutation(api.feed.undoPosted);
  const { busy: saving, problem, save } = useSave(onBusy);
  const busy = saving || Boolean(blocked);
  const { question, receipt } = post;
  // An answer is about these two texts. When either changes, it has to be given again.
  const pair = usePin(question && JSON.stringify([question.id, question.seen]));
  // Another look-alike that the owner's own answer brings up is no surprise. The same one with other words is.
  const [answered, setAnswered] = useState<string | null>(null);
  if (answered !== null) {
    setAnswered(null);
    if (question?.id !== answered) pair.release();
  }
  // The answer often takes this comparison away, so what follows from it cannot wait for the form.
  const answer = (run: () => Promise<unknown>) => save(async () => {
    await run();
    setAnswered(question?.id ?? null);
    onAnswered?.();
  });
  if (!question && !receipt) return null;
  const args = question && { postId, publishedId: question.id, seen: question.seen };
  return <div className="space-y-3">
    {sentence && <p>{sentence}</p>}
    {question && <div className="grid gap-3 sm:grid-cols-2">
      <Text label="This draft" text={post.text} />
      <Text label={`${question.coming ? "On its way" : "On LinkedIn"}, ${dateWords(question.at, post.timezone)}`} text={question.text} url={question.url} />
    </div>}
    {question?.coming
      ? <p className="text-rs-sm text-rs-ink-muted">Resonate is already sending that one{question.from ? `, from “${question.from}”` : ""}. If this draft repeats it, change its text or delete it.</p>
      : question?.from && <p className="text-rs-sm text-rs-ink-muted">It went out from “{question.from}”.</p>}
    {problem && <p role="alert" className="text-rs-sm text-rs-danger">{problem}</p>}
    {post.canEdit && pair.changed && !busy && <div className="flex flex-wrap items-center gap-2 text-rs-sm text-rs-attention">
      <p>One of these texts changed while you were looking. Compare them again.</p>
      <Button size="sm" variant="secondary" onClick={pair.release}>I have compared them</Button>
    </div>}
    {post.canEdit && <div className="flex flex-wrap gap-2">
      {args && <>
        {!question.coming && <Button disabled={busy || pair.changed} onClick={() => void answer(() => markPosted(args))}>Yes, it is already out</Button>}
        <Button variant="secondary" disabled={busy || pair.changed} onClick={() => void answer(() => keepSeparate(args))}>No, a different post</Button>
      </>}
      {receipt && <Button variant="secondary" disabled={busy} onClick={() => void answer(() => undoPosted({ postId, receipt }))}>It is not on LinkedIn</Button>}
    </div>}
  </div>;
}

/** Is this draft the same as a post that is out, or on its way? Only the owner can say. */
export function AlreadyPosted(props: Props) {
  const { post, failed } = usePostDetail(props.postId);
  if (post === undefined) return failed ? <p role="alert" className="text-rs-danger">The other post could not be loaded. Close this and try again.</p>
    : <p role="status" className="text-rs-ink-muted">Finding the other post…</p>;
  return post && <CompareCopies {...props} post={post} />;
}
