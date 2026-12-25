/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as __tests___helpers_campaignFixture from "../__tests__/helpers/campaignFixture.js";
import type * as __tests___helpers_mockMutationCtx from "../__tests__/helpers/mockMutationCtx.js";
import type * as accessGrants from "../accessGrants.js";
import type * as aeoCrawl from "../aeoCrawl.js";
import type * as aeoIntel from "../aeoIntel.js";
import type * as aeoTables from "../aeoTables.js";
import type * as answerEngine from "../answerEngine.js";
import type * as articleDependencies from "../articleDependencies.js";
import type * as articlePosts from "../articlePosts.js";
import type * as articlePublication from "../articlePublication.js";
import type * as articleValidators from "../articleValidators.js";
import type * as backfill from "../backfill.js";
import type * as blogHero from "../blogHero.js";
import type * as blogValidators from "../blogValidators.js";
import type * as bufferAttempts from "../bufferAttempts.js";
import type * as bufferContext from "../bufferContext.js";
import type * as bufferDelivery from "../bufferDelivery.js";
import type * as bufferDestinations from "../bufferDestinations.js";
import type * as bufferLive from "../bufferLive.js";
import type * as bufferLiveChecks from "../bufferLiveChecks.js";
import type * as bufferSubmissionChecks from "../bufferSubmissionChecks.js";
import type * as bufferValidators from "../bufferValidators.js";
import type * as cadenceValidator from "../cadenceValidator.js";
import type * as calendarPosts from "../calendarPosts.js";
import type * as campaignAccess from "../campaignAccess.js";
import type * as campaignSeries from "../campaignSeries.js";
import type * as campaigns from "../campaigns.js";
import type * as cohesion from "../cohesion.js";
import type * as competitorSuggestions from "../competitorSuggestions.js";
import type * as confirmationModel from "../confirmationModel.js";
import type * as corpora from "../corpora.js";
import type * as crons from "../crons.js";
import type * as draftGeneration from "../draftGeneration.js";
import type * as draftSet from "../draftSet.js";
import type * as feed from "../feed.js";
import type * as feedAlertTables from "../feedAlertTables.js";
import type * as feedModel from "../feedModel.js";
import type * as feedTables from "../feedTables.js";
import type * as feedWatch from "../feedWatch.js";
import type * as githubPrSync from "../githubPrSync.js";
import type * as githubSources from "../githubSources.js";
import type * as ideas from "../ideas.js";
import type * as http from "../http.js";
import type * as intentPlacement from "../intentPlacement.js";
import type * as keywordResearch from "../keywordResearch.js";
import type * as linkedInHistory from "../linkedInHistory.js";
import type * as linkedInLink from "../linkedInLink.js";
import type * as linkedInHistoryTables from "../linkedInHistoryTables.js";
import type * as linkedInImport from "../linkedInImport.js";
import type * as markedByHand from "../markedByHand.js";
import type * as mockAck from "../mockAck.js";
import type * as opsAudit from "../opsAudit.js";
import type * as postArchive from "../postArchive.js";
import type * as postMedia from "../postMedia.js";
import type * as postMediaActions from "../postMediaActions.js";
import type * as postSave from "../postSave.js";
import type * as posts from "../posts.js";
import type * as prepareForPublish from "../prepareForPublish.js";
import type * as preparedImportActions from "../preparedImportActions.js";
import type * as preparedImports from "../preparedImports.js";
import type * as previewSeedData from "../previewSeedData.js";
import type * as publicationHold from "../publicationHold.js";
import type * as publishReadiness from "../publishReadiness.js";
import type * as publishReview from "../publishReview.js";
import type * as publishing from "../publishing.js";
import type * as queue from "../queue.js";
import type * as queueDispatch from "../queueDispatch.js";
import type * as queuePlanning from "../queuePlanning.js";
import type * as queuedCopies from "../queuedCopies.js";
import type * as queueRelease from "../queueRelease.js";
import type * as queueValidators from "../queueValidators.js";
import type * as research from "../research.js";
import type * as reviewedDispatch from "../reviewedDispatch.js";
import type * as sendConfirmations from "../sendConfirmations.js";
import type * as sendRecovery from "../sendRecovery.js";
import type * as series from "../series.js";
import type * as seriesArchive from "../seriesArchive.js";
import type * as seriesCadence from "../seriesCadence.js";
import type * as seriesDrafting from "../seriesDrafting.js";
import type * as seriesPlacement from "../seriesPlacement.js";
import type * as seriesReview from "../seriesReview.js";
import type * as seriesSetup from "../seriesSetup.js";
import type * as seriesSources from "../seriesSources.js";
import type * as settings from "../settings.js";
import type * as shapes from "../shapes.js";
import type * as sourceAccess from "../sourceAccess.js";
import type * as sourceEligibility from "../sourceEligibility.js";
import type * as topUp from "../topUp.js";
import type * as topUpRun from "../topUpRun.js";
import type * as v2Migration from "../v2Migration.js";
import type * as v2Storage from "../v2Storage.js";
import type * as verificationSeed from "../verificationSeed.js";
import type * as visualExports from "../visualExports.js";
import type * as visualFigureTables from "../visualFigureTables.js";
import type * as visualFigures from "../visualFigures.js";
import type * as visualLinkedEvidence from "../visualLinkedEvidence.js";
import type * as visualProfileTables from "../visualProfileTables.js";
import type * as visualProfiles from "../visualProfiles.js";
import type * as visualProviderActions from "../visualProviderActions.js";
import type * as visualProviderConfig from "../visualProviderConfig.js";
import type * as visualPublication from "../visualPublication.js";
import type * as visualQualification from "../visualQualification.js";
import type * as visualRollout from "../visualRollout.js";
import type * as visualStorageAccess from "../visualStorageAccess.js";
import type * as visualStorageTables from "../visualStorageTables.js";
import type * as visualTextActions from "../visualTextActions.js";
import type * as visualTextConfig from "../visualTextConfig.js";
import type * as visualTextTables from "../visualTextTables.js";
import type * as visualWorkflow from "../visualWorkflow.js";
import type * as visualWorkflowTables from "../visualWorkflowTables.js";
import type * as voice from "../voice.js";
import type * as voiceComparison from "../voiceComparison.js";
import type * as workflow from "../workflow.js";
import type * as writingRuns from "../writingRuns.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "__tests__/helpers/campaignFixture": typeof __tests___helpers_campaignFixture;
  "__tests__/helpers/mockMutationCtx": typeof __tests___helpers_mockMutationCtx;
  accessGrants: typeof accessGrants;
  aeoCrawl: typeof aeoCrawl;
  aeoIntel: typeof aeoIntel;
  aeoTables: typeof aeoTables;
  answerEngine: typeof answerEngine;
  articleDependencies: typeof articleDependencies;
  articlePosts: typeof articlePosts;
  articlePublication: typeof articlePublication;
  articleValidators: typeof articleValidators;
  backfill: typeof backfill;
  blogHero: typeof blogHero;
  blogValidators: typeof blogValidators;
  bufferAttempts: typeof bufferAttempts;
  bufferContext: typeof bufferContext;
  bufferDelivery: typeof bufferDelivery;
  bufferDestinations: typeof bufferDestinations;
  bufferLive: typeof bufferLive;
  bufferLiveChecks: typeof bufferLiveChecks;
  bufferSubmissionChecks: typeof bufferSubmissionChecks;
  bufferValidators: typeof bufferValidators;
  cadenceValidator: typeof cadenceValidator;
  calendarPosts: typeof calendarPosts;
  campaignAccess: typeof campaignAccess;
  campaignSeries: typeof campaignSeries;
  campaigns: typeof campaigns;
  cohesion: typeof cohesion;
  competitorSuggestions: typeof competitorSuggestions;
  confirmationModel: typeof confirmationModel;
  corpora: typeof corpora;
  crons: typeof crons;
  draftGeneration: typeof draftGeneration;
  draftSet: typeof draftSet;
  feed: typeof feed;
  feedAlertTables: typeof feedAlertTables;
  feedModel: typeof feedModel;
  feedTables: typeof feedTables;
  feedWatch: typeof feedWatch;
  githubPrSync: typeof githubPrSync;
  githubSources: typeof githubSources;
  ideas: typeof ideas;
  http: typeof http;
  intentPlacement: typeof intentPlacement;
  keywordResearch: typeof keywordResearch;
  linkedInHistory: typeof linkedInHistory;
  linkedInLink: typeof linkedInLink;
  linkedInHistoryTables: typeof linkedInHistoryTables;
  linkedInImport: typeof linkedInImport;
  markedByHand: typeof markedByHand;
  mockAck: typeof mockAck;
  opsAudit: typeof opsAudit;
  postArchive: typeof postArchive;
  postMedia: typeof postMedia;
  postMediaActions: typeof postMediaActions;
  postSave: typeof postSave;
  posts: typeof posts;
  prepareForPublish: typeof prepareForPublish;
  preparedImportActions: typeof preparedImportActions;
  preparedImports: typeof preparedImports;
  previewSeedData: typeof previewSeedData;
  publicationHold: typeof publicationHold;
  publishReadiness: typeof publishReadiness;
  publishReview: typeof publishReview;
  publishing: typeof publishing;
  queue: typeof queue;
  queueDispatch: typeof queueDispatch;
  queuePlanning: typeof queuePlanning;
  queuedCopies: typeof queuedCopies;
  queueRelease: typeof queueRelease;
  queueValidators: typeof queueValidators;
  research: typeof research;
  reviewedDispatch: typeof reviewedDispatch;
  sendConfirmations: typeof sendConfirmations;
  sendRecovery: typeof sendRecovery;
  series: typeof series;
  seriesArchive: typeof seriesArchive;
  seriesCadence: typeof seriesCadence;
  seriesDrafting: typeof seriesDrafting;
  seriesPlacement: typeof seriesPlacement;
  seriesReview: typeof seriesReview;
  seriesSetup: typeof seriesSetup;
  seriesSources: typeof seriesSources;
  settings: typeof settings;
  shapes: typeof shapes;
  sourceAccess: typeof sourceAccess;
  sourceEligibility: typeof sourceEligibility;
  topUp: typeof topUp;
  topUpRun: typeof topUpRun;
  v2Migration: typeof v2Migration;
  v2Storage: typeof v2Storage;
  verificationSeed: typeof verificationSeed;
  visualExports: typeof visualExports;
  visualFigureTables: typeof visualFigureTables;
  visualFigures: typeof visualFigures;
  visualLinkedEvidence: typeof visualLinkedEvidence;
  visualProfileTables: typeof visualProfileTables;
  visualProfiles: typeof visualProfiles;
  visualProviderActions: typeof visualProviderActions;
  visualProviderConfig: typeof visualProviderConfig;
  visualPublication: typeof visualPublication;
  visualQualification: typeof visualQualification;
  visualRollout: typeof visualRollout;
  visualStorageAccess: typeof visualStorageAccess;
  visualStorageTables: typeof visualStorageTables;
  visualTextActions: typeof visualTextActions;
  visualTextConfig: typeof visualTextConfig;
  visualTextTables: typeof visualTextTables;
  visualWorkflow: typeof visualWorkflow;
  visualWorkflowTables: typeof visualWorkflowTables;
  voice: typeof voice;
  voiceComparison: typeof voiceComparison;
  workflow: typeof workflow;
  writingRuns: typeof writingRuns;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
