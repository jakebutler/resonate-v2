import { registerSyncFixture } from "./registry";
import { SyncMutationFailure } from "../mockConvexSync";

export type SeriesSetupFixture = {
  starts: number; fail: boolean; missing: boolean; voice: boolean; account: boolean;
  rows: { _id: string; title: string; brandId: string; setupStep: string; campaignId: string }[];
};
registerSyncFixture<SeriesSetupFixture>("series-setup", () => {
  const fixture: SeriesSetupFixture = { starts: 0, fail: false, missing: false, voice: false, account: false, rows: [] };
  let count = 5;
  return { fixture, handlers: {
    value(path, args) {
      if (path === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (path === "series:list") return [];
      if (path === "seriesSetup:listInSetup") return fixture.rows;
      if (path === "voice:listForBrand") return fixture.voice ? [{ name: "Clear notes", version: 2, chosen: true }] : [];
      if (path === "publishing:getNewPostDefaults") return { editableBrandIds: ["corvo", "personal"], lastCreatedBrandId: "corvo" };
      if (path === "publishing:listChannels") return fixture.account ? [{ channelId: "linkedin", routable: true, label: "LinkedIn", socialAccountLabel: "Lantern page" }] : [];
      if (path === "seriesSources:listSources") return [];
      if (path === "seriesSetup:get") {
        const series = fixture.rows.find(row => row._id === args.seriesId);
        if (!series || fixture.missing) return null;
        return { series, campaignId: series.campaignId, step: series.setupStep,
          basics: { title: series.title, brandId: series.brandId, partCount: count, brandLocked: false, partCountLocked: false },
          voice: fixture.voice ? { state: "chosen", name: "Clear notes", version: 2 } : { state: "not-set-up" },
          account: fixture.account ? { name: "Lantern page", channelId: "linkedin" } : null,
          modelActionsDisabled: !fixture.voice };
      }
      return null;
    },
    mutation(path, args) {
      if (fixture.fail) throw new SyncMutationFailure("The series could not be saved. Try again.");
      if (path === "seriesSetup:start") {
        fixture.starts++;
        const id = `setup-${fixture.starts}`;
        fixture.rows.push({ _id: id, campaignId: `campaign-${fixture.starts}`, title: String(args.title), brandId: String(args.brandId), setupStep: "basics" });
        count = Number(args.partCount);
        return id;
      }
      const row = fixture.rows.find(row => row._id === args.seriesId);
      if (!row) throw new SyncMutationFailure("This series could not be found.");
      if (path === "seriesSetup:saveBasics") {
        row.title = String(args.title); row.brandId = String(args.brandId); count = Number(args.partCount); return null;
      }
      if (path === "seriesSetup:setStep") { row.setupStep = String(args.step); return null; }
      throw new Error(`Unexpected setup mutation: ${path}`);
    },
  } };
});
