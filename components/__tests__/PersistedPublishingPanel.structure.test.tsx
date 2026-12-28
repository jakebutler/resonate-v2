import { cleanup, fireEvent, prettyDOM, render, screen } from "@testing-library/react";
import { act } from "react";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useQuery } from "convex/react";
import * as calendarView from "@/components/publishing/calendarView";
import { PersistedPublishingPanel } from "@/components/PersistedPublishingPanel";

// Freeze the shared shell's classes at the pre-extraction boundary. UX-07a
// changes tokens in parallel; this contract checks the publishing extraction.
vi.mock("@/components/shell/tokens", () => ({ tokens: {
  pageBg: "bg-rs-canvas",
  canvasBg: "bg-rs-canvas",
  accent: "text-rs-action",
  accentBg: "bg-rs-action-soft",
  accentBorder: "border-rs-action",
  text: "text-rs-ink",
  textMuted: "text-rs-ink-muted",
  textSubtle: "text-rs-ink-subtle",
  border: "border-rs-line",
  panel: "rounded-panel border border-rs-line bg-rs-surface",
  panelPadding: "p-4",
  pillActive: "border-rs-action bg-rs-action-soft text-rs-action",
  pillIdle: "border-rs-line text-rs-ink-muted hover:bg-rs-sunken",
  notice: "rounded-control border border-rs-action/25 bg-rs-action-soft px-3 py-2 text-rs-md text-rs-action",
  noticeWarning:
    "rounded-control border border-rs-attention-mark/30 bg-rs-attention-soft px-3 py-2 text-rs-md text-rs-attention",
  maxWidth: "mx-auto max-w-7xl px-6 py-5",
  workspaceGrid: "mt-5 grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]",
  sidebarStack: "space-y-3",
} }));
vi.mock("@/components/ui/button", () => import("./helpers/publishingStructureButton"));
const client = vi.hoisted(() => ({ query: async () => null }));
vi.mock("convex/react", () => ({
  useConvex: () => client,
  useQuery: vi.fn(),
  useMutation: () => vi.fn(),
  useAction: () => vi.fn(),
  useConvexAuth: () => ({ isLoading: false, isAuthenticated: true }),
}));

// Existing child panels are outside UX-14. Keep their insertion points visible.
vi.mock("@/components/BufferDestinationPanel", () => ({ BufferDestinationPanel: () => <section data-testid="buffer-destinations" /> }));
vi.mock("@/components/ArticleDependencyPanel", () => ({ ArticleDependencyPanel: () => <section data-testid="article-dependencies" /> }));
vi.mock("@/components/DeliveryReceiptPanel", () => ({ DeliveryReceiptPanel: () => <section data-testid="delivery-receipts" /> }));
vi.mock("@/components/SocialConnectionsPanel", () => ({ SocialConnectionsPanel: () => <section data-testid="social-connections" /> }));
vi.mock("@/components/BlogExportPreview", () => ({ BlogExportPreview: () => <section data-testid="blog-export-preview" /> }));
vi.mock("@/components/EditorialVisualPanel", () => ({ EditorialVisualPanel: () => <section data-testid="editorial-visuals" /> }));
vi.mock("@/components/EditorialFigurePanel", () => ({ EditorialFigurePanel: () => <section data-testid="editorial-figures" /> }));
vi.mock("@/components/LinkedFigureEvidencePanel", () => ({ LinkedFigureEvidencePanel: () => <section data-testid="linked-figure-evidence" /> }));

const linkedin = {
  route: { kind: "brand-route" },
  post: {
    _id: "post_linkedin", updatedAt: 10, brandId: "corvo", channelId: "linkedin",
    platformId: "linkedin", title: "LinkedIn draft", content: "Saved LinkedIn content.",
    linkedinFirstComment: "A first comment.", status: "scheduled", approvalState: "unapproved",
    scheduledDate: "2026-06-12", scheduledTime: "09:00", timezone: "America/Los_Angeles",
  },
  intent: { _id: "intent_linkedin", scheduledDate: "2026-06-12", scheduledTime: "09:00", timezone: "America/Los_Angeles" },
  providerState: { providerId: "buffer", status: "not-submitted" },
  attemptCount: 0, lastAttempt: null,
};
const blog = {
  ...linkedin,
  post: {
    ...linkedin.post, _id: "post_blog", channelId: "corvo-blog", platformId: "corvo-blog",
    title: "Blog draft", content: "Saved blog content.", approvalState: "approved",
    blogExcerpt: "Blog summary", blogAuthor: "Jake Butler", blogCategory: "strategy",
    blogTags: ["Publishing"], blogSlug: "blog-draft", blogPublicationIntent: "published",
    coverImageAlt: "Reviewed hero", heroImageUrl: "https://example.test/hero.webp",
    heroImageStorageId: "hero_source",
    preparedHero: { storageId: "hero_prepared", byteLength: 1200, crop: "centre" },
  },
  providerState: { providerId: "github-pr", status: "not-submitted" },
};
const undated = {
  ...linkedin,
  post: { ...linkedin.post, _id: "post_undated", title: "Undated draft", scheduledDate: undefined, status: "draft" },
  intent: null,
};
const allItems = [linkedin, blog, undated];
let empty = false;
const queryCalls: Array<[string, unknown]> = [];

beforeEach(() => {
  // Match the original calendar fixture regardless of the runner’s timezone.
  vi.spyOn(calendarView, "fallbackDisplayTimezone").mockReturnValue("America/Los_Angeles");
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 12, 12));
  vi.stubEnv("NEXT_PUBLIC_EDITORIAL_VISUALS_ENABLED", "1");
  empty = false;
  queryCalls.length = 0;
  vi.mocked(useQuery).mockImplementation((reference, args) => {
    const name = getFunctionName(reference);
    // Its range is in the runner’s own timezone. e2e/queue.spec.ts covers it.
    if (name !== "linkedInHistory:published") queryCalls.push([name, args]);
    if (args === "skip") return undefined;
    const values = args as { brandIds?: string[]; postId?: string; fileId?: string };
    switch (name) {
      case "publishing:listBrands": return [{ _id: "corvo", name: "Corvo Labs" }];
      case "series:list": return [];
      case "linkedInHistory:published": return { posts: [], partial: false };
      case "publishing:listCalendarItems": return empty ? [] : allItems.filter(item => values.brandIds?.includes(item.post.brandId));
      case "publishing:getCalendarItem": return allItems.find(item => item.post._id === values.postId) ?? null;
      case "publishing:bufferLiveSubmissionEnabled": return { enabled: true };
      case "publishing:getNewPostDefaults": return { editableBrandIds: ["corvo"], brandOrder: ["corvo"], newestCreatedPostBrandId: "corvo" };
      case "publishing:getPostAuditTrail": return { attempts: [], auditEvents: [] };
      case "v2Storage:getFileUrl": return `https://example.test/${values.fileId}.webp`;
      case "postMedia:list": return [];
      case "publishing:getApprovalReview": return undefined;
      default: throw new Error(`Unexpected query: ${name}`);
    }
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function record(container: HTMLElement) {
  const clone = container.cloneNode(true) as HTMLElement;
  const ids = new Map<string, string>();
  // Normalise React useId values consistently, including their label references.
  for (const node of clone.querySelectorAll("*")) {
    for (const attribute of Array.from(node.attributes)) {
      node.setAttribute(attribute.name, attribute.value.replace(/_r_[^_]+_|«r[^»]+»/g, id => {
        if (!ids.has(id)) ids.set(id, `generated-id-${ids.size + 1}`);
        return ids.get(id)!;
      }));
    }
  }
  expect(prettyDOM(clone, Infinity, { highlight: false })).toMatchSnapshot("page");
  // Include every invocation (including repeats and skips), in render order.
  expect(queryCalls).toMatchSnapshot("useQuery references and arguments");
}

describe("publishing page structure before extraction", () => {
  it("records the empty calendar", () => {
    empty = true;
    const { container } = render(<PersistedPublishingPanel />);
    expect(screen.getByText("Your calendar is empty")).toBeVisible();
    record(container);
  });
  it("records the month view with posts", () => {
    const { container } = render(<PersistedPublishingPanel />);
    expect(screen.getByRole("heading", { name: "June 2026" })).toBeVisible();
    record(container);
  });
  it("records the week view", () => {
    const { container } = render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "week" }));
    expect(screen.getByRole("heading", { name: "Jun 7 - Jun 13, 2026" })).toBeVisible();
    record(container);
  });
  it("records an open LinkedIn post", () => {
    const { container } = render(<PersistedPublishingPanel initialPostId="post_linkedin" devMode />);
    expect(screen.getByLabelText("First comment")).toHaveValue("A first comment.");
    record(container);
  });
  it("records an open blog post", () => {
    const { container } = render(<PersistedPublishingPanel initialPostId="post_blog" devMode />);
    expect(screen.getByLabelText("Excerpt")).toHaveValue("Blog summary");
    record(container);
  });
  it("records an open post hidden by the filters", () => {
    const { container } = render(<PersistedPublishingPanel initialPostId="post_linkedin" />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Corvo Labs" }));
    expect(screen.getByText("This post is hidden by your filters.")).toHaveTextContent("This post is hidden by your filters.");
    expect(screen.getByLabelText("First comment")).toHaveValue("A first comment.");
    record(container);
  });
  it("keeps one delivery clock interval and clears it on unmount", () => {
    const start = vi.spyOn(globalThis, "setInterval");
    const clear = vi.spyOn(globalThis, "clearInterval");
    const { rerender, unmount } = render(<PersistedPublishingPanel />);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledWith(expect.any(Function), 30000);
    rerender(<PersistedPublishingPanel initialPostId="post_linkedin" />);
    act(() => vi.advanceTimersByTime(30000));
    expect(start).toHaveBeenCalledTimes(1);
    unmount();
    expect(clear).toHaveBeenCalledExactlyOnceWith(start.mock.results[0].value);
  });
});
