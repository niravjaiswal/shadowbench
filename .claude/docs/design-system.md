# ShadowBench design system — "Switchyard"

Date: 2026-12-03. Status: adopted for the frontend redesign.

## Source and boundaries

The visual language is modeled on Ramp's **Router** product (router.com, launched Aug 2026), read live
from the site's CSS variables and computed styles, plus Ramp's broader brand (ramp.com).

What we borrow: the *design language* — restrained warm-neutral palette, regular-weight display type,
mono uppercase eyebrows, square black CTAs, hairline tables, corner-tick frames, stipple-textured bars,
a single chartreuse highlighter, terminal panels for config.

What we do **not** borrow (no impersonation):

- No Ramp or Router name, logo, wordmark, "by ramp" lockup, screenshots or copy. Product stays **ShadowBench**.
- No proprietary fonts. Router uses Lausanne (licensed); we substitute **Geist** (OFL, via
  `@fontsource-variable/geist`). Mono is **IBM Plex Mono** (OFL) — the same face Router uses, freely licensed.
- Accent hexes are generic enough (chartreuse, periwinkle, terracotta) and are re-stepped for our charts.

## Tokens (as observed on router.com)

| Router variable | Value | Our use |
|---|---|---|
| `--background` | `#fff` | light page |
| `--text-primary` | `#0c0a08` | light ink, primary button fill |
| `--black` | `#1a1919` | headings, dark surfaces |
| `--text-hushed` | `#0c0a0899` | muted text (60%) |
| `--grayLight` | `#f4f2f0` | wash surface (sidebar, table header, code chip) |
| `--grayMedium` / `--border-primary` | `#d2cecb` | strong hairline |
| `--grayDark` | `#6e6a68` | secondary text |
| `--solar` | `#e4f222` | highlighter: selection, active marker, adopt verdict, progress |
| `--solarLight` | `#f5ff78` | highlighter wash |
| `--blaze` | `#e96516` | diverging warm pole |
| `--spring` / `--springLight` | `#5683d2` / `#e4ebf6` | shadow series, sequential ramp, cool pole |
| `--smolder` | `#17332d` | (unused) |
| `--daylight` | `linear-gradient(in oklab to bottom, #d2dff3 22%, #f2f5f9 93%)` | Home hero (light) |
| `--midnight` | `linear-gradient(in oklab to bottom, #000, #112d5b)` | Home hero (dark) |
| active tab | `#e8e6e1`, radius 5.4px | Segmented / tab active fill |
| CTA | `#0c0a08` bg, white, radius 0 | primary button |

Typography on router.com: body 16/24 regular, h1 40/40, h2 34/36, weight 400, tracking −0.4px;
eyebrow IBM Plex Mono 10px/500 uppercase.

## Our tokens

Light is the default theme (Router's marketing surface); dark is modeled on Router's app UI.

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#ffffff` | `#0f0e0e` |
| `--surface` | `#ffffff` | `#161515` |
| `--surface-2` (wash) | `#f4f2f0` | `#1e1d1c` |
| `--line` | `rgba(33,33,33,.10)` | `rgba(255,255,255,.08)` |
| `--line-strong` | `#d2cecb` | `rgba(255,255,255,.16)` |
| `--fg` | `#0c0a08` | `#f4f2f0` |
| `--muted` | `#6e6a68` | `rgba(244,242,240,.62)` |
| `--faint` | `#9a968f` | `rgba(244,242,240,.40)` |
| `--ink` (button fill) | `#0c0a08` | `#f4f2f0` |
| `--solar` | `#e4f222` | `#e4f222` |
| `--accent` (links, focus, text-safe) | `#3b68c0` | `#8fb0ec` |

Status (reserved, always with icon + label): good `#1d7a3a` / `#4fc274`, bad `#c8321f` / `#f0705f`,
warn `#a86a00` / `#f1b53d`. Bad red is kept distinct from blaze orange, which only appears in the
diverging heatmap arm.

### Chart palette (validated with the dataviz validator)

Form: **emphasis** — one hue (shadow prompt) against a de-emphasis gray (same prompt). Secondary
encoding everywhere: shadow = filled mark, baseline = hollow ring; legends always present.

| Series | Light (surface `#fff`) | Dark (surface `#141313`) |
|---|---|---|
| shadow | `#3b68c0` | `#6f94dc` |
| baseline | `#8a8680` | `#7a7670` |

Validator: lightness band, CVD separation (ΔE 16.3 light / 15.7 dark), normal-vision floor (18.1 / 16.2)
and contrast all PASS. Chroma floor flags the baseline gray — intentional for the emphasis form.

Sequential (magnitude, one hue): springLight → spring → `#112d5b`. Diverging (polarity): blaze arm ↔
neutral gray midpoint ↔ spring arm. Text on heatmap cells switches ink by fill luminance.

## Motifs

1. **Eyebrow** — IBM Plex Mono 10.5px, 500, uppercase, 0.08em tracking, above every page title and card title.
2. **Display headings** — Geist 400, tight tracking (−0.02em), never bold. Page title 34px.
3. **Square black CTA** — primary button `--ink` fill, radius 0. Secondary: hairline border, radius 0.
4. **Corner-tick frame** (`.frame`) — four 8px L-ticks at the corners of key panels (hero, router config, verdict).
5. **Numbered rows** — `01`, `02` in mono for steps and ranked lists.
6. **Ticker strip** — black mono uppercase band at the top of the shell for the simulated-mode notice.
7. **Terminal panel** (`.terminal`) — near-black panel, mono text, used for router config export and snippets.
8. **Stipple texture** (`.stipple`) — dotted fill used for baseline bars and the hero grid.
9. **Highlighter** — solar used only as a fill behind ink text (selected nav marker, adopt chip, `{{var}}` tokens,
   progress). Never as text on white.
10. **Numbers** — always mono, tabular, right-aligned in tables.

## Shape and density

- Radius: 0 for buttons, cards, inputs and modals; 5px for chips, tabs and segmented controls.
- Hairline tables: wash header band, mono uppercase column labels, 1px rows.
- No drop shadows except modals/toasts (one soft shadow).
