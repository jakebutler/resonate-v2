import { registerSyncFixture } from "./registry";
import { SyncMutationFailure } from "../mockConvexSync";

type Revision = {name:string; markdown:string; version:number; savedAt:number; savedBy:string};
type Profile = Revision & {profileId:string; brandId:string; chosen:boolean; versions:Revision[]};
export type VoiceFixture = {
  mode: "empty" | "none-chosen" | "chosen" | "no-grant" | "refused-save" | "error";
  writes: string[];
};
const savedAt = Date.UTC(2026, 11, 12, 12);
function revision(version: number): Revision {
  return {name:"Harbor notes", markdown:`# Harbor notes\n\nInvented voice version ${version}. Write clear observations about paper boats and quiet harbors.`, version, savedAt:savedAt + version * 86400000, savedBy:"fictional-writer"};
}
registerSyncFixture<VoiceFixture>("voice", () => {
  const fixture: VoiceFixture = {mode:"empty", writes:[]};
  let profiles: Profile[] | undefined;
  let nextId = 1;
  function rows() {
    if (!profiles) profiles = fixture.mode === "empty" || fixture.mode === "error" ? [] : [{ ...revision(3), profileId:"fixture-voice-existing", brandId:"corvo", chosen:fixture.mode === "chosen" || fixture.mode === "no-grant", versions:[revision(1),revision(2),revision(3)] }];
    return profiles;
  }
  function metadata(profile: Profile) {
    return {profileId:profile.profileId, brandId:profile.brandId, name:profile.name, version:profile.version, savedAt:profile.savedAt, savedBy:profile.savedBy, chosen:profile.chosen};
  }
  function text(name: string, markdown: string) {
    if (!name.trim()) throw new SyncMutationFailure("Give this voice a name.");
    if (name.trim().length > 80) throw new SyncMutationFailure("Use a name of 80 characters or fewer.");
    if (!markdown.trim()) throw new SyncMutationFailure("Add some text for this voice.");
    if (markdown.trim().length > 40000) throw new SyncMutationFailure("Use 40,000 characters or fewer for this voice.");
    return {name:name.trim(), markdown:markdown.trim()};
  }
  return {fixture, handlers:{
    value(path, args) {
      if (path === "accessGrants:myGrants") return {settingReadable:true, grants:fixture.mode === "no-grant" ? [] : ["personal","corvo","lower-db","freshproof"].map(scope => ({capability:"voice:edit", scope}))};
      // An invalid response deliberately exercises the page's read-error boundary.
      if (path === "voice:listForBrand") return fixture.mode === "error" ? {} : rows().filter(row => row.brandId === args.brandId).map(metadata);
      if (path === "voice:getProfile") {
        const profile = rows().find(row => row.profileId === args.profileId);
        if (!profile) return null;
        return fixture.mode === "no-grant" ? {...metadata(profile), versions:profile.versions.map(version => ({name:version.name, version:version.version, savedAt:version.savedAt, savedBy:version.savedBy}))} : profile;
      }
      return null;
    },
    mutation(path, args) {
      if (fixture.mode === "no-grant") throw new SyncMutationFailure("Access is required.");
      fixture.writes.push(path);
      const all = rows();
      if (path === "voice:createProfile" || path === "voice:addStartingChoice") {
        const value = path === "voice:addStartingChoice" ? {name:"Jake Butler, personal", markdown:"# Invented starting voice\n\nWrite about folded paper boats. Keep each observation concrete."} : text(String(args.name), String(args.markdown));
        const profileId = `fixture-voice-${nextId++}`;
        const first = {...value, version:1, savedAt, savedBy:"fictional-writer"};
        all.push({...first, profileId, brandId:String(args.brandId), chosen:false, versions:[first]});
        return profileId;
      }
      const profile = all.find(row => row.profileId === args.profileId);
      if (!profile) throw new SyncMutationFailure("Voice not found.");
      if (path === "voice:chooseVoice") { for (const row of all) if (row.brandId === args.brandId) row.chosen = row === profile; return null; }
      if (path === "voice:saveProfile") {
        if (fixture.mode === "refused-save" || args.expectedVersion !== profile.version) throw new SyncMutationFailure("This voice was changed somewhere else. Reload to see the latest version.");
        const next = {...text(String(args.name), String(args.markdown)), version:profile.version + 1, savedAt:savedAt + profile.version * 86400000, savedBy:"fictional-writer"};
        Object.assign(profile, next, {versions:[...profile.versions, next].slice(-6)});
        return next.version;
      }
      throw new Error(`Unexpected voice write: ${path}`);
    },
  }};
});
