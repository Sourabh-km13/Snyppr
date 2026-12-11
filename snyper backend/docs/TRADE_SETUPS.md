# Charts and AI Trade Setup

The signed-in workspace reads Binance Spot candles and live quotes. The market view uses TradingView Lightweight Charts and retains TradingView attribution. The API observes Binance aggregate trades and reconciles gaps using REST from the last committed trade ID. Published terms use exact decimal values, and lifecycle changes and evidence are committed together.

## Access and operations

All paths below are relative to `/api/v1/setups` and require a valid access token. An eligible paid subscription and ADMIN access do not spend credits. Each account starts with a lifetime allocation of 20 credits, with the balance derived from durable debit receipts.

| Operation | Contract |
| --- | --- |
| `GET /access?symbol=BTCUSDT` | Included access, balance, and the ID of any current setup that this account explicitly unlocked |
| `POST /check` | `{ symbol, requestId }`; returns one receipt per account and request ID. A new free check costs three credits even if no setup exists |
| `GET /:id` | Setup levels, state, evidence, and any explanation. Requires paid access, ADMIN, or an explicit unlock |
| `GET /archive?page=0` | Paginated closed summaries and a detail-access flag. Summaries exclude published levels and observed prices |
| `GET /admin/pairs/:symbol` | Current waiting or active setup. ADMIN only |
| `POST /admin/publish` | `{ requestId, symbol, direction, entryLow, entryHigh, targetOne, targetTwo, stop, deadline? }`; prices are decimal strings, and the optional deadline is UTC ISO text. ADMIN only |
| `POST /admin/:id/manage` | `{ action, value }`; set a waiting deadline, cancel while waiting, or close an active setup with a reason. ADMIN only |
| `GET /telegram/status` | Link, eligibility, and configuration state |
| `POST /telegram/link`, `POST /telegram/unlink` | Generate a one-time private-chat link or disconnect Telegram |

## Local setup

Apply the committed migrations with `npm run db:migrate`. The charts and publication workflow use public Binance endpoints and the existing auth database. `npm run test:integration` exercises the test database, including paid lapse, archive authorization, concurrent checks, idempotent publication and lifecycle outcomes.

AI explanations are optional at runtime. Configure `AI_SETUP_OPENAI_API_KEY`, `AI_SETUP_PRIMARY_MODEL`, and `AI_SETUP_FALLBACK_MODEL` in the backend’s private environment. The models must support strict Chat Completions structured outputs. Pending explanations leave the published levels available. Model retries stay independent of market tracking.

For Telegram, configure a dedicated bot with `SETUP_TELEGRAM_BOT_TOKEN` and `SETUP_TELEGRAM_BOT_USERNAME`, then set `SETUP_TELEGRAM_LINK_ORIGIN` to the HTTPS workspace origin. The service uses polling for the dedicated bot, so it needs a bot without an active webhook. A queued alert is rechecked before send. An uncertain network delivery is recorded without a second automatic send.

## Performance analytics

Authenticated clients can request `GET /api/v1/setups/analytics?period=30d`. Accepted periods are `30d`, `90d` and `all`. Counts cover all setups closed in the period, grouped by symbol and direction. Entry, TP1 and stop counts use the recorded milestones. A setup may reach TP1 and later stop. Target hit rate divides TP1 hits by setups that entered.
