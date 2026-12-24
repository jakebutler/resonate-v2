"use client";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { refusalText } from "@/lib/feed/refusal";
import { dateWords } from "@/lib/feed/words";

function Text({ label, text, url }: { label: string; text: string; url?: string | null }) {
  return <div className="min-w-0 space-y-1">
    <p className="text-rs-sm text-rs-ink-muted">{label}{url && <> · <a className="text-rs-action underline" href={url} target="_blank" rel="noreferrer">Open it</a></>}</p>
    <p className="max-h-64 overflow-y-auto rounded-control border border-rs-line p-3 text-rs-sm break-words whitespace-pre-wrap">{text}</p>
  </div>;
}

/** Is this draft the same as a post that is out, or on its way? Only the owner can say. */
export function AlreadyPosted({ postId, sentence, onAnswered }: {
  postId: Id<"v2Posts">;
  /** Why this is shown, when nothing around it says so. */
  sentence?: string;
  onAnswered?: () => void;
}) {
  const post = useQuery(api.feed.detail, { id: postId });
  const markPosted = useMutation(api.feed.markPosted);
  const keepSeparate = useMutation(api.feed.keepSeparate);
  const undoPosted = useMutation(api.feed.undoPosted);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  async function answer(save: () => Promise<unknown>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await save();
      onAnswered?.();
    } catch (error) {
      setProblem(refusalText(error));
    } finally {
      setBusy(false);
    }
  }
  if (post === undefined) return <p role="status" className="text-rs-ink-muted">Finding the other post…</p>;
  const question = post?.question;
  const pair = question && { postId, publishedId: question.id, seen: question.seen };
  const receipt = post?.receipt;
  if (!question && !receipt) return null;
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
    {post?.canEdit && <div className="flex flex-wrap gap-2">
      {pair && <>
        {!question.coming && <Button disabled={busy} onClick={() => void answer(() => markPosted(pair))}>Yes, it is already out</Button>}
        <Button variant="secondary" disabled={busy} onClick={() => void answer(() => keepSeparate(pair))}>No, a different post</Button>
      </>}
      {receipt && <Button variant="secondary" disabled={busy} onClick={() => void answer(() => undoPosted({ postId, receipt }))}>It is not on LinkedIn</Button>}
    </div>}
  </div>;
}
