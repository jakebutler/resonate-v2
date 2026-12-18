"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { BRANDS } from "@/lib/domain";
import { Stepper } from "@/components/ui/stepper";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { OutlineStep } from "./OutlineStep";
import { SourcesStep } from "./SourcesStep";
import { BasicsStep } from "./BasicsStep";
import { SETUP_STEPS, SETUP_LABELS, voiceHref, type SetupStep, type SeriesSetupData, type SetupBasics } from "./types";
export type { SetupStepProps, SeriesSetupData } from "./types";

export function SeriesSetup({ initialSeriesId }: { initialSeriesId?: string }) {
  const router = useRouter();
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
  const currentStep = setup && navigation?.from === setup.step ? navigation.to : setup?.step ?? "basics";
  useEffect(() => { if (setup?.step === "done" && id) router.replace(`/series?seriesId=${id}`); }, [setup?.step, id, router]);
  const flushRef = useRef<(() => Promise<boolean>) | null>(null);
  const registerBeforeNavigate = useCallback((flush: typeof flushRef.current) => {
    flushRef.current = flush;
  }, []);
  async function canLeave() {
    return !flushRef.current || await flushRef.current();
  }
  async function goBack(step: SetupStep) {
    if (await canLeave()) await move(step);
  }
  async function save(values: Pick<SetupBasics, "title" | "brandId" | "partCount">) {
    const existingId = initialSeriesId ?? idRef.current;
    if (!existingId) {
      creating.current ??= start(values);
      try {
        const seriesId = await creating.current;
        idRef.current = seriesId; setCreatedId(seriesId);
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
    setError("");
    try { await setStep({ seriesId, step }); setNavigation({ from: setup?.step ?? "basics", to: step }); }
    catch (e) { setError("The next step could not be saved. Try again."); throw e; }
  }
  if (id && setup === null) return <PageContainer width="narrow"><EmptyState title="This series could not be found." body="Return to your series to continue." action={<Link href="/series" className="text-rs-action underline">Back to Series</Link>} /></PageContainer>;
  if (id && !setup && !createdId) return <PageContainer width="narrow"><p role="status">Loading series…</p></PageContainer>;
  if (setup?.step === "done") return <PageContainer width="narrow"><p role="status">Opening series…</p></PageContainer>;
  const index = SETUP_STEPS.indexOf(currentStep as typeof SETUP_STEPS[number]);
  const brandName = setup && BRANDS.find(brand => brand.id === setup.basics.brandId)?.name;
  return <PageContainer width="narrow" onClickCapture={event => {
      const link = (event.target as Element).closest("a[href]");
      if (!link || !flushRef.current || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const href = link.getAttribute("href");
      if (!href?.startsWith("/") || href.startsWith("//")) return;
      event.preventDefault();
      void canLeave().then(ok => { if (ok) router.push(href); });
    }} data-testid="series-setup" data-model-actions-disabled={setup?.modelActionsDisabled ?? true}>
    <PageHeader title={setup?.series.title ?? "New series"} back={{ href: "/series", label: "Series" }} description={currentStep !== "basics" && setup ? <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
      <span>{brandName} · {setup.basics.partCount} LinkedIn posts · {setup.voice.state === "chosen" ? `${setup.voice.name} voice` : "No voice yet"} ·</span>
      {setup.voice.state === "not-set-up" && <><Link href={voiceHref(setup.basics.brandId, id)} className="text-rs-action underline">Set up a voice</Link><span>·</span></>}
      <button className="text-rs-action underline" onClick={() => void goBack("basics").catch(() => {})}>Change</button>
    </div> : undefined} />
    <Stepper steps={SETUP_STEPS.map((step, i) => ({ id: step, label: SETUP_LABELS[step], state: i === index ? "current" : i < index ? "done" : "upcoming" }))} onSelect={step => void goBack(step as SetupStep).catch(() => {})} />
    {currentStep === "basics" ? <BasicsStep key={initialSeriesId && initialSeriesId !== createdId ? initialSeriesId : "new"} setup={setup ?? undefined} seriesId={id} authenticated={isAuthenticated} save={save} onContinue={seriesId => move("sources", seriesId)} /> :
      currentStep === "sources" && setup ? <SourcesStep setup={setup} modelActionsDisabled={setup.modelActionsDisabled} onNext={() => move("outline")} onBack={() => move("basics")} /> :
      currentStep === "outline" && setup ? <OutlineStep setup={setup} modelActionsDisabled={setup.modelActionsDisabled}
        registerBeforeNavigate={registerBeforeNavigate} onReopen={() => move("outline")}
        onNext={() => move("drafts")} onBack={() => move("sources")} /> :
      <Panel><p>This step is not available yet.</p><Button className="mt-4" variant="secondary" onClick={() => void move(SETUP_STEPS[Math.max(0, index - 1)]).catch(() => {})}>Back</Button></Panel>}
    {error && <p role="alert" className="text-rs-danger">{error}</p>}
  </PageContainer>;
}
