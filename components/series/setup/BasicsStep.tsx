"use client";
import { seriesFormats } from "@/lib/seriesFormat";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { BRANDS } from "@/lib/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { voiceHref, type SeriesSetupData, type SetupBasics, type SetupVoice } from "./types";

function brandIcon(id: string) {
  return id ? `url("/brands/${id}.${id === "corvo" || id === "personal" ? "svg" : "ico"}")` : undefined;
}

function saveFailure(error: unknown) {
  if (error instanceof Error && error.message === "The connection was interrupted.") return error.message;
  return "The series could not be saved. Try again.";
}

type Values = Pick<SetupBasics, "title" | "brandId" | "partCount" | "format">;
export function BasicsStep({ setup, seriesId, authenticated, save, onContinue, registerBeforeNavigate, onDirtyChange }: {
  setup?: SeriesSetupData; seriesId?: string; authenticated: boolean;
  save: (values: Values) => Promise<Id<"postSeries">>;
  onContinue: (seriesId: Id<"postSeries">) => Promise<void>;
  registerBeforeNavigate?: (flush: (() => Promise<boolean>) | null) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const defaults = useQuery(api.publishing.getNewPostDefaults, authenticated ? {} : "skip") as { editableBrandIds: Values["brandId"][]; lastCreatedBrandId: Values["brandId"] | null } | undefined;
  const brands = BRANDS.filter(brand => defaults?.editableBrandIds.includes(brand.id));
  const defaultBrand = brands.find(brand => brand.id === defaults?.lastCreatedBrandId)?.id ?? brands[0]?.id;
  const [values, setValues] = useState<Values>({ title: setup?.basics.title ?? "", brandId: setup?.basics.brandId ?? defaultBrand ?? "" as Values["brandId"], partCount: setup?.basics.partCount ?? 5, format: setup?.basics.format });
  const latest = useRef(values);
  if (!values.brandId && defaultBrand && !setup) {
    latest.current = { ...values, brandId: defaultBrand };
    setValues(latest.current);
  }
  const savedValues = useRef<Values | null>(setup ? values : null);
  const savedId = useRef(seriesId as Id<"postSeries"> | undefined);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const access = !!defaults?.editableBrandIds.includes(values.brandId) && (!setup || defaults.editableBrandIds.includes(setup.basics.brandId));
  const titleInput = useRef<HTMLInputElement>(null);
  const initiallyFocused = useRef(false);
  useEffect(() => {
    if (!access || initiallyFocused.current) return;
    initiallyFocused.current = true;
    if (document.activeElement === document.body) titleInput.current?.focus();
  }, [access]);
  const allowed = useRef(access); allowed.current = access;
  const accessReason = !authenticated ? "Sign in to set up a series." : !defaults ? "Loading brands…" : !brands.length
    ? "You don't have access to edit a brand. Ask a brand owner for access." : !access ? "You no longer have access to edit this brand. Ask a brand owner for access." : "";
  const [navigationError, setNavigationError] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(setup ? "saved" : "idle");
  const [error, setError] = useState("");
  const pending = useRef<Promise<Id<"postSeries">> | null>(null);
  const discarded = useRef(false);
  const brandName = BRANDS.find(b => b.id === values.brandId)?.name ?? values.brandId;
  const channels = useQuery(api.publishing.listChannels, authenticated && access ? { brandId: values.brandId } : "skip") as Doc<"v2Channels">[] | undefined;
  const profiles = useQuery(api.voice.listForBrand, authenticated && access ? { brandId: values.brandId } : "skip") as { chosen: boolean; name: string; version: number }[] | undefined;
  const chosen = profiles?.filter(profile => profile.chosen);
  const voice: SetupVoice = chosen?.length === 1 ? { state: "chosen", name: chosen[0].name, version: chosen[0].version } : (setup?.basics.brandId === values.brandId ? setup.voice : { state: "not-set-up" });
  const channel = channels?.find(row => row.channelId === "linkedin" && row.routable);
  const accountName = channel ? channel.socialAccountLabel || channel.label : setup?.basics.brandId === values.brandId ? setup.account?.name : undefined;
  const titleError = !values.title.trim() ? "Give the series a title." : values.title.length > 120 ? "Use 120 characters or fewer." : "";
  const partError = !Number.isInteger(values.partCount) || values.partCount < 2 || values.partCount > 12 ? "Choose 2 to 12 parts." : "";
  function update(patch: Partial<Values>) {
    discarded.current = false;
    latest.current = { ...latest.current, ...patch };
    if (latest.current.format === "corvo-blog" && latest.current.brandId !== "corvo") latest.current.format = "linkedin";
    setValues(latest.current);
    setStatus("idle");
  }
  const valid = useCallback(() => !!latest.current.title.trim() && latest.current.title.length <= 120 && Number.isInteger(latest.current.partCount) && latest.current.partCount >= 2 && latest.current.partCount <= 12, []);
  const hasChanges = useCallback(() => savedValues.current
    ? JSON.stringify(latest.current) !== JSON.stringify(savedValues.current)
    : !!latest.current.title, []);
  const persist = useCallback(async (): Promise<Id<"postSeries">> => {
    if (pending.current) return pending.current;
    if (!allowed.current || !valid()) throw new Error("Invalid basics");
    setStatus("saving"); setError("");
    const task = (async () => {
      do {
        const snapshot = { ...latest.current };
        const id = await save(snapshot);
        if (discarded.current) return id;
        savedId.current = id; savedValues.current = snapshot;
        if (!active.current) return id;
        if (!allowed.current || !valid()) {
          setStatus("idle");
          throw new Error("Invalid basics");
        }
      } while (hasChanges());
      setStatus("saved");
      return savedId.current!;
    })();
    pending.current = task;
    try { return await task; }
    catch (e) {
      if (active.current && !discarded.current) { setError(saveFailure(e)); setStatus("error"); }
      throw e;
    } finally { pending.current = null; }
  }, [save, valid, hasChanges]);
  const flush = useCallback(async () => {
    if (!hasChanges() && (!pending.current || discarded.current)) return true;
    if (!allowed.current || !valid()) return false;
    try { await persist(); return active.current && !hasChanges(); }
    catch { return false; }
  }, [hasChanges, persist, valid]);
  useEffect(() => { registerBeforeNavigate?.(flush); return () => registerBeforeNavigate?.(null); }, [registerBeforeNavigate, flush]);
  useEffect(() => { onDirtyChange?.(hasChanges() || status === "saving"); }, [values, status, hasChanges, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  function blur() { if (allowed.current && valid() && (hasChanges() || pending.current)) void persist().catch(() => {}); }
  async function proceed() {
    if (!allowed.current || !valid()) return;
    let id: Id<"postSeries">;
    try { id = await persist(); }
    catch { return; }
    if (!active.current || hasChanges()) return;
    setNavigationError("");
    try { await onContinue(id); }
    catch { if (active.current) setNavigationError("This step could not be saved. Try again."); }
  }
  const link = voiceHref(values.brandId, seriesId);
  return <Panel title="Basics"><form className="space-y-5" onSubmit={e => { e.preventDefault(); void proceed(); }}>
    <FormField label="Title" error={titleError}>
      <Input disabled={!access} ref={titleInput} name="title" value={values.title} onChange={e => update({ title: e.target.value })} onBlur={blur} />
    </FormField>
    <FormField label="Brand" hint={setup?.basics.brandLocked ? "The brand cannot change after a source has been added." : undefined}>
      <select className="series-brand h-11 rounded-control border border-rs-line bg-rs-surface pl-10 pr-3 text-rs-ink focus-visible:outline-2 focus-visible:outline-rs-action" style={{ backgroundImage: brandIcon(values.brandId) }} value={values.brandId} disabled={!defaults || !brands.length || setup?.basics.brandLocked || (!!setup && !access)} onChange={e => update({ brandId: e.target.value as Values["brandId"] })} onBlur={blur}>
        {!brands.some(brand => brand.id === values.brandId) && <option value={values.brandId}>{values.brandId ? "Brand unavailable" : "No editable brands"}</option>}
        {brands.map(brand => <option key={brand.id} value={brand.id} style={{ backgroundImage: brandIcon(brand.id) }}>{brand.name}</option>)}
      </select>
    </FormField>
    <FormField label="Format" hint={setup?.basics.partCountLocked ? "The outline sets the format for all parts." : values.format === "linkedin-article"
      ? "Draft and plan articles here. Publish them manually in LinkedIn’s article editor."
      : values.format === "corvo-blog" ? "Draft blog posts here and review each one before opening a pull request." :
      values.brandId !== "corvo" ? "Blog posts are available for Corvo Labs." : "Each part is a separate LinkedIn post."}>
      <select className="h-11 rounded-control border border-rs-line bg-rs-surface px-3" value={values.format ?? "linkedin"}
        disabled={!access || setup?.basics.partCountLocked}
        onChange={e => update({ format: e.target.value as Values["format"] })} onBlur={blur}>
        {Object.entries(seriesFormats).map(([key, label]) => <option key={key} value={key} disabled={key === "corvo-blog" && values.brandId !== "corvo"}>{label}</option>)}
      </select>
    </FormField>
    <FormField label="Number of parts" error={partError} hint={setup?.basics.partCountLocked ? "An outline exists. Add or remove parts in Outline." : "Between 2 and 12 parts."}>
      <Input type="number" min={2} max={12} step={1} value={Number.isNaN(values.partCount) ? "" : values.partCount} disabled={!access || setup?.basics.partCountLocked} onChange={e => update({ partCount: e.target.value === "" ? NaN : Number(e.target.value) })} onBlur={blur} />
    </FormField>
    {access && <><div className="space-y-2"><p className="font-medium">Account</p>
      {values.format === "corvo-blog" ? <p>Corvo Labs blog</p> : values.format === "linkedin-article" ? <p>Choose the author in LinkedIn when publishing.</p> : accountName ? <p>Publishing from {accountName}</p> : <Notice tone="attention" action={<Link className="underline" href="/#connections">Connections</Link>}>No LinkedIn account is connected for {brandName}. You can set the series up now and connect one before scheduling.</Notice>}
    </div>
    <div className="space-y-2"><p className="font-medium">Voice</p>
      {voice.state === "chosen" ? <div className="flex flex-wrap gap-2"><p>Voice: {voice.name}, version {voice.version}</p><Link className="text-rs-action underline" href={link}>View or change</Link></div> : <Notice tone="attention" action={<Link className="underline" href={link}>Set up a voice</Link>}>No voice set up yet for {brandName}. Resonate can&apos;t propose an outline or draft until you choose one.</Notice>}
    </div>
    </>}
    {accessReason && <Notice tone="attention" action={!access && hasChanges() && <Button type="button" variant="secondary" onClick={() => {
      discarded.current = true;
      latest.current = savedValues.current ?? { title: "", brandId: values.brandId, partCount: 5 };
      setValues(latest.current); setStatus(savedValues.current ? "saved" : "idle"); setError("");
    }}>Discard changes</Button>}>{accessReason}</Notice>}
    {navigationError && <Notice tone="danger">{navigationError}</Notice>}
    <div className="space-y-3 border-t border-rs-line pt-4">
      <div aria-live="polite" className="text-rs-sm text-rs-ink-muted">{status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "error" ? <div role="alert" className="space-y-2 text-rs-danger"><p>{error}</p><Button type="button" variant="secondary" onClick={() => void persist().catch(() => {})}>Try again</Button></div> : "Changes save when you leave a field."}</div>
      <div className="flex flex-wrap items-center justify-between gap-3"><Link href="/series" className="text-rs-action underline">Back to Series</Link><div className="flex flex-wrap items-center gap-3">
        {(titleError || partError) && <p id="setup-continue-reason" className="text-rs-sm text-rs-ink-muted">{titleError || partError}</p>}
        <Button type="submit" disabled={!authenticated || !access || !!titleError || !!partError} aria-describedby={titleError || partError ? "setup-continue-reason" : undefined}>Continue</Button>
      </div></div>
    </div>
  </form></Panel>;
}
