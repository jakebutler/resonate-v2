import type { PublishRecovery } from "../../../lib/publishRecovery";
import type { Id } from "../../../convex/_generated/dataModel";
import { SyncMutationFailure } from "../mockConvexSync";
import { registerSyncFixture } from "./registry";

export type ScheduleReviewMode = "upload-error" | "review" | "empty" | "blocked" | "viewer" | "error" | "checking" | "confirming" | "scheduled" | "stale-review" | "refused" | "cancelled-before-send" | "rejected" | "held-as-draft" | "unknown" | "unknown-with-id" | "pending" | "settled-hold";
export type ScheduleReviewFixture = {
  media?: Array<{ _id: string; order: number; fileName: string; url: string; altText: string; decorative: boolean }>;
  upload?: "progress" | "failed";
  uploadCalls?: number;
  /** What the server says about the day in the editor. */
  remark?: (day: string) => string | null;
  mode: ScheduleReviewMode;
  calls: { path: string; args: Record<string, unknown> }[];
  recovery?: PublishRecovery;
  release: () => void;
};
export const SCHEDULE_PREVIEW_TEXT = "We read the tide together. 🌱\n\nOne shared note makes the next trip easier.\n\n#Harbor #Together";
const schedule = { scheduledDate: "2035-01-23", scheduledTime: "09:00", timezone: "America/Los_Angeles" };
registerSyncFixture<ScheduleReviewFixture>("schedule-review", async page => {
  const fixture: ScheduleReviewFixture = { mode: "review", calls: [], release: () => {} };
  const now = Date.parse("2035-01-22T18:00:00Z");
  let settled = false;
  const post = { _id: "schedule-post", _creationTime: 1, title: "Read the tide", content: SCHEDULE_PREVIEW_TEXT.split("\n\n#")[0], linkedinFirstComment: "More from the harbor crew.", platformSettings: { hashtags: ["Harbor", "Together"] },
    userId: "fixture-editor", brandId: "corvo", channelId: "linkedin", platformId: "linkedin", approvalState: "unapproved", status: "draft", ...schedule, createdAt: 1, updatedAt: 1 };
  const destination = { channelId: "harbor-page", organizationId: "harbor-org", displayName: "Harbor team", handle: "harbor-team", profileUrl: "https://www.linkedin.com/company/fixture", accountType: "Page", disconnected: false, locked: false, queuePaused: false, flagsVerified: true, checkedAt: now,
    firstComment: { value: "unknown", source: "unknown", checkedAt: now, evidence: "Offline account check" } };
  const item = () => ({ route: { kind: "brand-route" }, post, saveVersion: `version-${post.updatedAt}`, intent: { _id: "schedule-date", ...schedule }, providerState: null, attemptCount: 0, lastAttempt: null });
  const recovery = (): PublishRecovery | undefined => {
    if (fixture.recovery) return fixture.recovery;
    if (!["pending", "unknown-with-id", "unknown", "settled-hold"].includes(fixture.mode)) return;
    return { attemptId: "schedule-attempt" as Id<"v2PublishAttempts">, outcome: fixture.mode === "pending" ? "pending" : "unknown", nextAction: fixture.mode === "pending" ? "wait" : fixture.mode === "unknown-with-id" ? "refresh" : settled || fixture.mode === "settled-hold" ? "hold" : "settle",
      serverTime: now, ...(fixture.mode === "pending" ? { deadline: now + 2000 } : {}), accountLabel: "Original harbor account", organizationId: "original-org", channelId: "original-page", date: "2035-01-23", time: "09:00", timezone: "America/Los_Angeles",
      ...(fixture.mode === "unknown-with-id" ? { providerPostId: "buffer-post" } : {}), sentence: settled || fixture.mode === "settled-hold" ? "You checked the account, but Buffer has not confirmed whether it accepted this post. Sending again is blocked." : "We could not confirm this went out. Check the account before trying again." };
  };
  const readiness = () => {
    const blocked = ["blocked", "viewer", "refused", "empty"].includes(fixture.mode);
    const checks = fixture.mode === "viewer" ? [{ id: "access", result: "fail", sentence: "You need editor access to schedule this post.", fix: { kind: "connections", target: "Connections" } }]
      : fixture.mode === "empty" ? [{ id: "text", result: "fail", sentence: "Enter text for this post.", fix: { kind: "field", target: "content" } }]
      : blocked ? [
        { id: "account", result: "unknown", sentence: "The account check did not finish.", fix: { kind: "action", target: "bufferLive.refreshPostDestination" } },
        { id: "first-comment", result: "unknown", sentence: "First-comment support is unknown.", fix: { kind: "action", target: "bufferDestinations.confirmFirstComment", alternatives: ["bufferDestinations.bodyLinkAlternative"] } },
        { id: "time", result: "fail", sentence: "Choose an exact future date, time and timezone.", fix: { kind: "field", target: "scheduledTime" } },
      ] : [];
    return { ready: !blocked, route: { kind: "brand-route" }, checks, recovery: recovery(), ...(!blocked ? { reviewed: "schedule-reviewed-exact", preview: { media: fixture.media?.map(image => ({ ...image, id: image._id, thumbnailUrl: image.url, width: 160, height: 100 })), text: post.content + "\n\n#Harbor #Together", firstComment: post.linkedinFirstComment, accountLabel: "Harbor team", date: schedule.scheduledDate, time: schedule.scheduledTime, timezone: schedule.timezone } } : {}) };
  };
  let push = () => {};
  await page.route("https://convex.test/post-media?**", async route => {
    if (route.request().method() === "OPTIONS") { await route.fulfill({ status: 204, headers: {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Authorization, Content-Type"} }); return; }
    fixture.uploadCalls = (fixture.uploadCalls ?? 0) + 1;
    if (fixture.upload === "progress") await new Promise<void>(resolve => { fixture.release = resolve; });
    if (fixture.upload === "failed") { await route.fulfill({status:500,headers:{"Access-Control-Allow-Origin":"*"},json:{code:"NETWORK",message:"The upload connection failed. Try again."}}); return; }
    const params = new URL(route.request().url()).searchParams;
    fixture.media ??= [];
    const n = fixture.media.length + 1;
    fixture.media.push({_id:`invented-image-${n}`,order:n-1,fileName:params.get("fileName") || "harbor.png",url:"/lm02-invented-1.png",altText:"",decorative:false});
    post.updatedAt++;
    await route.fulfill({headers:{"Access-Control-Allow-Origin":"*"},json:{mediaId:`invented-image-${n}`,changed:true,previousSaveVersion:`version-${post.updatedAt-1}`,saveVersion:`version-${post.updatedAt}`}});
    // Like Convex, the reply can arrive before the live queries show the new image.
    await new Promise(resolve => setTimeout(resolve, 200));
    push();
  });
  await page.route("**/api/providers/validate", r => r.fulfill({ json: { platforms: [], checkedAt: new Date(now).toISOString() } }));
  return { fixture, handlers: {
    connect(send) { push = send; },
    value(path, args) {
      if (path === "feed:dateRemark") return fixture.remark?.(String(args.scheduledDate)) ?? null;
      if (path === "postMedia:list") return fixture.mode === "viewer" ? [] : fixture.media ?? [];
      if (path === "publishing:listBrands") return [{ brandId: "corvo", name: "Harbor" }];
      if (path === "publishing:listCalendarItems") return [item()];
      if (path === "publishing:getCalendarItem") return item();
      if (path === "publishing:getPostById") return post;
      if (path === "publishing:getNewPostDefaults") return { editableBrandIds: ["corvo"], lastCreatedBrandId: "corvo" };
      if (path === "publishing:bufferLiveSubmissionEnabled") return { enabled: true };
      if (path === "publishReadiness:getPublishReadiness") return readiness();
      if (path === "series:list") return [];
      if (path === "bufferDestinations:get") return { destination };
      return null;
    },
    async action(path, args) {
      fixture.calls.push({ path, args });
      if (path === "prepareForPublish:prepareForPublish") {
        if (fixture.mode === "error") throw new SyncMutationFailure("provider payload fingerprint BUFFER_API_KEY");
        if (fixture.mode === "checking") await new Promise<void>(resolve => { fixture.release = resolve; });
        return readiness();
      }
      if (path === "bufferLive:confirmAndSchedule") {
        if (fixture.mode === "confirming") await new Promise<void>(resolve => { fixture.release = resolve; });
        if (fixture.mode === "upload-error") return { outcome: "refused", sentence: "Image upload timed out. Nothing was scheduled. Try again." };
        const outcome = ["scheduled", "stale-review", "refused", "cancelled-before-send", "rejected", "held-as-draft", "unknown"].includes(fixture.mode) ? fixture.mode : "scheduled";
        if (outcome === "scheduled") { post.status = "scheduled"; post.approvalState = "approved"; }
        return { outcome, sentence: "The account check stopped this send.", changed: outcome === "stale-review" ? ["text", "time"] : undefined };
      }
      if (path === "bufferLive:refreshStatus") return { updated: false };
      if (path === "bufferLive:refreshPostDestination") return { verified: true };
      throw new Error(`Unexpected schedule action: ${path}`);
    },
    mutation(path, args) {
      fixture.calls.push({ path, args });
      if (path.startsWith("postMedia:")) {
        const row = fixture.media?.find(image => image._id === args.mediaId);
        if (path === "postMedia:setAltText" && row) row.altText = String(args.altText);
        if (path === "postMedia:setDecorative" && row) row.decorative = Boolean(args.decorative);
        if (path === "postMedia:remove") fixture.media = fixture.media?.filter(image => image._id !== args.mediaId);
        if (path === "postMedia:reorder") fixture.media = (args.mediaIds as string[]).map(id => fixture.media!.find(image => image._id === id)!);
        post.updatedAt++; return {changed:true,saveVersion:`version-${post.updatedAt}`};
      }
      if (path === "publishing:settleUnknownSend") { settled = true; return null; }
      if (path === "publishing:updateContent") { Object.assign(post, args, { updatedAt: post.updatedAt + 1 }); return { changed: true, saveVersion: `version-${post.updatedAt}` }; }
      if (path === "bufferDestinations:bodyLinkAlternative") { post.content += `\n\n${post.linkedinFirstComment}`; post.linkedinFirstComment = ""; return null; }
      if (path === "bufferDestinations:confirmFirstComment") return null;
      throw new Error(`Unexpected schedule mutation: ${path}`);
    },
  } };
});
