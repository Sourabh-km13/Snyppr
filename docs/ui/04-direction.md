# Anchor chat direction

Anchor is a calm trading mentor for people who need room to think clearly after a difficult session.

## Design read

| Unslop prompt | Direction |
| --- | --- |
| Product | A reading and reflection workspace for crypto traders. |
| Character | Steady, plainspoken, precise. |
| World | A trading journal beside a quiet market desk. |
| Moments | The answer, and the figures the trader is trying to understand. |
| Signature | A small orb only while Anchor has something real to report. |

Taste dials for this product surface are variance 3, motion 3 and density 4. The reading order and task rhythm take precedence over decorative entry and high-frequency movement. The redesign is structural within this chat route. The existing wordmark, account paths, charts access, and saved light/dark preference carry through. This proposal changes the existing purple action treatment in Co-pilot only and requires approval under [DESIGN.md](../../DESIGN.md).

## Palette

**Recommend Ink Blue.** It uses a near-black blue-gray desk, gives the transcript and controls a clear tonal order, and keeps amber available as a future semantic warning outside this palette. **Graphite Brass** gives the same layout more warmth. Brass can read as a warning in a trading product, so financial and quota states should stay text-led in either palette.

| Token | Ink dark | Ink light | Graphite dark | Graphite light |
| --- | --- | --- | --- | --- |
| Canvas | `#090D10` | `#F6F9FB` | `#0F0E0D` | `#F8F7F6` |
| Rail | `#0D1317` | `#EEF4F7` | `#141311` | `#F1EFED` |
| Raised / composer | `#141D23` | `#FFFFFF` | `#1B1917` | `#FFFFFF` |
| Selected | `#19262F` | `#E1EDF4` | `#27231F` | `#E8E4E0` |
| User message | `#17232A` | `#E6F1F7` | `#24211D` | `#EEEAE6` |
| Hairline | `#293740` | `#D4E1E8` | `#36312B` | `#D9D3CD` |
| Control boundary | `#728B98` | `#698491` | `#81766B` | `#7F7366` |
| Primary text | `#EBF1F3` | `#17242D` | `#F3EFEB` | `#29231E` |
| Secondary text | `#B4C3CA` | `#384E5E` | `#C5BBB0` | `#51483F` |
| Muted text | `#98A9B3` | `#526975` | `#ABA095` | `#665B51` |
| Accent / focus | `#8DD3F1` | `#155475` | `#F0C990` | `#754B1F` |
| On accent | `#0B1820` | `#F9FCFF` | `#251C13` | `#FFFDF8` |

WCAG contrast ratios below are calculated from these opaque hex values. Within each cell the order is primary, secondary, muted, accent. Each text use, including placeholder and timestamps, uses one of those foreground roles. Focus uses the accent and essential control borders use the control-boundary token. Hairlines are decorative separators.

| Background | Ink dark | Ink light | Graphite dark | Graphite light |
| --- | --- | --- | --- | --- |
| Canvas | 17.10 / 10.77 / 8.04 / 11.81 | 14.97 / 8.21 / 5.46 / 7.77 | 16.86 / 10.20 / 7.52 / 12.36 | 14.50 / 8.36 / 6.17 / 7.05 |
| Rail | 16.40 / 10.33 / 7.72 / 11.33 | 14.26 / 7.82 / 5.20 / 7.40 | 16.23 / 9.82 / 7.24 / 11.90 | 13.53 / 7.80 / 5.76 / 6.58 |
| Raised | 14.97 / 9.43 / 7.04 / 10.34 | 15.83 / 8.68 / 5.78 / 8.21 | 15.32 / 9.27 / 6.84 / 11.24 | 15.52 / 8.94 / 6.60 / 7.55 |
| Selected | 13.54 / 8.53 / 6.37 / 9.36 | 13.28 / 7.28 / 4.85 / 6.89 | 13.63 / 8.25 / 6.09 / 10.00 | 12.27 / 7.07 / 5.22 / 5.97 |
| User message | 14.05 / 8.85 / 6.61 / 9.71 | 13.79 / 7.56 / 5.03 / 7.15 | 14.01 / 8.48 / 6.25 / 10.27 | 12.96 / 7.47 / 5.52 / 6.31 |
| On-accent text | 10.91 | 7.98 | 10.73 | 7.42 |
| Lowest control boundary | 4.31 | 3.32 | 3.52 | 3.65 |

[Open palette comparison](http://127.0.0.1:5176/?compare=palette) · [Open type comparison](http://127.0.0.1:5176/?compare=type)

## Layout and type

- A chat-only `100dvh` shell uses an approximately 52px top bar. Put wordmark and workspace return on the left. Put a compact credit control and avatar menu on the right. Trading profile, theme and sign out go in the menu. Preserve a route back to the trading workspace.
- Below it, a 260px desktop rail meets the chat at a single 1px separator. A 12px inset keeps the rail tidy. Show New chat, date groups (Today, Yesterday, Previous 7 days, Older), then Calculators and Trading journal with 16px Lucide icons at 1.5 stroke. The account locale governs local day boundaries. Provide a collapse button. Below 900px, replace the rail with a modal drawer, at most 320px wide and with visible keyboard focus. At 390px keep one main column.
- Use a 52px conversation header with a click-to-edit title and unobtrusive AI mentor label. Empty chats begin with a quiet heading for structure only, three applicable starter prompts near the composer, and the educational-use line. Date groups use 12px labels. A 44px row makes tap targets stable. Active rows use a tonal fill. Put rename and delete on a trailing menu with visible focus and touch equivalents. Reuse an empty draft and use the first accepted prompt as an initial title, capped at roughly 48 characters. Preserve manually renamed titles.
- One pane owns the transcript scroll. Use `flex: 1; min-height: 0; overflow-y: auto`, followed by a sibling composer, so the last line is reachable without overlap. Center a `45rem` reading lane, with 24px inner gutters (16px on a phone), plus a prose measure around 70 characters. Allow data tables a wider measure inside that lane with their own horizontal scroll. Keep the scrollbar at the pane edge.
- Use 4px spacing steps (4, 8, 12, 16, 20, 24, 32), a 16px outer radius for the user bubble and composer, 12px for nested regions, 8px for controls and 4px for micro-details. The user bubble uses an 85% max width. Make Assistant prose borderless. Timestamp is a hover/focus detail and available to assistive tech without a visual username line. Message actions stay visible on touch and reveal with hover or focus elsewhere. Copy code from its stored source and restore the label after 2 seconds.
- Start with Geist Sans for UI and reply, Geist Mono for code and figures, and compare actual reading against the existing IBM Plex Sans. Text roles use 12px metadata, 14px control labels, 16px replies (15px at rest on small phones) and 16px conversation title. Use rem, 1.65 line height, weight 400 for prose, 500 for controls, 600 for rare emphasis, with 0.9em paragraph gap. Keep numeric columns right-aligned and tabular. Quotes have a thin rule and a distinct attribution line. Tool results are collapsible key/value rows. Headers use body size and weight 600, with 1.2em before and 0.4em after.
- One auto-growing composer, capped at 40% of the visible viewport. Its icon occupies a 36px visual size inside a 44px hit target. Enter sends, Shift+Enter inserts a line, Escape stops the active reply unless another dismissible interface owns the key. At 200% text, switch to a compact reflow without forcing clipped text. Apply safe-area padding and verify the mobile keyboard on actual iOS and Android hardware before shipping.
- Shadows are limited to separation for floating overlays using neutral depth. Use the shared workspace motion presets wherever they express the interaction. Button press 120ms at `scale(.97)` with a fine pointer, popover 160ms and drawer 240ms, with exits around 160ms. Preset curves are `(0.23,1,0.32,1)` for changes entering view, `(0.77,0,0.175,1)` for repositioning and `(0.32,0.72,0,1)` for the drawer. Typing, keyboard navigation and sending have immediate geometry. Reduced motion keeps static state changes. Reserve green and red for profit and loss, and identify sign/meaning with text.

## States and controls

Use a tabular balance chip and small popover. Put the per-reply charge under the Send tooltip, including keyboard focus. Show low balance with a text cue. At zero balance show Top up availability and a separate “Ask for support” action using the existing safety path. A distress reply suppresses promotional and recharge cues regardless of balance. Limit notices sit above the composer, with Start a new chat and previewed carryover at the hard ceiling. Failed sends retain the original prompt and offer Retry. Give delete a delayed, reversible client action until the existing delete request is sent.

Use the verified lowercase library strings in [Orb verification](02-orbs.md). In the recommended direction the header rests on the title and AI mentor label. Active work shows one 20px orb with a matching text label. The review inspector demonstrates stationary `idle/blink` at 24px for the alternative header treatment. A paused reduced-motion orb keeps its readable status. A phase absent from the existing stream stays absent from the live product until it has an honest event; its review-only sample is labeled as simulated.

## Playback and additive transport

The current backend buffers the full draft through moderation. The first real status remains immediate. After clearance, a playback buffer releases whole words from the approved reply at 55 characters per second, targeting a 1.5s buffer with adaptive pacing up to 600 characters per second. Drain within about 400ms **when the remaining buffer fits the cap**. For a larger tail, show it in order under the cap and provide Show full reply. At 600 characters per second, 400ms covers 240 characters, so an arbitrarily large delivery cannot satisfy both the drain and pace targets.

Batch frames with `requestAnimationFrame`, memoize sealed blocks, and mount a table only after its separator confirms it. Use a code block as soon as a fence is recognized. Hold incomplete inline syntax without showing raw markers. Fade only the small tail for about 140ms. With reduced motion, status is still immediate and approved text is delivered without timed visual reveal. Measure the first actual status and the first approved words separately.

Follow through a bottom sentinel while the transcript is within 40px of the end. A scroll-up disarms follow and shows Jump to latest. Sending re-arms it. Keep programmatic follow instant and apply smooth movement only to an explicit Jump action when motion is allowed. Use one `role="log"` with the Conversation name and a separate polite status region. Mark the streaming section busy and announce progress every few seconds. Keep focus where the reader placed it.

The proposed `status`, `token`, `tool_start`, `tool_end`, `usage`, `notice`, `error` and `done` events coexist with the current `status` and `terminal` flow. Add fields to `status` or use capability negotiation for revised payloads. Treat any `token` as a slice of approved output, never a draft provider delta. Replay after reconnect by event ID and message identity. Persist the complete approved text once and expose structured tool metadata only where the application can verify it. Audit reverse-proxy buffering separately during implementation.

## Decisions for approval

1. Adopt Ink Blue or Graphite Brass. Use Geist for chat or keep the site's IBM Plex Sans. The side-by-side previews isolate each choice.
2. Keep the current charging lifecycle. Stop before approval requests cancellation and releases the hold under current rules. After approval, “Show full reply” ends playback and displays the settled answer. Partial-use billing would change the existing wallet contract and needs separate approval.
3. Keep the header text-only at rest or retain a stationary 24px Blink marker there. The recommended treatment gives moving Orbs meaning.
4. Regenerate on a completed turn and persisted helpful/not helpful votes require separate API decisions. Retry and the existing report flow can ship with the additive stream scope. The prototype gives these controls sample behavior so they can be reviewed.

## Top five risks

| Risk | Response |
| --- | --- |
| Raw provider text could bypass moderation | Pace approved content only and test the wire, disconnects and reconnect replay. |
| Stop after settlement could imply a refund | Distinguish server cancellation from ending playback and keep wallet truth visible. |
| Browser keyboard and text scaling can obscure the composer | Test real iOS/Android keyboard, safe areas, 200% text and long errors. |
| Markdown growth can move the reader | Seal finished blocks, contain tables and base follow on the user's scroll position. |
| Brand and interaction changes could reach other routes | Scope the near-black exception, fonts and compact shell to chat and test return paths. |

## Review exclusions from the brief

Gradients, glow, colored shadows, blobs, violet/indigo actions, emoji and sparkle controls, nested cards, decorative badges, hype copy, tracked uppercase labels, bouncing dots, heavy weights, decorative orbs, blanket transitions and off-grid spacing. The existing Snyppr wordmark is retained as brand artwork.
