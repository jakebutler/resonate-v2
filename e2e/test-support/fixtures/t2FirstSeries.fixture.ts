import { cadenceDates, type Cadence } from "../../../lib/cadence";
import { registerSyncFixture } from "./registry";

const NOW = Date.parse("2026-12-17T18:00:00Z");
const citation = "corpus://corvo/t2-source#excerpt-1";
export const T2_TEXT = {
  series: "Harbor field notes",
  sourceTitle: "Reading the harbor together",
  voice: "Corvo Labs",
  revisedTitle: "Read the tide before leaving",
  revisedPost: "We check the tide together before leaving the harbor. A short shared note makes the next trip easier.",
  passage: "The harbor crew records the tide before each trip and compares notes on return.",
  posts: [
    "A shared harbor notebook helps a small crew remember what changed between trips.",
    "The tide tells us when to leave. We compare the morning reading with yesterday's note.",
    "A short debrief preserves the detail that would otherwise be forgotten before the next trip.",
    "Reading another crew member's note can reveal a change we did not notice ourselves.",
    "A weekly review turns separate observations into a plan for the next trip.",
  ],
};
type Series = { _id: string; campaignId: string; title: string; brandId: string; setupStep: string; kind: string; revision: number; cadence?: Cadence };
type Part = { _id: string; partId: string; seq: number; title: string; angle: string; channel: string; excerptCitations: string[] };
type Post = { _id: string; title: string; content: string; brandId: string; channelId: string; platformId: string;
  sourceCampaignId: string; sourceSlotId: string; status: string; approvalState: string; updatedAt: number; timezone?: string; scheduledDate?: string; scheduledTime?: string };
export type T2FirstSeriesFixture = {
  calls: string[]; rows: Series[]; parts: Part[]; posts: Post[]; running: boolean; imported: boolean; proposed: boolean;
  finishDrafting: () => void;
};
registerSyncFixture<T2FirstSeriesFixture>("t2-first-series", () => {
  const parts: Part[] = Array.from({ length: 5 }, (_, i) => ({ _id: `t2-row-${i + 1}`, partId: `t2-part-${i + 1}`, seq: i + 1,
    title: "", angle: "", channel: "linkedin", excerptCitations: [] }));
  let accepted = false;
  let count = 5;
  const fixture: T2FirstSeriesFixture = { calls: [], rows: [], parts, posts: [], running: false, imported: false, proposed: false,
    finishDrafting() {
      fixture.running = false;
      fixture.posts = parts.map((part, i) => ({ _id: `t2-post-${i + 1}`, title: part.title, content: T2_TEXT.posts[i],
        brandId: "corvo", channelId: "linkedin", platformId: "linkedin", sourceCampaignId: "t2-campaign", sourceSlotId: part._id,
        status: "draft", approvalState: "unapproved", updatedAt: 1 }));
    },
  };
  const source = { sourceId: "t2-source", kind: "GitHub issue", label: "example/field-notes #42", repo: "example/field-notes", issueNumber: 42,
    title: T2_TEXT.sourceTitle, commentCount: 3, commentsKept: 3, cut: null, passageCount: 8, eligiblePassageCount: 7, localPathExcludedCount: 1 };
  const pricing = () => ({ latestRun: fixture.running ? { runId: "t2-run", kind: "drafts", status: "running", callsMade: 3 } : null,
    activeRun: fixture.running ? { runId: "t2-run", kind: "drafts", status: "running", callsMade: 3 } : null,
    serverNow: NOW, effectiveRunning: fixture.running, leaseUntil: fixture.running ? NOW + 300_000 : null,
    spentCents: fixture.posts.length ? 5 : 0, limitCents: 100, outlineEstimateCents: 1, draftingEstimateCents: 5,
    draftingSetUp: true, voice: { name: T2_TEXT.voice, version: 1 }, input: { tooLarge: false }, refusal: null });
  const partRow = (post: Post) => {
    const part = parts.find(part => part._id === post.sourceSlotId)!;
    return { part, partId: part.partId, post, placed: !!post.scheduledDate, saveVersion: `t2-version-${post._id}-${post.updatedAt}`,
      intent: { _id: `t2-date-${post._id}`, placement: post.scheduledDate ? "placed" : "unplaced", channelId: "linkedin", approvalState: "unapproved",
        ...(post.scheduledDate ? { scheduledDate: post.scheduledDate, scheduledTime: post.scheduledTime, timezone: post.timezone } : {}) } };
  };
  const confirmed = new Set<string>();
  const item = (post: Post) => ({ route: { kind: "brand-route" }, saveVersion: partRow(post).saveVersion, post, intent: partRow(post).intent,
    providerState: confirmed.has(post._id) ? { providerId: "buffer", status: "queued", providerPostId: "fixture-buffer" } : null,
    articlePublication: null, attemptCount: confirmed.has(post._id) ? 1 : 0, lastAttempt: null });
  const readiness = (postId: unknown) => {
    const post = fixture.posts.find(post => post._id === postId)!;
    if (confirmed.has(post._id)) return { ready: false, checks: [], recovery: {
      outcome: "scheduled", nextAction: "inspect", accountLabel: "Corvo Labs", date: post.scheduledDate,
      time: post.scheduledTime, timezone: post.timezone, attemptId: "fixture-attempt", channelId: "fixture-page",
      organizationId: "fixture-team", providerPostId: "fixture-buffer", serverTime: NOW, sentence: "Check the existing post in Buffer.",
    } };
    return { ready: true, checks: [], route: { kind: "brand-route" }, reviewed: `t2-review-${post._id}-${post.updatedAt}`, preview: { text: post.content, accountLabel: "Corvo Labs", date: post.scheduledDate, time: post.scheduledTime, timezone: post.timezone } };
  };
  const proposal = (cadence: Cadence) => {
    const existing = new Set(fixture.posts.flatMap(post => post.scheduledDate ? [post.scheduledDate] : []));
    const dates = cadenceDates(cadence, fixture.posts.filter(post => !post.scheduledDate).length, { now: NOW, taken: existing });
    let next = 0;
    return { canPlace: true, outOfOrder: false, parts: fixture.posts.map(post => ({ postId: post._id, partId: partRow(post).partId,
      seq: partRow(post).part.seq, scheduledDate: post.scheduledDate ?? dates[next++], scheduledTime: post.scheduledTime ?? cadence.time,
      timezone: post.timezone ?? cadence.timezone, status: post.scheduledDate ? "already-placed" : "proposed" })) };
  };
  return { fixture, handlers: {
    value(path, args) {
      if (path === "publishReadiness:getPublishReadiness") return readiness(args.postId);
      if (path === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (path === "voice:listForBrand") return [{ name: T2_TEXT.voice, version: 1, chosen: true }];
      if (path === "publishing:listChannels") return [{ channelId: "linkedin", routable: true, label: "LinkedIn", socialAccountLabel: "Corvo Labs" }];
      if (path === "series:list") return fixture.rows.filter(row => row.setupStep === "done");
      if (path === "seriesSetup:listInSetup") return fixture.rows.filter(row => row.setupStep !== "done");
      if (path === "series:get") return fixture.rows[0] ?? null;
      if (path === "series:entries") return { page: fixture.posts.filter(post => post.scheduledDate).map(post => ({
        kind: "sequence", sequence: partRow(post).part.seq, posts: [item(post)],
      })), isDone: true, continueCursor: "" };
      if (path === "seriesSetup:get") {
        const row = fixture.rows.find(row => row._id === args.seriesId);
        return row ? { series: row, campaignId: row.campaignId, step: row.setupStep,
          basics: { title: row.title, brandId: row.brandId, partCount: count, brandLocked: fixture.imported, partCountLocked: fixture.proposed },
          voice: { state: "chosen", name: T2_TEXT.voice, version: 1 }, account: { name: "Corvo Labs", channelId: "linkedin" }, modelActionsDisabled: false } : null;
      }
      if (path === "seriesSources:listSources") return fixture.imported ? [source] : [];
      if (path === "seriesSources:listSourcePassages") return { passages: [{ _id: "t2-passage-1", citation, text: T2_TEXT.passage,
        provenance: "Issue body by harbor-author on 2026-12-01", eligibility: { eligible: true } }], hasMore: false, nextCursor: null };
      if (path === "shapes:getCampaignShape") return { shape: { _id: "t2-outline", status: accepted ? "accepted" : "proposed", preset: "sequence", revision: 1 }, slots: parts };
      if (path === "seriesDrafting:getDraftingCost") return pricing();
      if (path === "seriesDrafting:getDrafting") return { ...pricing(), partCount: count, budgetRefusal: null, planStatus: accepted ? "accepted" : "proposed",
        canReopenUndraftedOutline: accepted && !fixture.posts.length && !fixture.running, reopenRefusal: null,
        parts: fixture.posts.map(partRow), notes: [], blocked: false };
      if (path === "seriesPlacement:listParts") return fixture.posts.map(partRow);
      if (path === "seriesPlacement:getPart") { const post = fixture.posts.find(post => post._id === args.postId); return post ? partRow(post) : null; }
      if (path === "seriesPlacement:previewCadence") return proposal(args.cadence as Cadence);
      if (path === "publishing:listCalendarItems") return fixture.posts.filter(post => post.scheduledDate).map(item);
      if (path === "publishing:getCalendarItem") { const post = fixture.posts.find(post => post._id === args.postId && post.scheduledDate); return post ? item(post) : null; }
      if (path === "publishing:getNewPostDefaults") return { editableBrandIds: ["corvo"], lastCreatedBrandId: "corvo" };
      if (path === "publishing:bufferLiveSubmissionEnabled") return { enabled: true };
      if (path === "publishing:getPostAuditTrail") return { attempts: [], auditEvents: [] };
      return null;
    },
    mutation(path, args) {
      fixture.calls.push(path);
      if (path === "seriesSetup:start") {
        count = Number(args.partCount);
        fixture.rows.push({ _id: "t2-series", campaignId: "t2-campaign", title: String(args.title), brandId: String(args.brandId), setupStep: "basics", kind: "sequence", revision: 1 });
        return "t2-series";
      }
      if (path === "seriesSetup:saveBasics") { fixture.rows[0].title = String(args.title); count = Number(args.partCount); return null; }
      if (path === "seriesSetup:setStep") { fixture.rows[0].setupStep = String(args.step); return null; }
      if (path === "seriesSources:attachSource") { fixture.imported = true; return null; }
      if (path === "shapes:updateSlot") {
        const part = parts.find(part => part._id === args.slotId)!;
        if (typeof args.title === "string") part.title = args.title;
        if (typeof args.angle === "string") part.angle = args.angle;
        return { updated: true };
      }
      if (path === "shapes:acceptShape") { accepted = true; return { ok: true }; }
      if (path === "publishing:updateContent") {
        const post = fixture.posts.find(post => post._id === args.postId)!;
        post.content = String(args.content); post.updatedAt++;
        return { changed: true, saveVersion: partRow(post).saveVersion };
      }
      if (path === "seriesPlacement:placeByCadence") {
        const cadence = args.cadence as Cadence;
        const preview = proposal(cadence);
        let placed = 0;
        for (const part of preview.parts) {
          const post = fixture.posts.find(post => post._id === part.postId)!;
          if (post.scheduledDate) continue;
          Object.assign(post, { scheduledDate: part.scheduledDate, scheduledTime: part.scheduledTime, timezone: part.timezone }); placed++;
        }
        fixture.rows[0].cadence = cadence;
        return { placed, alreadyPlaced: fixture.posts.length - placed };
      }
      throw new Error(`Unexpected T2 mutation: ${path}`);
    },
    action(path, args) {
      fixture.calls.push(path);
      if (path === "prepareForPublish:prepareForPublish") return readiness(args.postId);
      if (path === "bufferLive:confirmAndSchedule") {
        const post = fixture.posts.find(post => post._id === args.postId)!;
        if (args.reviewed !== readiness(post._id).reviewed) throw new Error("Changed review");
        confirmed.add(post._id);
        post.status = "scheduled"; post.approvalState = "approved";
        return { outcome: "scheduled", sentence: "Buffer confirmed the reviewed time and account." };
      }
      if (path === "githubSources:importIssue") return { ok: true, sourceId: source.sourceId, repo: source.repo, issueNumber: source.issueNumber,
        title: source.title, commentCount: source.commentCount, commentsKept: source.commentsKept, passageCount: source.passageCount, cut: null };
      if (path === "seriesDrafting:proposeOutline") {
        fixture.proposed = true;
        parts.forEach((part, i) => { part.title = `Harbor note ${i + 1}`; part.angle = `A useful observation for trip ${i + 1}.`; part.excerptCitations = [citation]; });
        return { ok: true, runId: "t2-outline-run" };
      }
      if (path === "seriesDrafting:draftParts") { fixture.running = true; return { ok: true, runId: "t2-run" }; }
      throw new Error(`Unexpected T2 action: ${path}`);
    },
  } };
});
