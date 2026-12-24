# Charts and AI Trade Setup

The signed-in workspace reads Binance Spot candles and live quotes. The shared chart uses GoCharting, with the public demo for local development and a licensed SDK for hosted builds. The API observes Binance aggregate trades, reconciles brief gaps using REST from the last committed trade ID, and checks the latest Binance price directly when recovering from downtime or larger gaps. Published terms use the venue's exact tick size. Lifecycle changes and evidence are committed together. [Frontend chart configuration](../../snyperfrontend/docs/CHARTS.md#sdk-access)

## Access and operations

All paths below are relative to `/api/v1/setups` and require a valid access token. An eligible paid subscription and ADMIN access do not spend credits. Each account starts with a lifetime allocation of 20 credits, with the balance derived from durable debit receipts.

| Operation | Contract |
| --- | --- |
| `GET /access?symbol=BTCUSDT` | Included access, balance, and the ID of any current setup that this account explicitly unlocked |
| `GET /status/:symbol?after=revision` | Returns `NONE`, or `LOCKED` with an opaque `signalId`, or the account’s unlocked `WAIT` or `SETUP` status. Unlocked Wait returns the approved summary and zones. An unchanged request waits up to 20 seconds for a database publication notice. |
| `POST /check` | `{ symbol, requestId, signalId? }`. The dashboard sends the displayed `signalId` or `null` for no signal. If it changed before an unlock, the API returns `SIGNAL_CHANGED` without debiting credits. The first unlock of an approved Wait, Long, or Short costs three credits for free accounts. Included plans, empty results, and repeated unlocks cost zero. A Wait receipt includes `waitId`. Retrying a request ID returns the original receipt. |
| `GET /:id` | One authorized snapshot with immutable levels, state version, tracking freshness, evidence and the approved explanation. Live customer details require an explicit unlock and an approved release. Closed setup details also allow currently eligible paid accounts. Only verified admins can read private setups and original analyst and invalidation notes. |
| `GET /archive?page=0` | Paginated closed summaries and a detail-access flag. Customer summaries require an approved release and omit prices and admin notes |
| `GET /admin/pairs/:symbol` | Current directional setup and any private draft or published Wait call. Verified admin only |
| `POST /admin/wait/:symbol/prepare` | `{ requestId, notes, zones }`. Required private notes and up to four optional ranges. Each zone accepts `{ name, low, high, color }`. Colors are `yellow`, `purple`, `green`, and `red`. A blank name defaults to `Zone 1` through `Zone 4`. Returns a private AI draft. Verified admin only |
| `POST /admin/wait/:symbol/manage` | `{ id, action }`. Publish or discard the referenced draft, or clear the matching published Wait call. Verified admin only |
| `POST /admin/publish` | Creates a private setup and queues analysis. Accepts `{ requestId, symbol, direction, entryLow, entryHigh, targetOne, targetTwo, stop, deadline?, adminAnalysis?, analysisInterval?, invalidationNote? }`. Prices are decimal strings. The deadline is UTC ISO text. Optional context includes a supported timeframe and an invalidation note of up to 240 characters. Verified admin only |
| `POST /admin/:id/manage` | `{ action, value, requestId, expectedVersion }`. `release` approves the saved AI draft and publishes the setup. `retry_analysis` manually requeues a failed or overdue analysis. `deadline`, `cancel`, and `close` manage tracking. Replay the original request on a transport failure. A stale version returns `409`. Verified admin only |
| `GET /telegram/status` | Configuration, account eligibility, connection state, saved preference, effective delivery, and an opaque session context |
| `POST /telegram/link-challenges` | `{}` returns `201` with `challengeId`, `expiresAt` and `startUrl` |
| `POST /telegram/link-challenges/:id/confirm` | `{ code: "00000000" }` verifies the chat and returns status with alerts initially off |
| `PATCH /telegram/preferences` | `{ enabled: boolean }` saves consent and returns status |
| `POST /telegram/unlink` | `{}` disconnects the chat, revokes pending proof and returns `{ linked: false }` |
| `POST /telegram/link` | Returns `409 TELEGRAM_UPGRADE_REQUIRED` for the retired one-step link |

## Local setup

Apply the committed migrations with `npm run db:migrate`. The charts and publication workflow use public Binance endpoints and the existing auth database. `npm run test:integration` exercises the test database, including paid lapse, archive authorization, concurrent checks, idempotent publication and lifecycle outcomes.

Set `GROQ_API_KEY` in the backend's secret manager to enable analysis. The defaults are `openai/gpt-oss-120b` and `openai/gpt-oss-20b`. Override with `AI_SETUP_PRIMARY_MODEL` and `AI_SETUP_FALLBACK_MODEL` only after validating strict JSON support. The preparation transaction creates one analysis job per setup. LangGraph can try the fallback model within a run. If that run ends without a usable draft, the worker saves the failure and waits for the admin to select **Retry analysis**. The action reruns the same saved draft and retains the attempt history and candle context. A provider rate limit sets the earliest time an admin can retry. If the worker shuts down during a run, the next worker can reclaim its expired lease and finish the already-requested analysis.

The model receives the trade direction, the note with matching published prices replaced by level names, and validated observations. The saved admin note keeps its original prices. If structured analysis fails validation and the fallback cannot provide a valid full draft, the primary model can produce a shorter thesis in the same run. That thesis passes the same privacy and claim checks and leaves market evidence out. Rate-limit and configuration errors stop the run for manual follow-up.

New analysis contexts retain the hourly measurements separately from model input. The authorized setup detail can include `explanation.hourly.closedAt` (the exclusive end of the last completed hourly candle), with `trend` (EMA 20 and EMA 50) and/or `volume` (volume divided by the preceding 20-hour mean) only for selected observations. Each measurement includes its original interpretation. Older explanations and queued contexts can lack this optional metadata. These fields use existing JSON storage.

New drafts can include `explanation.analysis`, a short interpretation tied to selected evidence from the same generation request. The LangGraph worker validates the structure, evidence IDs and text before saving the draft for admin review. Older explanations display their saved evidence and conditions without this optional interpretation.

The worker saves a valid draft for review. Customer checks, unlocks, detail reads and alerts use the same saved explanation after **Approve and publish**. Preparation starts private tracking and fixes the analysis evidence cutoff. Approval requires an open setup and a fresh trade for that pair, then starts the public journey at that price and records the release and eligible Telegram alerts in the same transaction. A fresh quote activates a long at or above the lower entry bound or a short at or below the upper bound. The `ENTRY` event records the Binance trade ID, its exact price, and the time the setup became active. The proposed zone stays in the published terms for chart levels and reference calculations. Public journeys start at approval, so private entry and target events are replaced by the public starting state. For setups waiting during uninterrupted tracking, an observed trade inside the zone triggers entry.

Admins can discard private drafts, cancel published waiting setups or manually close active setups even when price tracking is delayed. State version checks still protect against concurrent outcomes. Discarding clears any pending analysis lease and frees the pair for a replacement. If the draft already entered in private tracking, the recorded outcome is a manual closure.

## Market-feed recovery

Wait is stored separately from trade setups and never enters price tracking, Telegram delivery, or Performance. A draft stays private until approval. A published Wait stays live while its revision or a replacement Long or Short is prepared. Publishing a revision, clearing Wait, or approving a directional release ends the previous Wait. Readers explicitly unlock a replacement. Publishing Wait on a pair with an open published trade requires closing or cancelling that trade first. Directional unlocks remain available through the setup’s outcome and in the archive, including after plan expiry. Set `GROQ_API_KEY` as for directional analysis. The customer status listener uses a single PostgreSQL connection per API instance and reconnects after it is interrupted.

The worker persists the last accepted aggregate trade ID per setup. It can repair a brief sequence gap from that cursor in one bounded REST request. After a restart, reconnect or longer gap, it uses a fresh WebSocket trade or a single latest-trade REST request for each pair, checks the levels at that observation, and resumes sequential tracking. This skips offline movement. A target or stop touched and reversed during the gap is unobserved. Previously confirmed milestones stay in the journey. A stale or regressing snapshot leaves that pair delayed, and the worker retries independently of other pairs and admin actions. [Binance aggregate trades](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/market#compressedaggregate-trades-list) · [Coinbase sequence and snapshot recovery](https://docs.cdp.coinbase.com/exchange/websocket-feed/channels)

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
