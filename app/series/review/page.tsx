import { Shell } from "@/components/shell/Shell";
import { SeriesPostReview } from "@/components/PersistedPublishingPanel";

type Search = { seriesId?: string | string[]; postId?: string | string[] };

export default async function SeriesReviewPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { seriesId, postId } = await searchParams;
  return (
    <Shell activeSurface="series">
      <SeriesPostReview
        seriesId={typeof seriesId === "string" ? seriesId : undefined}
        postId={typeof postId === "string" ? postId : undefined}
      />
    </Shell>
  );
}
