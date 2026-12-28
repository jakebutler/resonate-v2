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
/** A typed description. `base` is the saved text it started from; `before` is what the live row still shows after a save. */
type Draft = { text: string; base: string; before?: string };
const unsaved = (draft: Draft | undefined) => Boolean(draft && draft.text.trim() !== draft.base);
type Props = {
  postId: Id<"v2Posts">;
  /** Undefined while access is still being checked. */
  canEdit: boolean | undefined;
  /** Changes when the person reloads the saved post, which discards typed descriptions. */
  reloads?: number;
  onBeginEdit?: () => void;
  readOnly: boolean;
  run: (edits: MediaEdit[]) => Promise<boolean>;
  onDirty: (dirty: boolean) => void;
  registerFlush: (flush: (() => Promise<void>) | null) => void;
};

export function PostMediaEditor({ postId, canEdit, readOnly, run, onDirty, registerFlush, onBeginEdit, reloads = 0 }: Props) {
  const rows = useQuery(api.postMedia.list, canEdit ? { postId } : "skip");
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const getToken = usePostMediaToken();
  const setAltText = useMutation(api.postMedia.setAltText);
  const setDecorative = useMutation(api.postMedia.setDecorative);
  const reorder = useMutation(api.postMedia.reorder);
  const remove = useMutation(api.postMedia.remove);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const draftsRef = useRef(drafts);
  function updateDrafts(next: Record<string, Draft>) {
    draftsRef.current = next;
    if (alive.current) setDrafts(next);
  }
  /** Drop drafts that are saved, so each field follows the live post again. A field in use keeps its text unless the post changed. */
  function settleDrafts(focused = document.activeElement?.id) {
    // Settling waits until a save in progress has finished, and for the live rows.
    if (!rowsRef.current || flushing.current) return;
    const next: Record<string, Draft> = {};
    for (const row of rowsRef.current) {
      const draft = draftsRef.current[row._id];
      if (!draft) continue;
      const live = row.altText ?? "";
      const waiting = draft.before !== undefined && draft.before === live && live !== draft.base;
      if (waiting || unsaved(draft)) next[row._id] = waiting ? draft : { text: draft.text, base: draft.base };
      else if (live === draft.base && focused === `alt-${row._id}`) next[row._id] = { text: draft.text, base: draft.base };
    }
    if (JSON.stringify(next) !== JSON.stringify(draftsRef.current)) updateDrafts(next);
  }
  const [changing, setChanging] = useState(false);
  const changingRef = useRef(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const uploadsRef = useRef<Upload[]>([]);
  const nextKey = useRef(0);
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const section = useRef<HTMLElement>(null);
  const alive = useRef(true);
  const editable = Boolean(canEdit) && !readOnly;
  const allowed = useRef(editable);
  allowed.current = editable;
  function updateUpload(key: number, patch: Partial<Upload>) {
    if (!alive.current) return;
    uploadsRef.current = uploadsRef.current.map(item => item.key === key ? { ...item, ...patch } : item);
    setUploads(uploadsRef.current);
  }
  useEffect(() => { alive.current = true; return () => { alive.current = false; uploadsRef.current.forEach(item => item.controller.abort()); }; }, []);
  useEffect(() => {
    // A save that was refused while nothing could be changed gets another try once it can.
    if (editable) declined.current = "";
    else for (const item of uploadsRef.current) {
      item.controller.abort();
      // One that is uploading says so itself. One that waits would wait forever, and count as an image.
      if (item.state === "queued") updateUpload(item.key, { state: "cancelled", error: "Image upload cancelled." });
    }
  }, [editable]);
  const latest = useRef({ settleDrafts, flush });
  latest.current = { settleDrafts, flush };
  useEffect(() => { if (rows) latest.current.settleDrafts(); }, [rows]);
  const seenReloads = useRef(reloads);
  useEffect(() => {
    if (seenReloads.current === reloads) return;
    seenReloads.current = reloads;
    declined.current = "";
    updateDrafts({});
    setError("");
  }, [reloads]);
  const dirty = (rows ?? []).some(row => unsaved(drafts[row._id]));
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  const unsavedText = () => JSON.stringify((rowsRef.current ?? []).filter(row => unsaved(draftsRef.current[row._id])).map(row => [row._id, draftsRef.current[row._id].text]));
  /** What the last failed save tried to write. Saving on its own does not ask again until the text changes. */
  const declined = useRef("");
  const flushing = useRef<Promise<void> | null>(null);
  async function saveDescriptions() {
    const attempted = unsavedText();
    const edits: MediaEdit[] = (rowsRef.current ?? []).filter(row => unsaved(draftsRef.current[row._id])).map(row => async args => {
      const altText = draftsRef.current[row._id]?.text.trim();
      if (!allowed.current || altText === undefined || !unsaved(draftsRef.current[row._id])) return { changed: false, saveVersion: args.expectedSaveVersion };
      const before = rowsRef.current?.find(current => current._id === row._id)?.altText ?? "";
      const result = await setAltText({ ...args, postId, mediaId: row._id, altText });
      const draft = draftsRef.current[row._id];
      if (draft) updateDrafts({ ...draftsRef.current, [row._id]: { text: draft.text, base: altText, before } });
      return result;
    });
    if (edits.length && !await run(edits)) {
      declined.current = attempted;
      throw new Error("The image descriptions were not saved.");
    }
    declined.current = "";
  }
  /** One save at a time: leaving a field, a pause in typing and Save share it, so approval is asked about once. */
  const flushRef = useRef<() => Promise<void>>(async () => {});
  flushRef.current = async () => {
    while (flushing.current) await flushing.current;
    if (!allowed.current || unsavedText() === "[]") return;
    flushing.current = saveDescriptions().finally(() => {
      flushing.current = null;
      if (!alive.current) return;
      settleDrafts();
      // The live rows show a save almost at once. After that the server is right, even if it holds the older text again.
      setTimeout(() => {
        if (!alive.current || flushing.current) return;
        updateDrafts(Object.fromEntries(Object.entries(draftsRef.current).map(([id, { text, base }]) => [id, { text, base }])));
        settleDrafts();
      }, 2000);
    });
    await flushing.current;
  };
  useEffect(() => { registerFlush(() => flushRef.current()); return () => registerFlush(null); }, [registerFlush]);
  function flush() {
    if (unsavedText() === declined.current) return;
    setError("");
    void flushRef.current().catch(() => { if (alive.current) setError("Image descriptions are not saved yet. Save to try again."); });
  }
  useEffect(() => {
    if (!dirty || !editable) return;
    const timer = setTimeout(() => latest.current.flush(), 800);
    return () => clearTimeout(timer);
  }, [drafts, dirty, editable]);
  /** Moves and removals: one at a time, because a second click would act on an order that is about to change. */
  async function changeOrder(edit: MediaEdit, message: string, focusIds: string[]) {
    if (changingRef.current) return;
    changingRef.current = true; setChanging(true);
    try { await change(edit, message, focusIds); }
    finally { changingRef.current = false; if (alive.current) setChanging(false); }
  }
  async function change(edit: MediaEdit, message: string, focusIds: string[] = []) {
    if (!allowed.current) return;
    setError("");
    const started = document.activeElement;
    try { await flushRef.current(); } catch { if (alive.current) setError("The image was not changed, because the descriptions are not saved yet."); return; }
    const complete = await run([async args => allowed.current ? edit(args) : { changed: false, saveVersion: args.expectedSaveVersion }]);
    if (!complete || !alive.current) return;
    setAnnouncement(message);
    if (focusIds.length) requestAnimationFrame(() => {
      // Restore focus that the change took away, but never pull it back from somewhere the person has gone since.
      const active = document.activeElement;
      if (active && active !== document.body && active !== started) return;
      const target = focusIds.map(id => document.getElementById(id)).find(element => element && !element.hasAttribute("disabled"));
      (target ?? section.current)?.focus();
    });
  }
  /** Works from the order at the moment it runs: an upload ahead of it in the queue may have added an image. */
  function move(id: Id<"postMedia">, by: -1 | 1): MediaEdit {
    return async args => {
      const mediaIds = (rowsRef.current ?? []).map(row => row._id);
      const from = mediaIds.indexOf(id), to = from + by;
      if (from < 0 || to < 0 || to >= mediaIds.length) return { changed: false, saveVersion: args.expectedSaveVersion };
      [mediaIds[from], mediaIds[to]] = [mediaIds[to], mediaIds[from]];
      return reorder({ ...args, postId, mediaIds });
    };
  }
  function uploadEdit(item: Upload): MediaEdit {
    return async args => {
      if (!alive.current || !allowed.current || item.controller.signal.aborted) return { changed: false, saveVersion: args.expectedSaveVersion };
      const validation = item.file.size > POST_MEDIA_MAX_BYTES ? "This image is over 10 MB." : unsupported(item.file) ? "This file is not a readable JPG, PNG or WebP image." : (rowsRef.current?.length ?? 0) >= POST_MEDIA_MAX_IMAGES ? "This post already has 20 images." : undefined;
      if (validation) { updateUpload(item.key, { state: "failed", error: validation }); return { changed: false, saveVersion: args.expectedSaveVersion }; }
      updateUpload(item.key, { state: "uploading", error: undefined });
      try {
        const result = await uploadPostMedia({ file: item.file, postId, getToken, acknowledgeApprovalReset: args.acknowledgeApprovalReset,
          signal: item.controller.signal, onProgress: ({ loaded, total }) => updateUpload(item.key, { progress: total ? Math.min(100, Math.round(loaded / total * 100)) : 0 }) });
        // The upload goes over HTTP, so its reply can beat the live queries. Wait for them to catch up:
        // otherwise the next edit would start from the old save version and be refused as out of date.
        for (let i = 0; result.mediaId && i < 200 && alive.current && !rowsRef.current?.some(row => row._id === result.mediaId); i++)
          await new Promise(resolve => setTimeout(resolve, 50));
        updateUpload(item.key, { state: "done", progress: 100 });
        // Someone else changed the post meanwhile. Keep the old version, so the next save is refused and offers Reload.
        return result.previousSaveVersion === args.expectedSaveVersion ? result : { changed: true, saveVersion: args.expectedSaveVersion };
      } catch (caught) {
        const code = caught instanceof ConvexError ? caught.data?.code : (caught as { code?: string }).code;
        if (code === "SAVE_NEEDS_ACKNOWLEDGEMENT") {
          // The person is asked first. The upload then runs again, or is marked as not added.
          updateUpload(item.key, { state: "queued", progress: 0 });
          throw caught instanceof ConvexError ? caught : new ConvexError({ code, message: "Editing returns this post to draft." });
        }
        if (["SAVE_REFUSED_STALE", "SAVE_REFUSED_SENT"].includes(code ?? "")) {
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
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Media{changing && <span className="ml-2 text-rs-sm font-normal text-rs-ink-muted">Saving…</span>}</h4>{editable && <Button variant="secondary" size="sm" onClick={() => picker.current?.click()}>Add images</Button>}</div>
    {editable && <><input ref={picker} className="sr-only" type="file" tabIndex={-1} aria-hidden="true" aria-label="Add images" accept="image/jpeg,image/png,image/webp" multiple onChange={event => { add(Array.from(event.target.files ?? [])); event.target.value = ""; }} /><p className="text-rs-sm text-rs-ink-muted">Choose or drop JPG, PNG or WebP images. Up to 20, 10 MB each.</p></>}
    {canEdit === false && <p className="text-rs-sm text-rs-ink-muted">Editor access is needed to view and edit images.</p>}
    <ol className="space-y-3">{(rows ?? []).map((row, index) => <li key={row._id} className="min-w-0 border-t border-rs-line pt-3">
      <div className="flex items-start gap-3">{row.url ? <img src={row.url} alt={row.decorative ? "" : row.altText || `Image ${index + 1}`} className="h-20 w-20 shrink-0 rounded-control object-cover" /> : <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-control bg-rs-sunken text-rs-xs text-rs-ink-muted">Image {index + 1}</div>}
        <div className="min-w-0 flex-1"><p className="break-words text-rs-sm">Image {index + 1} · {row.fileName}</p><div className="flex flex-wrap gap-1">
          <Button id={`earlier-${row._id}`} size="sm" variant="ghost" disabled={!editable || index === 0} aria-disabled={changing || undefined} className="aria-disabled:opacity-50" aria-label={`Move image ${index + 1} earlier`} onClick={() => void changeOrder(move(row._id, -1), `Image ${index + 1} moved earlier.`, [`earlier-${row._id}`, `later-${row._id}`])}>Earlier</Button>
          <Button id={`later-${row._id}`} size="sm" variant="ghost" disabled={!editable || index === rows!.length - 1} aria-disabled={changing || undefined} className="aria-disabled:opacity-50" aria-label={`Move image ${index + 1} later`} onClick={() => void changeOrder(move(row._id, 1), `Image ${index + 1} moved later.`, [`later-${row._id}`, `earlier-${row._id}`])}>Later</Button>
          <Button size="sm" variant="ghost" disabled={!editable} aria-disabled={changing || undefined} className="aria-disabled:opacity-50" aria-label={`Remove image ${index + 1}`} onClick={() => void changeOrder(args => remove({ ...args, postId, mediaId: row._id }), `Image ${index + 1} removed.`, [`alt-${rows![index + 1]?._id ?? rows![index - 1]?._id}`])}>Remove</Button>
        </div></div></div>
      <div className="mt-3"><FormField label={`Alt text for image ${index + 1}`} hint="Describe what matters in this image. Up to 1000 characters." error={!row.decorative && !(drafts[row._id]?.text ?? row.altText ?? "").trim() ? "Add alt text or mark this image as decorative." : undefined}>
        <Textarea id={`alt-${row._id}`} maxLength={1000} disabled={!editable || row.decorative} value={drafts[row._id]?.text ?? row.altText ?? ""} onChange={event => { onBeginEdit?.(); updateDrafts({ ...draftsRef.current, [row._id]: { ...(draftsRef.current[row._id] ?? { base: row.altText ?? "" }), text: event.target.value } }); }} onBlur={() => { settleDrafts(""); flush(); }} />
      </FormField></div>
      <label className="mt-2 flex min-h-11 items-center gap-2 text-rs-sm"><input type="checkbox" disabled={!editable} checked={row.decorative} aria-label={`Image ${index + 1}: Decorative, no description needed`} onChange={event => { const decorative=event.target.checked; void change(args=>setDecorative({...args,postId,mediaId:row._id,decorative}),`Image ${index+1} ${decorative ? "marked decorative" : "needs a description"}.`); }} />Decorative, no description needed</label>
    </li>)}</ol>
    {uploads.filter(item => item.state !== "done").map(item => <div key={item.key} className="space-y-2 border-t border-rs-line pt-3"><p className="break-words text-rs-sm">{item.file.name}</p>{["uploading","queued"].includes(item.state) ? <><progress aria-label={`Uploading ${item.file.name}`} value={item.progress} max={100} className="w-full accent-rs-action" /><div className="flex items-center justify-between"><span className="text-rs-sm">{item.state === "queued" ? "Waiting to upload" : `${item.progress}% uploaded`}</span><Button variant="ghost" size="sm" aria-label={`Cancel ${item.file.name}`} onClick={() => { item.controller.abort(); updateUpload(item.key,{state:"cancelled",error:"Image upload cancelled."}); }}>Cancel</Button></div></> : <><p role="alert" className="text-rs-sm text-rs-danger">{item.error}</p>{editable && <Button variant="secondary" size="sm" aria-label={`Retry ${item.file.name}`} onClick={() => { const retry={...item,controller:new AbortController()}; updateUpload(item.key,{controller:retry.controller,state:"queued",error:undefined}); start([item.key], [uploadEdit(retry)]); }}>Retry</Button>}
      <Button variant="ghost" size="sm" aria-label={`Dismiss ${item.file.name}`} onClick={() => { uploadsRef.current = uploadsRef.current.filter(other => other.key !== item.key); setUploads(uploadsRef.current); section.current?.focus(); }}>Dismiss</Button></>}</div>)}
    {error && <p role="alert" className="text-rs-sm text-rs-danger">{error}</p>}
    <p role="status" aria-live="polite" className="sr-only">{announcement}</p>
  </section>;
}
