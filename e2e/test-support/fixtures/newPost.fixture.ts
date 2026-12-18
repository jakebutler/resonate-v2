import { registerSyncFixture } from "./registry";
import { SyncMutationFailure } from "../mockConvexSync";

export type NewPostFixture = { editable: boolean; fail: boolean; hidden: boolean };

registerSyncFixture<NewPostFixture>("new-post", () => {
  const fixture = { editable: true, fail: false, hidden: false };
  let item: Record<string, unknown> | null = null;
  return { fixture, handlers: {
    value(path) {
      if (path === "publishing:listBrands") return [{brandId:"corvo", name:"Corvo Labs"}];
      if (path === "publishing:getNewPostDefaults") return { editableBrandIds: fixture.editable ? ["corvo"] : [], lastCreatedBrandId: null };
      if (path === "series:list") return [];
      if (path === "publishing:listCalendarItems") return item && !fixture.hidden ? [item] : [];
      if (path === "publishing:getCalendarItem") return item;
      if (path === "publishing:getPostAuditTrail") return { attempts: [], auditEvents: [] };
      if (path === "publishing:bufferLiveSubmissionEnabled") return { enabled:false };
      return null;
    },
    mutation(path, args) {
      if (path !== "publishing:createPostWithIntent") throw new Error(path);
      if (fixture.fail) throw new SyncMutationFailure("Could not save this draft.");
      const postId = "fixture-new";
      item = {
        post: { ...args, _id:postId, platformId:args.channelId, updatedAt:1, approvalState:"unapproved", status:"draft", timezone:"UTC" },
        intent:null, providerState:null, articlePublication:null, attemptCount:0, lastAttempt:null,
      };
      return {postId};
    },
  }};
});
