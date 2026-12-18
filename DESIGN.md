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

## Button

Use `primary` (the default) for the filled action, `secondary` for a surface button with a strong line, `ghost` for a quiet action, and `danger` for destructive actions on danger-soft. Primary uses action/on-action and action-hover; secondary uses ink on surface and sunken on hover; ghost uses ink with a 5% ink hover wash; danger uses danger text and border. All use the control radius and the same 2px action focus outline with a 2px offset. Disabled controls have 50% opacity and no hover change. Heights and public props are retained; body type is rs-md, small is rs-sm and extra-small is rs-xs.

Five compatibility names remain: `accent` (deprecated) and `default` map exactly to `primary`; `outline` maps to `secondary`; `destructive` maps to `danger`; `link` uses action text with an underline on hover. Choose one filled action when migrating screens; existing callers retain their names until their owning issue updates them.

## Existing primitives

| Primitive | Token behavior |
| --- | --- |
| Button | Four recommended variants and five compatibility names above; disabled and loading semantics retained |
| Input | Surface, strong line, control radius and action focus outline |
| Textarea | Surface, strong line, control radius and action focus outline |
| Select | Surface trigger, strong line and action focus outline; surface menu with overlay shadow |
| Badge | Semantic shadcn colors and rs-xs type |
| Card | Surface, line border and panel radius |
| Modal | Surface panel with overlay shadow; sans rs-lg semibold title |
| SlideOver | Surface sheet with overlay shadow; sans rs-lg semibold title and action-soft icon well |
| Toggle | Action checked state, strong-line unchecked state; delegates switch behavior |
| Dialog | Surface content with overlay shadow and token type |
| Drawer | Surface content with overlay shadow and token type |
| Sheet | Surface content with overlay shadow and token type |
| Popover | Surface content with overlay shadow and token type |
| DropdownMenu | Surface menus and submenus with overlay shadow; semantic destructive state |
| Command | Surface palette, surface input with strong line, token type; Dialog supplies overlay shadow |
| Tabs | Action text and action-soft active tab; line variant uses action indicator |
| Switch | Action checked track, surface thumb and action focus outline |
| RadioGroup | Action checked control, on-action indicator and action focus outline |
| Label | Token type with existing labeling and disabled behavior |
| Field | Token type, semantic error color and existing orientation/label/error behavior |
| InputGroup | Surface, strong line and group action focus outline; inner controls share the group focus mark |
| Separator | Semantic line color through the shadcn border mapping |
| ScrollArea | Semantic line scrollbar and action focus outline |

## Gallery

The protected `/design` page renders the single registry in `components/design/gallery.tsx`. Its `color-tokens`, `type-scale` and `radii` sections show the foundations; `button` shows every public appearance and size, with rest, hover, focus, disabled and loading examples. Add a gallery section when adding a UI file. The named pre-existing exceptions in the coverage test may only shrink. Header examples use separate frame documents so their headings and 390px viewport do not change the gallery's page heading.

## PageContainer (`page-container`)

The canvas frame for a page. Props: `width="default" | "narrow"` (default is default), children and normal div props. Centers one content width with 16px phone padding and 24px padding from 640px. Use narrow for setup steps and forms. Do not use it to frame an individual card inside a page.

## PageHeader (`page-header`)

The page's one h1, at rs-2xl. Props: required string `title`, optional `description`, `actions`, `back={{href, label}}` and `className`. Actions wrap below the title on phones. There is no label or icon prop. Do not use it for a panel heading.

## Panel (`panel`)

A line-bordered panel with the panel radius. Props: optional string `title` (h2), `actions`, `footer`, `tone="surface" | "sunken"`, children and normal div props. Use sunken for supporting wells. Do not use a panel as an interactive control.

## List and ListRow (`list`)

A surface ul with li rows. List props: optional `header`, children and normal ul props. ListRow props: required string `title`, optional `secondary`, `leading`, `trailing`, `className`, and either `href` or `onSelect`, never both. The whole linked or selectable row is one focusable target, named by its title. Keep leading and trailing content non-interactive when the row has an action. Do not use it for a data table that needs column semantics.

## Notice (`notice`)

Persistent information with a distinct icon for each tone. Props: `tone="info" | "attention" | "danger" | "success"`, optional string `title`, required body children, optional `action` and `className`. Danger announces an alert; other tones use status. Text uses the tested tone foreground on its soft background. Do not use it for a transient toast or add a dismiss action.

## EmptyState (`empty-state`)

Explains an empty area and offers the next action. Props: required string `title`, `body` and `action`; optional `secondaryAction` and `className`. Do not use it for loading or a failed request that needs an error explanation.

## Stepper (`stepper`)

Shows progress through a short setup. Props: `steps: {id, label, state}[]`, where state is done, current or upcoming; optional `onSelect(id)`, `aria-label` (defaults to Setup steps) and `className`. Supply one current step. Done steps have a tick and become buttons only with onSelect; upcoming steps are static. Below 640px the current step becomes one line, such as Step 2 of 5 · Outline. Do not use it as free navigation between unrelated pages.

## StatusPill (`status-pill`)

A dot and a readable status word. Props: `tone="neutral" | "action" | "success" | "attention" | "danger" | "yours"`, children and normal span props. The yours tone is reserved for You post. Status-to-word mapping belongs to `lib/displayStatus.ts` (UX-13). Do not put publishing rules or status mapping in this visual component.

## FormField (`field`)

A convenience wrapper in the existing Field family; existing exports stay available. Props: required string `label`, one control element as `children`, optional `hint`, `error` and `className`. Preserves a supplied control id or generates one, associates label and descriptions, preserves existing described-by content, and marks errors invalid. The control must forward id and ARIA props to its focusable element. Do not wrap a group of controls; use FieldSet and FieldLegend for a group.

The `schedule-review` gallery example shows the shared scheduling panel, exact post text, first comment, account, date and fixed confirmation actions.
