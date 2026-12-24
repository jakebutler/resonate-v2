"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { BRANDS } from "@/lib/domain";

export type SeriesRow = Doc<"postSeries"> & { canEdit?: boolean };

export function seriesError(error: unknown) {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return error instanceof Error ? error.message : "The series could not be updated.";
}

export function RestoreSeries({ series, direct = false }: { series: SeriesRow; direct?: boolean }) {
  const restore = useMutation(api.series.restore);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-2">
      <div>
        <p className="font-medium">
          {series.title} · {BRANDS.find((b) => b.id === series.brandId)?.name}
        </p>
        {direct && <p role="status">This series is archived.</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      {series.canEdit && (
        <Button
          size="xs"
          variant="secondary"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            try {
              await restore({ seriesId: series._id });
            } catch (e) {
              setError(seriesError(e));
            } finally {
              setPending(false);
            }
          }}
        >
          Restore
        </Button>
      )}
    </div>
  );
}
