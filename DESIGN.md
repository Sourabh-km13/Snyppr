---
name: Snyppr.ai
description: Elegant, expressive AI SaaS design system for a subscription-based crypto trade-setup and market-analysis experience.
colors:
  brand-purple-dark: "#B17CFE"
  brand-purple-light: "#8D58E7"
  brand-vivid-dark: "#B656F5"
  brand-vivid-light: "#7C3AED"
  brand-soft-dark: "#C5A9FF"
  brand-soft-light: "#A78BFA"
  dark-canvas: "#010101"
  dark-chart: "#080808"
  dark-panel: "#0A0A0A"
  dark-elevated: "#111111"
  dark-interactive: "#161616"
  dark-border: "#252525"
  dark-border-strong: "#686868"
  dark-grid: "#181818"
  dark-text: "#F5F5F5"
  dark-secondary: "#B8B8B8"
  dark-muted: "#8E8E8E"
  dark-action: "#B17CFE"
  dark-on-action: "#010101"
  dark-focus: "#B17CFE"
  dark-up: "#38D39F"
  dark-down: "#E38D7E"
  dark-warning: "#FBBF24"
  dark-info: "#78A9F5"
  light-canvas: "#F5F5F3"
  light-chart: "#FFFFFF"
  light-panel: "#FFFFFF"
  light-interactive: "#EFEFED"
  light-border: "#D8D9D6"
  light-border-strong: "#858585"
  light-grid: "#ECECEA"
  light-text: "#212322"
  light-secondary: "#484C49"
  light-muted: "#5C605E"
  light-action: "#6936BC"
  light-on-action: "#FFFFFF"
  light-focus: "#6936BC"
  light-up: "#167965"
  light-down: "#AF473B"
  light-warning: "#865C00"
  light-info: "#285DA5"
typography:
  display:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "3.5rem"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.03em"
  page-title:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: "2.5rem"
    letterSpacing: "-0.03em"
  section-title:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: "2rem"
    letterSpacing: "-0.02em"
  card-title:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: "1.75rem"
    letterSpacing: "-0.01em"
  body:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: "1.5rem"
  ui:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.25rem"
  label:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: "1.125rem"
  metadata:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: "1rem"
  figure:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 500
    lineHeight: "2.5rem"
    fontFeature: "tnum"
rounded:
  micro: "4px"
  control: "10px"
  panel: "16px"
  card: "20px"
  overlay: "16px"
  large: "24px"
spacing:
  nudge: "2px"
  xxs: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "20px"
  xl: "24px"
  xxl: "32px"
  section: "48px"
  major: "64px"
  marketing: "96px"
components:
  button-primary-dark:
    backgroundColor: "{colors.dark-action}"
    textColor: "{colors.dark-on-action}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "10px 16px"
  button-primary-light:
    backgroundColor: "{colors.light-action}"
    textColor: "{colors.light-on-action}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "10px 16px"
  panel-dark:
    backgroundColor: "{colors.dark-panel}"
    textColor: "{colors.dark-text}"
    rounded: "{rounded.panel}"
    padding: "20px"
  panel-light:
    backgroundColor: "{colors.light-panel}"
    textColor: "{colors.light-text}"
    rounded: "{rounded.panel}"
    padding: "20px"
---

# Design System: Snyppr.ai

**Status:** Direction refined 12 December 2026 from the approved system and the supplied deeper.ai reference images. This is the target design contract for future authorized UI changes, not a claim that every token or component is implemented today. No runtime changes are made by this document. Existing `neo-dark` / `neo-light` theme names and persisted preferences remain intact; adopt the target tokens incrementally when assigned to a relevant surface.

## Overview

**Creative North Star: The Precision Signal Desk — an elegant AI analysis studio.** Snyppr.ai is a subscription-based market intelligence and trade-setup analysis product. A user comes to discover, evaluate and understand a setup, not to execute an order. The experience should feel clear, confident, inviting and quietly alive: the polish of a premium modern AI SaaS, the accuracy of a financial tool, and the approachability of a consumer product. Never add trading execution functionality or imply a trade was executed without a separate requirement.

Maintain one recognizable brand across public pages, authentication and the product itself. Product screens may be editorial and expressive when it helps users explore, understand or discover value; the chart and dense data controls remain dependable and distraction-free. The signature visual is a **signal level**: distinctly labeled entry, targets and invalidation on the chart, with the identical meaning and order in the analysis panel. Thoughtfully composed charts, precise figures, concise conclusions and real setup evidence are the visual story. Communicate live, stale and archive state honestly; no claims of certainty or guaranteed outcomes.

- Dark-first charting experience; thoughtfully authored, fully supported light mode. Never override an existing stored preference. Changing default theme behavior requires its own implementation task.
- Near-black `#010101` foundations, `#0A0A0A` rounded cards, soft hairlines, confident white typography, restrained purple brand actions and signal green `#38D39F`. Modern, elegant contrast rather than a gray terminal.
- Strong editorial hierarchy: generous section spacing, confident titles, comfortable reading, and genuinely useful data-dense regions only where warranted. Vary visual weight by importance rather than wrapping everything in another card.
- Elegant micro-interactions: considered hover, press, panel, tab and state feedback. Make interactive elements feel alive without ornamental motion on charts or heavy 3D effects.
- **Primary visual inspiration:** supplied deeper.ai product screenshots — near-black canvas, generously rounded cards, distinct type hierarchy, meaningful live green chart accents, tasteful actions, and welcoming content. Take the underlying principles, not its blue banner, exact composition, typography, decorative motifs, or proprietary assets. [Linear](https://linear.app/) remains a secondary reference for craft and polish; [TradingView Supercharts](https://www.tradingview.com/chart/) is a functional reference for chart affordances only, not the project's visual direction. Snyppr must have its own identity.

## Colors

The frontmatter is the target palette. The new dark theme uses neutral blacks rather than charcoal tinted panels. Existing CSS evidence: `snyperfrontend/src/index.css` contains the original purple brand variants; `snyperfrontend/src/layouts/workspace.css` contains the current workspace palette and Tailwind semantic aliases. Reuse their existing variables or extend them deliberately when implementing; do not introduce a parallel ad-hoc palette.

| Semantic role | Dark | Light | Use |
|---|---|---|---|
| Canvas | `dark-canvas` | `light-canvas` | App shell, broad background |
| Chart canvas | `dark-chart` | `light-chart` | Unobstructed plot |
| Panel | `dark-panel` | `light-panel` | Sidebar, cards, menus, analysis |
| Elevated / interactive surface | `dark-elevated` / `dark-interactive` | `light-interactive` | Overlays, hover, selected and raised neutral layers |
| Separator | `dark-border` | `light-border` | Subtle structural boundaries; use `dark-border-strong` / `light-border-strong` only when an essential control boundary needs stronger contrast |
| Chart grid | `dark-grid` | `light-grid` | Faint time/price reference lines |
| Primary / secondary / muted | `dark-text` / `dark-secondary` / `dark-muted` | `light-text` / `light-secondary` / `light-muted` | Figures, titles / detail / metadata |
| Action / on-action | `dark-action` / `dark-on-action` | `light-action` / `light-on-action` | Primary calls to action |
| Focus | `dark-focus` | `light-focus` | Visible keyboard focus, active control edge |
| Positive / rising | `dark-up` | `light-up` | Up candles, positive movement, success |
| Negative / falling | `dark-down` | `light-down` | Down candles, negative movement, error |
| Warning / information | `dark-warning` / `dark-info` | `light-warning` / `light-info` | Caution/stale or relevant informational state |

**The Purple Is the Brand Rule.** Preserve `#B17CFE` (dark) and `#8D58E7` (light). Purple owns primary actions, meaningful AI affordances, focus and selections. Use it deliberately in a single prominent surface or meaningful highlights, never as a gradient wash over every panel. Neutral white/dark actions are appropriate as secondary controls. `#6936BC` is the darker accessible light-mode action purple; `#8D58E7` alone is marginal against white (about 4.48:1). Brand vivid/soft colors remain heritage values for sparing intentional use. Dark purple fills use near-black text, not white by default.

**The Data Means Something Rule.** `#38D39F` is the signature dark-theme positive/live signal green: rising markets, genuine live status, positive changes and verified success. Keep `light-up` as the darker accessible light-theme counterpart; bright mint on white is not readable as normal text. Complement with restrained coral for down/error, amber for warnings/stale and blue for genuine information. Green is not a competing primary brand CTA or proof of a profitable trade. Use labels, signs, line styles, shapes, icons or position alongside color (including chart legends and setup levels). A restrained same-hue translucent green area fill is appropriate for real positive trend charts; no glowing candles, rainbow charts or invented signals. Keep price precision, units, time, chronology and signed changes consistent with the data.

Changes between economic prints are shown neutral with ▲/▼ and a signed value; direction is not a judgement.

Contrast targets: WCAG AA 4.5:1 for ordinary text and 3:1 for large text and essential UI/focus boundaries. The proposed dark normal-text, action and semantic colors pass 4.5:1 against all five dark surface tokens; the lowest checked ratio is 5.52:1 (muted on interactive), and near-black text on primary purple is 7.14:1. Light-mode roles retain their accessible variants. Subtle separator hairlines are decorative, not the sole means of locating controls; use the strong boundary token or a similarly accessible affordance when necessary. Test both themes, actual computed states, and non-color cues.

## Typography

**IBM Plex Sans variable** remains the preferred UI family, already installed and self-hosted by workspace CSS. Use it with expressive, clearly stepped heading sizes and considered tracking rather than an entirely uniform terminal-like scale. Keep body and controls familiar, while headings and key figures can lead the composition. Use tabular numerals for comparable prices, percentages and timestamps. A system mono is reserved for genuine precision contexts, not an entire UI. Existing public Inter can remain until that surface is assigned a migration; do not add font downloads or redesign it now.

**Anchor reading surface.** Co-pilot uses self-hosted Newsreader for mentor prose, the empty-state prompt, emphasis and quotations. Its UI controls, user messages, tables and numerical results retain IBM Plex Sans. This approved typography exception is scoped to Co-pilot.

| Role | Size / line height | Weight | Purpose |
|---|---|---|---|
| Marketing display | 56px / 1.08 (36–44px mobile; up to 64px when justified) | 600 | Short, specific product headline |
| Workspace page | 32 / 40px | 600 | Clear, confident route title; 28 / 36px on compact screens |
| Section title | 24 / 32px | 600 | Major product groups, readable hierarchy |
| Card title | 20 / 28px | 600 | Market, setup or feature card; purposeful content heading |
| Body | 16 / 24px | 400 | Explanations, onboarding, meaningful prose |
| UI text | 14 / 20px | 400–500 | Rows, controls, tooltips, labels |
| Compact label | 13 / 18px | 500 | Table headings, toolbar descriptors |
| Metadata | 12 / 16px | 400 | Secondary timestamps/status, never core reading |
| Numeric figure | 32 / 40px | 500 | Market quote or key data point; tabular; 24 / 32px in compact regions |

Chart axes may be 12px when space requires it; never shrink controls or critical information to fit. Use a fixed rem role scale in the app, with a compact role for chart controls rather than scaling down an entire screen. Use responsive display typography on marketing. Prefer sentence case, normal tracking below 16px, and align numeric columns at the decimal/right edge. Strong headings, clear reading order, real data and controlled white space create expression; not gradient text, excessive weight, decorative uppercase labels or competing font families. Paragraphs should have a comfortable 45–75 character measure. Preserve zoom/text scaling, real text and accessible labels.

## Layout

**The Analysis Leads Rule.** In the subscription analysis experience, the main user task determines visual priority: discovery screens foreground available market/setup insights and meaningful entry points, while the chart workspace gives the actual plot prominence and the setup/evidence panel a clear, easy-to-scan hierarchy. Avoid turning the whole product into a brokerage terminal. Keep quote, symbol, timeframe, indicators, drawing tools and freshness easy to locate without hunting. The complementary setup panel should normally be roughly 275–360px or 22–28% on wide charts, leaving the plot fluid; adjust to real content and preserve responsive control/gesture behavior. Display price levels consistently with chart labels. On tablet/mobile reflow the panel after the chart or expose it via a clearly labeled existing control. No incidental modification of chart data, drawings, alert access, fullscreen or interaction contracts.

- 4px base grid with 2px optical alignment exceptions. Inside a control 4–12px; related items 4–8px; card padding 20–24px (16px compact/mobile), groups 16–24px, major product sections 32–48px. Give market/setup cards and key analysis results room to breathe. Keep dense chart tools compact where needed; do not sacrifice plot space to decorative padding.
- Use the existing top navigation and shell, not a newly invented permanent sidebar. Target header 56–64px, standard page gutter 24px desktop / 16px mobile; compact chart tools may use 8–12px. Large workspaces may grow to the existing 1920px bound; do not unnecessarily cap a plot at marketing width.
- Chart-first desktop breakpoints: `640px`, `768px`, `1024px`, `1280px` from current responsive conventions. Test at 1440×900, 1024×768, 768×1024, 390×844, and 320px overflow stress; respect existing content needs, safe areas, keyboard navigation and 200% zoom. No page-level horizontal scrolling; a table or chart may scroll locally when necessary with discoverable controls.
- Consistent repeated rows, tool groups, edges and hierarchy. Use an intentional dominant market/analysis card, secondary support cards or an open list when priority warrants it; do not default to uniform grids or decorative bento. Build memorable moments from real trend charts, key prices, setup evidence and well-written headings, not abstract filler. Data tables maintain stable widths, intentional column alignment and discoverable full values.
- Marketing may use a 12-column grid with 24px desktop / 12px mobile gaps, generous sections, and truthful product visuals. Do not force fixed screen-height sections or marketing motion into authenticated pages.

## Elevation & Depth

Use tonal surfacing: near-black canvas, `#0A0A0A` cards, slightly raised `#111111` overlays and `#161616` interactive states. Delicate 1px hairlines and sufficient padding provide depth without heavy boxes. A soft neutral offset shadow may clarify floating menus/dialogs (dark `0 8px 24px rgba(0,0,0,0.32)`, light `0 8px 24px rgba(0,0,0,0.10)`). For a clickable feature card, a subtle surface lift, slightly stronger neutral border or 1–2px translation on fine-pointer hover makes it responsive, with no colored halo or permanent giant shadow. Static panels stay still. Avoid glassmorphism, blur haze, glossy 3D, flashy gradients and fake texture. A focused branded surface, a well-crafted data visualization, or a precise monochrome product graphic can provide one tasteful editorial moment when the content earns it.

## Shapes

Use a warm, modern rounded geometry: 4px for tiny tags/keycaps, 10px controls, 16px chart panels and overlays, 20px standard cards, 24px large feature cards or product frames. Keep radius nested consistently; use 12–16px for compact inner panels only when necessary. Round cards deliberately, not every label or object into a pill. Pills are reserved for meaningful short statuses, toggles or segmentation. Fine neutral borders and immediate 2px focus rings with 2px offset keep the components refined and usable.

## Components

- **Importance:** editorial importance uses a neutral three-bar signal with a text label (visible or screen-reader only), never semantic red/amber/green.

- **Buttons:** a clear purple primary per action group, neutral secondary/outline, ghost for low-emphasis tools, destructive only for genuine destructive actions. Compact chart controls can be 32–36px; standard actions are 40px, prominent/form actions 44–48px; 44×44px touch hit areas. Comfortable 10px corners, clear verb labels, stable loading width, meaningful disabled states. Fine-pointer hover lightly changes fill/border and can step a primary button up 1px; press scales subtly to 0.98 without layout shift. Keep chart-toolbar geometry still and focus immediate. Use semantic elements and accessible names.
- **Navigation/tabs:** clear current route and selected control via indicator + tone and ARIA state. Use `aria-current` where applicable. Stable geometry, no color glow or animated keyboard selection. Keep icon/text alignment, consistent labels and spacing.
- **Forms and overlays:** visible associated labels, clear errors and recovery, preserved input, loading and disabled states. Use existing Radix components, portals, focus trapping/return and Escape behavior. Popovers animate from their actual trigger; modals remain centered. Avoid changing dialog contracts or using arbitrary layers/z-index to hide issues.
- **Panels/cards:** rounded `#0A0A0A` surfaces with quiet boundaries, useful content and meaningful visual hierarchy. Lead with a specific title, concise description or status, then the actual evidence/metric/visual, and a clear next action if one exists. Use a real mini-chart only when it teaches a useful market context, not on every metric. Larger feature cards may create an editorial composition; no repeated icon + generic heading + boilerplate tile grid. Interactive cards may lift 1–2px on hover with a gentle neutral tone/border change; static cards and chart surfaces must not move. Use stable, restrained skeletons; empty states explain next action and errors enable retry.
- **Chart and analysis:** graph legibility first (quiet grid, tabular axis/value labels and time), semantic candle colors, visible plot legend/labels, accessible numeric summary and an honest feed timestamp/status. Retain all real chart controls, pan/zoom/drawing/indicator and fullscreen behaviors. Never animate candles, prices, crosshair or axis layout decoratively; use real updates, not simulated movement. The setup panel presents direction, state, entry/reference, targets, stop/invalidation, risk/reward and evidence only from the actual product model. Use actual data or clearly labeled representative demo data. Avoid blocking the user's chart access with decorative surfaces.
- **AI and alerts:** distinguish loading, streaming/working, complete, unavailable, stale, and error. A subtle signal pulse is allowed only if it communicates a real live state and stops when not live; provide equivalent text and respect reduced motion. Never show a fake success, hallucinated market claim or false precision.
- **Icons:** existing Lucide set, 16px default (18px standard, 20px larger action); consistent 1.5–2px optical stroke as supported. Always accessible icon-only control names and tooltips; decorative icons hidden from assistive technology. No emoji or sparkles as generic AI branding.

### Motion grammar

Motion should make Snyppr feel responsive, alive and elegant, not animated for its own sake. A deliberate hover, crisp button press, smoothly anchored menu, gentle tab indicator, or subtle AI state transition can express craftsmanship without distracting from analysis. Prefer CSS for simple feedback and existing `motion/react` only for truly dynamic or gesture-driven interactions. Animate named properties; favor transform and opacity, not layout. Color and border transitions may be used for small controls. Default ease-out `cubic-bezier(0.23, 1, 0.32, 1)`; spatial deliberate movement `cubic-bezier(0.77, 0, 0.175, 1)`; drawer `cubic-bezier(0.32, 0.72, 0, 1)` only when appropriate. No `transition: all`, bouncy springs, 3D tilt or heavy visual effects.

| Interaction | Target duration / treatment |
|---|---|
| Hover | 150–180ms; surface/border/color; clickable feature or setup card may lift 1–2px; chart surfaces stay still |
| Press | 100–140ms; scale ~0.98 on pointer-driven actions; stationary chart tools respond via tone |
| Toolbar tooltip | First hover intent 300ms; subsequent adjacent tooltips instant; 125ms entry if needed |
| Dropdown/popover | 150–200ms entry from trigger, 120ms exit; opacity + scale ~0.97 or 4px translation |
| Dialog/drawer | 200–250ms entry, 150–200ms exit; interruptible, focus independent |
| Small status change | 120–200ms or immediate for real-time values; no tween that falsifies live prices |
| Relevant content reveal | 160–240ms; subtle opacity and up to 4px translation for user-triggered panels/results only; never gate reading or stagger every card |
| Keyboard/high-frequency action | Immediate; never defer the real action behind animation |
| Marketing explanatory moment | One purposeful sequence, optional; no scroll hijacking, use still/reduced-motion fallback |

Use `@media (hover: hover) and (pointer: fine)` for hover movement. Respect `prefers-reduced-motion`: remove movement, spring, reveal and loops; keep functional instant state or gentle opacity/color when needed. Never hide important information pending an entrance. Maintain chart pan/zoom and incoming data throughput on low-end devices, pause nonessential animation in background tabs, and avoid unnecessary rerenders or additional animation libraries. Target smooth 60fps interactions when hardware permits; verify profiling against baseline rather than claim speed without evidence.

## Do's and Don'ts

### Do:
- **Do** preserve capabilities, copy facts, routes, query parameters, state, data contracts, and access controls.
- **Do** use semantic tokens and existing components, real setup data, units and readable labels.
- **Do** maintain honest live/stale/archive/empty/loading/error states, stable layout, contrast, touch, focus, and reduced motion.
- **Do** distinguish editorial marketing, approachable subscription/product discovery and focused chart analysis while sharing the same black surfaces, rounded geometry, typography, purple brand and meaningful live-data accents.
- **Do** inspect the actual rendered screen in both themes and at relevant sizes before considering a visual task complete. Record visual checks and build/typecheck results.

### Don't:
- **Don't** apply purple-to-blue washes, colored glows, gradient text, generic glass, decorative sparkles, noisy bento grids, 3D effects or arbitrary decorative charts/icons. Don't confuse premium with bland: expressive hierarchy, real visuals, restrained color and tactile feedback are encouraged.
- **Don't** make every component shout, stack cards in cards, label everything with pills, use identical charts without hierarchy, or imitate a dense trading terminal across the product.
- **Don't** introduce decorative perpetual motion, keyboard latency, layout jank or scroll hijacking; charts must remain the most responsive surface.
- **Don't** copy another product's proprietary UI, invent financial claims/values, or automatically redesign unrelated pages.
- **Don't** introduce a new visual identity, token set, default theme behavior, or new library without a justified scoped decision. Append and maintain this contract deliberately when a change is approved.
