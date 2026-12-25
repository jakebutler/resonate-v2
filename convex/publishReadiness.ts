import { archiveHold, ARCHIVED_MESSAGE } from "./seriesArchive";
import { cachedAsset, inspectMedia, mediaIdentity, mediaRows, scheduleMedia } from "./bufferMedia";
import { corvoWritingIssue } from "../lib/corvoWriting";
import type { PublishRecovery } from "../lib/publishRecovery";
import { v } from "convex/values";
import { submissionChecks } from "../lib/approvalGate";
import { exactScheduleHold } from "../lib/articleContracts";
import { destinationHold, firstCommentHold, type BufferDestination } from "../lib/bufferContracts";
import { findUnpublishable } from "../lib/publishableText";
import { routeRefusal, type BrandRoute, type PublishRoute } from "../lib/publishRoute";
import { linkedInPayload } from "../lib/socialPayload";
import type { Id } from "./_generated/dataModel";
import { internalQuery, query, type QueryCtx } from "./_generated/server";
import { companionArticleHold } from "./articleDependencies";
import { earlierSend } from "./bufferAttempts";
import { readBufferControl } from "./bufferDelivery";
import { readPublishRoute } from "./bufferDestinations";
import { bufferLiveChecks, bufferWaitUntil, liveRefusals } from "./bufferLiveChecks";
import {
  accountReviewCurrent,
  bufferAccess,
  bufferChannelHold,
  bufferSubmissionFacts,
  bufferTextReason,
  savedScheduleHold,
} from "./bufferSubmissionChecks";
import { requireUserId } from "./campaignAccess";
import { latestIntent, UNPLACED_MESSAGE } from "./intentPlacement";
import { confirmationFor, confirmationState, confirmedVersion, waitProblem } from "./confirmationModel";
import { publicationHold, publicationHoldMessage, type Comparison } from "./publicationHold";
import { buildReviewed } from "./publishReview";
import { dispatchCapacity } from "./queueDispatch";

type CheckId =
  | "live-switches"
  | "credentials"
  | "access"
  | "channel"
  | "route"
  | "saved-version"
  | "time"
  | "media"
  | "text"
  | "account"
  | "first-comment"
  | "capacity"
  | "plan-limit"
  | "article"
  | "earlier-send"
  | "already-published"
  | "in-buffer"
  | "service-wait"
  | "approval"
  | "account-review";

type Fix = {
  kind: "action" | "field" | "connections" | "wait" | "setting";
  target: string;
  alternatives?: string[];
  until?: number;
};
export type ReadinessCheck = {
  id: CheckId;
  result: "pass" | "fail" | "unknown" | "confirmed-by-review";
  sentence: string;
  fix?: Fix;
};
/** Without the name of the channel: anyone can join a brand, and nobody needs it on the page. */
type ShownRoute = Exclude<PublishRoute, BrandRoute> | Omit<BrandRoute, "channelName">;
export type PublishReadiness = {
  recovery?: PublishRecovery;
  ready: boolean;
  /** A full queue is the only thing in the way, and the post can wait for a free place. */
  waits?: boolean;
  /** The owner confirmed exactly this already, and it waits. It can still do so when a place has just come free. */
  confirmed?: boolean;
  route: ShownRoute;
  checks: ReadinessCheck[];
  preview?: {
    text: string;
    media?: Array<{
      id: Id<"postMedia">;
      fileName: string;
      altText?: string;
      decorative: boolean;
      width: number;
      height: number;
      thumbnailUrl: string;
    }>;
    firstComment?: string;
    accountLabel: string;
    date: string;
    time: string;
    timezone: string;
  };
  reviewed?: string;
};

const connections: Fix = { kind: "connections", target: "Connections" };
const action = (target: string, alternatives?: string[]): Fix => ({
  kind: "action",
  target,
  ...(alternatives ? { alternatives } : {}),
});
const field = (target: string): Fix => ({ kind: "field", target });
const refreshAccount = action("bufferLive.refreshPostDestination");
const refreshCapacity = action("bufferLive.refreshPostCapacity");
const pass = (id: CheckId, sentence: string): ReadinessCheck => ({ id, result: "pass", sentence });
const fail = (id: CheckId, sentence: string, fix: Fix): ReadinessCheck => ({
  id,
  result: "fail",
  sentence,
  fix,
});
const unknown = (id: CheckId, sentence: string, fix: Fix): ReadinessCheck => ({
  id,
  result: "unknown",
  sentence,
  fix,
});

function liveChecks(): ReadinessCheck[] {
  const { live, validation, credentials } = bufferLiveChecks();
  const switches = [
    ...(!live ? [{ name: "BUFFER_LIVE_SUBMISSION", reason: liveRefusals.live }] : []),
    ...(!validation
      ? [{ name: "LIVE_PROVIDER_VALIDATION_APPROVED", reason: liveRefusals.validation }]
      : []),
  ];
  return [
    switches.length
      ? fail("live-switches", switches.map((s) => s.reason).join(" "), {
          kind: "setting",
          target: switches[0].name,
          ...(switches.length > 1 ? { alternatives: [switches[1].name] } : {}),
        })
      : pass("live-switches", "Live sending is on and approved."),
    credentials
      ? pass("credentials", "The Buffer key is set.")
      : fail("credentials", liveRefusals.credentials, { kind: "setting", target: "BUFFER_API_KEY" }),
  ];
}

function accountCheck(account?: BufferDestination, error?: string): ReadinessCheck {
  if (error === "identity-mismatch")
    return fail("account", "The account in Buffer differs from the saved account.", refreshAccount);
  if (error)
    return unknown("account", "The last account check did not finish successfully.", refreshAccount);
  const reason = destinationHold(account, false);
  if (!reason) return pass("account", "Buffer verified the account.");
  if (!account) return unknown("account", "The account has not been checked.", refreshAccount);
  if (reason === "Destination verification is stale; refresh Connections.")
    return fail("account", "The account check is out of date.", refreshAccount);
  if (!account.flagsVerified)
    return unknown("account", "Buffer did not report the account’s connection status.", refreshAccount);
  if (account.disconnected)
    return fail("account", "The account is disconnected in Buffer.", connections);
  if (account.locked) return fail("account", "The account is locked in Buffer.", connections);
  if (account.queuePaused) return fail("account", "The queue is paused in Buffer.", connections);
  return unknown("account", "The account could not be verified.", refreshAccount);
}

function commentCheck(account?: BufferDestination): ReadinessCheck {
  const fix = action("bufferDestinations.confirmFirstComment", [
    "bufferLive.refreshPostDestination",
    "bufferDestinations.bodyLinkAlternative",
  ]);
  const support = account?.firstComment;
  if (!support || support.value === "unknown")
    return unknown(
      "first-comment",
      "First-comment support is unknown. Confirm it with a note or put the link in the text.",
      fix,
    );
  if (!firstCommentHold(support)) return pass("first-comment", "The account supports first comments.");
  return fail(
    "first-comment",
    support.value === "unsupported"
      ? "This account does not support first comments. Put the link in the text."
      : "The first-comment check is out of date. Check again or confirm support with a note.",
    fix,
  );
}

function capacityCheck(
  allocation: Awaited<ReturnType<typeof dispatchCapacity>>,
  account: ReadinessCheck,
  time: string | null,
): ReadinessCheck {
  if (account.result !== "pass")
    return unknown("capacity", "Not checked, because the account check did not pass.", refreshCapacity);
  const { reason, capacity } = allocation;
  if (capacity.constraint?.channelLimit === 0)
    return fail(
      "plan-limit",
      "The limit for this account is set to 0, so Resonate sends nothing.",
      action("queuePlanning.confirmConstraint"),
    );
  if (!reason) return pass("capacity", "The queue has space.");
  if (reason === time) {
    return capacity.constraint?.dailyLimit === undefined
      ? pass("capacity", "The queue has space.")
      : unknown("capacity", "Choose a time to check the daily limit.", field("scheduledTime"));
  }
  switch (reason) {
    case "Queue capacity is full or retained for launch reservations.":
      return fail("capacity", "All queue space is used or reserved.", refreshCapacity);
    case "Confirmed daily posting ceiling is full or reserved for this exact date.":
      return fail("capacity", "All posts for this date are booked or reserved.", field("scheduledDate"));
    case "Capacity has not been checked.":
      return unknown("capacity", "Queue space has not been checked.", refreshCapacity);
    case "Capacity observation is stale; refresh before review.":
      return unknown("capacity", "The queue check is out of date.", refreshCapacity);
    case "Verify the organization queue ceiling.":
      return unknown(
        "capacity",
        "Buffer did not report the organisation’s queue limit.",
        refreshCapacity,
      );
    case "Provider pagination is incomplete; capacity is unknown.":
      return unknown("capacity", "The queue check was incomplete.", refreshCapacity);
    default:
      return unknown(
        "capacity",
        "There is not enough information to check the daily limit.",
        refreshCapacity,
      );
  }
}

function articleCheck(reason: string | null): ReadinessCheck {
  const refresh = action("articlePublication.refresh");
  if (!reason) return pass("article", "The linked article is live.");
  if (reason === "This post's place in its series could not be confirmed. Open the series to repair it.")
    return unknown("article", reason, field("series"));
  if (reason.startsWith("Parent article") || reason.startsWith("Link the series"))
    return fail(
      "article",
      "Link this post to an article you can access.",
      action("articleDependencies.link"),
    );
  if (reason.startsWith("Review the current") || reason.startsWith("Resolve the final"))
    return fail(
      "article",
      "Review the article link in this post.",
      action("articleDependencies.applyLink"),
    );
  if (reason === "Article publication evidence is stale; check it again.")
    return fail("article", "The article check is out of date.", refresh);
  if (reason === "Article version changed; verify the current article.")
    return fail("article", "The article has changed since the last check.", refresh);
  if (/^Article PR is (open|draft|closed)\.$/.test(reason))
    return fail("article", "The article’s pull request has not been merged.", refresh);
  // Publication evidence can include arbitrary service errors. Never display them.
  return unknown("article", "The article could not be verified as live.", refresh);
}

function earlierCheck(earlier: Awaited<ReturnType<typeof earlierSend>>): ReadinessCheck {
  const fix = action("bufferLive.refreshStatus");
  if (earlier.overflow)
    return unknown("earlier-send", "The full sending history could not be checked.", fix);
  if (earlier.prior?.startsWith("Check the earlier send"))
    return fail("earlier-send", earlier.prior, { kind: "field", target: "status" });
  if (earlier.prior)
    return fail(
      "earlier-send",
      earlier.prior.startsWith("An accepted")
        ? "Buffer already accepted this post. Check its status."
        : "An earlier send is in progress or its outcome is uncertain.",
      fix,
    );
  if (earlier.active) return fail("earlier-send", "Another send is in progress.", fix);
  if (earlier.duplicate)
    return fail(
      "earlier-send",
      earlier.duplicate.startsWith("No previous")
        ? "There is no earlier send to retry."
        : "This version has already been tried. Check its status before sending again.",
      fix,
    );
  return pass("earlier-send", "No earlier send prevents scheduling.");
}

export async function readPublishReadiness(
  ctx: QueryCtx,
  postId: Id<"v2Posts">,
  retry = false,
  userId?: string,
  comparison?: Comparison,
): Promise<PublishReadiness> {
  const person = userId ?? (await requireUserId(ctx));
  const { post, reason: access } = await bufferAccess(ctx, person, postId);
  if (!post) throw new Error("Post not found");
  const { route, row, foreign } = await readPublishRoute(ctx, post);
  const { destinationIdentity } = route.kind === "brand-route" ? route : {};
  const shown: ShownRoute = route.kind !== "brand-route" ? route : {
    kind: route.kind, brandId: route.brandId, routable: route.routable && !foreign, ...(destinationIdentity ? { destinationIdentity } : {}),
  };
  const archived = await archiveHold(ctx, post);
  if (archived)
    return {ready:false, route: shown, checks:[fail("access", archived, action(archived === ARCHIVED_MESSAGE ? "series.restore" : "postArchive.restore"))]};
  const intent = await latestIntent(ctx, postId);
  const routable = route.kind === "brand-route" && route.routable && !foreign;
  const gate = intent ? submissionChecks(bufferSubmissionFacts(post, intent, routable)) : null;
  const rows = access ? [] : await mediaRows(ctx, post);
  const media = !access && (rows.length || post.mediaVersion !== undefined)
    ? await inspectMedia(ctx, post, rows) : undefined;
  const approvalCurrent = intent?.approvedMediaVersion === post.mediaVersion &&
    post.approvedMediaVersion === post.mediaVersion && gate && !gate.approval && !gate.version && post.approvalState === "approved";
  // The title is checked for editorial approval but is never sent to Buffer.
  const titleIssue = corvoWritingIssue(post.brandId, post.title);
  const titleBlocked = !approvalCurrent && (findUnpublishable(post.title).length > 0 || titleIssue?.blocks);
  const schedule = savedScheduleHold(post, intent);
  const time = exactScheduleHold(post);
  const text = linkedInPayload(post.content, post.platformSettings);
  const firstComment = post.linkedinFirstComment?.trim() || undefined;
  const language = corvoWritingIssue(post.brandId, text, firstComment);
  const textReason = bufferTextReason(text, firstComment) ?? (language?.blocks ? language.message : null);
  const account = accountCheck(row?.destination, row?.error);
  const allocation = await dispatchCapacity(ctx, post);
  const { capacity } = allocation;
  const article = await companionArticleHold(ctx, post);
  const earlier = await earlierSend(ctx, postId, intent, retry, { reviewed: !retry, viewer: !!access });
  const recovery = earlier.recovery;
  const published = access ? null : await publicationHold(ctx, post, comparison);
  const until = bufferWaitUntil(await readBufferControl(ctx));
  const checks: ReadinessCheck[] = [
    ...liveChecks(),
    access
      ? fail("access", "You need editor access to schedule this post.", connections)
      : pass("access", "You can schedule posts for this brand."),
    bufferChannelHold(post)
      ? fail("channel", "Only LinkedIn posts can be scheduled here.", field("channelId"))
      : pass("channel", "This is a LinkedIn post."),
    routable
      ? pass("route", "The brand has a LinkedIn account set up.")
      : fail(
          "route",
          route.kind === "account"
            ? routeRefusal(route)
            : route.kind === "brand-route"
              ? "Sending to LinkedIn is unavailable for this brand."
              : "There is no account set up for sending this post.",
          connections,
        ),
    schedule
      ? fail(
          "saved-version",
          intent
            ? "The saved date, time or timezone differs from the schedule."
            : "This post has no saved schedule.",
          action("publishing.reschedule"),
        )
      : pass("saved-version", "The post and its schedule agree."),
    intent?.placement === "unplaced"
      ? fail("time", UNPLACED_MESSAGE, action("seriesPlacement.placeSequence"))
      : time || gate?.date
        ? fail(
            "time",
            time === "Scheduled time has passed; explicitly review a new date."
              ? "The scheduled time has passed."
              : "Choose an exact future date, time and timezone.",
            field(!post.scheduledDate ? "scheduledDate" : "scheduledTime"),
          )
        : pass("time", "The scheduled time is in the future."),
    textReason
      ? fail(
          "text",
          text.trim() ? textReason : "Enter text for this post.",
          field(
            firstComment && (findUnpublishable(firstComment).length || corvoWritingIssue(post.brandId, firstComment)?.blocks) ? "linkedinFirstComment" : "content",
          ),
        )
      : titleBlocked
        ? fail(
            "text",
            titleIssue?.blocks ? titleIssue.message : "Remove unfinished or private details from the title before approval.",
            field("title"),
          )
        : pass("text", "The text is ready."),
    ...(media ? [media.reason || retry
      ? fail("media", retry ? scheduleMedia : media.reason!, field("media"))
      : pass("media", "The images are ready.")] : []),
    account,
    ...(firstComment ? [commentCheck(row?.destination)] : []),
    capacityCheck(allocation, account, time),
    ...(post.companionLink || article ? [articleCheck(article)] : []),
    earlierCheck(earlier),
    ...(published?.code === "in-buffer" ? [fail("in-buffer", published.sentence, refreshCapacity)] : published ? [fail(
      "already-published",
      published.code === "asked" ? "This looks like a post that is already out or on its way." : publicationHoldMessage(published),
      action("feed.answer"),
    )] : []),
    until
      ? fail("service-wait", "Buffer asked us to wait before trying again.", {
          kind: "wait",
          target: "Buffer",
          until,
        })
      : pass("service-wait", "Buffer has not asked us to wait."),
    !gate
      ? unknown(
          "approval",
          "A saved schedule is needed to check approval.",
          action("publishing.reschedule"),
        )
      : approvalCurrent
        ? pass("approval", "This text is approved.")
        : {
            id: "approval",
            result: "confirmed-by-review",
            sentence: "Confirming will approve this text.",
          },
    !row?.destination
      ? unknown("account-review", "Check the account before reviewing it.", refreshAccount)
      : accountReviewCurrent(post, row.destination)
        ? pass("account-review", "This account, text and time have been reviewed.")
        : {
            id: "account-review",
            result: "confirmed-by-review",
            sentence: "Confirming will review this account, text and time.",
          },
  ];
  const open = checks.filter((c) => c.result === "fail" || c.result === "unknown");
  const full = !retry && open.length === 1 && open[0].id === "capacity" && allocation.full && !allocation.besides;
  if (open.length && !full) return { ready: false, route: shown, checks, recovery };
  const given = retry ? null : await confirmationFor(ctx, postId);
  const waiting = (full || given !== null) && (await waitProblem(ctx, person, post)) === null;
  if (full && !waiting) return { ready: false, route: shown, checks, recovery };
  const inputs = { intent, route, row, capacity, attempt: earlier.attempt };
  const confirmed = waiting && given !== null && confirmationState(given, await confirmedVersion(ctx, post, inputs), Date.now()).code === "waiting";
  return {
    ready: !full,
    ...(full ? { waits: true } : {}),
    ...(full || confirmed ? { confirmed } : {}),
    recovery,
    route: shown,
    checks,
    preview: {
      text,
      ...(media?.items ? { media: media.items } : {}),
      ...(firstComment ? { firstComment } : {}),
      accountLabel: row!.destination!.displayName,
      date: post.scheduledDate!,
      time: post.scheduledTime!,
      timezone: post.timezone,
    },
    reviewed: await buildReviewed(ctx, post, inputs),
  };
}

export const getPublishReadiness = query({
  args: { postId: v.id("v2Posts"), refreshKey: v.optional(v.number()) },
  handler: (ctx, { postId }) => readPublishReadiness(ctx, postId),
});

export { prepareForPublish } from "./prepareForPublish";

// Only return storage URLs to the authorized action. An old or blocked review cannot
// initiate uploads. The claim independently repeats the review in its transaction.
export const reviewedUploads = internalQuery({
  args: { postId: v.id("v2Posts"), userId: v.string(), reviewed: v.string() },
  handler: async (ctx, { postId, userId, reviewed }) => {
    const { post, reason } = await bufferAccess(ctx, userId, postId);
    if (!post || reason || post.mediaVersion === undefined) return null;
    const ready = await readPublishReadiness(ctx, postId, false, userId);
    if (!ready.ready || ready.reviewed !== reviewed || !ready.preview?.media) return null;
    const { row } = await readPublishRoute(ctx, post);
    const organizationId = row?.destination?.organizationId;
    if (!organizationId) return null;
    const rows = await mediaRows(ctx, post);
    const files = await Promise.all(rows.map(async (r, i) => ({
      identity: mediaIdentity(r),
      url: ready.preview!.media![i].thumbnailUrl,
      contentType: r.contentType,
      cached: await cachedAsset(post, r, organizationId),
    })));
    return { organizationId, files };
  },
});
