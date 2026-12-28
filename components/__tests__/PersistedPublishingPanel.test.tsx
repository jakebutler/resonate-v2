import { ConvexError } from "convex/values";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAction, useMutation, useQuery } from "convex/react";
import { PersistedPublishingPanel } from "@/components/PersistedPublishingPanel";
import { approvalArticleSignature, publicationMetadataSignature } from "@/lib/publicationReview";

vi.mock("@/components/BufferDestinationPanel",()=>({BufferDestinationPanel:()=>null}));
vi.mock("@/components/ArticleDependencyPanel",()=>({ArticleDependencyPanel:()=>null}));
vi.mock("@/components/DeliveryReceiptPanel",()=>({DeliveryReceiptPanel:()=>null}));
const client = vi.hoisted(() => ({ query: vi.fn(async (): Promise<string | null> => null) }));
vi.mock("convex/react", () => ({
  useConvex: () => client,
  useAction: vi.fn(),
  useMutation: vi.fn(),
  useQuery: vi.fn(),
  // The panel skips its queries until Convex has the Clerk token, so the
  // default here must report an authenticated session.
  useConvexAuth: vi.fn(() => ({ isLoading: false, isAuthenticated: true })),
}));

vi.mock("@/components/SocialConnectionsPanel", () => ({
  SocialConnectionsPanel: () => <div data-testid="social-connections-panel">Connections</div>,
}));
vi.mock("@/components/EditorialVisualPanel", () => ({
  EditorialVisualPanel: ({ postId, savedContentChanged }: { postId: string; savedContentChanged: boolean }) =>
    <section aria-label="Editorial visuals">Saved post {postId} · {savedContentChanged ? "Save article changes first" : "Article is saved"}</section>,
}));
vi.mock("@/components/EditorialFigurePanel", () => ({
  EditorialFigurePanel: ({ savedContentChanged }: { savedContentChanged: boolean }) =>
    <section aria-label="Informational figures">{savedContentChanged ? "Save article changes first" : "Evidence figures"}</section>,
}));
vi.mock("@/components/LinkedFigureEvidencePanel", () => ({
  LinkedFigureEvidencePanel: ({ savedContentChanged }: { savedContentChanged: boolean }) =>
    <section aria-label="Linked research for figures">{savedContentChanged ? "Save article changes first" : "Linked evidence"}</section>,
}));

vi.mock("@/components/ConvexClientProvider", () => ({ usePostMediaToken: () => vi.fn() }));

vi.mock("@/convex/_generated/api", () => ({
  api: {
    postMedia: {list:"postMedia:list",setAltText:"postMedia:setAltText",setDecorative:"postMedia:setDecorative",remove:"postMedia:remove",reorder:"postMedia:reorder"},
    articlePublication:{refresh:"articlePublication:refresh"},
    series: {list:"series:list"},
    postArchive: {restore:"postArchive:restore"},
    linkedInHistory: {published:"linkedInHistory:published"},
    publishing: {
      getApprovalReview: "publishing:getApprovalReview",
      listBrands: "publishing:listBrands",
      getNewPostDefaults: "publishing:getNewPostDefaults",
      getCalendarItem: "publishing:getCalendarItem",
      listCalendarItems: "publishing:listCalendarItems",
      getPostAuditTrail: "publishing:getPostAuditTrail",
      seedMvpWorkspace: "publishing:seedMvpWorkspace",
      createPostWithIntent: "publishing:createPostWithIntent",
      setApproval: "publishing:setApproval",
      reschedule: "publishing:reschedule",
      updateContent: "publishing:updateContent",
      updatePlatformSettings: "publishing:updatePlatformSettings",
      updateBlogMetadata: "publishing:updateBlogMetadata",
      submitMockProvider: "publishing:submitMockProvider",
      recordProviderIntent: "publishing:recordProviderIntent",
      bufferLiveSubmissionEnabled: "publishing:bufferLiveSubmissionEnabled",
      recordGithubPr: "publishing:recordGithubPr",
      recordBlogPrStatus: "publishing:recordBlogPrStatus",
      deletePost: "publishing:deletePost",
    },
    blogHero: {prepare: "blogHero:prepare"},
    bufferLive: {
      submit: "bufferLive:submit",
      cancelOrUnpublish: "bufferLive:cancelOrUnpublish",
    },
    v2Storage: {
      uploadImage: "v2Storage:uploadImage",
      generateUploadUrl: "v2Storage:generateUploadUrl",
      getFileUrl: "v2Storage:getFileUrl",
    },
    posts: {
      generateUploadUrl: "posts:generateUploadUrl",
      getFileUrl: "posts:getFileUrl",
    },
  },
}));

const seedWorkspaceMock = vi.fn().mockResolvedValue({ seeded: true });
const createPostWithIntentMock = vi.fn().mockResolvedValue({
  postId: "post_new",
  intentId: "intent_new",
});
const setApprovalMock = vi.fn().mockResolvedValue(undefined);
const rescheduleMock = vi.fn().mockResolvedValue({ changed: true, saveVersion: "date" });
const updateContentMock = vi.fn().mockResolvedValue({ changed: true, saveVersion: "text" });
const submitMockProviderMock = vi.fn().mockResolvedValue({
  submitted: true,
  attemptId: "attempt_1",
});
const submitBufferLiveMock = vi.fn().mockResolvedValue({
  submitted: true,
  liveGateOff: false,
  attemptId: "attempt_buffer_1",
  providerPostId: "buffer-1",
});
const cancelBufferLiveMock = vi.fn().mockResolvedValue({
  recorded: true,
  ok: true,
  liveGateOff: false,
});
let bufferLiveEnabledMock = false;
const recordProviderIntentMock = vi.fn().mockResolvedValue({
  recorded: true,
  intentType: "cancel",
});
const recordGithubPrMock = vi.fn().mockResolvedValue({
  recorded: true,
  attemptId: "attempt_pr_1",
});
const updateBlogMetadataMock = vi.fn().mockResolvedValue({ changed: true, saveVersion: "blog" });
const checkArticlePublicationMock=vi.fn().mockResolvedValue({recorded:true,reason:"Production deployment is pending."});
const recordBlogPrStatusMock = vi.fn().mockResolvedValue({
  updated: true,
  prStatus: "open",
});
const generateUploadUrlMock = vi.fn().mockResolvedValue("https://upload.example");
const deletePostMock = vi.fn().mockResolvedValue({ deleted: true });

const unapprovedItem = {
  route: { kind: "brand-route" },
  saveVersion: "original",
  post: {
    _id: "post_1",
    brandId: "corvo",
    channelId: "linkedin",
    platformId: "linkedin",
    title: "Scheduled LinkedIn validation item",
    content: "Visible before approval, blocked before submit.",
    status: "scheduled",
    approvalState: "unapproved",
    scheduledDate: "2026-06-12",
    scheduledTime: "09:00",
    timezone: "America/Los_Angeles",
    updatedAt: 10,
  },
  intent: {
    _id: "intent_1",
    scheduledDate: "2026-06-12",
    scheduledTime: "09:00",
    timezone: "America/Los_Angeles",
  },
  providerState: {
    providerId: "mock",
    status: "not-submitted",
  },
  attemptCount: 0,
  lastAttempt: null,
  attempts: [],
  auditEvents: [
    {
      _id: "audit_1",
      action: "post.create",
      summary: "Created v2 post and publishing intent.",
      createdAt: 1812758400000,
    },
  ],
};

const approvedItem = {
  ...unapprovedItem,
  post: {
    ...unapprovedItem.post,
    _id: "post_2",
    title: "Approved Reddit validation item",
    brandId: "freshproof",
    channelId: "reddit",
    platformId: "reddit",
    approvalState: "approved",
    status: "scheduled",
  },
};

const retryableItem = {
  ...approvedItem,
  post: {
    ...approvedItem.post,
    _id: "post_3",
    title: "Retryable LinkedIn validation item",
    brandId: "corvo",
    channelId: "linkedin",
    platformId: "linkedin",
    status: "failed",
  },
  providerState: {
    providerId: "mock",
    status: "failed",
    lastResponseSummary: "Mock provider result: retryable-failure.",
  },
  attemptCount: 1,
  lastAttempt: {
    status: "retryable-failure",
  },
  attempts: [
    {
      _id: "attempt_1",
      providerId: "mock",
      status: "retryable-failure",
      idempotencyKey: "intent_1:fingerprint",
      retryCount: 0,
      sanitizedResponse: {
        providerPostId: "mock-post_3",
        accessToken: "[redacted]",
      },
      createdAt: 1812762000000,
    },
  ],
  auditEvents: [
    {
      _id: "audit_2",
      action: "provider.mock_submit",
      summary: "Mock provider result: retryable-failure.",
      createdAt: 1812762000000,
    },
  ],
};

const blogItem = {
  ...approvedItem,
  post: {
    ...approvedItem.post,
    _id: "post_4",
    title: "Approved Corvo Blog PR item",
    brandId: "corvo",
    channelId: "corvo-blog",
    platformId: "corvo-blog",
    sourceIdeaId: "idea-blog-1",
    sourceResearchBriefId: "brief-1",
    blogExcerpt: "A concise summary for the Corvo Labs blog.",
    blogAuthor: "Jake Butler",
    blogCategory: "strategy",
    blogTags: ["Corvo Labs", "Publishing"],
    blogSlug: "approved-corvo-blog-pr-item",
    blogPublicationIntent: "published", coverImageAlt: "Reviewed hero",
    heroImageStorageId: "source", preparedHero: {sourceStorageId: "source", storageId: "prepared", width:1600, height:900, mimeType:"image/webp", byteLength:1000, sha256:"hash", crop:"centre"},
    heroImageUrl: "https://cdn.example/hero.jpg",
  },
  intent: {
    ...approvedItem.intent,
    _id: "intent_4",
  },
  providerState: {
    providerId: "github-pr",
    status: "not-submitted",
    prUrl: undefined,
  },
  attemptCount: 0,
  lastAttempt: null,
  attempts: [],
  auditEvents: [
    {
      _id: "audit_4",
      action: "post.create",
      summary: "Created Corvo Blog publishing intent.",
      createdAt: 1812765600000,
    },
  ],
};

const blogItemWithPr = {
  ...blogItem,
  post: {
    ...blogItem.post,
    _id: "post_5",
    title: "Approved Corvo Blog PR item with PR",
    status: "pr-created",
    prUrl: "https://github.com/jakebutler/corvo-labs-dot-com/pull/53",
    branchName: "resonate/blog-post-2026-06-12-approved-corvo-blog-pr-item",
    blogPrNumber: 53,
    blogPrStatus: "open",
  },
  intent: { ...blogItem.intent, _id: "intent_5" },
  providerState: {
    providerId: "github-pr",
    status: "submitted",
    prUrl: "https://github.com/jakebutler/corvo-labs-dot-com/pull/53",
  },
  auditEvents: blogItem.auditEvents,
};

describe("PersistedPublishingPanel", () => {
  it("copies a LinkedIn article for manual publication without offering Buffer or blog publication", async () => {
    const current = {
      ...blogItem, providerState: undefined,
      post: { ...blogItem.post, channelId: "linkedin-article", title: "Field notes", content: "The tide came in early." },
    };
    const query = vi.mocked(useQuery).getMockImplementation()!;
    vi.mocked(useQuery).mockImplementation((reference, args) =>
      reference === "publishing:listCalendarItems" ? [current] : query(reference, args));
    const writeText = vi.mocked(navigator.clipboard.writeText).mockClear();
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Field notes" }));
    const detail = within(screen.getByLabelText("Publishing item detail"));
    expect(detail.queryByRole("button", { name: /Open PR|Schedule|Send to Buffer/ })).toBeNull();
    fireEvent.click(detail.getByRole("button", { name: "Copy article" }));
    expect(await detail.findByText("Article copied.")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledExactlyOnceWith("Field notes\n\nThe tide came in early.");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("leaves out a post that another one already stands for", () => {
    const marked = (id: string, title: string, postedCopy: boolean) => ({
      ...unapprovedItem, post: { ...unapprovedItem.post, _id: id, title, status: "published" }, postedAt: Date.now(), postedCopy,
    });
    const query = vi.mocked(useQuery).getMockImplementation()!;
    vi.mocked(useQuery).mockImplementation((reference, args) =>
      reference === "publishing:listCalendarItems" ? [marked("a", "First", false), marked("b", "Repeat", true)] : query(reference, args));
    render(<PersistedPublishingPanel />);
    expect(screen.getByRole("button", { name: "Details First" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Details Repeat" })).toBeNull();
  });

  it("disables detail Open PR with the current non-visual export review reason", () => {
    const current = { ...blogItem, post: { ...blogItem.post, contentFingerprint: "current-article" } };
    const query = vi.mocked(useQuery).getMockImplementation()!;
    vi.mocked(useQuery).mockImplementation((reference, args) => {
      if (reference === "publishing:listCalendarItems") return [current];
      if (reference === "publishing:getApprovalReview" && args !== "skip") return {
        articleSignature: approvalArticleSignature(current.post),
        metadataSignature: publicationMetadataSignature(current.post),
        hasVisuals: false, publicationQualified: true, visualSignature: null,
        blockedReason: "Prepare the current native hero export before publication.",
      };
      return query(reference, args);
    });
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    const button = within(detail).getByRole("button", { name: "Open PR" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("title", "Prepare the current native hero export before publication.");
    expect(within(detail).getByText("Prepare the current native hero export before publication.")).toBeInTheDocument();
    fireEvent.click(button);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["loading", "stale article", "stale metadata"])("fails closed detail Open PR while its non-visual review is %s", (state) => {
    const current = { ...blogItem, post: { ...blogItem.post, contentFingerprint: "current-article" } };
    const query = vi.mocked(useQuery).getMockImplementation()!;
    vi.mocked(useQuery).mockImplementation((reference, args) => {
      if (reference === "publishing:listCalendarItems") return [current];
      if (reference === "publishing:getApprovalReview" && args !== "skip") return state === "loading" ? undefined : {
        articleSignature: state === "stale article" ? "old-article" : approvalArticleSignature(current.post),
        metadataSignature: state === "stale metadata" ? "old-metadata" : publicationMetadataSignature(current.post),
        hasVisuals: false, publicationQualified: true, visualSignature: null, blockedReason: null,
      };
      return query(reference, args);
    });
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const button = within(screen.getByLabelText("Publishing item detail")).getByRole("button", { name: "Open PR" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("title", "Wait for the target's current saved article and visual review.");
    fireEvent.click(button);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([["hero.PNG", "image/png"], ["hero.jpg", "image/jpeg"], ["hero.jpeg", "image/jpeg"], ["hero.webp", "image/webp"]])("uploads a supported %s hero with missing OS MIME using its explicit extension", async (name, contentType) => {
    const upload = vi.fn().mockResolvedValue({ storageId: "new-supported-hero" });
    const action = vi.mocked(useAction).getMockImplementation()!;
    vi.mocked(useAction).mockImplementation(reference => reference === "v2Storage:uploadImage" ? upload : action(reference));
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    const file = new File(["fixture bytes validated by upload action"], name);
    const bytes = new Uint8Array([1]).buffer;
    Object.defineProperty(file, "arrayBuffer", { value: async () => bytes });
    fireEvent.change(within(detail).getByLabelText("Upload hero image"), { target: { files: [file] } });
    await waitFor(() => expect(upload).toHaveBeenCalledWith({ brandId: "corvo", fileName: name, contentType, bytes }));
    expect(within(detail).queryByRole("alert")).not.toBeInTheDocument();
    expect(updateBlogMetadataMock).not.toHaveBeenCalled();
  });

  it("rejects a hero whose nonempty MIME conflicts with its explicit raster extension", async () => {
    const upload = vi.fn().mockResolvedValue({ storageId: "conflicting-hero" });
    const action = vi.mocked(useAction).getMockImplementation()!;
    vi.mocked(useAction).mockImplementation(reference => reference === "v2Storage:uploadImage" ? upload : action(reference));
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    const file = new File(["fixture"], "hero.png", { type: "image/jpeg" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new Uint8Array([1]).buffer });
    fireEvent.change(within(detail).getByLabelText("Upload hero image"), { target: { files: [file] } });
    expect(await within(detail).findByRole("alert")).toHaveTextContent("Choose a PNG, JPEG or WebP image.");
    expect(upload).not.toHaveBeenCalled();
    expect(within(detail).getByLabelText("Hero image URL")).toHaveValue(blogItem.post.heroImageUrl);
  });

  it.each([["hero.svg", ""], ["hero.avif", ""], ["hero.png.svg", ""], ["hero.png", "image/svg+xml"], ["hero.jpg", "application/octet-stream"]])("rejects unsupported hero %s with declared MIME %s without invoking upload", async (name, type) => {
    const upload = vi.fn();
    const action = vi.mocked(useAction).getMockImplementation()!;
    vi.mocked(useAction).mockImplementation(reference => reference === "v2Storage:uploadImage" ? upload : action(reference));
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    const file = new File(["unsupported"], name, { type });
    fireEvent.change(within(detail).getByLabelText("Upload hero image"), { target: { files: [file] } });
    expect(await within(detail).findByRole("alert")).toHaveTextContent("Choose a PNG, JPEG or WebP image.");
    expect(upload).not.toHaveBeenCalled();
    expect(within(detail).getByLabelText("Hero image URL")).toHaveValue(blogItem.post.heroImageUrl);
    expect(updateBlogMetadataMock).not.toHaveBeenCalled();
  });

  it("advertises supported hero rasters and visibly preserves the saved hero after a rejected upload", async () => {
    const upload = vi.fn().mockRejectedValue(new Error("Image exceeds 5 MiB"));
    const action = vi.mocked(useAction).getMockImplementation()!;
    vi.mocked(useAction).mockImplementation(reference => reference === "v2Storage:uploadImage" ? upload : action(reference));
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    const picker = within(detail).getByLabelText("Upload hero image");
    expect(picker).toHaveAttribute("accept", "image/png,image/jpeg,image/webp");
    const file = new File(["image"], "hero.png", { type: "image/png" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new Uint8Array([1]).buffer });
    fireEvent.change(picker, { target: { files: [file] } });
    expect(await within(detail).findByRole("alert")).toHaveTextContent("Image exceeds 5 MiB");
    expect(within(detail).getByLabelText("Hero image URL")).toHaveValue(blogItem.post.heroImageUrl);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(updateBlogMetadataMock).not.toHaveBeenCalled();
  });

  it("uses an agenda target's own review instead of the selected composer's unqualified visual route", async () => {
    const unqualified = { ...blogItem, post: { ...blogItem.post, _id: "unqualified-selected", title: "Unqualified selected visual", contentFingerprint: "visual-current" }, intent: { ...blogItem.intent, _id: "unqualified-intent" } };
    const items = [unqualified, blogItem];
    vi.mocked(useQuery).mockImplementation((reference, args) => {
      if (reference === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (reference === "publishing:listCalendarItems") return items;
      if (reference === "publishing:getApprovalReview" && args !== "skip") {
        const post = items.find(item => item.post._id === (args as { postId: string }).postId)!.post;
        const hasVisuals = post._id === "unqualified-selected";
        return { articleSignature: approvalArticleSignature(post), metadataSignature: publicationMetadataSignature(post), hasVisuals, visualSignature: hasVisuals ? "unqualified-review" : null, publicationQualified: !hasVisuals, blockedReason: null };
      }
      return undefined;
    });
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ prUrl: "https://github.com/fictional/repo/pull/2", branchName: "blog/manual-target", recorded: true }) } as Response);
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Unqualified selected visual" }));
    const agenda = screen.getByRole("heading", { name: "Approved Corvo Blog PR item" }).closest("article")!;
    expect(within(agenda).getByRole("button", { name: "Open PR" })).toBeEnabled();
    fireEvent.click(within(agenda).getByRole("button", { name: "Open PR" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/publish", expect.objectContaining({ body: JSON.stringify({ postId: "post_4" }) })));
    expect(screen.getByLabelText("Publishing item detail")).toHaveTextContent("Unqualified selected visual");
    expect(within(screen.getByLabelText("Publishing item detail")).getByRole("button", { name: "Open PR" })).toBeDisabled();
  });

  it("opens the agenda target's approved visual hero while a different manual-hero post is selected", async () => {
    const visualItem = { ...blogItem, post: { ...blogItem.post, _id: "visual-target", title: "Visual agenda target", contentFingerprint: "visual-current", heroImageUrl: undefined, heroImageStorageId: undefined, preparedHero: undefined, coverImageAlt: undefined }, intent: { ...blogItem.intent, _id: "visual-intent" } };
    const items = [blogItem, visualItem];
    vi.mocked(useQuery).mockImplementation((reference, args) => {
      if (reference === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (reference === "publishing:listCalendarItems") return items;
      if (reference === "publishing:getApprovalReview" && args !== "skip") {
        const post = items.find(item => item.post._id === (args as { postId: string }).postId)!.post;
        return { articleSignature: approvalArticleSignature(post), metadataSignature: publicationMetadataSignature(post), hasVisuals: post._id === "visual-target", visualSignature: "exact-visual-review", publicationQualified: true, blockedReason: null };
      }
      return undefined;
    });
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ prUrl: "https://github.com/fictional/repo/pull/1", branchName: "blog/visual-target", recorded: true }) } as Response);
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const agenda = screen.getByRole("heading", { name: "Visual agenda target" }).closest("article")!;
    expect(within(agenda).getByRole("button", { name: "Open PR" })).toBeEnabled();
    fireEvent.click(within(agenda).getByRole("button", { name: "Open PR" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/publish", expect.objectContaining({ body: JSON.stringify({ postId: "visual-target" }) })));
    expect(screen.getByLabelText("Publishing item detail")).toHaveTextContent("Approved Corvo Blog PR item");
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 10, 12));
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_EDITORIAL_VISUALS_ENABLED", "1");
    bufferLiveEnabledMock = false;
    vi.stubGlobal("fetch", vi.fn());
    vi.mocked(useQuery).mockImplementation((reference, args) => {
      if (reference === "publishing:listBrands") {
        return [
          { brandId: "personal", name: "Personal" },
          { brandId: "corvo", name: "Corvo Labs" },
          { brandId: "lower-db", name: "the lower dB" },
          { brandId: "freshproof", name: "FreshProof" },
        ];
      }
      if (reference === "publishing:listCalendarItems") {
        return [unapprovedItem, approvedItem, retryableItem, blogItem];
      }
      if (reference === "publishing:getPostAuditTrail") {
        // The list query no longer ships attempt rows / audit events; the
        // drawer loads the trail per open post.
        const items = [unapprovedItem, approvedItem, retryableItem, blogItem];
        const match = items.find(
          (entry) => entry.post._id === (args as { postId?: string })?.postId
        );
        return {
          attempts: match?.attempts ?? [],
          auditEvents: match?.auditEvents ?? [],
        };
      }
      if (reference === "publishing:bufferLiveSubmissionEnabled") {
        return { enabled: bufferLiveEnabledMock };
      }
      return undefined;
    });
    vi.mocked(useAction).mockImplementation((reference) => {
      switch (reference) {
        case "v2Storage:uploadImage":
          return vi.fn().mockResolvedValue({ storageId: "fixture-storage" });
        case "articlePublication:refresh":return checkArticlePublicationMock;
        case "blogHero:prepare":
          return vi.fn().mockResolvedValue(null);

        case "bufferLive:submit":
          return submitBufferLiveMock;
        case "bufferLive:cancelOrUnpublish":
          return cancelBufferLiveMock;
        default:
          throw new Error(`Unexpected action reference: ${String(reference)}`);
      }
    });
    vi.mocked(useMutation).mockImplementation((reference) => {
      switch (reference) {
        case "postMedia:setAltText":
        case "postMedia:setDecorative":
        case "postMedia:remove":
        case "postMedia:reorder":
          return vi.fn();
        case "publishing:seedMvpWorkspace":
          return seedWorkspaceMock;
        case "publishing:createPostWithIntent":
          return createPostWithIntentMock;
        case "publishing:setApproval":
          return setApprovalMock;
        case "publishing:reschedule":
          return rescheduleMock;
        case "publishing:updatePlatformSettings":
          return vi.fn();
        case "publishing:updateContent":
          return updateContentMock;
        case "publishing:submitMockProvider":
          return submitMockProviderMock;
        case "publishing:recordProviderIntent":
          return recordProviderIntentMock;
        case "publishing:recordGithubPr":
          return recordGithubPrMock;
        case "publishing:updateBlogMetadata":
          return updateBlogMetadataMock;
        case "publishing:recordBlogPrStatus":
          return recordBlogPrStatusMock;
        case "publishing:deletePost":
          return deletePostMock;
        case "posts:generateUploadUrl":
        case "v2Storage:generateUploadUrl":
          return generateUploadUrlMock;
        case "postArchive:restore":
          return vi.fn();
        default:
          throw new Error(`Unexpected mutation reference: ${String(reference)}`);
      }
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("keeps new visual panels and review queries disabled until explicit rollout", () => {
    vi.stubEnv("NEXT_PUBLIC_EDITORIAL_VISUALS_ENABLED", "0");
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    expect(within(detail).queryByRole("region", { name: "Editorial visuals" })).not.toBeInTheDocument();
    expect(within(detail).queryByRole("region", { name: "Informational figures" })).not.toBeInTheDocument();
    expect(within(detail).queryByRole("region", { name: "Linked research for figures" })).not.toBeInTheDocument();
    const reviewCalls = vi.mocked(useQuery).mock.calls.filter(([reference]) => reference === "publishing:getApprovalReview");
    expect(reviewCalls.length).toBeGreaterThan(0);
    expect(reviewCalls.every(([, args]) => args === "skip")).toBe(true);
  });

  it("renders publishing calendar items with approval and submission state", () => {
    render(<PersistedPublishingPanel />);

    expect(document.querySelectorAll('[aria-current="date"]')).toHaveLength(1);
    expect(document.querySelector('[aria-current="date"]')).toHaveTextContent("10");
    expect(useQuery).toHaveBeenCalledWith("publishing:getCalendarItem", "skip");
    expect(screen.getByText("Publishing calendar")).toBeInTheDocument();
    expect(screen.getByTestId("social-connections-panel")).toBeInTheDocument();
    expect(screen.getByText("June 2026")).toBeInTheDocument();
    expect(screen.getByText(/display timezone:/i)).toBeInTheDocument();
    expect(screen.getAllByText("Scheduled LinkedIn validation item")).toHaveLength(2);
    expect(screen.getAllByText("Approved Reddit validation item")).toHaveLength(2);
    expect(screen.getAllByText("not-submitted").length).toBeGreaterThanOrEqual(2);
  });

  it("supports month and week calendar navigation", () => {
    render(<PersistedPublishingPanel />);

    expect(screen.getByText("June 2026")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "week" }));
    expect(screen.getByText("Jun 7 - Jun 13, 2026")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /next week/i }));
    expect(screen.getByText("Jun 14 - Jun 20, 2026")).toBeInTheDocument();
    expect(screen.getByText("No scheduled items in this week.")).toBeInTheDocument();
    expect(document.querySelector('[aria-current="date"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByText("Jun 7 - Jun 13, 2026")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "month" }));
    fireEvent.click(screen.getByRole("button", { name: /previous month/i }));
    expect(screen.getByText("May 2026")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /previous month/i }));
    expect(screen.getByText("April 2026")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByText("June 2026")).toBeInTheDocument();
  });

  const defaults = {
    brandIds: ["personal", "corvo", "lower-db", "freshproof"],
    platformIds: ["linkedin", "linkedin-article", "reddit", "corvo-blog", "x", "youtube", "instagram", "tiktok"],
    statuses: ["draft", "approved", "scheduled", "submitted", "queued", "publishing", "cancel-requested", "provider-draft", "published", "needs-review", "failed", "unavailable", "pr-created"],
  };
  const latestFilters = () => vi.mocked(useQuery).mock.calls.filter(([ref]) => ref === "publishing:listCalendarItems").at(-1)?.[1];

  it("passes brand, platform, and status filters to the calendar query", () => {
    render(<PersistedPublishingPanel />);
    expect(latestFilters()).toEqual(defaults);
    fireEvent.click(screen.getByRole("checkbox", {name:"Cancelled"}));
    expect(latestFilters()).toEqual({...defaults, statuses: [...defaults.statuses, "cancelled"]});
    fireEvent.click(screen.getByText("FreshProof"));
    fireEvent.click(screen.getByText("YouTube"));
    expect(latestFilters()).toMatchObject({
      brandIds: defaults.brandIds.filter(x => x !== "freshproof"),
      platformIds: defaults.platformIds.filter(x => x !== "youtube"),
    });
  });

  it("starts on today even if every post is in another month", () => {
    vi.mocked(useQuery).mockImplementation(ref => {
      if (ref === "publishing:listBrands") return [{brandId: "corvo"}];
      if (ref === "publishing:listCalendarItems") return [{
        ...unapprovedItem, intent: {...unapprovedItem.intent, scheduledDate: "2026-04-10"},
        post: {...unapprovedItem.post, scheduledDate: "2026-04-10"},
      }];
    });
    render(<PersistedPublishingPanel />);
    expect(screen.getByText("June 2026")).toBeInTheDocument();
  });

  it("keeps the grid for empty results and resets changed or fully unchecked filters", () => {
    let outside: unknown = undefined;
    vi.mocked(useQuery).mockImplementation(ref => {
      if (ref === "publishing:listBrands") return [{brandId: "corvo"}];
      if (ref === "publishing:listCalendarItems") return [];
      if (ref === "linkedInHistory:published") return outside;
    });
    const ui = render(<PersistedPublishingPanel />);
    // Posts from LinkedIn may still come. Only then is it known to be empty.
    expect(screen.queryByText("Your calendar is empty")).toBeNull();
    outside = { posts: [], partial: false };
    ui.rerender(<PersistedPublishingPanel />);
    expect(screen.getByText("Your calendar is empty")).toBeInTheDocument();
    expect(document.querySelector('[aria-current="date"]')).toHaveTextContent("10");
    for (const name of ["FreshProof", "Personal", "Corvo Labs", "the lower dB"]) {
      fireEvent.click(screen.getByRole("checkbox", {name}));
      expect(screen.getByText("No posts match your filters.")).toBeInTheDocument();
    }
    expect(latestFilters()).toBe("skip");
    fireEvent.click(screen.getByRole("button", {name:"Reset filters"}));
    expect(latestFilters()).toEqual(defaults);
  });

  function mockNewPost(options: { editable?: string[]; empty?: boolean; loading?: boolean } = {}) {
    const created = { ...unapprovedItem, post: { ...unapprovedItem.post, _id: "post_new", content: "", title: "New draft" } };
    vi.mocked(useQuery).mockImplementation((ref, args) => {
      if (ref === "publishing:listBrands") return [{brandId:"corvo"}];
      if (ref === "publishing:getNewPostDefaults" && !options.loading) {
        return {editableBrandIds: options.editable ?? ["corvo", "freshproof"], lastCreatedBrandId:"corvo"};
      }
      if (ref === "publishing:listCalendarItems") return options.empty ? [] : [unapprovedItem];
      if (ref === "linkedInHistory:published") return { posts: [], partial: false };
      if (ref === "publishing:getCalendarItem" && (args as {postId?:string}).postId === "post_new") return created;
    });
  }

  it("opens an undated LinkedIn draft in Content even outside filters and guards double clicks", async () => {
    mockNewPost();
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("checkbox", { name:"Corvo Labs" }));
    const button = screen.getByRole("button", {name:"New post"});
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(createPostWithIntentMock.mock.calls).toEqual([[{
      brandId:"corvo", channelId:"linkedin", content:"", title:"Untitled LinkedIn post",
    }]]);
    expect(await screen.findByLabelText("Content")).toHaveFocus();
    expect(screen.getByText("This post is hidden by your filters.")).toBeInTheDocument();
  });

  it("offers dated creation from today in both views including while editing", async () => {
    mockNewPost();
    render(<PersistedPublishingPanel />);
    expect(screen.queryByRole("button", {name:"New post on Tuesday, June 9"})).toBeNull();
    expect(screen.getByRole("button", {name:"New post on Wednesday, June 10"})).toBeEnabled();
    fireEvent.click(screen.getByRole("button", {name:"week"}));
    fireEvent.click(screen.getByRole("button", {name:"Details Scheduled LinkedIn validation item"}));
    expect(screen.getByLabelText("Content")).not.toHaveFocus();
    fireEvent.click(screen.getByRole("button", {name:"New post on Friday, June 12"}));
    expect(createPostWithIntentMock.mock.calls).toEqual([[{
      brandId:"corvo", channelId:"linkedin", content:"", title:"Untitled LinkedIn post", scheduledDate:"2026-06-12",
    }]]);
    await waitFor(() => expect(screen.getByLabelText("Content")).toHaveFocus());
  });

  it.each([true, false])("disables creation while loading or without edit permission (loading %s)", loading => {
    mockNewPost({editable:[], loading});
    render(<PersistedPublishingPanel />);
    expect(screen.getByRole("button", {name:"New post"})).toBeDisabled();
    expect(screen.getByRole("button", {name:"New post on Wednesday, June 10"})).toBeDisabled();
    expect(Boolean(screen.queryByText("You need edit access to a brand to create a post."))).toBe(!loading);
  });

  it("reports a failed creation and allows another attempt", async () => {
    mockNewPost();
    createPostWithIntentMock.mockRejectedValueOnce(new Error("Write failed"));
    render(<PersistedPublishingPanel />);
    const button = screen.getByRole("button", {name:"New post"});
    fireEvent.click(button);
    expect(await screen.findByText(/Write failed/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Publishing item detail")).toBeNull();
    expect(button).toBeEnabled();
  });

  it.each([
    ["Reddit", "freshproof", "reddit"], ["blog", "corvo", "corvo-blog"],
  ])("opens an undated %s draft from an empty calendar", async (label, brandId, channelId) => {
    mockNewPost({empty:true});
    render(<PersistedPublishingPanel />);
    expect(screen.queryByText(/Create a LinkedIn post/)).toBeNull();
    fireEvent.click(screen.getByText("+ Create a " + label + " post"));
    expect(createPostWithIntentMock.mock.calls).toEqual([[{
      brandId, channelId, title:"Untitled " + label + " post", content:"",
    }]]);
    expect(await screen.findByLabelText("Content")).toHaveFocus();
  });

  it("shows repair workspace only in dev mode", async () => {
    const { rerender } = render(<PersistedPublishingPanel />);
    expect(screen.queryByRole("button", { name: /repair workspace/i })).not.toBeInTheDocument();

    rerender(<PersistedPublishingPanel devMode />);
    fireEvent.click(screen.getByRole("button", { name: /repair workspace/i }));
    await waitFor(() => expect(seedWorkspaceMock).toHaveBeenCalledWith({}));
  });

  it("blocks simulated submission until approval in dev mode", async () => {
    render(<PersistedPublishingPanel devMode />);

    const submitButtons = screen.getAllByRole("button", { name: /simulate submission/i });
    expect(submitButtons[0]).toBeDisabled();
    expect(submitButtons[1]).not.toBeDisabled();

    fireEvent.click(
      screen.getByRole("button", { name: "Approve Scheduled LinkedIn validation item" })
    );
    await waitFor(() =>
      expect(setApprovalMock).toHaveBeenCalledWith({
        postId: "post_1",
        approvalState: "approved",
      })
    );

    fireEvent.click(submitButtons[1]);
    await waitFor(() =>
      expect(submitMockProviderMock).toHaveBeenCalledWith({
        postId: "post_2",
        mode: "success",
      })
    );
  });

  it("hides simulation controls outside dev mode", () => {
    render(<PersistedPublishingPanel />);
    expect(screen.queryByRole("button", { name: /simulate submission/i })).not.toBeInTheDocument();
  });

  it("records cancel intents from the visible range agenda in dev mode", async () => {
    render(<PersistedPublishingPanel devMode />);

    fireEvent.click(screen.getAllByRole("button", { name: /cancel intent/i })[1]);
    await waitFor(() =>
      expect(recordProviderIntentMock).toHaveBeenCalledWith({
        postId: "post_2",
        intentType: "cancel",
      })
    );
    expect(
      await screen.findByText("Recorded a cancel intent for operator follow-up.")
    ).toBeInTheDocument();
  });

  it("retries retryable simulated attempts explicitly in dev mode", async () => {
    render(<PersistedPublishingPanel devMode />);

    fireEvent.click(screen.getByRole("button", { name: /retry simulation/i }));
    await waitFor(() =>
      expect(submitMockProviderMock).toHaveBeenCalledWith({
        postId: "post_3",
        mode: "success",
        retry: true,
      })
    );
  });

  it("opens item detail with debug sections only in dev mode", async () => {
    render(<PersistedPublishingPanel devMode />);

    fireEvent.click(
      screen.getByRole("button", { name: "Inspect Retryable LinkedIn validation item" })
    );

    const detail = screen.getByLabelText("Publishing item detail");
    expect(detail).toBeInTheDocument();
    expect(within(detail).getByText("Provider Attempts")).toBeInTheDocument();
    expect(within(detail).getByText("Audit Trail")).toBeInTheDocument();
    expect(within(detail).getByText("intent_1:fingerprint")).toBeInTheDocument();
    expect(within(detail).getByText("provider.mock_submit")).toBeInTheDocument();
    expect(
      within(detail).getAllByText(/Mock provider result: retryable-failure/).length
    ).toBeGreaterThan(0);
    expect(within(detail).getByText(/\[redacted\]/)).toBeInTheDocument();
    expect(within(detail).getByRole("button", { name: "Retry simulation" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close publishing detail" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Inspect Scheduled LinkedIn validation item" })
    );

    const unapprovedDetail = screen.getByLabelText("Publishing item detail");
    expect(
      within(unapprovedDetail).getByRole("button", { name: "Simulate submission" })
    ).toBeDisabled();
  });

  it("shows simulated badge when provider state is simulated", async () => {
    const simulatedItem = {
      ...approvedItem,
      providerState: {
        providerId: "mock",
        status: "submitted",
        simulated: true,
      },
    };
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (reference === "publishing:listCalendarItems") return [simulatedItem];
      return undefined;
    });

    render(<PersistedPublishingPanel />);
    fireEvent.click(
      screen.getByRole("button", { name: "Details Approved Reddit validation item" })
    );
    expect(
      within(screen.getByLabelText("Publishing item detail")).getByText(
        /Simulated submission — no post was sent to Reddit/
      )
    ).toBeInTheDocument();
  });

  it("creates a Corvo Blog PR and records sanitized metadata from the detail surface", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            prUrl: "https://github.com/jakebutler/corvo-labs-dot-com/pull/42",
            branchName: "resonate/blog-post-2026-06-12-approved-corvo-blog-pr-item",
            sanitizedResponse: {
              repo: "jakebutler/corvo-labs-dot-com",
              prUrl: "https://github.com/jakebutler/corvo-labs-dot-com/pull/42",
              branchName: "resonate/blog-post-2026-06-12-approved-corvo-blog-pr-item",
              number: 42,
              state: "open",
              scheduleTrigger: "pr-body",
              scheduledDate: "2026-06-12",
              scheduledTime: "09:00",
              timezone: "America/Los_Angeles",
            },
          }),
          { status: 200 }
        )
      )
    );

    render(<PersistedPublishingPanel devMode />);

    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    expect(within(detail).getByText("Source idea")).toBeInTheDocument();
    expect(within(detail).getByText("idea-blog-1")).toBeInTheDocument();
    expect(within(detail).getByText("brief-1")).toBeInTheDocument();

    fireEvent.click(within(detail).getByRole("button", { name: "Open PR" }));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        "/api/publish",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
        })
      )
    );

    const publishPayload = JSON.parse(
      (vi.mocked(fetch).mock.calls[0][1] as RequestInit).body as string
    );
    expect(publishPayload).toMatchObject({
      postId: "post_4",

    });
    expect(publishPayload).not.toHaveProperty("title");
    expect(publishPayload).not.toHaveProperty("excerpt");
    expect(publishPayload).not.toHaveProperty("tags");

    await waitFor(() =>
      expect(recordGithubPrMock).toHaveBeenCalledWith({
        postId: "post_4",
        result: {
          artifact: undefined,
          prUrl: "https://github.com/jakebutler/corvo-labs-dot-com/pull/42",
          branchName: "resonate/blog-post-2026-06-12-approved-corvo-blog-pr-item",
          prNumber: 42,
          prStatus: "open",
          sanitizedResponse: expect.objectContaining({
            repo: "jakebutler/corvo-labs-dot-com",
            number: 42,
            state: "open",
          }),
        },
      })
    );
    expect(
      await screen.findByText(
        "Opened Corvo Blog PR: https://github.com/jakebutler/corvo-labs-dot-com/pull/42"
      )
    ).toBeInTheDocument();
  });

  it("retains the inspection link and branch when PR creation succeeds but recording requires review", async () => {
    const prUrl = "https://github.com/jakebutler/corvo-labs-dot-com/pull/42";
    const branchName = "resonate/blog-post-retained";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: "The pull request needs review before retrying.",
      reviewReceipt: { code: "VISUAL_PR_RECORDING_REQUIRES_REVIEW", prUrl, branchName },
    }), { status: 409 })));
    render(<PersistedPublishingPanel devMode />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    fireEvent.click(within(screen.getByLabelText("Publishing item detail")).getByRole("button", { name: "Open PR" }));
    expect(await screen.findByRole("link", { name: "Inspect created pull request" })).toHaveAttribute("href", prUrl);
    expect(screen.getByRole("status")).toHaveTextContent(branchName);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(recordGithubPrMock).not.toHaveBeenCalled();
  });

  it("disables Open PR and shows loading while the PR request is in flight", async () => {
    let resolveFetch: ((value: Response) => void) | undefined;
    const fetchPromise = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => fetchPromise)
    );

    render(<PersistedPublishingPanel devMode />);

    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    fireEvent.click(within(detail).getByRole("button", { name: "Open PR" }));

    await waitFor(() => {
      const loadingButton = within(detail).getByRole("button", { name: /Opening/i });
      expect(loadingButton).toBeDisabled();
      expect(loadingButton).toHaveAttribute("aria-busy", "true");
    });

    resolveFetch?.(
      new Response(
        JSON.stringify({
          prUrl: "https://github.com/jakebutler/corvo-labs-dot-com/pull/42",
          branchName: "resonate/blog-post-2026-06-12-approved-corvo-blog-pr-item",
          sanitizedResponse: {
            number: 42,
            state: "open",
          },
        }),
        { status: 200 }
      )
    );

    expect(
      await screen.findByText(
        "Opened Corvo Blog PR: https://github.com/jakebutler/corvo-labs-dot-com/pull/42"
      )
    ).toBeInTheDocument();

    await waitFor(() => {
      const openPrButton = within(detail).getByRole("button", { name: "Open PR" });
      expect(openPrButton).not.toBeDisabled();
      expect(openPrButton).not.toHaveAttribute("aria-busy");
    });
  });

  it("keeps Open PR loading per post when a second blog PR is started", async () => {
    const secondBlogItem = {
      ...blogItem,
      post: {
        ...blogItem.post,
        _id: "post_4b",
        title: "Second Corvo Blog PR item",
        blogSlug: "second-corvo-blog-pr-item",
      },
      intent: { ...blogItem.intent, _id: "intent_4b" },
    };
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") {
        return [{ brandId: "corvo", name: "Corvo Labs" }];
      }
      if (reference === "publishing:listCalendarItems") {
        return [blogItem, secondBlogItem];
      }
      return undefined;
    });

    const resolvers: Array<(value: Response) => void> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            resolvers.push(resolve);
          })
      )
    );

    render(<PersistedPublishingPanel devMode />);

    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    fireEvent.click(
      within(screen.getByLabelText("Publishing item detail")).getByRole("button", {
        name: "Open PR",
      })
    );
    await waitFor(() =>
      expect(
        within(screen.getByLabelText("Publishing item detail")).getByRole("button", {
          name: /Opening/i,
        })
      ).toBeDisabled()
    );

    fireEvent.click(screen.getByRole("button", { name: "Details Second Corvo Blog PR item" }));
    const secondDetail = screen.getByLabelText("Publishing item detail");
    fireEvent.click(within(secondDetail).getByRole("button", { name: "Open PR" }));
    await waitFor(() =>
      expect(within(secondDetail).getByRole("button", { name: /Opening/i })).toBeDisabled()
    );

    expect(fetch).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const firstDetailAgain = screen.getByLabelText("Publishing item detail");
    await waitFor(() => {
      const firstLoading = within(firstDetailAgain).getByRole("button", { name: /Opening/i });
      expect(firstLoading).toBeDisabled();
      expect(firstLoading).toHaveAttribute("aria-busy", "true");
    });

    resolvers[0]?.(
      new Response(
        JSON.stringify({
          prUrl: "https://github.com/jakebutler/corvo-labs-dot-com/pull/42",
          branchName: "resonate/blog-a",
          sanitizedResponse: { number: 42, state: "open" },
        }),
        { status: 200 }
      )
    );

    await waitFor(() =>
      expect(
        screen.getByText(
          "Opened Corvo Blog PR: https://github.com/jakebutler/corvo-labs-dot-com/pull/42"
        )
      ).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole("button", { name: "Details Second Corvo Blog PR item" }));
    expect(
      within(screen.getByLabelText("Publishing item detail")).getByRole("button", {
        name: /Opening/i,
      })
    ).toBeDisabled();

    resolvers[1]?.(
      new Response(
        JSON.stringify({
          prUrl: "https://github.com/jakebutler/corvo-labs-dot-com/pull/43",
          branchName: "resonate/blog-b",
          sanitizedResponse: { number: 43, state: "open" },
        }),
        { status: 200 }
      )
    );

    await waitFor(() =>
      expect(
        screen.getByText(
          "Opened Corvo Blog PR: https://github.com/jakebutler/corvo-labs-dot-com/pull/43"
        )
      ).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    await waitFor(() => {
      const firstButton = within(screen.getByLabelText("Publishing item detail")).getByRole(
        "button",
        { name: "Open PR" }
      );
      expect(firstButton).not.toBeDisabled();
      expect(firstButton).not.toHaveAttribute("aria-busy");
    });

    fireEvent.click(screen.getByRole("button", { name: "Details Second Corvo Blog PR item" }));
    await waitFor(() => {
      const secondButton = within(screen.getByLabelText("Publishing item detail")).getByRole(
        "button",
        { name: "Open PR" }
      );
      expect(secondButton).not.toBeDisabled();
      expect(secondButton).not.toHaveAttribute("aria-busy");
    });
  }, 15000);

  it("checks server-owned article publication evidence without trusting a client merge receipt", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            prNumber: 53,
            prStatus: "merged",
            prUrl: "https://github.com/jakebutler/corvo-labs-dot-com/pull/53",
          }),
          { status: 200 }
        )
      )
    );
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (reference === "publishing:listCalendarItems") return [blogItemWithPr];
      return undefined;
    });

    render(<PersistedPublishingPanel />);
    fireEvent.click(
      screen.getByRole("button", { name: "Details Approved Corvo Blog PR item with PR" })
    );
    fireEvent.click(
      within(screen.getByLabelText("Publishing item detail")).getByRole("button", {
        name: "Check PR status",
      })
    );

    await waitFor(()=>expect(checkArticlePublicationMock).toHaveBeenCalledWith({postId:"post_5"}));
    expect(recordBlogPrStatusMock).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();

  });

  it("highlights stock phrasing as the author types in the composer", () => {
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Inspect Approved Reddit validation item" }));
    const detail = within(screen.getByLabelText("Publishing item detail"));
    const field = detail.getByLabelText("Content");
    fireEvent.change(field, { target: { value: "Our world-class paper boat sank." } });
    expect(detail.getByText("world-class", { selector: "mark" })).toBeVisible();
    expect(field).toHaveValue("Our world-class paper boat sank.");
    expect(updateContentMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps optional style notes folded below the fixes", () => {
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Inspect Approved Reddit validation item" }));
    const detail = within(screen.getByLabelText("Publishing item detail"));
    fireEvent.change(detail.getByLabelText("Content"), { target: { value: "A robust, world-class paper boat." } });
    expect(detail.getByRole("list", { name: "Writing suggestions" })).toHaveTextContent("world-class");
    expect(detail.getByText("Show 1 style note")).toBeVisible();
    expect(detail.getByRole("list", { name: "Style notes", hidden: true })).not.toBeVisible();
  });

  it("stops at a stale first call, keeps the text and explicitly reloads all fields", async () => {
    updateContentMock.mockRejectedValueOnce(new ConvexError({code:"SAVE_REFUSED_STALE"}));
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", {name:"Inspect Approved Reddit validation item"}));
    const detail = within(screen.getByLabelText("Publishing item detail"));
    fireEvent.change(detail.getByLabelText("Content"), {target:{value:"Keep my words."}});
    fireEvent.change(detail.getByLabelText("Date"), {target:{value:"2026-06-19"}});
    fireEvent.click(detail.getByRole("button", {name:"Save Composer Changes"}));
    expect(await detail.findByText("This post changed somewhere else.")).toBeInTheDocument();
    expect(rescheduleMock).not.toHaveBeenCalled();
    expect(detail.getByLabelText("Content")).toHaveValue("Keep my words.");
    fireEvent.click(detail.getByRole("button", {name:"Reload"}));
    expect(detail.getByLabelText("Content")).toHaveValue(approvedItem.post.content);
    expect(detail.getByLabelText("Date")).toHaveValue(approvedItem.intent.scheduledDate);
  });

  it("keeps the original version across a reactive date update and quiet text save", async () => {
    let current = approvedItem;
    const query=vi.mocked(useQuery).getMockImplementation()!;
    vi.mocked(useQuery).mockImplementation((ref,args)=>ref==="publishing:listCalendarItems"?[current]:query(ref,args));
    updateContentMock.mockResolvedValueOnce({changed:false,saveVersion:"other-tab"});
    rescheduleMock.mockRejectedValueOnce(new ConvexError({code:"SAVE_REFUSED_STALE"}));
    const view=render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", {name:"Inspect Approved Reddit validation item"}));
    const detail = within(screen.getByLabelText("Publishing item detail"));
    fireEvent.change(detail.getByLabelText("Content"), {target:{value:"Matching edit."}});
    fireEvent.change(detail.getByLabelText("Date"), {target:{value:"2026-06-19"}});
    current={...current,saveVersion:"other-tab",intent:{...current.intent,scheduledDate:"2026-06-18"}};
    view.rerender(<PersistedPublishingPanel />);
    fireEvent.click(detail.getByRole("button",{name:"Save Composer Changes"}));
    expect(await detail.findByText("This post changed somewhere else.")).toBeInTheDocument();
    for(const mutation of [updateContentMock,rescheduleMock])expect(mutation).toHaveBeenCalledWith(expect.objectContaining({expectedSaveVersion:"original"}));
    expect(detail.getByLabelText("Date")).toHaveValue("2026-06-19");
    fireEvent.click(detail.getByRole("button",{name:"Reload"}));
    expect(detail.getByLabelText("Date")).toHaveValue("2026-06-18");
    fireEvent.change(detail.getByLabelText("Date"),{target:{value:"2026-06-20"}});
    fireEvent.click(detail.getByRole("button",{name:"Save Composer Changes"}));
    await waitFor(()=>expect(rescheduleMock).toHaveBeenLastCalledWith(expect.objectContaining({expectedSaveVersion:"other-tab"})));
  });

  it("does not submit suggested blog defaults when only the date was edited", async () => {
    const current = { ...blogItem, post: { ...blogItem.post, blogAuthor: undefined, blogCategory: undefined, blogSlug: undefined, blogPublicationIntent: undefined } };
    const query = vi.mocked(useQuery).getMockImplementation()!;
    vi.mocked(useQuery).mockImplementation((ref,args) => ref === "publishing:listCalendarItems" ? [current] : query(ref,args));
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = within(screen.getByLabelText("Publishing item detail"));
    fireEvent.change(detail.getByLabelText("Date"), { target: { value: "2026-06-19" } });
    fireEvent.click(detail.getByRole("button", { name: "Save Composer Changes" }));
    await waitFor(() => expect(rescheduleMock).toHaveBeenCalledTimes(1));
    expect(updateBlogMetadataMock).not.toHaveBeenCalled();
    expect(updateContentMock).not.toHaveBeenCalled();
  });

  it("refreshes untouched blog fields before editing and pins the latest version for a new edit", async () => {
    let current = blogItem;
    const query=vi.mocked(useQuery).getMockImplementation()!;
    vi.mocked(useQuery).mockImplementation((ref,args)=>ref==="publishing:listCalendarItems"?[current]:query(ref,args));
    const view = render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button",{name:"Details Approved Corvo Blog PR item"}));
    const detail=within(screen.getByLabelText("Publishing item detail"));
    current={...current,saveVersion:"other-tab",post:{...current.post, blogExcerpt:"Other tab's latest excerpt."}};
    view.rerender(<PersistedPublishingPanel />);
    expect(detail.getByLabelText("Excerpt")).toHaveValue(current.post.blogExcerpt);
    fireEvent.change(detail.getByLabelText("Content"),{target:{value:"Fresh article edit."}});
    fireEvent.click(detail.getByRole("button",{name:"Save Composer Changes"}));
    await waitFor(()=>expect(updateContentMock).toHaveBeenCalledWith(expect.objectContaining({expectedSaveVersion:"other-tab"})));
    expect(updateBlogMetadataMock).not.toHaveBeenCalled();
    await waitFor(()=>expect(detail.getByLabelText("Content")).toBeEnabled());
    current={...current,saveVersion:"saved",post:{...current.post,content:"Fresh article edit."}};
    view.rerender(<PersistedPublishingPanel />);
    fireEvent.change(detail.getByLabelText("Excerpt"),{target:{value:"New excerpt."}});
    fireEvent.click(detail.getByRole("button",{name:"Save Composer Changes"}));
    await waitFor(()=>expect(updateBlogMetadataMock).toHaveBeenCalledWith(expect.objectContaining({expectedSaveVersion:"saved"})));
  });

  it("asks once, retries with consent and advances through blog and date saves", async () => {
    updateContentMock.mockRejectedValueOnce(new ConvexError({code:"SAVE_NEEDS_ACKNOWLEDGEMENT"}));
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button",{name:"Details Approved Corvo Blog PR item"}));
    const detail=within(screen.getByLabelText("Publishing item detail"));
    fireEvent.change(detail.getByLabelText("Content"),{target:{value:"New article copy."}});
    fireEvent.change(detail.getByLabelText(/Excerpt/i),{target:{value:"New excerpt."}});
    fireEvent.change(detail.getByLabelText("Date"),{target:{value:"2026-06-19"}});
    fireEvent.click(detail.getByRole("button",{name:"Save Composer Changes"}));
    const question=await detail.findByRole("alertdialog");
    expect(question).toHaveTextContent("Editing returns this post to draft. Edit anyway?");
    expect(updateBlogMetadataMock).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole("button",{name:"Edit anyway"}));
    await waitFor(()=>expect(rescheduleMock).toHaveBeenCalledWith(expect.objectContaining({expectedSaveVersion:"blog"})));

    expect(updateContentMock).toHaveBeenCalledTimes(2);
    expect(updateContentMock).toHaveBeenLastCalledWith(expect.objectContaining({expectedSaveVersion:"original",acknowledgeApprovalReset:true}));
    expect(updateBlogMetadataMock).toHaveBeenCalledWith(expect.objectContaining({expectedSaveVersion:"text"}));
    expect(detail.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("keeps the pending text and date when approval reset is declined", async () => {
    updateContentMock.mockRejectedValueOnce(new ConvexError({code:"SAVE_NEEDS_ACKNOWLEDGEMENT"}));
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", {name:"Inspect Approved Reddit validation item"}));
    const detail=within(screen.getByLabelText("Publishing item detail"));
    fireEvent.change(detail.getByLabelText("Content"), {target:{value:"Keep this copy."}});
    fireEvent.change(detail.getByLabelText("Date"), {target:{value:"2026-06-19"}});
    fireEvent.click(detail.getByRole("button",{name:"Save Composer Changes"}));
    const question=await detail.findByRole("alertdialog");
    fireEvent.click(within(question).getByRole("button",{name:"Cancel"}));
    await waitFor(()=>expect(detail.getByLabelText("Content")).toBeEnabled());
    expect(detail.getByLabelText("Content")).toHaveValue("Keep this copy.");
    expect(detail.getByLabelText("Date")).toHaveValue("2026-06-19");
    expect(updateContentMock).toHaveBeenCalledTimes(1);
    expect(rescheduleMock).not.toHaveBeenCalled();
  });

  it("shows the stored status and stops editing on a protected send", async () => {
    updateContentMock.mockRejectedValueOnce(new ConvexError({code:"SAVE_REFUSED_SENT"}));
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", {name:"Inspect Approved Reddit validation item"}));
    const detail=within(screen.getByLabelText("Publishing item detail"));
    fireEvent.change(detail.getByLabelText("Content"), {target:{value:"Keep this copy."}});
    fireEvent.click(detail.getByRole("button",{name:"Save Composer Changes"}));
    expect(await detail.findByText(/This post can no longer be edited.*Scheduled/i)).toBeInTheDocument();
    expect(detail.getByLabelText("Content")).toHaveValue("Keep this copy.");
    expect(rescheduleMock).not.toHaveBeenCalled();
  });

  it("saves content edits through the single composer and clears approval", async () => {
    render(<PersistedPublishingPanel />);

    fireEvent.click(screen.getByRole("button", { name: "Inspect Approved Reddit validation item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    expect(within(detail).getByText("Composer")).toBeInTheDocument();

    fireEvent.change(within(detail).getByLabelText("Content"), {
      target: { value: "Updated Reddit post body that needs review again." },
    });
    expect(within(detail).getByText("Content or metadata changed: saving will clear approval.")).toBeInTheDocument();

    fireEvent.click(within(detail).getByRole("button", { name: "Save Composer Changes" }));

    await waitFor(() =>
      expect(updateContentMock).toHaveBeenCalledWith({
        expectedSaveVersion: "original",
        postId: "post_2",
        title: "Approved Reddit validation item",
        content: "Updated Reddit post body that needs review again.",
      })
    );
    expect(rescheduleMock).not.toHaveBeenCalled();
    expect(
      await screen.findByText("Saved composer changes and cleared approval for re-review.")
    ).toBeInTheDocument();
  });

  it("locks article inputs while its save is in flight", async () => {
    let finish!: () => void;
    updateContentMock.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve({ changed: true, saveVersion: "text" }); }));
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Inspect Approved Reddit validation item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    fireEvent.change(within(detail).getByLabelText("Content"), { target: { value: "Submitted article snapshot." } });
    fireEvent.click(within(detail).getByRole("button", { name: "Save Composer Changes" }));
    expect(within(detail).getByLabelText("Title")).toBeDisabled();
    expect(within(detail).getByLabelText("Content")).toBeDisabled();
    finish();
    await waitFor(() => expect(within(detail).getByLabelText("Content")).not.toBeDisabled());
  });

  it("saves date-only composer edits without clearing approval", async () => {
    render(<PersistedPublishingPanel />);

    fireEvent.click(screen.getByRole("button", { name: "Inspect Approved Reddit validation item" }));
    const detail = screen.getByLabelText("Publishing item detail");

    fireEvent.change(within(detail).getByLabelText("Date"), {
      target: { value: "2026-06-19" },
    });
    fireEvent.change(within(detail).getByLabelText("Time"), {
      target: { value: "13:15" },
    });
    expect(within(detail).getByText("Schedule-only change: approval is preserved.")).toBeInTheDocument();

    fireEvent.click(within(detail).getByRole("button", { name: "Save Composer Changes" }));

    await waitFor(() =>
      expect(rescheduleMock).toHaveBeenCalledWith({
        expectedSaveVersion: "original",
        postId: "post_2",
        scheduledDate: "2026-06-19",
        scheduledTime: "13:15",
        timezone: "America/Los_Angeles",
      })
    );
    expect(updateContentMock).not.toHaveBeenCalled();
    expect(await screen.findByText("Saved date/time changes without changing approval.")).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("saves a LinkedIn first comment as content requiring approval", async () => {
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Inspect Scheduled LinkedIn validation item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    fireEvent.change(within(detail).getByLabelText("First comment"), { target: { value: "https://corvolabs.com/blog/approved-article" } });
    expect(within(detail).getByText("Content or metadata changed: saving will clear approval.")).toBeInTheDocument();
    fireEvent.click(within(detail).getByRole("button", { name: "Save Composer Changes" }));
    await waitFor(() => expect(updateContentMock).toHaveBeenCalledWith({
        expectedSaveVersion: "original",
      postId: "post_1", title: unapprovedItem.post.title, content: unapprovedItem.post.content,
      linkedinFirstComment: "https://corvolabs.com/blog/approved-article",
    }));
    expect(submitBufferLiveMock).not.toHaveBeenCalled();
  });

  it("does not call GitHub when rescheduling a blog post without a PR URL", async () => {
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    fireEvent.change(within(detail).getByLabelText("Date"), { target: { value: "2026-06-21" } });
    fireEvent.click(within(detail).getByRole("button", { name: "Save Composer Changes" }));
    await waitFor(() =>
      expect(rescheduleMock).toHaveBeenCalledWith(
        expect.objectContaining({ postId: "post_4", scheduledDate: "2026-06-21" })
      )
    );
    expect(fetch).not.toHaveBeenCalled();
  });
  it("keeps visuals inside the saved blog composer and blocks unsaved article input", () => {
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    const visuals = within(detail).getByRole("region", { name: "Editorial visuals" });
    expect(visuals).toHaveTextContent("Saved post post_4 · Article is saved");
    fireEvent.change(within(detail).getByLabelText("Content"), { target: { value: "Unsaved new story" } });
    expect(visuals).toHaveTextContent("Save article changes first");
  });

  it("shows a newly persisted figure placement in an otherwise clean open composer", () => {
    let current = blogItem;
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (reference === "publishing:listCalendarItems") return [current];
      return undefined;
    });
    const view = render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    current = { ...blogItem, post: { ...blogItem.post, content: `${blogItem.post.content}\n\nReviewed figure placement.` } };
    view.rerender(<PersistedPublishingPanel />);
    const detail = screen.getByLabelText("Publishing item detail");
    expect(within(detail).getByLabelText("Content")).toHaveValue(current.post.content);
    expect(within(detail).getByRole("region", { name: "Editorial visuals" })).toHaveTextContent("Article is saved");
  });

  it("recognizes the persisted acknowledgement of its own article edit without a false conflict", () => {
    let current = blogItem;
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (reference === "publishing:listCalendarItems") return [current];
      return undefined;
    });
    const view = render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    fireEvent.change(within(detail).getByLabelText("Content"), { target: { value: "Saved author edit." } });
    current = { ...blogItem, post: { ...blogItem.post, content: "Saved author edit." } };
    view.rerender(<PersistedPublishingPanel />);
    expect(within(detail).queryByRole("button", { name: "Reload saved article" })).not.toBeInTheDocument();
    expect(within(detail).getByRole("region", { name: "Editorial visuals" })).toHaveTextContent("Article is saved");
  });

  it("recognizes its trimmed title acknowledgement without a false conflict", () => {
    let current = blogItem;
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (reference === "publishing:listCalendarItems") return [current];
      return undefined;
    });
    const view = render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    fireEvent.change(within(detail).getByLabelText("Title"), { target: { value: "  Saved normalized title  " } });
    current = { ...blogItem, post: { ...blogItem.post, title: "Saved normalized title" } };
    view.rerender(<PersistedPublishingPanel />);
    expect(within(detail).queryByRole("button", { name: "Reload saved article" })).not.toBeInTheDocument();
    expect(within(detail).getByLabelText("Title")).toHaveValue("Saved normalized title");
  });

  it("preserves unsaved text and requires an explicit reload after the saved article changes", () => {
    let current = blogItem;
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (reference === "publishing:listCalendarItems") return [current];
      return undefined;
    });
    const view = render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Details Approved Corvo Blog PR item" }));
    const detail = screen.getByLabelText("Publishing item detail");
    fireEvent.change(within(detail).getByLabelText("Content"), { target: { value: "Unsaved author edit." } });
    current = { ...blogItem, post: { ...blogItem.post, content: `${blogItem.post.content}\n\nReviewed figure placement.` } };
    view.rerender(<PersistedPublishingPanel />);
    expect(within(detail).getByLabelText("Content")).toHaveValue("Unsaved author edit.");
    expect(within(detail).getByRole("button", { name: "Save Composer Changes" })).toBeDisabled();
    fireEvent.click(within(detail).getByRole("button", { name: "Reload saved article" }));
    expect(within(detail).getByLabelText("Content")).toHaveValue(current.post.content);
  });

  it("reschedules blog posts with an open PR through Convex without client GitHub calls", async () => {
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (reference === "publishing:listCalendarItems") return [blogItemWithPr];
      return undefined;
    });
    render(<PersistedPublishingPanel />);
    fireEvent.click(
      screen.getByRole("button", { name: "Details Approved Corvo Blog PR item with PR" })
    );
    const detail = screen.getByLabelText("Publishing item detail");
    fireEvent.change(within(detail).getByLabelText("Date"), { target: { value: "2026-06-22" } });
    fireEvent.change(within(detail).getByLabelText("Time"), { target: { value: "11:00" } });
    fireEvent.click(within(detail).getByRole("button", { name: "Save Composer Changes" }));
    await waitFor(() =>
      expect(rescheduleMock).toHaveBeenCalledWith({
        expectedSaveVersion: "original",
        postId: "post_5",
        scheduledDate: "2026-06-22",
        scheduledTime: "11:00",
        timezone: "America/Los_Angeles",
      })
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("deletes a draft from the detail drawer", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<PersistedPublishingPanel />);
    fireEvent.click(
      screen.getByRole("button", { name: "Details Scheduled LinkedIn validation item" })
    );
    const detail = screen.getByLabelText("Publishing item detail");
    fireEvent.click(
      within(detail).getByRole("button", {
        name: "Delete Scheduled LinkedIn validation item",
      })
    );
    await waitFor(() =>
      expect(deletePostMock).toHaveBeenCalledWith({ postId: "post_1" })
    );
    expect(screen.queryByLabelText("Publishing item detail")).toBeNull();
  });

  it("opens an undated draft from the unscheduled section", () => {
    const item = {
      ...unapprovedItem,
      post: { ...unapprovedItem.post, scheduledDate: undefined, scheduledTime: undefined },
      intent: { ...unapprovedItem.intent, scheduledDate: undefined, scheduledTime: undefined },
    };
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") return [{ brandId: "corvo", name: "Corvo Labs" }];
      if (reference === "publishing:listCalendarItems") return [item];
      return undefined;
    });
    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: `Open composer for ${item.post.title}` }));
    expect(screen.getByLabelText("Publishing item detail")).toBeInTheDocument();
    expect(screen.getByLabelText("Date")).toHaveValue("");
  });

  it("explains an archived editor link without opening the composer", () => {
    vi.mocked(useQuery).mockImplementation(ref => {
      if (ref === "publishing:listBrands") return [{brandId:"corvo"}];
      if (ref === "publishing:getCalendarItem") return {...approvedItem, archivedSeriesId:"series_1"};
      if (ref === "publishing:listCalendarItems") return [];
    });
    render(<PersistedPublishingPanel initialPostId="post_2" />);
    expect(screen.getByText(/series is archived/i)).toBeVisible();
    expect(screen.queryByLabelText("Title")).toBeNull();
  });

  it("offers to restore an archived post instead of opening the composer", () => {
    vi.mocked(useQuery).mockImplementation(ref => {
      if (ref === "publishing:listBrands") return [{brandId:"corvo"}];
      if (ref === "publishing:getCalendarItem") return {...approvedItem, post: {...approvedItem.post, archivedAt: 1}};
      if (ref === "publishing:listCalendarItems") return [];
    });
    render(<PersistedPublishingPanel initialPostId="post_2" />);
    expect(screen.getByText("This post is archived")).toBeVisible();
    expect(screen.getByRole("button", {name:"Restore"})).toBeEnabled();
    expect(screen.queryByText(/Changes you did not save/)).toBeNull();
    expect(screen.queryByLabelText("Title")).toBeNull();
  });

  it("keeps what was typed when the post is archived in another tab, and gives it back with the post", () => {
    const item = (archivedAt?: number) => ({...unapprovedItem, post: {...unapprovedItem.post, archivedAt}});
    let now = item();
    vi.mocked(useQuery).mockImplementation(ref => {
      if (ref === "publishing:listBrands") return [{brandId:"corvo"}];
      if (ref === "publishing:getCalendarItem") return now;
      if (ref === "publishing:listCalendarItems") return now.post.archivedAt === undefined ? [now] : [];
    });
    const view = render(<PersistedPublishingPanel initialPostId="post_1" />);
    fireEvent.change(screen.getByLabelText("Title"), {target:{value:"Words I did not save"}});
    now = item(1);
    view.rerender(<PersistedPublishingPanel initialPostId="post_1" />);
    expect(screen.getByText("This post is archived")).toBeVisible();
    expect(screen.getByText(/Changes you did not save come back with it, unless you open another post first/)).toBeVisible();
    expect(screen.getByLabelText("Title")).not.toBeVisible();
    expect(screen.queryByRole("button", {name:/save/i})).toBeNull();
    now = item();
    view.rerender(<PersistedPublishingPanel initialPostId="post_1" />);
    expect(screen.queryByText("This post is archived")).toBeNull();
    expect(screen.getByLabelText("Title")).toBeVisible();
    expect(screen.getByLabelText("Title")).toHaveValue("Words I did not save");
  });

  it("opens a cancelled composer link without changing filters", () => {
    const item = {...approvedItem, post: {...approvedItem.post, status: "cancelled"}};
    vi.mocked(useQuery).mockImplementation(ref => {
      if (ref === "publishing:listBrands") return [{brandId:"corvo"}];
      if (ref === "publishing:getCalendarItem") return item;
      if (ref === "publishing:listCalendarItems") return [];
    });
    render(<PersistedPublishingPanel initialPostId="post_2" />);
    expect(screen.getByLabelText("Title")).toHaveValue(item.post.title);
    expect(screen.getByRole("checkbox", {name:"Cancelled"})).not.toBeChecked();
    expect(latestFilters()).toEqual(defaults);
  });

  it("preserves edits through a filter change and closes when the fallback becomes null", () => {
    let fallback: typeof unapprovedItem | null | undefined;
    vi.mocked(useQuery).mockImplementation((ref, args) => {
      if (ref === "publishing:listBrands") return [{brandId:"corvo"}];
      if (ref === "publishing:listCalendarItems") return (args as {brandIds:string[]}).brandIds.includes("corvo") ? [unapprovedItem] : [];
      if (ref === "publishing:getCalendarItem") return fallback;
    });
    const view = render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", {name:"Details Scheduled LinkedIn validation item"}));
    fireEvent.change(screen.getByLabelText("Title"), {target:{value:"Unsaved"}});
    fireEvent.click(screen.getByRole("checkbox", {name:"Corvo Labs"}));
    expect(useQuery).toHaveBeenCalledWith("publishing:getCalendarItem", {postId:"post_1"});
    expect(screen.getByLabelText("Title")).toHaveValue("Unsaved");
    fallback = unapprovedItem;
    view.rerender(<PersistedPublishingPanel />);
    expect(screen.getByText("This post is hidden by your filters.")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("Unsaved");
    fallback = null;
    view.rerender(<PersistedPublishingPanel />);
    expect(screen.queryByLabelText("Publishing item detail")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", {name:"Corvo Labs"}));
    expect(screen.queryByLabelText("Publishing item detail")).toBeNull();
  });

  it("selects a post when initialPostId matches a visible calendar item", () => {
    render(<PersistedPublishingPanel initialPostId="post_2" />);
    expect(useQuery).toHaveBeenCalledWith("publishing:getCalendarItem", "skip");
    const detail = screen.getByLabelText("Publishing item detail");
    expect(within(detail).getByRole("heading", { level: 3, name: "Approved Reddit validation item" })).toBeInTheDocument();
  });

  it("renders ISO scheduled dates on the calendar grid and composer", async () => {
    const isoItem = {
      ...unapprovedItem,
      post: {
        ...unapprovedItem.post,
        scheduledDate: "2026-06-12T09:00:00.000Z",
      },
      intent: {
        ...unapprovedItem.intent,
        scheduledDate: "2026-06-12T09:00:00.000Z",
      },
    };
    vi.mocked(useQuery).mockImplementation((query) => {
      if (query === "publishing:listBrands") {
        return [
          { brandId: "personal", name: "Personal" },
          { brandId: "corvo", name: "Corvo Labs" },
          { brandId: "lower-db", name: "the lower dB" },
          { brandId: "freshproof", name: "FreshProof" },
        ];
      }
      if (query === "publishing:listCalendarItems") return [isoItem];
      if (query === "publishing:bufferLiveSubmissionEnabled") {
        return { enabled: bufferLiveEnabledMock };
      }
      return undefined;
    });

    render(<PersistedPublishingPanel />);
    expect(await screen.findByRole("button", { name: "Inspect Scheduled LinkedIn validation item" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Inspect Scheduled LinkedIn validation item" }));
    expect(screen.getByLabelText("Date")).toHaveValue("2026-06-12");
  });

  it("uses labeled simulate path when Buffer live gate is off", async () => {
    render(<PersistedPublishingPanel devMode />);
    expect(screen.queryByRole("button", { name: /submit to buffer/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /simulate submission/i }).length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole("button", { name: /simulate submission/i })[1]);
    await waitFor(() =>
      expect(submitMockProviderMock).toHaveBeenCalledWith({
        postId: "post_2",
        mode: "success",
      })
    );
    expect(submitBufferLiveMock).not.toHaveBeenCalled();
  });

  it("offers reviewed scheduling for approved LinkedIn posts when live sending is on", async () => {
    bufferLiveEnabledMock = true;
    const approvedLinkedIn = {
      ...unapprovedItem,
      post: {
        ...unapprovedItem.post,
        _id: "post_li_live",
        title: "Approved LinkedIn live item",
        approvalState: "approved",
        status: "scheduled",
      },
      intent: {
        ...unapprovedItem.intent,
        _id: "intent_li_live",
      },
    };
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") {
        return [{ brandId: "corvo", name: "Corvo Labs" }];
      }
      if (reference === "publishing:listCalendarItems") {
        return [approvedLinkedIn];
      }
      if (reference === "publishing:bufferLiveSubmissionEnabled") {
        return { enabled: true };
      }
      return undefined;
    });

    render(<PersistedPublishingPanel />);
    expect(screen.queryByRole("button", { name: /simulate submission/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Schedule…" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /submit to buffer|retry buffer/i })).toBeNull();
    expect(submitBufferLiveMock).not.toHaveBeenCalled();
    expect(submitMockProviderMock).not.toHaveBeenCalled();
  });

  it("cancels LinkedIn posts through Buffer when live gate is on", async () => {
    bufferLiveEnabledMock = true;
    const submittedLinkedIn = {
      ...unapprovedItem,
      post: {
        ...unapprovedItem.post,
        _id: "post_li_cancel",
        title: "Submitted LinkedIn live item",
        approvalState: "approved",
        status: "submitted",
      },
      providerState: {
        providerId: "buffer",
        status: "submitted",
        providerPostId: "buffer-xyz",
        simulated: false,
      },
    };
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") {
        return [{ brandId: "corvo", name: "Corvo Labs" }];
      }
      if (reference === "publishing:listCalendarItems") {
        return [submittedLinkedIn];
      }
      if (reference === "publishing:bufferLiveSubmissionEnabled") {
        return { enabled: true };
      }
      return undefined;
    });

    render(<PersistedPublishingPanel />);
    fireEvent.click(screen.getByRole("button", { name: /cancel in buffer/i }));
    await waitFor(() =>
      expect(cancelBufferLiveMock).toHaveBeenCalledWith({
        postId: "post_li_cancel",
        intentType: "cancel",
      })
    );
    expect(recordProviderIntentMock).not.toHaveBeenCalled();
  });

  it("offers a review for unapproved LinkedIn instead of the old direct send", async () => {
    bufferLiveEnabledMock = true;
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") {
        return [{ brandId: "corvo", name: "Corvo Labs" }];
      }
      if (reference === "publishing:listCalendarItems") {
        return [unapprovedItem];
      }
      if (reference === "publishing:bufferLiveSubmissionEnabled") {
        return { enabled: true };
      }
      return undefined;
    });

    render(<PersistedPublishingPanel />);
    expect(screen.getByRole("button", { name: "Schedule…" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /submit to buffer/i })).toBeNull();
    expect(submitBufferLiveMock).not.toHaveBeenCalled();
  });

  it("hides LinkedIn simulate controls while Buffer gate query is loading", async () => {
    bufferLiveEnabledMock = false;
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "publishing:listBrands") {
        return [{ brandId: "corvo", name: "Corvo Labs" }];
      }
      if (reference === "publishing:listCalendarItems") {
        return [unapprovedItem];
      }
      if (reference === "publishing:bufferLiveSubmissionEnabled") {
        return undefined;
      }
      return undefined;
    });

    render(<PersistedPublishingPanel devMode />);
    expect(screen.queryByRole("button", { name: /submit to buffer/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /simulate submission/i })).not.toBeInTheDocument();
  });


  it("derives calendar brand filters from the selected owned non-Corvo series", () => {
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "series:list") return [{_id: "series-lower-db", brandId: "lower-db", title: "Lower DB series"}];
      if (reference === "publishing:listBrands") return [{brandId: "lower-db", name: "Lower DB"}];
      if (reference === "publishing:listCalendarItems") return [];
      return undefined;
    });
    render(<PersistedPublishingPanel initialSeriesId="series-lower-db" />);
    expect(useQuery).toHaveBeenCalledWith("publishing:listCalendarItems", {
      ...defaults, brandIds: ["lower-db"], seriesId: "series-lower-db",
    });
  });
  it("holds an unavailable calendar series until the user selects an accessible filter", () => {
    vi.mocked(useQuery).mockImplementation((reference) => {
      if (reference === "series:list") return [];
      if (reference === "publishing:listBrands") return [{brandId: "corvo", name: "Corvo Labs"}];
      if (reference === "publishing:listCalendarItems") return [];
      return undefined;
    });
    render(<PersistedPublishingPanel initialSeriesId="unavailable-series" />);
    expect(screen.getByText(/This series is unavailable/)).toBeInTheDocument();
    expect(vi.mocked(useQuery).mock.calls.filter(([ref]) => ref === "publishing:listCalendarItems").every(([,args]) => args === "skip")).toBe(true);
    fireEvent.change(screen.getByRole("combobox", {name: "Calendar series filter"}), {target: {value: ""}});
    expect(screen.queryByText(/This series is unavailable/)).not.toBeInTheDocument();
    expect(vi.mocked(useQuery).mock.calls.some(([ref,args]) => ref === "publishing:listCalendarItems" && args !== "skip")).toBe(true);
  });
});
