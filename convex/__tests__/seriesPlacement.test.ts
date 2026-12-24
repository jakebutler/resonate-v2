import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { companionSubmissionHold } from "../articleDependencies";
import { attachEntry, attachSequencePart } from "../series";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");
const placement = api.seriesPlacement;
const message = "This part is not on the calendar yet. Add the series to the calendar first.";
const brandId = "corvo";
const userId = "writer";
const timezone = "America/Los_Angeles";

function duplicate<T extends { _id: string; _creationTime: number }>(row: T) {
  const copy: Partial<T> = { ...row };
  delete copy._id;
  delete copy._creationTime;
  return copy as Omit<T, "_id" | "_creationTime">;
}

async function fixture(accepted = true) {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: userId });
  const other = t.withIdentity({ subject: "reader" });
  for (const identity of [user, other]) await identity.mutation(api.publishing.seedMvpWorkspace, {});
  const { campaignId: raw } = await user.mutation(api.campaigns.createCampaign, { brandId, title: "Field notes" });
  const campaignId = raw as Id<"campaigns">;
  const { shapeId } = await user.mutation(api.shapes.createSequencePlan, { campaignId, channel: "linkedin", partCount: 5 });
  const slots = await t.run(async ({ db }) => {
    const parts = await db.query("campaignSlots").withIndex("by_shape", q => q.eq("shapeId", shapeId)).collect();
    for (const part of parts) await db.patch(part._id, { title: "Note " + part.seq });
    return parts.sort((a, b) => a.seq - b.seq);
  });
  if (accepted) await user.mutation(api.shapes.acceptShape, { shapeId });
  const placements = slots.map(slot => ({ partId: slot.partId!, scheduledDate: "2035-04-0" + slot.seq, scheduledTime: "09:15" }));
  const args = { campaignId, placements, timezone };
  const create = () => user.mutation(placement.createEmptyParts, { campaignId });
  const list = () => user.query(placement.listParts, { campaignId });
  const place = () => user.mutation(placement.placeSequence, args);
  const snapshot = () => t.run(async ({ db }) => ({
    campaigns: await db.query("campaigns").collect(),
    posts: await db.query("v2Posts").collect(),
    intents: await db.query("v2PublishingIntents").collect(),
    states: await db.query("v2ProviderStates").collect(),
    attempts: await db.query("v2PublishAttempts").collect(),
    series: await db.query("postSeries").collect(),
    entries: await db.query("seriesEntries").collect(),
    links: await db.query("seriesPostLinks").collect(),
    reservations: await db.query("queueReservations").collect(),
    claims: await db.query("queueDispatchClaims").collect(),
    reviews: await db.query("queueReleaseReviews").collect(),
    releaseRows: await db.query("queueReleaseRows").collect(),
    selections: await db.query("seriesReviewSelections").collect(),
    packets: await db.query("seriesReviewPackets").collect(),
    rows: await db.query("seriesReviewRows").collect(),
    materializations: await db.query("materializations").collect(),
    runs: await db.query("cohesionRuns").collect(),
    audit: await db.query("v2AuditEvents").collect(),
  }));
  const refuses = async (action: () => Promise<unknown>, reason: string | RegExp = message) => {
    const before = await snapshot();
    await expect(action()).rejects.toThrow(reason);
    expect(await snapshot()).toEqual(before);
  };
  const make = async (channelId: "linkedin" | "corvo-blog" = "linkedin") =>
    (await user.mutation(api.publishing.createPostWithIntent, { brandId, channelId, title: "Ordinary", content: "Regular draft" })).postId;
  const series = (kind: "article" | "sequence") => user.mutation(api.series.create, { brandId, kind, title: "Existing" });
  return { t, user, other, campaignId, slots, args, create, list, place, snapshot, refuses, make, series };
}

async function drafted() {
  const f = await fixture();
  await f.create();
  for (const row of await f.list()) {
    await f.user.mutation(api.publishing.updateContent, {
      postId: row.post._id, content: "A field note from the river " + row.part.seq, expectedSaveVersion: row.saveVersion,
    });
  }
  return { ...f, rows: await f.list() };
}

it("creates and edits one marked part per accepted slot, visible only through the owner's part queries", async () => {
  const { rows, slots, user, other, campaignId, create, refuses, snapshot, make, series } = await drafted();
  expect(rows.map(row => row.partId)).toEqual(slots.map(slot => slot.partId));
  expect((await snapshot()).states).toHaveLength(5);
  for (const { post, intent, placed, part } of rows) {
    expect(post).toMatchObject({ sourceCampaignId: campaignId, sourceSlotId: part._id, content: "A field note from the river " + part.seq, status: "draft", approvalState: "unapproved" });
    expect(intent).toMatchObject({ placement: "unplaced", postId: post._id, contentFingerprint: post.contentFingerprint });
    expect([post.scheduledDate, intent?.scheduledDate, post.scheduledTime, intent?.scheduledTime]).toEqual([undefined, undefined, undefined, undefined]);
    expect((await snapshot()).states).toContainEqual(expect.objectContaining({ postId: post._id, intentId: intent!._id, status: "not-submitted" }));
    expect(placed).toBe(false);
    const args = { postId: post._id };
    expect(await user.query(placement.getPart, args)).toMatchObject({ post, intent, placed });
    expect(await other.query(placement.getPart, args)).toBeNull();
    expect(await user.query(api.publishing.getCalendarItem, args)).toBeNull();
  }
  expect(await other.query(placement.listParts, { campaignId })).toEqual([]);
  await refuses(create, /already/i);
  const postId = await make();
  const seriesId = await series("article");
  const picker = await user.query(api.series.picker, { seriesId, paginationOpts: { numItems: 25, cursor: null } });
  expect(picker.page).toMatchObject([{ _id: postId }]);
  expect(await user.query(api.publishing.listPosts, {})).toMatchObject([{ _id: postId }]);
  expect(await user.query(api.publishing.listCalendarItems, {})).toMatchObject([{ post: { _id: postId } }]);
  const calendar = () => user.query(api.publishing.getCalendarItem, { postId });
  expect((await calendar())!.intent?.placement).toBeUndefined();
  await user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
  await user.mutation(api.publishing.reschedule, { postId, expectedSaveVersion: (await calendar())!.saveVersion, scheduledDate: "2035-04-01" });
  expect((await calendar())!.post.scheduledDate).toBe("2035-04-01");
});

it("refuses an unaccepted outline, a foreign owner and a viewer", async () => {
  const { create, place, refuses, t, other, campaignId } = await fixture(false);
  await refuses(create, /accept/i);
  await refuses(place, /accept/i);
  await refuses(() => other.mutation(placement.createEmptyParts, { campaignId }), /not found/i);
  const f = await drafted();
  await f.refuses(() => f.other.mutation(placement.placeSequence, f.args), /not found/i);
  for (const harness of [t, f.t]) await harness.run(async ({ db }) => {
    const membership = await db.query("v2BrandMemberships").withIndex("by_user_and_brand", q => q.eq("userId", userId).eq("brandId", brandId)).unique();
    await db.patch(membership!._id, { role: "viewer" });
  });
  await refuses(create, /editor/i);
  await f.refuses(f.place, /editor/i);
});

it("checks current copy and refuses empty text before writing any dates or links", async () => {
  const { create, place, list, refuses } = await fixture();
  await create();
  expect((await list()).map(row => row.post.content)).toEqual(["", "", "", "", ""]);
  await refuses(place, "Part 1 has no text yet.");
});

it("refuses approval, generic dates, deletion, provider actions and old calendar materialization without writes", async () => {
  const { user, rows, refuses, campaignId, t } = await drafted();
  const postId = rows[0].post._id;
  await refuses(() => user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" }));
  await refuses(() => user.mutation(api.publishing.reschedule, { postId, scheduledDate: "2035-04-01", expectedSaveVersion: rows[0].saveVersion }));
  await refuses(() => user.mutation(api.publishing.deletePost, { postId }));
  await refuses(() => user.mutation(api.publishing.submitMockProvider, { postId }));
  await refuses(() => user.mutation(api.publishing.recordProviderIntent, { postId, intentType: "cancel" }));
  const context = await t.query(internal.publishing.getBufferSubmissionContext, { postId, userId });
  expect(context).toMatchObject({ eligible: false, reason: message });
  await refuses(() => user.mutation(api.queue.materializeDraftSet, { campaignId }));
});

it("refuses mixed direct attachments and helper calls before membership, revision or audit writes", async () => {
  const { t, user, series, make, refuses, rows, snapshot, place } = await drafted();
  const seriesId = await series("article");
  const articlePostId = await make("corvo-blog");
  const postId = rows[0].post._id;
  const ordinary = await make();
  for (const companionPostIds of [[postId], [ordinary, postId]]) {
    await refuses(() => user.mutation(api.series.attach, { seriesId, key: "entry", articlePostId, companionPostIds }));
    const before = await snapshot();
    await t.run(async ctx => {
      await expect(attachEntry(ctx, userId, seriesId, "entry", articlePostId, companionPostIds)).rejects.toThrow(message);
    });
    expect(await snapshot()).toEqual(before);
  }
  const entryId = await user.mutation(api.series.attach, { seriesId, key: "entry", articlePostId, companionPostIds: [] });
  for (const postIds of [[postId], [ordinary, postId]]) {
    await refuses(() => user.mutation(api.series.addCompanions, { seriesId, entryId, postIds }));
  }
  const unrelated = await series("sequence");
  await refuses(() => t.run(ctx => attachSequencePart(ctx, userId, unrelated, rows[0].partId, postId)));
  await place();
  const state = await snapshot();
  expect(state.links.filter(link => link.postId === postId)).toMatchObject([{ seriesId: state.campaigns[0].seriesId }]);
});

it("holds a forcibly linked part out of selection, release, reservation and queue capacity", async () => {
  const { user, rows, t, series, refuses } = await drafted();
  const seriesId = await series("sequence");
  const { partId, post, intent } = rows[0];
  const postId = post._id;
  await t.run(async ({ db }) => {
    const entryId = await db.insert("seriesEntries", { seriesId, sequence: 1, kind: "sequence", key: partId, partId, companionPostIds: [postId] });
    await db.insert("seriesPostLinks", { seriesId, entryId, postId });
    const schedule = { scheduledDate: "2035-01-01", scheduledTime: "09:00", approvalState: "approved" as const };
    await db.patch(postId, schedule);
    await db.patch(intent!._id, schedule);
  });
  await refuses(() => user.mutation(api.seriesReview.select, { seriesId, postIds: [postId], expectedRevision: 0 }));
  await refuses(() => user.mutation(api.queueRelease.prepare, { seriesId, brandId, postIds: [postId] }));
  await refuses(() => user.mutation(api.queuePlanning.reserve, { seriesId, postId }));
  const plan = await user.query(api.queuePlanning.plan, { seriesId, brandId });
  expect(plan.candidates).toMatchObject([{ eligible: false, hold: message }]);
  expect(await t.query(internal.publishing.getBufferSubmissionContext, { postId, userId })).toMatchObject({ eligible: false, reason: message });
});

it("rechecks the marker on an existing review packet before approving any row", async () => {
  const { user, rows, t, place, snapshot } = await drafted();
  await place();
  const seriesId = (await snapshot()).campaigns[0].seriesId!;
  await user.mutation(api.seriesReview.select, { seriesId, postIds: rows.map(row => row.post._id), expectedRevision: 0 });
  const packetId = await user.mutation(api.seriesReview.prepare, { seriesId, expectedRevision: 1 });
  await t.run(ctx => ctx.db.patch(rows[4].intent!._id, { placement: "unplaced" }));
  const before = await snapshot();
  const result = await user.mutation(api.seriesReview.approve, { packetId, expectedSelectionRevision: 1 });
  expect(result).toMatchObject({ approved: false, errors: [{ postId: rows[4].post._id, reason: message }] });
  expect(await snapshot()).toEqual(before);
});

it("places in plan order once, without approvals, capacity or rewriting, then permits calendar reads and approval", async () => {
  const { user, t, place, list, snapshot, args } = await drafted();
  const before = await snapshot();
  args.placements.reverse();
  expect(await place()).toEqual({ placed: 5, alreadyPlaced: 0 });
  const state = await snapshot();
  expect(state.audit).toHaveLength(before.audit.length + 1);
  expect(state.series).toMatchObject([{ kind: "sequence", title: "Field notes", _id: state.campaigns[0].seriesId }]);
  expect(state.entries).toHaveLength(5);
  expect(state.links).toHaveLength(5);
  for (const key of ["reservations", "claims", "materializations", "runs", "attempts"] as const) expect(state[key]).toEqual([]);
  expect(await place()).toEqual({ placed: 0, alreadyPlaced: 5 });
  expect(await snapshot()).toEqual(state);
  expect(await user.query(api.publishing.listCalendarItems, {})).toHaveLength(5);
  for (const [index, row] of (await list()).entries()) {
    const { post, intent, partId } = row;
    const postId = post._id;
    const date = { scheduledDate: "2035-04-0" + (index + 1), scheduledTime: "09:15", timezone, approvalState: "unapproved" };
    expect(post).toMatchObject({ ...date, status: "draft" });
    expect(intent).toMatchObject(date);
    expect(intent).not.toHaveProperty("placement");
    expect(row.placed).toBe(true);
    expect(await user.query(placement.getPart, { postId })).toEqual(row);
    expect(state.entries[index]).toMatchObject({ sequence: index + 1, partId, kind: "sequence", companionPostIds: [postId] });
    expect(state.links[index]).toMatchObject({ postId, entryId: state.entries[index]._id, seriesId: state.series[0]._id });
    expect(await t.run(ctx => companionSubmissionHold(ctx, post))).toBeNull();
    await user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
  }
});

it("finishes half placement without touching existing dates, approvals, delivery or copy", async () => {
  const { t, user, campaignId, rows, place, args, list, refuses, series, snapshot } = await drafted();
  const seriesId = await series("sequence");
  await t.run(async ctx => {
    await ctx.db.patch(campaignId, { seriesId });
    for (const { post, intent, part } of rows.slice(0, 2)) {
      const date = { scheduledDate: "2035-08-0" + part.seq, scheduledTime: "18:00", timezone: "UTC" };
      await ctx.db.patch(post._id, date);
      await ctx.db.patch(intent!._id, { ...date, placement: undefined });
    }
    await attachSequencePart(ctx, userId, seriesId, rows[1].partId, rows[1].post._id);
  });
  await user.mutation(api.publishing.setApproval, { postId: rows[0].post._id, approvalState: "approved" });
  const second = (await list())[1];
  await user.mutation(api.publishing.reschedule, { postId: second.post._id, scheduledDate: "2035-09-11", expectedSaveVersion: second.saveVersion });
  await t.run(ctx => ctx.db.patch(second.post._id, { status: "published", content: "" }));
  await refuses(() => user.mutation(api.queue.materializeDraftSet, { campaignId }));
  const before = await list();
  args.placements[0].scheduledDate = "invalid";
  expect(await place()).toEqual({ placed: 3, alreadyPlaced: 2 });
  expect((await list()).slice(0, 2)).toEqual(before.slice(0, 2));
  const state = await snapshot();
  expect(state.links).toHaveLength(5);
  expect(state.entries.sort((a,b) => a.sequence - b.sequence).map(entry => entry.partId)).toEqual(rows.map(row => row.partId));
});

it("serializes simultaneous calls into five entries, five links and one event", async () => {
  const { place, snapshot } = await drafted();
  const before = await snapshot();
  const results = await Promise.all([place(), place()]);
  expect(results.map(r => r.placed).sort()).toEqual([0, 5]);
  const state = await snapshot();
  expect(state.entries).toHaveLength(5);
  expect(state.links).toHaveLength(5);
  expect(state.audit).toHaveLength(before.audit.length + 1);
});

it.each(["no post", "two posts", "no intent", "post date", "intent date", "no marker", "mismatch", "older claim", "sent", "marker in text"] as const)(
  "refuses inconsistent part five without writes for %s", async problem => {
    const { rows, t, place, refuses } = await drafted();
    const { post, intent } = rows[4];
    await t.run(async ({ db }) => {
      const date = { scheduledDate: "2035-07-01" };
      switch (problem) {
        case "no post": return db.delete(post._id);
        case "two posts": {
          return db.insert("v2Posts", duplicate(post));
        }
        case "no intent": return db.delete(intent!._id);
        case "post date": return db.patch(post._id, date);
        case "intent date": return db.patch(intent!._id, date);
        case "no marker": return db.patch(intent!._id, { placement: undefined });
        case "mismatch":
          await db.patch(post._id, date);
          return db.patch(intent!._id, { scheduledDate: "2035-07-02", placement: undefined });
        case "older claim": {
          return db.insert("v2PublishingIntents", { ...duplicate(intent!), updatedAt: 1, placement: undefined, activeBufferClaimKey: "live" });
        }
        case "sent": {
          const state = await db.query("v2ProviderStates").withIndex("by_post", q => q.eq("postId", post._id)).unique();
          return db.patch(state!._id, { status: "queued", providerPostId: "receipt" });
        }
        case "marker in text": return db.patch(post._id, { linkedinFirstComment: "See corpus://corvo/notes#excerpt-1" });
      }
    });
    await refuses(place, /Part 5/);
  });

it.each(["unknown", "missing", "duplicate", "past", "bad day", "bad time", "gap", "fold", "bad zone"])("refuses %s placement atomically", async problem => {
  const { place, args, refuses } = await drafted();
  const last = args.placements[4];
  switch (problem) {
    case "unknown": args.placements.push({ ...last, partId: "unknown" }); break;
    case "missing": args.placements.pop(); break;
    case "duplicate": args.placements.push(last); break;
    case "past": last.scheduledDate = "2001-12-01"; break;
    case "bad day": last.scheduledDate = "2035-02-29"; break;
    case "bad time": last.scheduledTime = "25:00"; break;
    case "gap": last.scheduledDate = "2035-03-11"; last.scheduledTime = "02:30"; break;
    case "fold": last.scheduledDate = "2035-11-04"; last.scheduledTime = "01:30"; break;
    case "bad zone": args.timezone = "Invalid/Zone"; break;
  }
  await refuses(place, /part/i);
});

it.each(["owner", "brand", "article"])("rejects an invalid campaign series by %s", async problem => {
  const { t, campaignId, series, place, refuses } = await drafted();
  const seriesId = await series(problem === "article" ? "article" : "sequence");
  await t.run(async ({ db }) => {
    await db.patch(campaignId, { seriesId });
    if (problem === "owner") await db.patch(seriesId, { userId: "other" });
    if (problem === "brand") await db.patch(seriesId, { brandId: "personal" });
  });
  await refuses(place, /series/i);
});

it("uses the latest schedule even when an older record has the opposite marker", async () => {
  const { user, t, rows, place, list, series } = await drafted();
  const { post, intent } = rows[0];
  const postId = post._id;
  const seriesId = await series("article");
  const picker = () => user.query(api.series.picker, { seriesId, paginationOpts: { numItems: 25, cursor: null } });
  const oldId = await t.run(ctx => ctx.db.insert("v2PublishingIntents", {
    ...duplicate(intent!), updatedAt: 1, placement: undefined, scheduledDate: "2020-01-02",
  }));
  expect((await picker()).page).toEqual([]);
  expect(await user.query(api.publishing.getCalendarItem, { postId })).toBeNull();
  await place();
  expect(await t.run(ctx => ctx.db.get(oldId))).toMatchObject({ updatedAt: 1, scheduledDate: "2020-01-02" });
  await t.run(ctx => ctx.db.patch(oldId, { placement: "unplaced", scheduledDate: undefined }));
  expect((await list())[0]).toMatchObject({ placed: true, intent: { _id: intent!._id } });
  expect((await picker()).page).toHaveLength(5);
  expect(await user.query(api.publishing.getCalendarItem, { postId })).toMatchObject({ intent: { _id: intent!._id } });
  await user.mutation(api.publishing.setApproval, { postId, approvalState: "approved" });
});

it("refuses selection of a marked post even before it has a link", async () => {
  const { user, series, rows, refuses } = await drafted();
  const seriesId = await series("sequence");
  await refuses(() => user.mutation(api.seriesReview.select, { seriesId, postIds: [rows[0].post._id], expectedRevision: 0 }));
});

it("checks the latest marker again at the last Buffer claim check", async () => {
  const { t, rows, snapshot } = await drafted();
  const { post, intent } = rows[0];
  const postId = post._id;
  const attemptId = await t.run(ctx => ctx.db.insert("v2PublishAttempts", {
    postId, intentId: intent!._id, userId, providerId: "buffer", status: "pending", retryCount: 0,
    idempotencyKey: "pending", sanitizedResponse: {}, createdAt: 1, updatedAt: 1,
    submissionSnapshot: { postId, brandId, channelId: post.channelId, title: post.title, content: post.content, timezone },
  }));
  const before = await snapshot();
  expect(await t.mutation(internal.publishing.revalidateBufferClaim, { attemptId, userId })).toBe(message);
  expect(await snapshot()).toEqual(before);
});

it("retains a placed sequence post after the entry is detached", async () => {
  const f = await drafted();
  await f.place();
  const {seriesId, entryId, postId} = (await f.snapshot()).links[0];
  await f.user.mutation(api.series.detach, { seriesId, entryId, postId });
  const before = await f.snapshot();
  await expect(f.user.mutation(api.publishing.deletePost, { postId })).rejects.toThrow(/series part/i);
  expect(await f.snapshot()).toEqual(before);
});
it("refuses to keep an earlier placement with different times on the intent and post", async () => {
  const f = await drafted();
  await f.place();
  const row = (await f.list())[0];
  await f.t.run(ctx => ctx.db.patch(row.intent!._id, { scheduledTime: "23:45" }));
  const before = await f.snapshot();
  await expect(f.place()).rejects.toThrow(/conflicting schedule/);
  expect(await f.snapshot()).toEqual(before);
});

it("blocks creation and both placement paths until restore, including unlinked parts", async () => {
  const {user, t, campaignId, create, place, list, refuses, series} = await fixture();
  const seriesId = await series("sequence");
  await t.run(async ({db}) => {
    await db.patch(campaignId, {seriesId});
    await db.patch(seriesId, {campaignId});
  });
  await user.mutation(api.series.archive, {seriesId});
  await refuses(create, /series is archived/i);
  await user.mutation(api.series.restore, {seriesId});
  await create();
  for (const {post, saveVersion, part} of await list()) {
    await user.mutation(api.publishing.updateContent, {postId:post._id, expectedSaveVersion:saveVersion, content:"Trail report " + part.seq});
  }
  const cadence = {everyWeeks:1, weekdays:[2], time:"09:00", startDate:"2035-04-03", timezone};
  const byCadence = () => user.mutation(placement.placeByCadence, {campaignId, cadence});
  await user.mutation(api.series.archive, {seriesId});
  await refuses(place, /series is archived/i);
  await refuses(byCadence, /series is archived/i);
  await user.mutation(api.series.restore, {seriesId});
  expect(await byCadence()).toMatchObject({placed:5});
  expect(await place()).toMatchObject({alreadyPlaced:5});
});
