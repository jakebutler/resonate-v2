# Design

Resonate has one light theme. This is the design contract for migrated screens.

## Tokens

The source is `app/globals.css`; values follow plan §5 and the publishing prototype.

| Name | Value | Use |
| --- | --- | --- |
| `--rs-canvas` | `#f7f7f4` | Page background on every migrated screen |
| `--rs-surface` | `#ffffff` | Panels, sheets and inputs |
| `--rs-sunken` | `#efefe9` | Table headers, rails, wells and previews |
| `--rs-ink` | `#111827` | Primary text |
| `--rs-ink-muted` | `#4b5563` | Secondary text |
| `--rs-ink-subtle` | `#646b79` | Tertiary text and placeholders; at least 4.5:1 on all three neutral surfaces |
| `--rs-line` | `rgba(17,24,39,.12)` | Panel and row borders |
| `--rs-line-strong` | `rgba(17,24,39,.22)` | Input and control borders |
| `--rs-action` | `#15616d` | Primary actions, links and focus rings |
| `--rs-action-hover` | `#104d56` | Hovered primary actions |
| `--rs-action-soft` | `#e4f0f1` | Selection and active controls |
| `--rs-on-action` | `#ffffff` | Text on action and action-hover |
| `--rs-attention` | `#8a4b00` | Attention text |
| `--rs-attention-soft` | `#fff3e2` | Attention notice background |
| `--rs-attention-mark` | `#e06c00` | Attention icon; never a button background |
| `--rs-danger` | `#a32318` | Destructive actions and error text |
| `--rs-danger-soft` | `#fdeeec` | Error background |
| `--rs-success` | `#17663a` | Confirmed state text |
| `--rs-success-soft` | `#e7f4ea` | Confirmed state background |
| `--rs-yours` | `#4a3a8c` | You post status only |
| `--rs-yours-soft` | `#ece9f7` | You post status background |
| `--rs-radius-control` | `8px` | Controls |
| `--rs-radius-panel` | `12px` | Panels |
| `--rs-font` | `var(--font-geist), ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif` | Geist with local system fallbacks |
| `--rs-text-xs` | `12px` | Type scale; see fixed line heights below |
| `--rs-text-sm` | `13px` | Type scale; see fixed line heights below |
| `--rs-text-md` | `14px` | Type scale; see fixed line heights below |
| `--rs-text-lg` | `16px` | Type scale; see fixed line heights below |
| `--rs-text-xl` | `20px` | Type scale; see fixed line heights below |
| `--rs-text-2xl` | `24px` | Type scale; see fixed line heights below |
| `--rs-shadow-overlay` | `0 18px 48px -12px rgba(17,24,39,.28), 0 2px 6px rgba(17,24,39,.08)` | Sheets, menus and overlays |

## Utilities and type

Color utilities use `bg-`, `text-`, `border-` and other Tailwind color prefixes with these names: `rs-canvas`, `rs-surface`, `rs-sunken`, `rs-ink`, `rs-ink-muted`, `rs-ink-subtle`, `rs-line`, `rs-line-strong`, `rs-action`, `rs-action-hover`, `rs-action-soft`, `rs-on-action`, `rs-attention`, `rs-attention-soft`, `rs-attention-mark`, `rs-danger`, `rs-danger-soft`, `rs-success`, `rs-success-soft`, `rs-yours`, `rs-yours-soft`. For example: `bg-rs-canvas`, `text-rs-ink-muted`, `border-rs-line`.

Use `rounded-control` (8px), `rounded-panel` (12px), and `shadow-overlay`. `font-sans` uses Geist.

| Utility | Size | Fixed line height |
| --- | --- | --- |
| `text-rs-xs` | 12px | 16px |
| `text-rs-sm` | 13px | 18px |
| `text-rs-md` | 14px | 20px |
| `text-rs-lg` | 16px | 24px |
| `text-rs-xl` | 20px | 28px |
| `text-rs-2xl` | 24px | 32px |

The body size for migrated screens is 14px. No other sizes. Existing Tailwind type utilities keep their values while screens migrate. Forum remains available as `font-forum` on legacy screens; both fonts are served locally through next/font. Forum uses swap and is not preloaded.

## shadcn mapping

| Variable | Token |
| --- | --- |
| `--background` | `--rs-canvas` |
| `--foreground` | `--rs-ink` |
| `--card` | `--rs-surface` |
| `--card-foreground` | `--rs-ink` |
| `--popover` | `--rs-surface` |
| `--popover-foreground` | `--rs-ink` |
| `--primary` | `--rs-action` |
| `--primary-foreground` | `--rs-on-action` |
| `--secondary` | `--rs-sunken` |
| `--secondary-foreground` | `--rs-ink` |
| `--muted` | `--rs-sunken` |
| `--muted-foreground` | `--rs-ink-muted` |
| `--accent` | `--rs-action-soft` |
| `--accent-foreground` | `--rs-ink` |
| `--destructive` | `--rs-danger` |
| `--border` | `--rs-line` |
| `--input` | `--rs-line-strong` |
| `--ring` | `--rs-action` |
| `--sidebar` | `--rs-surface` |
| `--sidebar-foreground` | `--rs-ink` |
| `--sidebar-primary` | `--rs-action` |
| `--sidebar-primary-foreground` | `--rs-on-action` |
| `--sidebar-accent` | `--rs-action-soft` |
| `--sidebar-accent-foreground` | `--rs-ink` |
| `--sidebar-border` | `--rs-line` |
| `--sidebar-ring` | `--rs-action` |

`--radius` is 8px. Chart variables and the existing `.dark` block are retained for compatibility; a dark theme is not supported.

## Rules

- Teal is the one action colour. Tangerine marks attention and is not a button colour.
- A page header has a title and actions; no label above the title.
- An empty state always carries an action.
- Use one light theme and the shared canvas on every migrated page.
- Use the type scale and two radii above.

## Primitives and ownership

| Issue | Primitives |
| --- | --- |
| UX-07a | Existing Button (primary, secondary, ghost, danger), Input, Select, Textarea, Badge, Modal, SlideOver and other existing UI controls move onto tokens |
| UX-07b | Stepper, Field, Panel, List, Notice, EmptyState, PageContainer, PageHeader, StatusPill; starts the /design gallery |
| UX-07c | Sheet, Toast, InlineSelect, BrandPicker, Skeleton; extends the gallery |
| UX-29b | AccountPicker in editor, series Basics and scheduling |

The old brand variables (`--ink-black`, `--stormy-teal`, `--papaya-whip`, `--vivid-tangerine`, `--brandy`) remain only for screens not yet moved. Migrated screens use the semantic tokens.
