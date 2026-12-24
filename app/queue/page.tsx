import { FeedPage } from "@/components/feed/FeedPage";
import { Shell } from "@/components/shell/Shell";

export default async function QueuePage({ searchParams }: {
  searchParams: Promise<{ seriesId?: string; brandId?: string; section?: string }>;
}) {
  const { brandId, seriesId, section } = await searchParams;
  return <Shell activeSurface="queue">
    <FeedPage initialBrandId={brandId} initialSeriesId={seriesId} showLimits={section === "limits"} />
  </Shell>;
}
