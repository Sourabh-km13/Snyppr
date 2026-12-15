# Charts and AI Trade Setup

The signed-in workspace reads Binance Spot candles and live quotes. The shared chart uses GoCharting's permitted local demo or TradingView Lightweight Charts with attribution. Production uses Lightweight Charts pending a licensed GoCharting build. The API observes Binance aggregate trades and reconciles gaps using REST from the last committed trade ID. Published terms use the venue's exact tick size. Lifecycle changes and evidence are committed together.

## Access and operations

All paths below are relative to `/api/v1/setups` and require a valid access token. An eligible paid subscription and ADMIN access do not spend credits. Each account starts with a lifetime allocation of 20 credits, with the balance derived from durable debit receipts.

| Operation | Contract |
| --- | --- |
| `GET /access?symbol=BTCUSDT` | Included access, balance, and the ID of any current setup that this account explicitly unlocked |
| `POST /check` | `{ symbol, requestId }`. Returns one receipt per account and request ID. A new free check costs three credits even if no setup exists. An open, approved setup can be found during tracking delays. Pending analysis or approval returns a recoverable error without a debit. |
| `GET /:id` | One authorized snapshot with immutable levels, state version, tracking freshness, evidence and the approved explanation. Customers need a current paid subscription or an explicit unlock and an approved release. The response includes the last confirmed outcome and tracking status during delays. Only verified admins receive original analyst and invalidation notes or can read private setups. |
| `GET /archive?page=0` | Paginated closed summaries and a detail-access flag. Customer summaries require an approved release and omit prices and admin notes |
| `GET /admin/pairs/:symbol` | Current waiting or active setup, with analysis status, retry schedule, and release timestamp. Verified admin only |
| `POST /admin/publish` | Creates a private setup and queues analysis. Accepts `{ requestId, symbol, direction, entryLow, entryHigh, targetOne, targetTwo, stop, deadline?, adminAnalysis?, analysisInterval?, invalidationNote? }`. Prices are decimal strings. The deadline is UTC ISO text. Optional context includes a supported timeframe and an invalidation note of up to 240 characters. Verified admin only |
| `POST /admin/:id/manage` | `{ action, value, requestId, expectedVersion }`. `release` approves the saved AI draft and publishes the setup. `retry_analysis` requeues an exhausted job. `deadline`, `cancel`, and `close` manage tracking. Replay the original request on a transport failure. A stale version returns `409`. Verified admin only |
| `GET /telegram/status` | Link, eligibility, and configuration state |
| `POST /telegram/link`, `POST /telegram/unlink` | Generate a one-time private-chat link or disconnect Telegram |

## Local setup

Apply the committed migrations with `npm run db:migrate`. The charts and publication workflow use public Binance endpoints and the existing auth database. `npm run test:integration` exercises the test database, including paid lapse, archive authorization, concurrent checks, idempotent publication and lifecycle outcomes.

Set `GROQ_API_KEY` in the backend's secret manager to enable analysis. The defaults are `openai/gpt-oss-120b` and `openai/gpt-oss-20b`. Override with `AI_SETUP_PRIMARY_MODEL` and `AI_SETUP_FALLBACK_MODEL` only after validating strict JSON support. The preparation transaction creates one analysis job per setup. LangGraph tries the fallback for invalid or temporarily unavailable model output when appropriate. The worker allows up to five runs, with retries after roughly 10 seconds, 30 seconds, 2 minutes and 5 minutes. A provider's longer rate-limit wait takes precedence. Configuration errors surface immediately for operator action. An admin retry requeues the same job and retains its attempt history and saved candle context.

The model receives the trade direction, the note with matching published prices replaced by level names, and validated observations. The saved admin note keeps its original prices. The shared explanation still rejects numeric claims and unsupported evidence IDs.

New analysis contexts retain the hourly measurements separately from model input. The authorized setup detail can include `explanation.hourly.closedAt` (the exclusive end of the last completed hourly candle), with `trend` (EMA 20 and EMA 50) and/or `volume` (volume divided by the preceding 20-hour mean) only for selected observations. Each measurement includes its original interpretation. Older explanations and queued contexts can lack this optional metadata. These fields use existing JSON storage.

New drafts can include `explanation.analysis`, a short interpretation tied to selected evidence from the same generation request. The LangGraph worker validates the structure, evidence IDs and text before saving the draft for admin review. Older explanations display their saved evidence and conditions without this optional interpretation.

The worker saves a valid draft for review. Customer checks, unlocks, detail reads and alerts use the same saved explanation after **Approve and publish**. Release records the approving admin and timestamp, checks that the setup is still open and tracking is current, and queues eligible Telegram alerts in the same transaction. Preparation starts market tracking and fixes the analysis evidence cutoff. Unapproved setups, including closed ones, stay private to admins. The migration preserves previously available setups and their displayed publication dates.

Admins can discard an open private draft with `cancel`, including while analysis or tracking is pending. Discarding clears any pending analysis lease and frees the pair for a replacement. If the draft already entered in private tracking, the recorded outcome is a manual closure. Published setups continue to use their established lifecycle and tracking checks.

For Telegram, configure a dedicated bot with `SETUP_TELEGRAM_BOT_TOKEN` and `SETUP_TELEGRAM_BOT_USERNAME`, then set `SETUP_TELEGRAM_LINK_ORIGIN` to the HTTPS workspace origin. The service uses polling for a bot without an active webhook. A queued alert is rechecked against the original private chat, the current paid window and tracking readiness. An uncertain network delivery is recorded without a second automatic send. Leave Telegram credentials unset until delivery verification is complete. When running multiple API instances, leave setup workers on one instance and set `SETUP_WORKERS_ENABLED=false` on secondaries.

## Paid access before gateway integration

For loopback development, set `DEVELOPMENT_PAID_EMAILS` to a comma-separated list of existing active customer accounts and run `npm run db:seed:dev`. This adds bounded local PREMIUM terms through the ordinary subscription tables, retains existing paid grants and preserves future scheduled terms. The seed does not use any email-specific bypass in the application. Later gateway integration should replace the test grants with verified billing events that create effective subscription terms. The existing STANDARD and PREMIUM demo accounts are also available without supplying additional addresses.

## Performance analytics

Authenticated clients can request `GET /api/v1/setups/analytics?period=30d`. Accepted periods are `30d`, `90d` and `all`. Counts group closed setups by symbol and direction. Customer counts include released setups, while verified admins can see all closed setups. Entry, TP1 and stop counts use the recorded milestones. A setup may reach TP1 and later stop. Target hit rate divides TP1 hits by setups that entered.
