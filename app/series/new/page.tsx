import { Shell } from "@/components/shell/Shell";
import { SeriesSetup } from "@/components/series/setup/SeriesSetup";
export default async function NewSeriesPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <Shell activeSurface="series"><SeriesSetup initialSeriesId={id} /></Shell>;
}
