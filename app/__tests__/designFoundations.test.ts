import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { tokens } from "@/components/shell/tokens";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const css = read("app/globals.css");
const declarations = (block: string) => Object.fromEntries(
  [...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]),
);
const root = declarations(css.match(/:root\s*\{([^}]+)\}/)![1]);
const theme = declarations(css.match(/@theme inline\s*\{([^}]+)\}/)![1]);
const colors = {
  canvas: "#f7f7f4", surface: "#ffffff", sunken: "#efefe9",
  ink: "#111827", "ink-muted": "#4b5563", "ink-subtle": "#646b79",
  line: "rgba(17,24,39,.12)", "line-strong": "rgba(17,24,39,.22)",
  action: "#15616d", "action-hover": "#104d56", "action-soft": "#e4f0f1", "on-action": "#ffffff",
  attention: "#8a4b00", "attention-soft": "#fff3e2", "attention-mark": "#e06c00",
  danger: "#a32318", "danger-soft": "#fdeeec", success: "#17663a", "success-soft": "#e7f4ea",
  yours: "#4a3a8c", "yours-soft": "#ece9f7",
};
const sizes = { xs: [12, 16], sm: [13, 18], md: [14, 20], lg: [16, 24], xl: [20, 28], "2xl": [24, 32] };
const mappings = {
  background: "canvas", foreground: "ink", card: "surface", "card-foreground": "ink",
  popover: "surface", "popover-foreground": "ink", primary: "action", "primary-foreground": "on-action",
  secondary: "sunken", "secondary-foreground": "ink", muted: "sunken", "muted-foreground": "ink-muted",
  accent: "action-soft", "accent-foreground": "ink", destructive: "danger", border: "line", input: "line-strong", ring: "action",
  sidebar: "surface", "sidebar-foreground": "ink", "sidebar-primary": "action", "sidebar-primary-foreground": "on-action",
  "sidebar-accent": "action-soft", "sidebar-accent-foreground": "ink", "sidebar-border": "line", "sidebar-ring": "action",
};

function luminance(hex: string) {
  const channels = hex.slice(1).match(/../g)!.map((channel) => {
    const value = parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

describe("UX-06 design foundations", () => {
  it("defines every normative token and its Tailwind utility without redefining existing text sizes", () => {
    for (const [name, value] of Object.entries(colors)) {
      expect(root[`--rs-${name}`], name).toBe(value);
      expect(theme[`--color-rs-${name}`], name).toBe(`var(--rs-${name})`);
    }
    for (const [name, [size, lineHeight]] of Object.entries(sizes)) {
      expect(root[`--rs-text-${name}`]).toBe(`${size}px`);
      expect(theme[`--text-rs-${name}`]).toBe(`var(--rs-text-${name})`);
      expect(theme[`--text-rs-${name}--line-height`]).toBe(`${lineHeight}px`);
      expect(theme).not.toHaveProperty(`--text-${name}`);
    }
    for (const [name, size] of [["control", "8px"], ["panel", "12px"]]) {
      expect(root[`--rs-radius-${name}`]).toBe(size);
      expect(theme[`--radius-${name}`]).toBe(`var(--rs-radius-${name})`);
    }
    expect(root["--rs-shadow-overlay"]).toBe("0 18px 48px -12px rgba(17,24,39,.28), 0 2px 6px rgba(17,24,39,.08)");
    expect(theme["--shadow-overlay"]).toBe("var(--rs-shadow-overlay)");
    expect(root["--rs-font"]).toBe('var(--font-geist), ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif');
    expect(theme["--font-sans"]).toBe("var(--rs-font)");
  });

  it("maps shadcn and sidebar variables onto the shared palette", () => {
    for (const [name, token] of Object.entries(mappings)) {
      expect(root[`--${name}`], name).toBe(`var(--rs-${token})`);
    }
    expect(root["--radius"]).toBe("8px");
  });

  it("keeps all required text and surface pairs at WCAG AA contrast", () => {
    const pairs = [
      ...["ink", "ink-muted", "ink-subtle"].flatMap((ink) => ["canvas", "surface", "sunken"].map((surface) => [ink, surface])),
      ["on-action", "action"], ["on-action", "action-hover"], ["attention", "attention-soft"],
      ["danger", "danger-soft"], ["success", "success-soft"], ["action", "surface"],
    ];
    for (const [foreground, background] of pairs) {
      const a = luminance(root[`--rs-${foreground}`] ?? "#ffffff");
      const b = luminance(root[`--rs-${background}`] ?? "#ffffff");
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("uses next/font for Geist and the preserved Forum utility without an external stylesheet or body override", () => {
    expect(css).not.toMatch(/fonts\.googleapis\.com|@import\s+url\(/);
    const withoutLayers = css.replace(/@layer\s+base\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, "");
    expect(withoutLayers).not.toMatch(/(?:^|\})\s*body\s*\{[^}]*font-family/s);
    expect(theme["--font-forum"]).toBe('var(--font-forum-loaded), serif');
    expect(css).toMatch(/\.font-forum\s*\{\s*font-family:\s*var\(--font-forum-loaded\), serif;/);
    const layout = read("app/layout.tsx");
    expect(layout).not.toMatch(/\bInter\b|--font-inter|inter\.variable/);
    expect(layout).toMatch(/Forum\(\{[\s\S]*?weight:\s*"400"[\s\S]*?display:\s*"swap"[\s\S]*?preload:\s*false/);
    expect(layout).toContain("forum.variable");
  });

  it("retains the shell token API and uses only semantic color classes", () => {
    expect(Object.keys(tokens).sort()).toEqual([
      "pageBg", "canvasBg", "accent", "accentBg", "accentBorder", "text", "textMuted", "textSubtle", "border", "panel", "panelPadding",
      "pillActive", "pillIdle", "notice", "noticeWarning", "maxWidth", "workspaceGrid", "sidebarStack",
    ].sort());
    expect(tokens.pageBg).toBe(tokens.canvasBg);
    expect(tokens.pageBg).toBe("bg-rs-canvas");
    expect(read("components/shell/tokens.ts")).not.toMatch(/#|\b(?:bg|text|border|ring)-(?:black|white|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-|\b)/);
    expect(tokens.accentBg).toBe("bg-rs-action-soft");
    expect(tokens.pillActive).toContain("bg-rs-action-soft");
    expect(tokens.notice).toContain("text-rs-action");
    expect(tokens.noticeWarning).toContain("bg-rs-attention-soft");
  });

  it("documents exactly the implemented tokens and keeps product records role-only", () => {
    const design = read("DESIGN.md");
    const cssTokens = [...new Set(css.match(/--rs-[\w-]+/g))].sort();
    const documentedTokens = [...new Set(design.match(/--rs-[\w-]+/g))].sort();
    expect(documentedTokens).toEqual(cssTokens);
    for (const issue of ["UX-07a", "UX-07b", "UX-07c", "UX-29b"]) expect(design).toContain(issue);
    const product = read("PRODUCT.md");
    expect(product).not.toMatch(/\bJake\b|\bJacob\b|Corvo|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|@\w+/i);
    for (const task of ["LinkedIn post", "GitHub issue", "this week", "account and service", "cannot send"]) expect(product).toContain(task);
  });
});
