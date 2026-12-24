import { usePostMediaToken } from "@/components/ConvexClientProvider";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { uploadPostMedia } from "@/lib/uploadPostMedia";
import { POST_MEDIA_MAX_BYTES, POST_MEDIA_MAX_IMAGES } from "@/lib/postMedia";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/ui/field";
import type { MediaEdit } from "./usePublishingActions";

/** Some systems report no type for a good file. The server checks the contents. */
const unsupported = (file: File) => Boolean(file.type) && !["image/jpeg", "image/png", "image/webp"].includes(file.type);
type Upload = { key: number; file: File; progress: number; state: "queued" | "uploading" | "failed" | "done" | "cancelled"; error?: string; controller: AbortController };
type Props = {
  postId: Id<"v2Posts">;
  canEdit: boolean;
  onBeginEdit?: () => void;
  readOnly: boolean;
  run: (edits: MediaEdit[]) => Promise<boolean>;
  onDirty: (dirty: boolean) => void;
  registerFlush: (flush: (() => Promise<void>) | null) => void;
};

export function PostMediaEditor({ postId, canEdit, readOnly, run, onDirty, registerFlush, onBeginEdit }: Props) {
  const rows = useQuery(api.postMedia.list, canEdit ? { postId } : "skip");
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const getToken = usePostMediaToken();
  const setAltText = useMutation(api.postMedia.setAltText);
  const setDecorative = useMutation(api.postMedia.setDecorative);
  const reorder = useMutation(api.postMedia.reorder);
  const remove = useMutation(api.postMedia.remove);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftsRef = useRef(drafts);
  const saved = useRef<Record<string, string>>({});
  const [uploads, setUploads] = useState<Upload[]>([]);
  const uploadsRef = useRef<Upload[]>([]);
  const nextKey = useRef(0);
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const section = useRef<HTMLElement>(null);
  const alive = useRef(true);
  const editable = canEdit && !readOnly;
  const allowed = useRef(editable);
  allowed.current = editable;
  function updateUpload(key: number, patch: Partial<Upload>) {
    if (!alive.current) return;
    uploadsRef.current = uploadsRef.current.map(item => item.key === key ? { ...item, ...patch } : item);
    setUploads(uploadsRef.current);
  }
  useEffect(() => { alive.current = true; return () => { alive.current = false; uploadsRef.current.forEach(item => item.controller.abort()); }; }, []);
  useEffect(() => { if (!editable) uploadsRef.current.forEach(item => item.controller.abort()); }, [editable]);
  const dirty = (rows ?? []).some(row => (drafts[row._id] ?? row.altText ?? "").trim() !== (saved.current[row._id] ?? row.altText ?? ""));
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  const flushRef = useRef<() => Promise<void>>(async () => {});
  flushRef.current = async () => {
    if (!allowed.current) return;
    const edits: MediaEdit[] = (rows ?? []).filter(row => (draftsRef.current[row._id] ?? row.altText ?? "").trim() !== (saved.current[row._id] ?? row.altText ?? "")).map(row => async args => {
      const altText = (draftsRef.current[row._id] ?? row.altText ?? "").trim();
      if (!allowed.current || altText === (saved.current[row._id] ?? row.altText ?? "")) return { changed: false, saveVersion: args.expectedSaveVersion };
      const result = await setAltText({ ...args, postId, mediaId: row._id, altText });
      saved.current[row._id] = altText;
      if (alive.current) setDrafts(current => ({ ...current }));
      return result;
    });
    if (edits.length && !await run(edits)) throw new Error("Save the image descriptions before scheduling.");
  };
  useEffect(() => { registerFlush(() => flushRef.current()); return () => registerFlush(null); }, [registerFlush]);
  useEffect(() => {
    if (!dirty || !editable) return;
    const timer = setTimeout(() => { void flushRef.current().catch(() => { if (alive.current) setError("Image descriptions could not be saved. Try saving again."); }); }, 800);
    return () => clearTimeout(timer);
  }, [drafts, dirty, editable]);
  function flush() { void flushRef.current().catch(() => { if (alive.current) setError("Image descriptions could not be saved. Try saving again."); }); }
  async function change(edit: MediaEdit, message: string, focusId?: string) {
    setError("");
    if (!allowed.current) return;
    try { await flushRef.current(); } catch { setError("Save the image descriptions before editing images."); return; }
    const complete = await run([async args => allowed.current ? edit(args) : { changed: false, saveVersion: args.expectedSaveVersion }]);
    if (complete && alive.current) {
      setAnnouncement(message);
      requestAnimationFrame(() => {
        const field = focusId ? document.getElementById(`alt-${focusId}`) : null;
        (field && !field.hasAttribute("disabled") ? field : section.current)?.focus();
      });
    }
  }
  function uploadEdit(item: Upload): MediaEdit {
    return async args => {
      if (!alive.current || !allowed.current || item.controller.signal.aborted) return { changed: false, saveVersion: args.expectedSaveVersion };
      const validation = item.file.size > POST_MEDIA_MAX_BYTES ? "This image is over 10 MB." : unsupported(item.file) ? "This file is not a readable JPG, PNG or WebP image." : (rows?.length ?? 0) >= POST_MEDIA_MAX_IMAGES ? "This post already has 20 images." : undefined;
      if (validation) { updateUpload(item.key, { state: "failed", error: validation }); return { changed: false, saveVersion: args.expectedSaveVersion }; }
      updateUpload(item.key, { state: "uploading", error: undefined });
      try {
        const result = await uploadPostMedia({ file: item.file, postId, getToken, acknowledgeApprovalReset: args.acknowledgeApprovalReset,
          signal: item.controller.signal, onProgress: ({ loaded, total }) => updateUpload(item.key, { progress: total ? Math.min(100, Math.round(loaded / total * 100)) : 0 }) });
        // The upload goes over HTTP, so its reply can beat the live queries. Wait for them to catch up:
        // otherwise the next edit would start from the old save version and be refused as out of date.
        for (let i = 0; result.mediaId && i < 60 && alive.current && !rowsRef.current?.some(row => row._id === result.mediaId); i++)
          await new Promise(resolve => setTimeout(resolve, 50));
        updateUpload(item.key, { state: "done", progress: 100 });
        return result;
      } catch (caught) {
        const code = caught instanceof ConvexError ? caught.data?.code : (caught as { code?: string }).code;
        if (["SAVE_NEEDS_ACKNOWLEDGEMENT", "SAVE_REFUSED_STALE", "SAVE_REFUSED_SENT"].includes(code ?? "")) {
          updateUpload(item.key, { state: "failed", error: "The post changed. Review it before trying again." });
          throw new ConvexError({ code, message: "The post changed. Review it before trying again." });
        }
        updateUpload(item.key, { state: item.controller.signal.aborted ? "cancelled" : "failed", error: caught instanceof Error ? caught.message : "The image could not be uploaded." });
        return { changed: false, saveVersion: args.expectedSaveVersion };
      }
    };
  }
  function add(files: File[]) {
    if (!editable) return;
    let count = (rows?.length ?? 0) + uploadsRef.current.filter(item => ["queued", "uploading"].includes(item.state)).length;
    const batch = files.map(file => {
      const error = file.size > POST_MEDIA_MAX_BYTES ? "This image is over 10 MB." : unsupported(file) ? "This file is not a readable JPG, PNG or WebP image." : count >= POST_MEDIA_MAX_IMAGES ? "This post already has 20 images." : undefined;
      if (!error) count++;
      return { key: ++nextKey.current, file, progress: 0, state: error ? "failed" : "queued", error, controller: new AbortController() } as Upload;
    });
    uploadsRef.current = [...uploadsRef.current, ...batch]; setUploads(uploadsRef.current);
    const edits = batch.filter(item => !item.error).map(uploadEdit);
    if (edits.length) start(batch.map(item => item.key), edits);
  }
  function start(keys: number[], edits: MediaEdit[]) {
    void run(edits).then(complete => {
      if (complete) return;
      for (const item of uploadsRef.current)
        if (keys.includes(item.key) && item.state === "queued") updateUpload(item.key, { state: "failed", error: "This image was not added. Try again." });
    });
  }
  return <section ref={section} tabIndex={-1} aria-label="Media" data-schedule-fix="media" className="mt-4 min-w-0 space-y-3 rounded-panel border border-rs-line p-3 text-rs-md"
    onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); add(Array.from(event.dataTransfer.files)); }}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Media</h4>{editable && <Button variant="secondary" size="sm" onClick={() => picker.current?.click()}>Add images</Button>}</div>
    {editable && <><input ref={picker} className="sr-only" type="file" aria-label="Add images" accept="image/jpeg,image/png,image/webp" multiple onChange={event => { add(Array.from(event.target.files ?? [])); event.target.value = ""; }} /><p className="text-rs-sm text-rs-ink-muted">Choose or drop JPG, PNG or WebP images. Up to 20, 10 MB each.</p></>}
    {!canEdit && <p className="text-rs-sm text-rs-ink-muted">Editor access is needed to view and edit images.</p>}
    <ol className="space-y-3">{(rows ?? []).map((row, index) => <li key={row._id} className="min-w-0 border-t border-rs-line pt-3">
      <div className="flex items-start gap-3">{row.url ? <img src={row.url} alt={row.decorative ? "" : row.altText || `Image ${index + 1}`} className="h-20 w-20 shrink-0 rounded-control object-cover" /> : <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-control bg-rs-sunken text-rs-xs text-rs-ink-muted">Image {index + 1}</div>}
        <div className="min-w-0 flex-1"><p className="break-words text-rs-sm">Image {index + 1} · {row.fileName}</p><div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" disabled={!editable || index === 0} aria-label={`Move image ${index + 1} earlier`} onClick={() => { const ids = rows!.map(r => r._id); [ids[index-1],ids[index]]=[ids[index],ids[index-1]]; void change(args => reorder({...args, postId, mediaIds:ids}),`Image ${index+1} moved earlier.`,row._id); }}>Earlier</Button>
          <Button size="sm" variant="ghost" disabled={!editable || index === rows!.length-1} aria-label={`Move image ${index + 1} later`} onClick={() => { const ids = rows!.map(r => r._id); [ids[index+1],ids[index]]=[ids[index],ids[index+1]]; void change(args => reorder({...args, postId, mediaIds:ids}),`Image ${index+1} moved later.`,row._id); }}>Later</Button>
          <Button size="sm" variant="ghost" disabled={!editable} aria-label={`Remove image ${index + 1}`} onClick={() => { void change(args => remove({...args,postId,mediaId:row._id}),`Image ${index+1} removed.`,rows![index+1]?._id ?? rows![index-1]?._id); }}>Remove</Button>
        </div></div></div>
      <div className="mt-3"><FormField label={`Alt text for image ${index + 1}`} hint="Describe what matters in this image. Up to 1000 characters." error={!row.decorative && !(drafts[row._id] ?? row.altText ?? "").trim() ? "Add alt text or mark this image as decorative." : undefined}>
        <Textarea id={`alt-${row._id}`} maxLength={1000} disabled={!editable || row.decorative} value={drafts[row._id] ?? row.altText ?? ""} onChange={event => { onBeginEdit?.(); const next={...draftsRef.current,[row._id]:event.target.value}; draftsRef.current=next;setDrafts(next); }} onBlur={flush} />
      </FormField></div>
      <label className="mt-2 flex min-h-11 items-center gap-2 text-rs-sm"><input type="checkbox" disabled={!editable} checked={row.decorative} aria-label={`Image ${index + 1}: Decorative, no description needed`} onChange={event => { const decorative=event.target.checked; void change(args=>setDecorative({...args,postId,mediaId:row._id,decorative}),`Image ${index+1} ${decorative ? "marked decorative" : "needs a description"}.`); }} />Decorative, no description needed</label>
    </li>)}</ol>
    {uploads.filter(item => item.state !== "done").map(item => <div key={item.key} className="space-y-2 border-t border-rs-line pt-3"><p className="break-words text-rs-sm">{item.file.name}</p>{["uploading","queued"].includes(item.state) ? <><progress aria-label={`Uploading ${item.file.name}`} value={item.progress} max={100} className="w-full accent-rs-action" /><div className="flex items-center justify-between"><span className="text-rs-sm">{item.state === "queued" ? "Waiting to upload" : `${item.progress}% uploaded`}</span><Button variant="ghost" size="sm" aria-label={`Cancel ${item.file.name}`} onClick={() => { item.controller.abort(); updateUpload(item.key,{state:"cancelled",error:"Image upload cancelled."}); }}>Cancel</Button></div></> : <><p role="alert" className="text-rs-sm text-rs-danger">{item.error}</p>{editable && <Button variant="secondary" size="sm" aria-label={`Retry ${item.file.name}`} onClick={() => { const retry={...item,controller:new AbortController()}; updateUpload(item.key,{controller:retry.controller,state:"queued",error:undefined}); start([item.key], [uploadEdit(retry)]); }}>Retry</Button>}</>}</div>)}
    {error && <p role="alert" className="text-rs-sm text-rs-danger">{error}</p>}
    <p role="status" aria-live="polite" className="sr-only">{announcement}</p>
  </section>;
}
