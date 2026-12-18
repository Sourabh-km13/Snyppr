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
| `GET /telegram/status` | Configuration, account eligibility, connection state, saved preference, effective delivery, and an opaque session context |
| `POST /telegram/link-challenges` | `{}` returns `201` with `challengeId`, `expiresAt` and `startUrl` |
| `POST /telegram/link-challenges/:id/confirm` | `{ code: "00000000" }` verifies the chat and returns status with alerts initially off |
| `PATCH /telegram/preferences` | `{ enabled: boolean }` saves consent and returns status |
| `POST /telegram/unlink` | `{}` disconnects the chat, revokes pending proof and returns `{ linked: false }` |
| `POST /telegram/link` | Returns `409 TELEGRAM_UPGRADE_REQUIRED` for the retired one-step link |

## Local setup

Apply the committed migrations with `npm run db:migrate`. The charts and publication workflow use public Binance endpoints and the existing auth database. `npm run test:integration` exercises the test database, including paid lapse, archive authorization, concurrent checks, idempotent publication and lifecycle outcomes.

Set `GROQ_API_KEY` in the backend's secret manager to enable analysis. The defaults are `openai/gpt-oss-120b` and `openai/gpt-oss-20b`. Override with `AI_SETUP_PRIMARY_MODEL` and `AI_SETUP_FALLBACK_MODEL` only after validating strict JSON support. The preparation transaction creates one analysis job per setup. LangGraph tries the fallback for invalid or temporarily unavailable model output when appropriate. The worker allows up to five runs, with retries after roughly 10 seconds, 30 seconds, 2 minutes and 5 minutes. A provider's longer rate-limit wait takes precedence. Configuration errors surface immediately for operator action. An admin retry requeues the same job and retains its attempt history and saved candle context.

The model receives the trade direction, the note with matching published prices replaced by level names, and validated observations. The saved admin note keeps its original prices. The shared explanation still rejects numeric claims and unsupported evidence IDs.

New analysis contexts retain the hourly measurements separately from model input. The authorized setup detail can include `explanation.hourly.closedAt` (the exclusive end of the last completed hourly candle), with `trend` (EMA 20 and EMA 50) and/or `volume` (volume divided by the preceding 20-hour mean) only for selected observations. Each measurement includes its original interpretation. Older explanations and queued contexts can lack this optional metadata. These fields use existing JSON storage.

New drafts can include `explanation.analysis`, a short interpretation tied to selected evidence from the same generation request. The LangGraph worker validates the structure, evidence IDs and text before saving the draft for admin review. Older explanations display their saved evidence and conditions without this optional interpretation.

The worker saves a valid draft for review. Customer checks, unlocks, detail reads and alerts use the same saved explanation after **Approve and publish**. Release records the approving admin and timestamp, checks that the setup is still open and tracking is current, and queues eligible Telegram alerts in the same transaction. Preparation starts market tracking and fixes the analysis evidence cutoff. Unapproved setups, including closed ones, stay private to admins. The migration preserves previously available setups and their displayed publication dates.

Admins can discard an open private draft with `cancel`, including while analysis or tracking is pending. Discarding clears any pending analysis lease and frees the pair for a replacement. If the draft already entered in private tracking, the recorded outcome is a manual closure. Published setups continue to use their established lifecycle and tracking checks.

## Telegram setup alerts

Any active signed-in account can use **Telegram alerts** at `/settings/telegram`. Open the one-time link, tap **Start** in a private chat, and enter the eight-digit code in the Snyper session that created the link. The link and code expire together 10 minutes after issuance. Turn on **Setup alerts** separately. Sending `/stop`, opting out in Snyper, disconnecting, or blocking the bot suppresses outstanding unsent alerts. After a block, unblock the bot and disconnect and verify the chat again.

**Approve and publish** creates one durable alert per verified, opted-in, active account in the release transaction. Alerts contain the pair and a **View setup** button to `/dashboard?pair=<symbol>&source=telegram`. The destination restores the chart after sign-in. The user clicks the regular setup check or opens a setup they already unlocked. Existing credits, subscription access and setup authorization apply. The message carries no setup identifier or trading levels.

The worker checks the current account, chat generation, consent, setup state and tracking freshness immediately before delivery. It can wait for a free delivery slot or current tracking for up to 10 minutes after release. A closed setup is suppressed. The worker makes at most one Telegram request per alert. It records confirmed acceptance, confirmed failure or an uncertain result. A provider rate limit can delay other alerts. Failure, timeout and process loss after claiming a send never cause automatic resubmission.

Telegram JSON writes require the `X-Telegram-Context` from the current session's status. The status and request bodies are private. A changed session returns `409 STALE_CONTEXT` and the client must reread status. Invalid or expired proof returns `400 INVALID_INPUT`. Rate limits return `429` with `Retry-After`. The bot accepts only ordinary private commands from the matching Telegram sender. A copied link alone cannot bind the chat.

### Configuration and operation

1. Apply `0017_setup_telegram_verification` with `npm run db:migrate` before enabling Telegram. Deploy the matching API and frontend together. Stop any old Telegram worker first. The migration preserves release history and terminal delivery outcomes, removes legacy proof tokens, suppresses pending legacy jobs and quarantines legacy in-flight jobs. An old chat requires verification and fresh consent.
2. Create a dedicated business-owned bot in BotFather. Enter its backend-only `SETUP_TELEGRAM_BOT_TOKEN` and `SETUP_TELEGRAM_BOT_USERNAME` without `@`. The optional `SETUP_TELEGRAM_BOT_ID` pins the numeric identity.
3. Set `SETUP_TELEGRAM_LINK_ORIGIN` to the public HTTPS workspace origin. Generate a separate `SETUP_TELEGRAM_LINK_SECRET` in backend secret management with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. The service derives separate proof, rate-limit and session context keys from it.
4. Set `SETUP_TELEGRAM_ENABLED=true` and restart. Keep one always-on setup worker with HTTPS egress and an exclusive polling connection. Disable setup workers on secondary API processes. Startup checks the bot identity and webhook state, and the worker holds a PostgreSQL advisory lock. Verify that the deployment's trusted client IP policy matches the browser rate limits. For a live smoke test, use an isolated bot and consenting test accounts.
5. Use `SETUP_TELEGRAM_SEND_PAUSED=true` to pause alert delivery while keeping verification, setup tracking and analysis available. Disable Telegram with `SETUP_TELEGRAM_ENABLED=false` to stop Telegram network calls and new alert jobs. Existing linked accounts can still disable or disconnect. Investigate database or provider errors through the aggregate delivery summaries and release history. Avoid replaying uncertain attempts.

Proof records are deleted when consumed, disconnected, or expired at the next retention sweep. Rate events last one hour, update deduplication keys 48 hours, terminal deliveries 30 days and minimal consent records 90 days. Terminal outcomes discard their recipient chat snapshot. The database cascades Telegram associations, challenges, audit entries and jobs on account deletion. Telegram keeps its copy of messages under its own controls. Restart after rotating a token or link secret, and block delivery until the expected bot and current consent have been reconciled following any restore.

Run `npm run test:telegram-load` against the disposable PostgreSQL test service to check delivery to 1,000 recipients with simulated 100 ms responses. Set `SNYPPER_TELEGRAM_LOAD_DEGRADED=true` for the 400 ms run with one simulated rate limit.

## Paid access before gateway integration

For loopback development, set `DEVELOPMENT_PAID_EMAILS` to a comma-separated list of existing active customer accounts and run `npm run db:seed:dev`. This adds bounded local PREMIUM terms through the ordinary subscription tables, retains existing paid grants and preserves future scheduled terms. The seed does not use any email-specific bypass in the application. Later gateway integration should replace the test grants with verified billing events that create effective subscription terms. The existing STANDARD and PREMIUM demo accounts are also available without supplying additional addresses.

## Performance analytics

Authenticated clients can request `GET /api/v1/setups/analytics?period=30d`. Accepted periods are `30d`, `90d` and `all`. Counts group closed setups by symbol and direction. Customer counts include released setups, while verified admins can see all closed setups. Entry, TP1 and stop counts use the recorded milestones. A setup may reach TP1 and later stop. Target hit rate divides TP1 hits by setups that entered.
