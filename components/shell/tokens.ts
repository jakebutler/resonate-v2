/** Shared Resonate surface tokens — backed by the design contract in DESIGN.md. */
export const tokens = {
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
} as const;
