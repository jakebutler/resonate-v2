// Side-effect imports: each module registers its named sync fixture.
// Fixture names are the stable references verification manifests cite.
import "./articleDependencies.fixture";
import "./newPost.fixture";
import "./blogExport.fixture";
import "./bufferFoundations.fixture";
import "./destinationRefreshHold.fixture";
import "./editorialVisuals.fixture";
import "./preparedImport.fixture";
import "./queueFeed.fixture";
import "./seriesPosts.fixture";
import "./seriesReview.fixture";
import "./seriesUrlFilters.fixture";

export {
  listSyncFixtureNames,
  mockSyncFixture,
  registerSyncFixture,
} from "./registry";
export type { SyncFixture, SyncFixtureFactory } from "./registry";
export type { ArticleDependenciesFixture } from "./articleDependencies.fixture";
export type { BlogExportFixture } from "./blogExport.fixture";
export type { BufferFoundationsFixture } from "./bufferFoundations.fixture";
export type { DestinationRefreshHoldFixture } from "./destinationRefreshHold.fixture";
export type { EditorialVisualsFixture } from "./editorialVisuals.fixture";
export type { PreparedImportFixture } from "./preparedImport.fixture";
export type { Picture, QueueFeedFixture } from "./queueFeed.fixture";
export type { SeriesPostsFixture } from "./seriesPosts.fixture";
export type { SeriesReviewFixture } from "./seriesReview.fixture";
export type { SeriesUrlFiltersFixture } from "./seriesUrlFilters.fixture";

import "./voice.fixture";
export type { VoiceFixture } from "./voice.fixture";

import "./seriesSetup.fixture";
export type { SeriesSetupFixture } from "./seriesSetup.fixture";

import "./t2FirstSeries.fixture";
export type { T2FirstSeriesFixture } from "./t2FirstSeries.fixture";

import "./scheduleReview.fixture";
export type { ScheduleReviewFixture } from "./scheduleReview.fixture";
