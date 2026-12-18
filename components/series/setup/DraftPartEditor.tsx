"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Panel } from "@/components/ui/panel";
import { FormField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { WritingFindings } from "@/components/WritingFindings";
import { saveRefusal } from "./draftingCopy";

type Part = NonNullable<FunctionReturnType<typeof api.seriesPlacement.getPart>>;
type Props = { postId: Id<"v2Posts">; campaignId: Id<"campaigns">; onClose: () => void; onDirtyChange: (dirty: boolean) => void };
const control = "min-h-11 h-auto whitespace-normal";
export function DraftPartEditor({ postId, campaignId, ...props }: Props) {
  const queries = useMemo(() => ({ part: { query: api.seriesPlacement.getPart, args: { postId } } }), [postId]);
  const { part } = useQueries(queries);
  if (part === undefined) return <p role="status">Loading part…</p>;
  if (part instanceof Error || !part || part.post.sourceCampaignId !== campaignId)
    return <Panel title="Part"><Notice tone="danger">This part is not available.</Notice><Button className={control} onClick={props.onClose}>Close</Button></Panel>;
  return <PartFields key={postId} part={part as Part} {...props} />;
}
function PartFields({ part, onClose, onDirtyChange }: { part: Part; onClose: () => void; onDirtyChange: (dirty: boolean) => void }) {
  const save = useMutation(api.publishing.updateContent);
  // Only the editable fields hold local state. Rows and notes stay subscribed to getDrafting.
  // Incoming saved versions never replace text while the person is editing.
  const [base, setBase] = useState(() => ({ title: part.post.title, content: part.post.content, comment: part.post.linkedinFirstComment ?? "", version: part.saveVersion }));
  const [title, setTitle] = useState(base.title);
  const [content, setContent] = useState(base.content);
  const [comment, setComment] = useState(base.comment);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<ReturnType<typeof saveRefusal> | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const inFlight = useRef(false);
  const active = useRef(true);
  const titleRef = useRef<HTMLInputElement>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const focusClose = useRef(false);
  const dirty = title !== base.title || content !== base.content || comment !== base.comment;
  useEffect(() => { input.current?.focus(); active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { onDirtyChange(dirty || saving); }, [dirty, saving, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => { if (!saving && focusClose.current) { closeButton.current?.focus(); focusClose.current = false; } }, [saving]);
  function reload() {
    setBase({ title: part.post.title, content: part.post.content, comment: part.post.linkedinFirstComment ?? "", version: part.saveVersion });
    setTitle(part.post.title); setContent(part.post.content); setComment(part.post.linkedinFirstComment ?? ""); setRefusal(null); setConfirmClose(false); input.current?.focus();
  }
  async function persist() {
    if (!title.trim() || !dirty || inFlight.current || refusal?.stale) return;
    inFlight.current = true; setSaving(true); setRefusal(null);
    try {
      const result = await save({ postId: part.post._id, expectedSaveVersion: base.version, content,
        ...(title !== base.title ? { title } : {}),
        ...(part.post.linkedinFirstComment !== undefined ? { linkedinFirstComment: comment } : {}) });
      if (active.current) { setBase({ title, content, comment, version: result.saveVersion }); setConfirmClose(false); focusClose.current = true; }
    } catch (error) { if (active.current) setRefusal(saveRefusal(error)); }
    finally { inFlight.current = false; if (active.current) setSaving(false); }
  }
  return <Panel title={`Part ${part.part.seq}: ${part.post.title}`}>
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); void persist(); }}>
      <FormField label="Title" error={!title.trim() ? "Enter a title to save this draft." : undefined}>
        <Input ref={titleRef} value={title} maxLength={200} disabled={saving} onChange={event => setTitle(event.target.value)} />
      </FormField>
      <WritingFindings field={titleRef} brand={part.post.brandId} text={title} />
      <FormField label={part.post.channelId === "linkedin-article" || part.post.channelId === "corvo-blog" ? "Article text" : "Post text"}><Textarea ref={input} rows={12} disabled={saving} value={content} onChange={event => setContent(event.target.value)} /></FormField>
      <WritingFindings field={input} brand={part.post.brandId} text={content} />
      {part.post.linkedinFirstComment !== undefined && <FormField label="First comment"><Textarea ref={commentRef} disabled={saving} rows={3} value={comment} onChange={event => setComment(event.target.value)} /></FormField>}
      {part.post.linkedinFirstComment !== undefined && <WritingFindings field={commentRef} brand={part.post.brandId} text={comment} />}
      {refusal && <Notice tone="danger" action={refusal.stale && <Button type="button" variant="secondary" className={control} onClick={reload}>Reload</Button>}>{refusal.message}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className={control} disabled={!title.trim() || !dirty || saving || refusal?.stale}>{saving ? "Saving…" : "Save"}</Button>
        <Button ref={closeButton} type="button" variant="secondary" className={control} disabled={saving} onClick={() => dirty ? setConfirmClose(true) : onClose()}>Close</Button>
      </div>
      {confirmClose && <Notice tone="attention" action={<>
        <Button type="button" variant="secondary" className={control} onClick={() => { setConfirmClose(false); input.current?.focus(); }}>Keep editing</Button>
        <Button type="button" variant="secondary" className={control} onClick={onClose}>Discard changes</Button>
      </>}>You have unsaved changes.</Notice>}
    </form>
  </Panel>;
}
