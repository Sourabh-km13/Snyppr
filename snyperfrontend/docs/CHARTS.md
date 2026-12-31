# Charts integration and verification

## Product and provider boundaries

The customer Charts route and both setup administration chart consumers share `features/charts/MarketChart.tsx`. The pair strip is outside and above the chart frame; the customer quote and freshness are in the analysis rail, while administration retains its chart quote. The native GoCharting top toolbar and drawing toolbar own analytical tools. The existing trade setup panel remains server-driven. Chart interaction never calls the paid setup-check endpoint or publishes/changes an admin setup.

The supported catalog has eight Binance Spot USDT pairs plus Gold (`XAUUSDT`) and Silver (`XAGUSDT`) on Binance USDⓈ-M Futures. Both metals use USDT-settled perpetual contract candles and last-trade quotes with a 0.01 USDT tick. The customer URL remains authoritative for `pair`, `interval`, `setup`, `alert` and explicit `archive` mode. Selecting a different pair clears incompatible setup context. Selecting a pair with a previously unlocked open setup automatically loads its authorized levels and analysis without spending credits. Admin Charts supports the same interval and focus controls, defaults to 1h, and preserves an unpublished draft across interval changes. A change of pair or page prompts before discarding edits. The native Compare control is disabled and symbol lookup remains constrained to the supported market catalog. There is no order-execution provider, broker, position, simulated order, or P&L integration.

GoCharting defaults to Indian Standard Time (`Asia/Kolkata`) for the clock and time axis in customer and admin charts, including archives. Legacy layouts using the old UTC display default open in IST. The timezone control remains available, and new layout saves preserve the selected zone. Binance candle boundaries, exchange metadata, drawing timestamps, and archive cutoffs retain their existing UTC basis.

## Customer setup ticket

The selected pair uses the same **Find Setup** action before a check, regardless of whether a published signal is available. The result appears after the check. Unlocks cost three credits on Free and are included with eligible paid access. Wait uses the shared setup ticket with a yellow status card, approved AI analysis, and a table of marked ranges. GoCharting shows named zone boundaries. An authenticated status request follows published revisions, clearing the Wait card and zone overlays when the admin replaces or removes it. Each replacement requires its own unlock. Unlocked directional setups retain live tracking and remain openable in the archive.

With local Vite running, `playwright-cli run-code --filename test/chart-setup-discovery.browser.js` checks this flow using browser-local API fixtures.

During an API interruption, the customer and admin panels display the last confirmed status and retry their status reads after three and six seconds. If admin analysis fails, **Retry analysis** runs the same saved draft again. An overdue draft can also be retried or discarded from the same panel. A Groq rate limit shows when the manual action becomes available.

Customer and admin charts use purple entry lines and distinct greens for TP1 and TP2 in live setups, archived setups, and draft previews. Level labels and line styles also identify each level. The entry card uses neutral price text with a green background tint for long setups and a red tint for short setups.

Find setup starts the API request immediately. Successful checks show the searching state for at least 2.5 seconds. Checks still pending at 4.5 seconds get a longer-wait message, and requests time out at 15 seconds so the customer can retry with the same check ID. Errors appear as soon as the request fails. The separately loaded Trade journey is available through `journey=1` only for a published open setup on the selected pair. Opening either disclosure pushes down the following content and closes the other. Below the desktop rail breakpoint, the setup follows the document scroll. On a full-height desktop layout, the panel body scrolls within the rail.

Admin Charts renders the customer ticket directly for review before approval. The Charts navigation opens Admin Charts for verified admins, and explicit setup and archive links keep their review destination. Admins can discard a private draft and prepare a replacement for that pair. Published setup controls open in a separate dialog via Manage setup. The deadline picker uses the browser's local time and submits an ISO timestamp. [Thinking Orbs](https://www.thinkingorbs.com/) indicates customer checks and admin analysis.

The Charts route skeleton reserves the instrument strip, chart frame and quote/setup rail at their workspace breakpoints. The chart loading state uses the same plot area as the live chart and shows neutral tool and axis placeholders without prices or candle shapes. Loading, history and reconnect messages reflect the existing chart state. The skeleton stays still in both themes.

Published setups remain available in Find setup while their confirmed state is waiting or active. Tracking delays show the last confirmed status and timestamp. After a final outcome the current chart removes the ticket and setup levels. The panel links to the explicit archived view.

While waiting for entry, the proximity gauge shows the live quote relative to the published zone. The band has a fixed visual width and distances outside the zone compress relative to the stop distance. The percentage uses the actual nearest edge. The marker disappears when the ticker is unavailable. A quote alone never changes the confirmed setup state.

The customer setup ticket uses the approved snapshot and server events. Only the live ticker supplies distance to the nearest entry boundary. The chart interval controls the separate current structure comparison (two seven-candle windows) and simple 14-bar average true range. Both require contiguous closed candles. Saved hourly EMA levels are point-in-time references. Older setups retain their saved text when measurements are absent.

Use `analysis=details` to open the evidence, risk profile and trade journey, and `levels=hidden` to hide chart levels. Click, tap or activate a level with the keyboard to select it on the chart. The panel loads detailed analysis on first open. The trade journey presents recorded milestones and the current stage. Best, midpoint and worst entry comparisons are local scenarios. Gross break-even assumes one full target or stop exit. The optional size estimate divides the entered USDT budget by the stop distance plus fees at entry and stop using the entered per-side rate. These controls never update the setup, charge credits or submit orders.

## SDK access

The local development server can evaluate GoCharting's public demo SDK on a loopback host using seeded accounts. Hosted builds use the same public demo SDK by default, including the Vercel deployment. Set `VITE_GOCHARTING_DEMO=false` to require a licensed browser SDK URL and key instead. Those values are passed to the SDK by the shared chart component. Missing or invalid licensed configuration shows an unavailable state in the chart frame. [Deployment variables](../README.md#gocharting-setup)

## Responsibilities

| Module | Responsibility |
| --- | --- |
| `market-domain.ts` | Allowlisted instruments, interval and epoch conversions, OHLCV validation, archive cutoff and deduplication. |
| `binance-market-data.ts` | Public REST paging and ticker and candle subscriptions by venue. Shares subscriptions, bounds the history cache, coalesces requests with per-waiter cancellation, and recovers from disconnects and gaps. |
| `market.ts` | React Query history and selected-pair feed state for all existing consumers. |
| `gocharting-datafeed.ts` | SDK `resolveSymbol`, `onReady`, range history, restricted comparison search, native `subscribeBars`/`unsubscribeBars`, no live subscription in archives. |
| `gocharting-loader.ts` | Local demo and hosted SDK configuration, shared script load promise, timeout recovery and SDK API contract. |
| `gocharting-startup.ts` | Bounded readiness probes and automatic retry budget before showing the unavailable state. |
| `GoChartingChart.tsx` | Stable widget lifecycle, controlled primary symbol/timeframe, native controls, website-owned theme and toolbar actions, measured resizing, setup shapes and automatic layout persistence. |
| `gocharting-persistence.ts` | Per-user, per-market storage, safe personal drawing filtering and import of existing levels/trends. |
| `InstrumentControls.tsx` | Visible pair buttons, search dialog, favorites and recents, local coin and metal marks, market quote and venue. |

Binance prices and timestamps are validated before chart display. App-domain timestamps use epoch seconds; SDK bars and shape time coordinates use milliseconds. A closed setup's archive excludes a bucket whose final close occurs after the cutoff; the quote is labeled a historical candle close. Ticker data and candle data have separate validity; a stale connection is not labeled live. No simulated tick path or fake market data is used.

### Startup recovery and erase drawings

The SDK can report `onReady` before its primary chart store or `onDataLoaded` subscription is usable. Snyppr retries the readiness probe every 50 ms for up to six seconds following the callback. A widget that never reports ready has an 18-second deadline. The integration makes up to three widget or SDK initialization attempts. After the final failure, the chart frame shows the error and **Retry chart** starts a fresh attempt. Successful history requests provide a secondary, market-and-timeframe-scoped signal when an early data-loaded event was missed. Market-feed errors appear with a retry action inside the GoCharting frame.

The eraser in the chart header removes personal drawing objects (including annotations in other visible chart panes) and retains indicators, candle data, and published setup levels. An empty personal drawing snapshot replaces the previous snapshot for the current market and user, and migrated legacy marks/trends are removed. Existing local layout snapshots are refreshed when possible and saved personal drawings take precedence when a layout is restored. Other markets and users are unaffected.

### Customer focus mode and theme ownership

The expand action on `/dashboard` switches the existing chart workspace into an in-page focus mode. It hides the top navigation and setup rail, retains coin selection and the mounted chart, and allocates the plot from the remaining viewport height. Escape or the same toggle restores the surrounding workspace; keyboard and reduced-motion transitions are immediate. The SDK measures its actual host rather than the operating system fullscreen area. Administration retains its existing browser fullscreen mechanism.

The SDK's theme menu and native fullscreen control are replaced by app-owned clear-drawings and expand controls in the header. The adapter is scoped to the observed SDK header and uses a fallback control row if that header is not exposed. The drawing rail remains scrollable without a visible scrollbar. The website theme store is the only light/dark source; the chart canvas is pinned to `#080808` or `#FFFFFF` from DESIGN.md, independent of saved SDK layouts. The chart background editors are hidden, but other settings are retained. Manual save/restore controls are removed; existing device-local layout and drawing snapshot persistence remains automatic and subject to its existing privacy restrictions.

### Responsive customer workspace

At 1200 CSS pixels and above, the navigation stays in the top bar and the chart and analysis rail sit side by side. Below 1200 pixels, the same primary navigation becomes a fixed, safe-area-aware bottom dock; the top masthead retains the brand, workspace search, appearance and account controls. The customer plot uses the available width, with market details and setup analysis following it in document flow. A jump link reaches analysis without covering the chart, and bottom spacing keeps the final action above the navigation. On very narrow screens the plot retains a minimum usable height rather than squeezing its time and volume scales. Focus mode hides both navigation surfaces and the analysis rail.

The coin buttons stay in one horizontally scrollable row with recognizable marks, a visible selected state and automatic selected-coin reveal. Market search remains independently reachable, including when the last coin is offscreen. At phone widths, market and workspace search open as native modal sheets; their keyboard dismissal, focus restoration and scrollable results preserve access to the existing destinations. The workspace search keeps its existing search rules and includes quick access to frequent destinations. The compact chart legend suppresses repeated coin identity but preserves native symbol, interval, OHLCV and layer controls. These layout and interaction changes do not modify the chart datafeed, backend, provider permissions or setup-analysis contracts.

## Setup publication and chart markings

Admin Charts groups direction, entry zone, targets, stop-loss and short analysis. Preview and Generate analysis stay visible beside the desktop chart. Optional details include the analysis timeframe, an admin invalidation note and an entry deadline. After generation, the admin reviews the same details shown to customers and uses **Approve and publish** to release them. If a run fails, the private setup stays saved until the admin selects **Retry analysis** or discards it.

The customer panel shows status, direction and prices first. The entry, targets and stop-loss are read-only and do not change the chart on interaction. Detailed analysis expands to show the approved explanation, verified market evidence, entry and stop conditions, and planned reward to risk. Original analyst notes and invalidation notes are private to verified admins.

Preview and Generate analysis validate the complete price setup. A long requires the stop below the entry low, TP1 above the entry high, and TP2 above TP1. A short requires the stop above the entry high, TP1 below the entry low, and TP2 below TP1. Field messages identify the invalid price and the API also checks Binance tick size when preparing a setup.

GoCharting pairs purple horizontal entry boundaries with one entry-zone label and uses distinct greens for the targets and red for the stop. The native SDK attaches text to its lines and reconciles drawings by ID on the main price pane. Rescaling uses the existing drawings. Changing a price replaces only that drawing, and personal annotations stay separate.

## Analytical capability matrix

The documented GoCharting chart types, study library, drawing tools, chart settings (excluding background customization), navigation, crosshair, timezone, pan/zoom, and native toolbars are enabled in the local SDK configuration. Symbol selection is intentionally owned by the Snyppr pair strip. Local layout persistence uses documented `save`/`load` when the runtime exposes those methods. Programmatic setup shapes use documented `createShape`/`removeEntity`; the analysis panel remains authoritative. Personal drawing snapshots filter server-owned drawing IDs, and full layout persistence is withheld once a widget has shown a setup so no private setup values are stored as ordinary layouts.

| Capability | Current implementation and verification state |
| --- | --- |
| Native indicators, drawing tools, styles, chart types, settings, multi-chart layouts, navigation and customer focus mode | Configured through SDK defaults and APIs with app-owned focus and appearance; individual menu controls must still be verified before cutover. |
| Binance bar history and streams, 15 supported intervals, archive and shared subscriptions | Implemented; deterministic local transport/adapter tests cover time conversion, pagination, cancellation, gap recovery and symbol restrictions. Live exchange/network verification remains required. |
| Setup levels and migrated personal drawings | Native shape methods render entry boundaries and the named lines. Drawing ownership and replacement are covered by regression tests. Separate vendor acceptance applies to the licensed build. |
| User layout persistence | Device-local save/restore when SDK capability exists and the widget has not rendered a private setup; personal drawings have their own filtered snapshot. |
| Bar replay / study templates / advanced native modes | Vendor advertises these analytical features. Leave supported native controls intact, but do not claim their runtime behavior until tested against the actual demo version. |
| Footprint, genuine delta/CVD, tick-based profiles and depth | Not verified with the present OHLCV bar feed. `supports.footprint` is false; no synthetic ticks or fabricated order-flow data. A genuine raw-trades/depth feed is required before enabling these capabilities. |
| Lipi/custom script and SDK user price alerts | SDK-specific availability not verified; no invented script editor or background-alert controls. Existing published-setup alert links and Telegram behavior remain untouched. |
| Trade execution | Explicitly disabled by the SDK configuration; no execution callbacks, endpoints or account data wired. Verify the actual runtime does not display order-related controls before cutover. |

References: [configuration](https://gocharting.com/sdk/docs/api/configuration), [chart API](https://gocharting.com/sdk/docs/api/chart), [datafeed](https://gocharting.com/sdk/docs/api/datafeed), [advanced features](https://gocharting.com/sdk/docs/tutorials/advanced-features), [official developer library](https://gocharting.com/developers/libraries), [Binance Spot API](https://developers.binance.com/en/docs/products/spot/rest-api).

## Hosted SDK verification

Use the real local app in both site themes at desktop 1440x900/1024x768, tablet 768x1024, mobile 390x844 and small/zoom stress. Exercise fast pair and interval switches, settings and available indicator/drawing controls, chart layouts, historical/replay navigation, outline visibility, keyboard/focus return, reduced motion, in-page focus mode, persistence, reconnect and missing history, both admin chart branches and paid/locked/archive setup links. In focus mode verify that the document never enters browser fullscreen, the selected coin controls stay visible, navigation and analysis are hidden, the volume and native timeline fit inside the host, and the same widget is retained. Confirm Compare and the SDK theme controls are absent, settings remain available, the drawing tools can still scroll, and the canvas follows the website theme after reload and restore. Inspect actual console/network and check live subscriptions and cleanup. Use only seeded disposable data and do not trigger real external alerts in tests.

Repeat the browser checks on the authorized host with the licensed SDK before the client walkthrough. Verify the configured build loads GoCharting and a failed SDK request leads to **Retry chart**. The frontend test commands are `npm run test:charts` and `npm run test:workspace`; run them together with `npm run typecheck` and `npm run build`.

Focus-mode regression verification (12 December 2026): the actual local demo SDK was exercised with a seeded account at 1440×900, 1024×768, 768×1024, 390×844 and 320×640. Both website themes rendered the intended chart background. Expanded chart host and SDK dimensions matched, volume and scale controls fit, browser fullscreen remained inactive, and the widget instance survived the toggle. Escape returned focus, reduced-motion mode worked, Compare/theme controls and the redundant footer were absent, the clear action reported success, other settings remained accessible, and pair/route switching worked. Native SDK font-decoding warnings remained; the focused checks reported no page errors. This scoped verification does not replace the full provider acceptance gate or physical touch-device testing.

Responsive workspace regression verification (12 December 2026): actual Chromium checks at 1440x900, 1200x800, 1024x768, 768x1024, 390x844 and 320x640 showed no horizontal document overflow; both themes were inspected. The bottom dock, More and account menus, selected-pair reveal, market and workspace search, keyboard navigation and Escape focus restoration, analysis access above the dock, and in-page focus mode with reduced motion were exercised. A 390x844 touch-emulated context also exercised search and More. The final checks retained the native candle and volume legends and timeline and reported no uncaught page errors. Physical device testing and the full SDK acceptance gate remain outstanding.
