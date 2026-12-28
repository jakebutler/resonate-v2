import { feedAnswer } from "../../../lib/feed/answer";
import { feedState, type FeedNeed, type FeedStatus } from "../../../lib/feed/classify";
import { feedWeeks, MOST_DATES, type FeedCadence } from "../../../lib/feed/schedule";
import { nearElsewhere, orderCandidates, restHold, suggestForDays, type Candidate, type Promotion } from "../../../lib/feed/suggest";
import { scheduleToUtcIso } from "../../../lib/schedules";
import { SyncMutationFailure } from "../mockConvexSync";
import { effectiveLimit } from "../../../lib/queueCapacity";
import { registerSyncFixture } from "./registry";

/** A Monday morning in Los Angeles. */
export const QUEUE_NOW = Date.parse("2035-02-05T17:00:00Z");
const DAY = 86_400_000;
const zone = "America/Los_Angeles";
const at = (day: string, time = "09:00") => Date.parse(scheduleToUtcIso({ scheduledDate: day, scheduledTime: time, timezone: zone }));

type Post = {
  id: string; title: string; content: string; status: FeedStatus; need: FeedNeed | null; at: number | null;
  article?: string; approved?: boolean; series?: { id: string; title: string; kind: "article" | "sequence"; order: number }[];
  url?: string; impressions?: number; asks?: string; receipt?: string; previous?: Pick<Post, "status" | "need" | "at">;
  /** Why a confirmed post cannot go, and what changed since it was confirmed. */
  hold?: string; changed?: string[];
  archivedAt?: number;
  images?: Picture[];
  /** Another post about the article is close to its date. */
  tooClose?: { at: number; within: string; account?: string };
};
/** Its file is invented by the test that opens it. Null when it is gone from the server. */
export type Picture = { file: string | null; alt?: string; decorative?: boolean; width: number; height: number };
const marking = (args: Record<string, unknown>) => args.brandId === "personal";
type Published = { id: string; text: string; at: number; url: string; impressions: number; article?: string };
export type QueueFeedFixture = {
  calls: { path: string; args: Record<string, unknown> }[];
  posts: Post[];
  history: Published[];
  cadence: FeedCadence & { saved: boolean };
  /** `allowed` is what Buffer takes, `ownLimit` the most the owner wants there. */
  buffer: { used: number; allowed: number; ownLimit: number | null; topUps: boolean };
  role: "editor" | "viewer";
  sendable: boolean;
  linkAgain: boolean;
  complete: boolean;
  /** What the last look counted, for the number in the menu, and whether something changed since. */
  counted: number; countOld: boolean;
  emails: { ready: boolean; on: boolean; address: string | null; sentAt: number | null; problem: string | null };
  /** Holds back the answer to a draft that is being written. */
  writing?: Promise<void>;
  /** What the server remembers of the drafts that were ordered. */
  orders: Record<string, unknown>[];
  /** Why nothing can be written now. */
  noWriting: string | null;
  /** The articles the owner marked for the personal profile, and what the company page posts about them. */
  marked: string[];
  elsewhere: { articleId: string; at: number; ids: string[] }[];
  refuse?: { message: string; postId?: string };
  /** The page is published a few minutes before the server that knows about images. */
  olderServer?: boolean;
  push: () => void;
};

const tides = { id: "tide-series", title: "Reading the tide", kind: "sequence" as const };
const words = (topic: string) => `${topic}.\n\nWe changed one thing at the harbor this winter and wrote down what happened, week by week.\n\nThe short version: small habits beat big plans.`;
export const queuePosts = (): Post[] => [
  { id: "live-1", title: "Why we log every tide", content: words("Why we log every tide"), status: "live", need: null, at: at("2035-02-01"), url: "https://www.linkedin.com/feed/update/urn:li:share:1", impressions: 1204, article: "logbook" },
  { id: "queued-1", title: "The logbook that saved a season", content: words("The logbook that saved a season"), status: "in-buffer", need: null, at: at("2035-02-06"), article: "logbook" },
  { id: "part-1", title: "Reading the tide, part 1: what the numbers hide", content: words("What the numbers hide"), status: "not-confirmed", need: "send", at: at("2035-02-07"), approved: true, series: [{ ...tides, order: 1 }] },
  { id: "part-2", title: "Reading the tide, part 2: the wind changes everything", content: words("The wind changes everything"), status: "not-confirmed", need: "approve", at: at("2035-02-08"), series: [{ ...tides, order: 2 }] },
  { id: "missed-1", title: "Three questions before you leave the dock", content: words("Three questions before you leave the dock"), status: "missed", need: "new-date", at: at("2034-11-14"), article: "dock", approved: true },
  { id: "missed-2", title: "What a quiet harbor taught us about planning", content: words("What a quiet harbor taught us about planning"), status: "missed", need: "new-date", at: at("2034-11-21"), article: "quiet", approved: true },
  { id: "missed-3", title: "The checklist nobody reads, and the one they do", content: words("The checklist nobody reads"), status: "missed", need: "new-date", at: at("2034-12-05"), article: "checklist", approved: true },
  { id: "draft-1", title: "A note on borrowed boats", content: words("A note on borrowed boats"), status: "draft", need: "date", at: null },
];
const articles: Record<string, string> = {
  logbook: "How we keep a harbor logbook", dock: "Before you leave the dock", quiet: "A quiet harbor", checklist: "Checklists people use",
  gulls: "What the gulls know about the weather", winter: "The harbor in winter, measured",
};

/** The page's own data, worked out by the same rules the server uses, from invented posts. */
registerSyncFixture<QueueFeedFixture>("queue-feed", async (page) => {
  await page.clock.install({ time: new Date(QUEUE_NOW) });
  const fixture: QueueFeedFixture = {
    calls: [],
    posts: queuePosts(),
    history: [
      { id: "found-1", text: "Low tide at dawn. Nobody else was out, and that was the point.", at: at("2035-01-30", "07:40"), url: "https://www.linkedin.com/feed/update/urn:li:share:11", impressions: 862 },
      { id: "found-2", text: "We opened the new pontoon today. Come and see it.", at: at("2035-01-24", "12:05"), url: "https://www.linkedin.com/feed/update/urn:li:share:12", impressions: 2310 },
    ],
    cadence: { perWeek: 3, weekdays: [2, 3, 4], time: "09:00", timezone: zone, saved: true },
    buffer: { used: 1, allowed: 10, ownLimit: null, topUps: true },
    role: "editor", sendable: true, linkAgain: false, complete: true, counted: 9, countOld: false,
    noWriting: null, marked: [], elsewhere: [],
    orders: [],
    emails: { ready: true, on: false, address: null, sentAt: null, problem: null },
    push: () => {},
  };
  const article = (key?: string) => (key ? { id: key, title: articles[key], live: true } : null);
  const row = (post: Post) => ({
    kind: "post", id: post.id, title: post.title, excerpt: post.content.replace(/\s+/g, " ").slice(0, 200), status: post.status,
    need: post.need, at: post.at, approved: Boolean(post.approved), article: article(post.article), series: post.series ?? [],
    url: post.url ?? null, impressions: post.impressions ?? null, question: post.asks ?? null, noTime: post.need === "time", version: `${post.id}:${post.at}`,
    hold: post.hold ?? null, changed: post.changed ?? null,
    canMove: fixture.role === "editor" && ["missed", "draft", "not-confirmed", "confirmed"].includes(post.status) && !post.asks,
  });
  const foundRow = (found: Published) => ({
    kind: "linkedin", id: found.id, title: found.text.split(". ")[0], excerpt: found.text, status: "live", need: null, at: found.at,
    article: article(found.article), url: found.url, impressions: found.impressions,
  });
  const shown = () => fixture.posts.filter((post) => post.status !== "hidden" && !post.archivedAt);
  const overview = (args: Record<string, unknown>) => {
    const items = [...shown().map(row), ...fixture.history.map(foundRow)].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
    const weeks = feedWeeks({
      cadence: fixture.cadence, now: QUEUE_NOW, weeks: Number(args.weeks ?? 3),
      items: [
        ...shown().flatMap((post) => { const state = feedState(post); return state ? [{ id: post.id, at: post.at!, state }] : []; }),
        ...fixture.history.map((found) => ({ id: found.id, at: found.at, state: "covered" as const })),
      ],
    });
    const own = shown().flatMap((post) =>
      post.article && post.at !== null && !["missed", "draft"].includes(post.status) ? [{ articleId: post.article, at: post.at }] : []);
    const promotions: Promotion[] = [...own, ...(marking(args) ? fixture.elsewhere.map((there) => ({ ...there, elsewhere: true })) : [])];
    const candidates = orderCandidates(shown().filter((post) => ["missed", "draft"].includes(post.status) && !post.asks).map((post): Candidate => ({
      id: post.id, kind: post.status === "missed" ? "missed" : "undated", articleIds: post.article ? [post.article] : [],
      approved: Boolean(post.approved), at: post.at ?? QUEUE_NOW - DAY,
    })), promotions, QUEUE_NOW).map((candidate) => ({ ...candidate, hold: null }));
    const openAt = weeks.flatMap((week) => week.days.flatMap((day) => (day.at === null ? [] : [day.at]))).slice(0, MOST_DATES);
    const toWrite = Object.entries(articles).filter(([id]) => !marking(args) || fixture.marked.includes(id)).map(([id, title], index) => {
      const candidate: Candidate = { id, kind: "promote", articleIds: [id], approved: true, at: at("2034-10-01") + index * DAY };
      const before = own.filter(({ articleId }) => articleId === id).map((p) => p.at);
      const fits = (near: Promotion[]) => openAt.filter((day) => restHold(candidate, day, near) === null);
      const days = fits(promotions);
      return {
        candidate, id, title, lastAt: before.length ? Math.max(...before) : null,
        waiting: candidates.filter(({ articleIds }) => articleIds.includes(id)).length, days, together: fits(own).filter((day) => !days.includes(day)).map((day) => ({ at: day, posts: nearElsewhere(candidate, day, promotions).map((post) => ({ id: post.ids![0], at: post.at })) })),
      };
    });
    const all = suggestForDays({ openAt, promotions, now: QUEUE_NOW, candidates: [
      ...candidates.filter((c) => c.approved || c.kind === "missed"),
      ...orderCandidates(toWrite.filter(({ waiting }) => !waiting).map(({ candidate }) => candidate), promotions, QUEUE_NOW),
    ] });
    return {
      now: QUEUE_NOW, accountName: args.brandId === "personal" ? "Robin Harbor" : "Harbor team", linked: true,
      archived: fixture.posts.filter((post) => post.archivedAt).map(({ id, title }) => ({ id, title })),
      linkAgain: fixture.linkAgain, complete: fixture.complete, sendable: fixture.sendable, canEdit: fixture.role === "editor",
      cadence: fixture.cadence, weeks, items, candidates,
      answer: feedAnswer({ now: QUEUE_NOW, items: items as never, weeks, sendable: fixture.sendable }),
      suggestions: all.filter(({ kind }) => kind !== "promote"), writing: all.filter(({ kind }) => kind === "promote"),
      marks: marking(args) ? Object.entries(articles).map(([id, title]) => ({ id, title, marked: fixture.marked.includes(id) })) : null,
      articles: fixture.role === "viewer" ? [] : toWrite.map(({ candidate, ...article }) => ({ ...article, id: candidate.id })),
      buffer: fixture.sendable ? { identity: "harbor-org:harbor-page", ...fixture.buffer, limit: places(), checkedAt: QUEUE_NOW - 12 * 60_000, certain: true } : null,
    };
  };
  const imagesOf = (post: Post) => {
    const list = (post.images ?? []).map(({ file, alt, decorative = false, width, height }, index) => ({
      id: `${post.id}-image-${index + 1}`, fileName: file ?? "gone.png", altText: alt ?? null, decorative, width, height, url: file && `https://files.example.com/${file}`,
    }));
    if (fixture.role === "viewer") return { count: list.length, problem: null, list: null };
    return { count: list.length, list, problem: list.some(({ url }) => !url) ? "Check that each image is still stored and within the image limits."
      : list.some(({ altText, decorative }) => !altText && !decorative) ? "Describe each image or mark it decorative." : null };
  };
  const detail = (id: string) => {
    const post = fixture.posts.find((p) => p.id === id);
    const found = fixture.history.find((f) => f.id === id);
    if (!post && !found) return null;
    const other = post?.asks ? fixture.posts.find((p) => p.id === post.asks) : undefined;
    const asked = other ? { id: other.id, text: other.content, at: other.at, url: other.url ?? null, impressions: null }
      : fixture.history.find((f) => f.id === post?.asks);
    const key = post?.article ?? found?.article;
    return {
      ...(post ? { ...row(post), ...(post.archivedAt ? { status: "hidden", need: null, canMove: false } : {}) } : foundRow(found!)),
      ...(fixture.olderServer ? {} : { images: post ? imagesOf(post) : null, tooClose: post && !post.archivedAt ? post.tooClose ?? null : null }),
      archivedAt: post?.archivedAt ?? null,
      canArchive: Boolean(post) && fixture.role === "editor" && !post!.archivedAt && !post!.receipt && !post!.series && ["missed", "draft", "not-confirmed", "confirmed", "failed"].includes(post!.status),
      question: asked ? { id: asked.id, text: asked.text, at: asked.at, url: asked.url, impressions: asked.impressions, seen: `${id}+${asked.id}`, from: other?.title ?? null, coming: other?.status === "in-buffer" } : null,
      seen: post ? `seen:${id}` : null, version: post ? `${post.id}:${post.at}` : null, timezone: fixture.cadence.timezone,
      canEdit: fixture.role === "editor", text: post ? `${post.content}${fixture.sendable ? "\n\n#Harbor" : ""}` : found!.text,
      firstComment: null, written: post?.id.startsWith("written") ?? false, receipt: post?.receipt ?? null, articleUrl: key ? `https://example.com/${key}` : null,
      others: key ? shown().filter((p) => p.article === key && p.id !== id).map(row) : [],
    };
  };
  const find = (id: unknown) => fixture.posts.find((post) => post.id === id)!;
  return { fixture, handlers: {
    connect(send) { fixture.push = send; },
    onQuery: (path, args) => { if (["feed:overview", "linkedInHistory:published"].includes(path)) fixture.calls.push({ path, args }); },
    value(path, args) {
      if (path === "publishing:listBrands") return [{ brandId: "corvo", name: "Harbor" }, { brandId: "personal", name: "Personal" }];
      if (path === "feed:overview") return overview(args);
      if (path === "feedWatch:waiting") return [{ brandId: "corvo", waiting: fixture.counted, old: fixture.countOld }];
      if (path === "feedWatch:settings") return fixture.emails;
      if (path === "feed:detail") return detail(String(args.id));
      if (path === "articlePosts:orders") return fixture.orders;
      if (path === "articlePosts:options") return {
        refusal: fixture.noWriting,
        sections: [["The first storm", false], ["What the log missed", false], ["A quiet week", false], ["Who read it", false], ["The new pier", false], ["Why we log at all", true]].map(([heading, told], index) => ({
          key: `${index + 1}:${heading}`, heading, told, excerpt: "We wrote down what we saw at the end of the pier, every morning before the boats went out, and compared it with the plan we had made in the fall.",
        })),
        newer: args.articleId === "logbook" ? [{ id: "winter", title: articles.winter }] : [],
        ideas: [{ id: "idea-1", title: "The harbor master still uses paper" }, { id: "idea-2", title: "Ask the crew what they skip" }],
        cost: { estimate: 8, used: 16, limit: 100 },
      };
      if (["series:list", "publishing:listCalendarItems"].includes(path)) return [];
      if (path === "linkedInHistory:published")
        return { partial: false, posts: fixture.history.filter((f) => f.at >= Number(args.from) && f.at < Number(args.to)).map((f) => ({
          id: f.id, brandId: "corvo", text: f.text, sentAt: f.at, url: f.url, impressions: f.impressions,
        })) };
      if (path === "accessGrants:myGrants") return { settingReadable: true, grants: [{ capability: "voice:edit", scope: "corvo" }] };
      if (path === "voice:listForBrand") return [{ profileId: "voice", brandId: "corvo", name: "Harbor notes", version: 3, savedAt: QUEUE_NOW, savedBy: "writer", chosen: true }];
      if (path === "linkedInHistory:status")
        return { channelName: "Harbor team", kind: "page", running: false, completeAt: QUEUE_NOW - 5 * 3_600_000, problem: null };
      if (path === "publishReadiness:getPublishReadiness")
        return readiness(find(args.postId));
      return null;
    },
    action(path, args) {
      fixture.calls.push({ path, args });
      if (path === "prepareForPublish:prepareForPublish")
        return readiness(find(args.postId));
      if (path === "bufferLive:confirmAndSchedule") {
        Object.assign(find(args.postId), { status: "in-buffer", need: null });
        fixture.buffer.used++;
        return { outcome: "scheduled", sentence: "Scheduled." };
      }
      if (path === "bufferLive:refreshCapacity") return {};
      if (path === "articlePosts:write") {
        const save = () => {
          if (fixture.refuse) throw new SyncMutationFailure("refused", { code: "FEED_REFUSED", ...fixture.refuse } as { code: string });
          const id = `written-${fixture.posts.length}`;
          const day = args.day as string | undefined;
          fixture.posts = [...fixture.posts, {
            id, title: "Nobody read the log until the storm", content: `${words("Nobody read the log until the storm")}\n\nhttps://example.com/${args.articleId}`, article: String(args.articleId),
            ...(day ? { status: "not-confirmed" as const, need: "approve" as const, at: at(day) } : { status: "draft" as const, need: "date" as const, at: null }),
          }];
          return { postId: id, dated: Boolean(day) };
        };
        return fixture.writing ? fixture.writing.then(save) : save();
      }
      if (path === "linkedInImport:importNow") return { ok: true, added: 0 };
      throw new Error(`Unexpected action: ${path}`);
    },
    mutation(path, args) {
      fixture.calls.push({ path, args });
      if (fixture.refuse) throw new SyncMutationFailure("refused", { code: "FEED_REFUSED", ...fixture.refuse } as { code: string });
      if (path === "feed:markArticle") {
        fixture.marked = [...fixture.marked.filter((id) => id !== args.articleId), ...(args.marked ? [String(args.articleId)] : [])];
        return null;
      }
      if (path === "feed:acceptDates") {
        const moves = args.moves as { postId: string; scheduledDate: string; scheduledTime: string }[];
        for (const move of moves) {
          const post = find(move.postId);
          Object.assign(post, { changed: post.status === "confirmed" ? ["time"] : undefined, hold: undefined, status: "not-confirmed", need: post.approved ? "send" : "approve", at: at(move.scheduledDate, move.scheduledTime) });
        }
        return { moved: moves.length };
      }
      if (path === "feed:markPosted") {
        const post = find(args.postId);
        const found = fixture.history.find((f) => f.id === args.publishedId);
        const previous = { status: post.status, need: post.need, at: post.at };
        Object.assign(post, { previous, status: "live", need: null, at: found?.at ?? args.at, url: found?.url ?? args.url, asks: undefined, receipt: `mark:${post.id}` });
        fixture.history = fixture.history.filter((f) => f !== found);
        return null;
      }
      if (path === "feed:undoPosted") { const post = find(args.postId); Object.assign(post, post.previous, { receipt: undefined, url: undefined }); return null; }
      if (path === "feed:keepSeparate") {
        const post = find(args.postId);
        Object.assign(post, { asks: undefined, need: post.status === "missed" ? "new-date" : post.status === "draft" ? "date" : "send" });
        return null;
      }
      if (path === "articlePosts:close") { fixture.orders = fixture.orders.filter((order) => (order.args as { requestId: string }).requestId !== args.requestId); return null; }
      if (path === "feedWatch:count") { Object.assign(fixture, { counted: overview(args).answer.counts.waiting, countOld: false }); return null; }
      if (path === "postArchive:archive" || path === "postArchive:restore") {
        Object.assign(find(args.postId), { archivedAt: path === "postArchive:archive" ? QUEUE_NOW : undefined });
        fixture.countOld = true;
        return null;
      }
      if (path === "feedWatch:saveSettings") {
        fixture.emails = { ...fixture.emails, on: Boolean(args.on), address: args.on ? String(args.address) : fixture.emails.address };
        return null;
      }
      if (path === "feed:saveCadence") { fixture.cadence = { ...(args.cadence as FeedCadence), saved: true }; return null; }
      if (path === "queuePlanning:confirmConstraint") { fixture.buffer.ownLimit = Number(args.channelLimit); return null; }
      if (path === "sendConfirmations:confirm") {
        Object.assign(find(args.postId), { status: "confirmed", need: null, approved: true, changed: undefined });
        return { outcome: "waiting", sentence: "Confirmed." };
      }
      if (path === "sendConfirmations:takeBack") {
        Object.assign(find(args.postId), { status: "not-confirmed", need: "send", hold: undefined });
        return { sentence: "Taken back. It will not go out until you confirm it again." };
      }
      throw new Error(`Unexpected mutation: ${path}`);
    },
  } };
  function places() { return effectiveLimit(fixture.buffer.allowed, fixture.buffer.ownLimit ?? undefined)!; }
  /** With a limit of 0 nothing can be sent. Without a free place a post can only be confirmed ahead. */
  function readiness(post: Post) {
    const base = { route: { kind: "brand-route" }, preview: reviewPreview(post), reviewed: "review-1" };
    if (places() === 0) return { route: base.route, ready: false, checks: [{
      id: "plan-limit", result: "fail", sentence: "The limit for this account is set to 0, so Resonate sends nothing.", fix: { kind: "action", target: "queuePlanning.confirmConstraint" },
    }] };
    if (fixture.buffer.used < places()) return { ...base, ready: true, checks: [] };
    return { ...base, ready: false, ...(fixture.buffer.topUps && { waits: true, confirmed: post.status === "confirmed" }), checks: [{
      id: "capacity", result: "fail", sentence: "All queue space is used or reserved.", fix: { kind: "action", target: "bufferLive.refreshPostCapacity" },
    }] };
  }
  function reviewPreview(post: Post) {
    const local = new Date(post.at! - 8 * 3_600_000).toISOString();
    return { text: `${post.content}\n\n#Harbor`, accountLabel: "Harbor team", date: local.slice(0, 10), time: local.slice(11, 16), timezone: zone };
  }
});
