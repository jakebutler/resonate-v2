import { registerSyncFixture } from "./registry";
import { SyncMutationFailure } from "../mockConvexSync";

type Revision = {name:string; markdown:string; version:number; savedAt:number; savedBy:string};
type Profile = Revision & {profileId:string; brandId:string; chosen:boolean; versions:Revision[]};
export type VoiceFixture = {
  mode: "empty" | "none-chosen" | "chosen" | "no-grant" | "refused-save" | "error";
  writes: string[];
  /** How the next comparison ends. "nothing" finds no change worth making. */
  comparison: "suggestions" | "nothing" | "busy";
  /** Why comparing is not possible at the moment. */
  noComparing: string | null;
};
/** As production answers: the text of the error is taken away, and only its data arrives. */
const refused = (message: string) => new SyncMutationFailure("[Request ID: fixture] Server Error", {code:"FEED_REFUSED", message});
type Suggestion = { id:string; find:string; text:string; why:string; quotes:{text:string; sentAt:number; url:string|null}[] };
type Run = { runId:string; version:number; suggestions:Suggestion[] };
const sent = (month: number, day: number) => Date.UTC(2026, month - 1, day, 18);
const suggestions = (version: number): Suggestion[] => [
  {id:"1", find:"", text:"Open with where you stood and what you saw there, before any opinion.", why:"Six of the posts begin at a place, and the voice says nothing about openings.", quotes:[
    {text:"I stood on the north pier at six and counted eleven boats.", sentAt:sent(11, 3), url:"https://www.linkedin.com/feed/update/one"},
    {text:"The harbor office was empty when I walked in.", sentAt:sent(9, 22), url:"https://www.linkedin.com/feed/update/two"}]},
  {id:"2", find:`Invented voice version ${version}. Write clear observations about paper boats and quiet harbors.`, text:`Invented voice version ${version}. Write clear observations about paper boats and quiet harbors, and end most posts with one question.`, why:"Most posts end with a question to the reader.", quotes:[
    {text:"What does your log say?", sentAt:sent(10, 14), url:"https://www.linkedin.com/feed/update/three"},
    {text:"Who checks yours?", sentAt:sent(8, 5), url:null}]},
];
const savedAt = Date.UTC(2026, 11, 12, 12);
function revision(version: number): Revision {
  return {name:"Harbor notes", markdown:`# Harbor notes\n\nInvented voice version ${version}. Write clear observations about paper boats and quiet harbors.`, version, savedAt:savedAt + version * 86400000, savedBy:"fictional-writer"};
}
registerSyncFixture<VoiceFixture>("voice", () => {
  const fixture: VoiceFixture = {mode:"empty", writes:[], comparison:"suggestions", noComparing:null};
  let run: Run | undefined, used = 0;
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
    if (!name.trim()) throw refused("Give this voice a name.");
    if (name.trim().length > 80) throw refused("Use a name of 80 characters or fewer.");
    if (!markdown.trim()) throw refused("Add some text for this voice.");
    if (markdown.trim().length > 40000) throw refused("Use 40,000 characters or fewer for this voice.");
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
      if (path === "voiceComparison:state") {
        const profile = rows().find(row => row.profileId === args.profileId);
        const mine = run && run.version === profile?.version ? run : undefined;
        return {refusal:fixture.noComparing, posts:11, since:sent(2, 8), cost:{estimate:8, used, limit:100}, latest:null,
          result:mine ? {runId:mine.runId, version:mine.version, comparedAt:savedAt, posts:11, from:sent(2, 8), to:sent(11, 3), suggestions:mine.suggestions, outdated:0} : null};
      }
      return null;
    },
    action(path, args) {
      fixture.writes.push(path);
      if (fixture.comparison === "busy") throw refused("The writing service is busy. Nothing was saved. Try again in a minute.");
      const version = Number(args.version);
      run = {runId:`fixture-run-${nextId++}`, version, suggestions:fixture.comparison === "nothing" ? [] : suggestions(version)};
      used += 4;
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
      if (path === "voiceComparison:close") { run = undefined; return null; }
      if (path === "voiceComparison:save") {
        const voice = all.find(row => row.version === run!.version)!;
        const chosen = run!.suggestions.filter(({id}) => (args.ids as string[]).includes(id));
        let markdown = chosen.reduce((text, {find, text:into}) => find ? text.replace(find, into) : text, voice.markdown);
        for (const {find, text:line} of chosen) if (!find) markdown += `\n\n## Seen in published posts\n\n- ${line}`;
        const next = {name:voice.name, markdown, version:voice.version + 1, savedAt:savedAt + voice.version * 86400000, savedBy:"fictional-writer"};
        Object.assign(voice, next, {versions:[...voice.versions, next].slice(-6)});
        return {version:next.version};
      }
      const profile = all.find(row => row.profileId === args.profileId);
      if (!profile) throw refused("Voice not found.");
      if (path === "voice:chooseVoice") { for (const row of all) if (row.brandId === args.brandId) row.chosen = row === profile; return null; }
      if (path === "voice:saveProfile") {
        if (fixture.mode === "refused-save" || args.expectedVersion !== profile.version) throw refused("This voice was changed somewhere else. Reload to see the latest version.");
        const next = {...text(String(args.name), String(args.markdown)), version:profile.version + 1, savedAt:savedAt + profile.version * 86400000, savedBy:"fictional-writer"};
        Object.assign(profile, next, {versions:[...profile.versions, next].slice(-6)});
        return next.version;
      }
      throw new Error(`Unexpected voice write: ${path}`);
    },
  }};
});
