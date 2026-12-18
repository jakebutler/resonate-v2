"use client";
import { useRef, useState } from "react";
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

function saveFailure(error: unknown) {
  if (error instanceof Error && error.message === "The connection was interrupted.") return error.message;
  return "The series could not be saved. Try again.";
}

type Values = Pick<SetupBasics, "title" | "brandId" | "partCount">;
export function BasicsStep({ setup, seriesId, authenticated, save, onContinue }: {
  setup?: SeriesSetupData; seriesId?: string; authenticated: boolean;
  save: (values: Values) => Promise<Id<"postSeries">>;
  onContinue: (seriesId: Id<"postSeries">) => Promise<void>;
}) {
  const [values, setValues] = useState<Values>({ title: setup?.basics.title ?? "", brandId: setup?.basics.brandId ?? "corvo", partCount: setup?.basics.partCount ?? 5 });
  const latest = useRef(values);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(setup ? "saved" : "idle");
  const [error, setError] = useState("");
  const pending = useRef<Promise<Id<"postSeries">> | null>(null);
  const brandName = BRANDS.find(b => b.id === values.brandId)?.name ?? values.brandId;
  const channels = useQuery(api.publishing.listChannels, authenticated ? { brandId: values.brandId } : "skip") as Doc<"v2Channels">[] | undefined;
  const profiles = useQuery(api.voice.listForBrand, authenticated ? { brandId: values.brandId } : "skip") as { chosen: boolean; name: string; version: number }[] | undefined;
  const chosen = profiles?.filter(profile => profile.chosen);
  const voice: SetupVoice = chosen?.length === 1 ? { state: "chosen", name: chosen[0].name, version: chosen[0].version } : (setup?.basics.brandId === values.brandId ? setup.voice : { state: "not-set-up" });
  const channel = channels?.find(row => row.channelId === "linkedin" && row.routable);
  const accountName = channel ? channel.socialAccountLabel || channel.label : setup?.basics.brandId === values.brandId ? setup.account?.name : undefined;
  const titleError = !values.title.trim() ? "Give the series a title." : values.title.length > 120 ? "Use 120 characters or fewer." : "";
  const partError = !Number.isInteger(values.partCount) || values.partCount < 2 || values.partCount > 12 ? "Choose 2 to 12 parts." : "";
  function update(patch: Partial<Values>) {
    latest.current = { ...latest.current, ...patch };
    setValues(latest.current);
    setStatus("idle");
  }
  async function persist(): Promise<Id<"postSeries">> {
    if (pending.current) {
      const id = await pending.current;
      // A second blur can carry a newer value while creation is in flight.
      if (JSON.stringify(latest.current) !== JSON.stringify(valuesAtSave.current)) return persist();
      return id;
    }
    const snapshot = { ...latest.current };
    valuesAtSave.current = snapshot;
    setStatus("saving"); setError("");
    const promise = save(snapshot);
    pending.current = promise;
    try {
      const id = await promise;
      setStatus(JSON.stringify(snapshot) === JSON.stringify(latest.current) ? "saved" : "idle");
      return id;
    } catch (e) {
      setError(saveFailure(e));
      setStatus("error");
      throw e;
    } finally { pending.current = null; }
  }
  const valuesAtSave = useRef(values);
  function blur() { if (latest.current.title.trim() && latest.current.title.length <= 120 && Number.isInteger(latest.current.partCount) && latest.current.partCount >= 2 && latest.current.partCount <= 12) void persist().catch(() => {}); }
  async function proceed() {
    try {
      let id = await persist();
      if (JSON.stringify(latest.current) !== JSON.stringify(valuesAtSave.current)) id = await persist();
      await onContinue(id);
    } catch (e) { setError(saveFailure(e)); setStatus("error"); }
  }
  const link = voiceHref(values.brandId, seriesId);
  return <Panel title="Basics"><form className="space-y-5" onSubmit={e => { e.preventDefault(); void proceed(); }}>
    <FormField label="Title" error={titleError}>
      <Input autoFocus name="title" value={values.title} onChange={e => update({ title: e.target.value })} onBlur={blur} />
    </FormField>
    <FormField label="Brand" hint={setup?.basics.brandLocked ? "The brand cannot change after a source has been added." : undefined}>
      <select className="h-10 rounded-control border border-rs-line bg-rs-surface px-3 text-rs-ink focus-visible:outline-2 focus-visible:outline-rs-action" value={values.brandId} disabled={setup?.basics.brandLocked} onChange={e => update({ brandId: e.target.value as Values["brandId"] })} onBlur={blur}>
        {BRANDS.map(brand => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
      </select>
    </FormField>
    <div className="space-y-1"><p className="font-medium">Format</p><p className="text-rs-ink-muted">LinkedIn posts in sequence</p></div>
    <FormField label="Number of parts" error={partError} hint={setup?.basics.partCountLocked ? "An outline exists. Add or remove parts in Outline." : "Between 2 and 12 posts."}>
      <Input type="number" min={2} max={12} step={1} value={Number.isNaN(values.partCount) ? "" : values.partCount} disabled={setup?.basics.partCountLocked} onChange={e => update({ partCount: e.target.value === "" ? NaN : Number(e.target.value) })} onBlur={blur} />
    </FormField>
    <div className="space-y-2"><p className="font-medium">Account</p>
      {accountName ? <p>Publishing from {accountName}</p> : <Notice tone="attention" action={<Link className="underline" href="/#connections">Connections</Link>}>No LinkedIn account is connected for {brandName}. You can set the series up now and connect one before scheduling.</Notice>}
    </div>
    <div className="space-y-2"><p className="font-medium">Voice</p>
      {voice.state === "chosen" ? <div className="flex flex-wrap gap-2"><p>Voice: {voice.name}, version {voice.version}</p><Link className="text-rs-action underline" href={link}>View or change</Link></div> : <Notice tone="attention" action={<Link className="underline" href={link}>Set up a voice</Link>}>No voice set up yet for {brandName}. Resonate can&apos;t propose an outline or draft until you choose one.</Notice>}
    </div>
    <div className="space-y-3 border-t border-rs-line pt-4">
      <div aria-live="polite" className="text-rs-sm text-rs-ink-muted">{status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "error" ? <div role="alert" className="space-y-2 text-rs-danger"><p>{error}</p><Button type="button" variant="secondary" onClick={() => void persist().catch(() => {})}>Try again</Button></div> : "Changes save when you leave a field."}</div>
      <div className="flex flex-wrap items-center justify-between gap-3"><Link href="/series" className="text-rs-action underline">Back to Series</Link><div className="flex flex-wrap items-center gap-3">
        {(titleError || partError) && <p id="setup-continue-reason" className="text-rs-sm text-rs-ink-muted">{titleError || partError}</p>}
        <Button type="submit" disabled={!authenticated || !!titleError || !!partError} aria-describedby={titleError || partError ? "setup-continue-reason" : undefined}>Continue</Button>
      </div></div>
    </div>
  </form></Panel>;
}
