import { Shell } from "@/components/shell/Shell";
import { VoiceWorkspace } from "@/components/settings/voice/VoiceWorkspace";

export default async function VoicePage({searchParams}: {searchParams:Promise<{brand?:string; return?:string; open?:string}>}) {
  const params = await searchParams;
  return <Shell activeSurface="series"><VoiceWorkspace initialBrand={params.brand} returnTo={params.return} openChosen={params.open === "chosen"} /></Shell>;
}
