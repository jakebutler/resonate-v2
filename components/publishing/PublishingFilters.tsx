import { FilterGroup, toggleFilterSet } from "@/components/shell/FilterGroup";
import { SidebarCard } from "@/components/shell/SidebarCard";
import { SocialConnectionsPanel } from "@/components/SocialConnectionsPanel";

import { brandOptions, platformOptions, statusOptions } from "./filterOptions";
import type { CalendarState } from "./useCalendarState";

export function PublishingFilters({ calendar }: { calendar: CalendarState }) {
  const {
    seriesFilter,
    setSeriesFilter,
    unavailableSeries,
    seriesList,
    setBrandFilters,
    effectiveBrandFilters,
    setPlatformFilters,
    platformFilters,
    setStatusFilters,
    statusFilters,
  } = calendar;
  return (
        <>
          <SidebarCard className="space-y-3">
            <label className="block text-sm">Series<select aria-label="Calendar series filter" className="w-full rounded border p-2" value={seriesFilter} onChange={e => setSeriesFilter(e.target.value)}>{unavailableSeries && <option value={seriesFilter}>Unavailable series</option>}<option value="">All series</option>{seriesList?.map(series => <option key={series._id} value={series._id}>{series.title}</option>)}</select></label>
            <FilterGroup
              label="Brands"
              onChange={(id) => { setSeriesFilter(""); setBrandFilters(toggleFilterSet(effectiveBrandFilters, id)); }}
              options={brandOptions}
              selected={effectiveBrandFilters}
            />
            <FilterGroup
              label="Platforms"
              onChange={(id) => setPlatformFilters(toggleFilterSet(platformFilters, id))}
              options={platformOptions}
              selected={platformFilters}
            />
            <FilterGroup
              label="Status"
              onChange={(id) => setStatusFilters(toggleFilterSet(statusFilters, id))}
              options={statusOptions}
              selected={statusFilters}
            />
          </SidebarCard>
          <div id="connections">
            <SocialConnectionsPanel />
          </div>
        </>
  );
}
