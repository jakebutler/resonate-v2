"use client";
import { RestoreSeries } from "../RestoreSeries";
import { seriesFormats } from "@/lib/seriesFormat";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { BRANDS } from "@/lib/domain";
import { Stepper } from "@/components/ui/stepper";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { ScheduleStep } from "./ScheduleStep";
import { EmptyState } from "@/components/ui/empty-state";
import { DraftsStep } from "./DraftsStep";
import type { DraftingRefusal } from "./draftingCopy";
import { OutlineStep } from "./OutlineStep";
import { SourcesStep } from "./SourcesStep";
import { BasicsStep } from "./BasicsStep";
import { SETUP_STEPS, SETUP_LABELS, voiceHref, type SetupStep, type SeriesSetupData, type SetupBasics } from "./types";
export type { SetupStepProps, SeriesSetupData } from "./types";

export function SeriesSetup({ initialSeriesId }: { initialSeriesId?: string }) {
  const [session, setSession] = useState({ initial: initialSeriesId, created: undefined as string | undefined, key: 0 });
  if (session.initial !== initialSeriesId) {
    // Adding this form's newly created id to the URL preserves pending edits.
    const createdHere = initialSeriesId === session.created;
    setSession({ initial: initialSeriesId, created: createdHere ? session.created : undefined, key: session.key + (createdHere ? 0 : 1) });
  }
  const onCreated = useCallback((id: string) => { setSession(current => ({ ...current, created: id })); }, []);
  return <SetupWorkspace key={session.key} initialSeriesId={initialSeriesId} onCreated={onCreated} />;
}

function SetupWorkspace({ initialSeriesId, onCreated }: { initialSeriesId?: string; onCreated: (id: string) => void }) {
  const router = useRouter();
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const { isAuthenticated } = useConvexAuth();
  const [createdId, setCreatedId] = useState<string>();
  const id = initialSeriesId ?? createdId;
  const idRef = useRef(id);
  const creating = useRef<Promise<Id<"postSeries">> | null>(null);
  const setup = useQuery(api.seriesSetup.get, isAuthenticated && id ? { seriesId: id } : "skip") as SeriesSetupData | null | undefined;
  const start = useMutation(api.seriesSetup.start);
  const saveBasics = useMutation(api.seriesSetup.saveBasics);
  const setStep = useMutation(api.seriesSetup.setStep);
  const [navigation, setNavigation] = useState<{ from: SetupStep; to: SetupStep }>();
  const [error, setError] = useState("");
  // Keep the placement receipt on screen. A fresh visit to the saved URL redirects.
  const [finishing, setFinishing] = useState<string>();
  const showingReceipt = !!id && finishing === id;
  const currentStep = showingReceipt ? "schedule" :
    setup && navigation?.from === setup.step ? navigation.to : setup?.step ?? "basics";
  async function finishPlacement() {
    setFinishing(id);
    try { await move("done"); }
    catch (error) { setFinishing(undefined); throw error; }
  }
  useEffect(() => { if (setup?.series.archivedAt === undefined && setup?.step === "done" && !showingReceipt && id) router.replace(`/series?seriesId=${id}`); }, [setup?.series.archivedAt, setup?.step, id, router, showingReceipt]);
  const draftParts = useAction(api.seriesDrafting.draftParts);
  const [launchError, setLaunchError] = useState<DraftingRefusal | null>(null);
  const [launching, setLaunching] = useState(false);
  const [launchPriorRun, setLaunchPriorRun] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const launchId = useRef(0);
  async function launch(priorRun: string | null = null) {
    if (!setup || setup.modelActionsDisabled) return;
    const request = ++launchId.current;
    setLaunchError(null);
    setLaunchPriorRun(priorRun);
    setLaunching(true);
    try { await move("drafts"); }
    catch (error) { if (active.current) setLaunching(false); throw error; }
    if (!active.current) return;
    void draftParts({campaignId: setup.campaignId}).then(result => {
      if (active.current && request === launchId.current && !result.ok) setLaunchError(result);
    }).catch(() => {
      if (active.current && request === launchId.current) setLaunchError({code: "interrupted", message: "Check the drafting status before trying again."});
    }).finally(() => { if (active.current && request === launchId.current) setLaunching(false); });
  }
  const flushRef = useRef<(() => Promise<boolean>) | null>(null);
  const registerBeforeNavigate = useCallback((flush: typeof flushRef.current) => {
    flushRef.current = flush;
  }, []);
  const leaveState = useRef({ dirty, canLeave: async (): Promise<boolean> => true });
  async function canLeave() {
    if (flushRef.current) return await flushRef.current();
    if (dirty) {
      setError("Save your changes or close the draft before leaving.");
      return false;
    }
    return true;
  }
  leaveState.current = { dirty, canLeave };
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!leaveState.current.dirty) return;
      event.preventDefault(); event.returnValue = "";
    };
    const follow = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link || (!flushRef.current && !leaveState.current.dirty) || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.hasAttribute("download") || (link.getAttribute("target") && link.getAttribute("target") !== "_self")) return;
      const href = link.getAttribute("href");
      if (!href?.startsWith("/") || href.startsWith("//")) return;
      event.preventDefault(); event.stopPropagation();
      void leaveState.current.canLeave().then(ok => { if (ok && active.current) router.push(href); }).catch(() => {
        if (active.current) setError("This step could not be saved. Try again.");
      });
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", follow, true);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", follow, true); };
  }, [router]);
  async function goBack(step: SetupStep) {
    try { if (await canLeave()) await move(step); }
    catch { if (active.current) setError("This step could not be saved. Try again."); }
  }
  async function save(values: Pick<SetupBasics, "title" | "brandId" | "partCount" | "format">) {
    const existingId = initialSeriesId ?? idRef.current;
    if (!existingId) {
      creating.current ??= start(values);
      try {
        const seriesId = await creating.current;
        if (!active.current) return seriesId;
        idRef.current = seriesId; onCreated(seriesId); setCreatedId(seriesId);
        router.replace(`/series/new?id=${seriesId}`, { scroll: false });
        return seriesId;
      } finally { creating.current = null; }
    }
    const seriesId = existingId as Id<"postSeries">;
    await saveBasics({ ...values, seriesId });
    return seriesId;
  }
  async function move(step: SetupStep, seriesId = (initialSeriesId ?? idRef.current) as Id<"postSeries">) {
    if (!seriesId) return;
    if (!active.current) return;
    setError("");
    await setStep({ seriesId, step });
    if (active.current) setNavigation({ from: setup?.step ?? "basics", to: step });
  }
  const index = SETUP_STEPS.indexOf(currentStep as typeof SETUP_STEPS[number]);
  const reached = useRef(index);
  reached.current = Math.max(reached.current, index, SETUP_STEPS.indexOf(setup?.step as typeof SETUP_STEPS[number]));
  if (setup?.series.archivedAt !== undefined) return <PageContainer width="narrow"><RestoreSeries series={setup.series} direct /></PageContainer>;
  if (id && setup === null) return <PageContainer width="narrow"><EmptyState title="This series could not be found." body="Return to your series to continue." action={<Link href="/series" className="text-rs-action underline">Back to Series</Link>} /></PageContainer>;
  if (id && !setup && !createdId) return <PageContainer width="narrow"><p role="status">Loading series…</p></PageContainer>;
  if (setup?.step === "done" && !showingReceipt) return <PageContainer width="narrow"><p role="status">Opening series…</p></PageContainer>;
  const brandName = setup && BRANDS.find(brand => brand.id === setup.basics.brandId)?.name;
  return <PageContainer width="narrow" data-testid="series-setup" data-model-actions-disabled={setup?.modelActionsDisabled ?? true}>
    <PageHeader title={setup?.series.title ?? "New series"} back={{ href: "/series", label: "Series" }} description={currentStep !== "basics" && !showingReceipt && setup ? <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
      <span>{brandName} · {setup.basics.partCount} {seriesFormats[setup.basics.format ?? "linkedin"]} · {setup.voice.state === "chosen" ? `${setup.voice.name} voice` : "No voice yet"} ·</span>
      {setup.voice.state === "not-set-up" && <><Link href={voiceHref(setup.basics.brandId, id)} className="text-rs-action underline">Set up a voice</Link><span>·</span></>}
      <button className="text-rs-action underline" onClick={() => void goBack("basics").catch(() => {})}>Change</button>
    </div> : undefined} />
    {!showingReceipt && <Stepper steps={SETUP_STEPS.map((step, i) => ({ id: step, label: SETUP_LABELS[step], state: i === index ? "current" : i <= reached.current ? "done" : "upcoming" }))} onSelect={step => void goBack(step as SetupStep).catch(() => {})} />}
    {currentStep === "basics" ? <BasicsStep key={initialSeriesId && initialSeriesId !== createdId ? initialSeriesId : "new"} setup={setup ?? undefined} seriesId={id} authenticated={isAuthenticated} save={save} registerBeforeNavigate={registerBeforeNavigate} onDirtyChange={setDirty} onContinue={seriesId => move("sources", seriesId)} /> :
      currentStep === "sources" && setup ? <SourcesStep setup={setup} modelActionsDisabled={setup.modelActionsDisabled} onNext={() => move("outline")} onBack={() => move("basics")} /> :
      currentStep === "outline" && setup ? <OutlineStep setup={setup} modelActionsDisabled={setup.modelActionsDisabled}
        registerBeforeNavigate={registerBeforeNavigate} onDirtyChange={setDirty} onAccepted={launch} onReopen={() => move("outline")}
        onNext={() => move("drafts")} onBack={() => move("sources")} /> :
      currentStep === "drafts" && setup ? <DraftsStep setup={setup} modelActionsDisabled={setup.modelActionsDisabled}
        launching={launching} launchPriorRun={launchPriorRun} launchError={launchError} onClearLaunchError={() => { launchId.current++; setLaunchError(null); setLaunching(false); }}
        onDirtyChange={setDirty} onSources={() => move("sources")}
        onNext={() => move("schedule")} onBack={() => move("outline")} /> :
      currentStep === "schedule" && setup ? <ScheduleStep setup={setup} onNext={finishPlacement}
        modelActionsDisabled={setup.modelActionsDisabled} onBack={() => move("drafts")} /> : null}
    {error && <p role="alert" className="text-rs-danger">{error}</p>}
  </PageContainer>;
}
