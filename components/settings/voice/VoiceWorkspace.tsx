"use client";

import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { BRANDS } from "@/lib/domain";
import type { BrandId } from "@/convex/campaignAccess";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField } from "@/components/ui/field";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { List, ListRow } from "@/components/ui/list";
import { Notice } from "@/components/ui/notice";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusPill } from "@/components/ui/status-pill";
import { VoiceComparison } from "./VoiceComparison";

const control = "min-h-11 h-auto max-w-full whitespace-normal text-left";
export function safeReturnPath(value?: string) {
  return value?.startsWith("/") && !value.startsWith("//") && !/[\\\u0000-\u0020\u007f]/.test(value) ? value : undefined;
}
const date = (value: number) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(value);
type Profile = FunctionReturnType<typeof api.voice.getProfile>;
type Revision = Profile["versions"][number];
const staleMessage = "This voice was changed somewhere else. Reload to see the latest version.";
const serverMessages = [staleMessage, "Give this voice a name.", "Use a name of 80 characters or fewer.", "Add some text for this voice.", "Use 40,000 characters or fewer for this voice.", "A voice with that name already exists for this brand.", "That voice has already been added.", "That starting voice is not available for this brand.", "Voice not found.", "This version is no longer available."];
function errorCopy(error: unknown) {
  const raw = error instanceof Error ? error.message : "";
  return serverMessages.find(message => raw.includes(message)) ?? "This change could not be saved. Try again.";
}
function fieldErrors(message: string) {
  return { name: /name/.test(message) ? message : undefined, markdown: /some text|40,000/.test(message) ? message : undefined };
}

class LoadBoundary extends Component<{ children: ReactNode }, { failed: boolean; attempt: number }> {
  state = { failed: false, attempt: 0 };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <main><PageContainer width="narrow"><PageHeader title="Voice" /><Notice tone="danger" action={<Button className={control} onClick={() => this.setState(({attempt}) => ({ failed: false, attempt: attempt + 1 }))}>Try again</Button>}>Voices could not be loaded.</Notice></PageContainer></main> : <div key={this.state.attempt}>{this.props.children}</div>;
  }
}
type WorkspaceProps = { initialBrand?: string; returnTo?: string; openChosen?: boolean };
export function VoiceWorkspace(props: WorkspaceProps) {
  return <LoadBoundary><Workspace {...props} /></LoadBoundary>;
}
function LoadingList() {
  return <div role="status" aria-label="Loading voices" className="space-y-3"><span className="sr-only">Loading voices</span>{[1,2,3].map(n => <div key={n} className="h-16 animate-pulse rounded-control bg-rs-sunken" />)}</div>;
}
function Workspace({ initialBrand, returnTo, openChosen = false }: WorkspaceProps) {
  const router = useRouter();
  const [brandId, setBrandId] = useState<BrandId>(() => (BRANDS.find(b => b.id === initialBrand) ?? BRANDS[0]).id);
  const brand = BRANDS.find(b => b.id === brandId)!;
  /** Undefined until something is picked, for a link that leads to the chosen voice. */
  const [picked, setSelected] = useState<Id<"voiceProfiles"> | "new" | null | undefined>(openChosen ? undefined : null);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { isAuthenticated } = useConvexAuth();
  const grants = useQuery(api.accessGrants.myGrants, isAuthenticated ? {} : "skip");
  const rows = useQuery(api.voice.listForBrand, isAuthenticated ? {brandId} : "skip");
  const canEdit = grants?.grants.some(g => g.capability === "voice:edit" && g.scope === brandId) ?? false;
  const addStarting = useMutation(api.voice.addStartingChoice);
  const chosen = rows?.find(row => row.chosen);
  // The one that was chosen then: choosing another one somewhere else must not swap what is being edited here.
  const [linked, setLinked] = useState<Id<"voiceProfiles"> | null>(null);
  if (picked === undefined && !linked && chosen) setLinked(chosen.profileId);
  const selected = picked === undefined ? linked : picked;
  const back = safeReturnPath(returnTo);
  const keepEditing = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (pending) keepEditing.current?.focus(); }, [pending]);
  function leave(action: () => void) { if (dirty || busy) setPending(() => action); else action(); }
  useEffect(() => {
    if (!dirty && !busy) return;
    function intercept(event: MouseEvent) {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      event.preventDefault(); event.stopPropagation();
      const href = anchor.getAttribute("href")!;
      setPending(() => () => { if (anchor.origin === window.location.origin) router.push(href); else window.location.assign(anchor.href); });
    }
    document.addEventListener("click", intercept, true);
    return () => document.removeEventListener("click", intercept, true);
  }, [dirty, busy, router]);
  async function start() {
    setBusy(true); setMessage("");
    try { await addStarting({brandId, key:"voice-jake-personal"}); }
    catch (error) { setMessage(errorCopy(error)); }
    finally { setBusy(false); }
  }
  return <main><PageContainer width="narrow"><div className="space-y-6 [&_a]:min-h-11 [&_a]:inline-flex [&_a]:items-center">
    <PageHeader title="Voice" back={back ? {href:back, label:back.startsWith("/queue") ? "Back to Queue" : "Back to series setup"} : undefined} actions={
      <Select value={brandId} onValueChange={value => leave(() => { setBrandId(value as BrandId); setSelected(null); setDirty(false); setMessage(""); })}><FormField label="Brand"><SelectTrigger className="min-h-11 w-full sm:w-48"><SelectValue /></SelectTrigger></FormField><SelectContent onCloseAutoFocus={event => { if (keepEditing.current) { event.preventDefault(); keepEditing.current.focus(); } }}>{BRANDS.map(b => <SelectItem key={b.id} value={b.id} className="min-h-11">{b.name}</SelectItem>)}</SelectContent></Select>
    } />
    {pending && <Notice tone="attention" title="You have unsaved changes." action={<div className="flex flex-wrap gap-2"><Button ref={keepEditing} className={control} variant="secondary" onClick={() => setPending(null)}>Keep editing</Button><Button className={control} disabled={busy} onClick={() => { const action = pending; setPending(null); setDirty(false); action(); }}>Discard changes</Button></div>}>Keep editing or discard your changes before leaving.</Notice>}
    {!rows || !grants ? <LoadingList /> : <>
      {!canEdit && <Notice tone="info">You can see which voice is chosen. Reading or changing a voice needs access that is set on the server.</Notice>}
      {message && <Notice tone="danger">{message}</Notice>}
      {rows.length === 0 ? canEdit ? <EmptyState title="No voice set up yet" body={`Resonate can't propose an outline or draft for ${brand.name} until you choose a voice.`} action={<Button className={control} disabled={busy} onClick={() => leave(() => setSelected("new"))}>Write a voice</Button>} secondaryAction={brandId === "corvo" ? <Button className={control} variant="secondary" disabled={busy} onClick={start}>Start from Jake Butler, personal</Button> : undefined} /> : <Panel title="No voice set up yet"><p>Resonate can&apos;t propose an outline or draft for {brand.name} until you choose a voice.</p></Panel> : <>
        {!chosen && <Notice tone="attention">No voice is chosen for {brand.name} yet. Open one and choose it.</Notice>}
        <Panel title="Voices" actions={canEdit ? <Button className={control} disabled={busy} onClick={() => leave(() => setSelected("new"))}>Write a voice</Button> : undefined}>
          <p className="mb-4 text-rs-md text-rs-ink-muted">Resonate writes outlines and drafts for {brand.name} in the chosen voice.</p>
          <List>{rows.map(row => <ListRow key={row.profileId} title={row.name} secondary={`Version ${row.version} · Saved ${date(row.savedAt)}`} trailing={row.chosen ? <StatusPill tone="success">Chosen</StatusPill> : undefined} onSelect={canEdit ? () => leave(() => setSelected(row.profileId)) : undefined} />)}</List>
        </Panel>
      </>}
      {canEdit && selected === "new" && <NewVoice key={brandId} brandId={brandId} onDirty={setDirty} onBusy={setBusy} onCreated={id => { setDirty(false); setSelected(id); }} onCancel={() => { setDirty(false); setSelected(null); }} />}
      {canEdit && selected && selected !== "new" && <OpenVoice key={`${brandId}:${selected}`} profileId={selected} brandId={brandId} brandName={brand.name} chosen={chosen} toComparison={picked === undefined} onDirty={setDirty} onBusy={setBusy} />}
    </>}
  </div></PageContainer></main>;
}

type EditorFieldsProps = { name: string; markdown: string; readOnly?: boolean; error: string; onName: (value: string) => void; onMarkdown: (value: string) => void };
function EditorFields({ name, markdown, readOnly, error, onName, onMarkdown }: EditorFieldsProps) {
  const errors = fieldErrors(error);
  return <div className="space-y-4"><FormField label="Name" hint="80 characters or fewer." error={errors.name}><Input className="min-h-11" value={name} readOnly={readOnly} onChange={e => onName(e.target.value)} /></FormField><FormField label="Voice text" hint="Markdown source." error={errors.markdown}><Textarea className="min-h-64 resize-y font-mono" value={markdown} readOnly={readOnly} onChange={e => onMarkdown(e.target.value)} /></FormField></div>;
}
function NewVoice({brandId, onDirty, onBusy, onCreated, onCancel}: {brandId: BrandId; onDirty: (value:boolean)=>void; onBusy:(value:boolean)=>void; onCreated:(id:Id<"voiceProfiles">)=>void; onCancel:()=>void}) {
  const create = useMutation(api.voice.createProfile);
  const [name, setName] = useState(""); const [markdown, setMarkdown] = useState("");
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); onBusy(true); setError("");
    try { onCreated(await create({brandId, name, markdown})); }
    catch (e) { setError(errorCopy(e)); }
    finally { setBusy(false); onBusy(false); }
  }
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.querySelector("input")?.focus(); }, []);
  return <Panel title="Write a voice"><form ref={form} className="space-y-4" onSubmit={e => {e.preventDefault(); void save();}}>
    <EditorFields name={name} markdown={markdown} readOnly={busy} error={error} onName={v => {setName(v); onDirty(Boolean(v || markdown));}} onMarkdown={v => {setMarkdown(v); onDirty(Boolean(name || v));}} />
    {error && !Object.values(fieldErrors(error)).some(Boolean) && <Notice tone="danger">{error}</Notice>}
    <div className="flex flex-wrap gap-2"><Button className={control} type="submit" disabled={busy || !name.trim() || !markdown.trim()}>Save</Button><Button className={control} type="button" variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button></div>
  </form></Panel>;
}
function OpenVoice({toComparison, ...props}: {profileId:Id<"voiceProfiles">; brandId:BrandId; brandName:string; chosen?: FunctionReturnType<typeof api.voice.listForBrand>[number]; toComparison:boolean; onDirty:(value:boolean)=>void; onBusy:(value:boolean)=>void}) {
  const profile = useQuery(api.voice.getProfile, {profileId:props.profileId});
  /** Counts how often it was read again, and what was saved right before. */
  const [reload, setReload] = useState<{ count: number; saved?: number }>({ count: 0 });
  const readAgain = (saved?: number) => { props.onDirty(false); setReload(({ count }) => ({ count: count + 1, saved })); };
  if (profile === undefined || (reload.saved !== undefined && profile.version < reload.saved)) return <LoadingList />;
  if (profile.markdown === undefined) return <Notice tone="attention">Reading or changing a voice needs access that is set on the server.</Notice>;
  return <VoiceEditor key={reload.count} {...props} initial={profile} toComparison={toComparison && !reload.count} saved={reload.saved} onReload={readAgain} />;
}
function VoiceEditor({initial, toComparison, saved, brandId, brandName, chosen, onDirty, onBusy, onReload}: {initial:Profile; toComparison:boolean; saved?:number; brandId:BrandId; brandName:string; chosen?:FunctionReturnType<typeof api.voice.listForBrand>[number]; onDirty:(value:boolean)=>void; onBusy:(value:boolean)=>void; onReload:(saved?:number)=>void}) {
  const saveProfile = useMutation(api.voice.saveProfile); const chooseVoice = useMutation(api.voice.chooseVoice);
  const [loaded, setLoaded] = useState(initial);
  const [name, setName] = useState(initial.name); const [markdown, setMarkdown] = useState(initial.markdown!);
  const [editing, setEditing] = useState(false); const [viewed, setViewed] = useState<Revision | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [success, setSuccess] = useState(saved === undefined ? "" : `Saved as version ${saved}. The version before it is in the list below.`);
  const changed = name !== loaded.name || markdown !== loaded.markdown;
  function cancel() { setName(loaded.name); setMarkdown(loaded.markdown!); setEditing(false); setError(""); onDirty(false); }
  async function save(restore?: Revision) {
    setBusy(true); onBusy(true); setError(""); setSuccess("");
    const nextName = restore?.name ?? name; const nextText = restore?.markdown ?? markdown;
    try {
      const version = await saveProfile({profileId:loaded.profileId, expectedVersion:loaded.version, name:nextName, markdown:nextText});
      const revision = {name:nextName.trim(), markdown:nextText.trim(), version, savedAt:Date.now(), savedBy:loaded.savedBy};
      setLoaded({...loaded, ...revision, versions:[...loaded.versions, revision].slice(-6)});
      setName(revision.name); setMarkdown(revision.markdown); setEditing(false); setViewed(null); onDirty(false); setSuccess(`Saved as version ${version}.`);
    } catch (e) { setError(errorCopy(e)); }
    finally {setBusy(false); onBusy(false);}
  }
  async function choose() {
    setBusy(true); onBusy(true); setError("");
    try {await chooseVoice({brandId, profileId:loaded.profileId});}
    catch (e) {setError(errorCopy(e));}
    finally {setBusy(false); onBusy(false);}
  }
  const panel = useRef<HTMLDivElement>(null);
  /** A link to the comparison starts there, until something else is looked at. */
  const start = useRef(toComparison ? "h3" : "h2");
  useEffect(() => {
    if (editing || viewed) start.current = "h2";
    const target = panel.current?.querySelector<HTMLElement>(editing ? "input" : start.current);
    if (!target) return;
    if (!editing) target.tabIndex = -1;
    target.focus();
  }, [editing, viewed, loaded.profileId]);
  return <Panel ref={panel} title={viewed ? `Version ${viewed.version}` : loaded.name}>
    <div className="space-y-4">
      {success && <Notice tone="success">{success}</Notice>}
      {error && !Object.values(fieldErrors(error)).some(Boolean) && <Notice tone="danger" action={error === staleMessage ? <Button className={control} onClick={() => onReload()}>Reload</Button> : undefined}>{error}</Notice>}
      <EditorFields name={viewed?.name ?? name} markdown={viewed?.markdown ?? markdown} readOnly={!editing || busy || Boolean(viewed)} error={error} onName={value => {setName(value); onDirty(value !== loaded.name || markdown !== loaded.markdown);}} onMarkdown={value => {setMarkdown(value); onDirty(name !== loaded.name || value !== loaded.markdown);}} />
      <div className="flex flex-wrap gap-2">
        {viewed ? <><Button className={control} disabled={busy} onClick={() => void save(viewed)}>Restore this version</Button><Button className={control} variant="secondary" disabled={busy} onClick={() => setViewed(null)}>Back to current version</Button></> : editing ? <><Button className={control} disabled={!changed || busy} onClick={() => void save()}>Save</Button><Button className={control} variant="secondary" disabled={busy} onClick={cancel}>Cancel</Button></> : <Button className={control} variant="secondary" disabled={busy} onClick={() => {setEditing(true); setSuccess("");}}>Edit</Button>}
        {!viewed && chosen?.profileId !== loaded.profileId && <Button className={control} disabled={busy || editing} onClick={() => void choose()}>Use this voice for {brandName}{chosen ? ` instead of ${chosen.name}` : ""}</Button>}
      </div>
      {initial.version > loaded.version && !busy
        ? !viewed && !editing && <Notice tone="attention" action={<Button className={control} variant="secondary" onClick={() => onReload()}>Reload</Button>}>{staleMessage}</Notice>
        // Out of sight, so that what was ticked is still there afterwards.
        : <div hidden={Boolean(viewed) || editing}><VoiceComparison key={loaded.version} profileId={loaded.profileId} version={loaded.version} onSaved={onReload} onBusy={(value) => {setBusy(value); onBusy(value);}} /></div>}
      <section aria-label="Versions" className="space-y-3"><h3 className="text-rs-lg font-semibold">Versions</h3><List>{[...loaded.versions].reverse().map(revision => <ListRow key={revision.version} title={`Version ${revision.version}`} secondary={`Saved ${date(revision.savedAt)}`} trailing={<Button className={control} variant="secondary" aria-label={`View version ${revision.version}`} disabled={busy || editing} onClick={() => setViewed(revision)}>View</Button>} />)}</List></section>
    </div>
  </Panel>;
}
