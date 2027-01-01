# Snyper backend

The Express and TypeScript backend uses PostgreSQL and Drizzle. It handles email-first signup, password recovery, sign-in, session refresh and revocation, and authenticated account lookup. The [auth design](docs/AUTH.md) describes the routes and phase boundaries.

## Local setup

For a fresh checkout, the [repository setup guide](../README.md) covers PostgreSQL, the frontend, and shared test data.

Use Node.js 24 and Docker Compose. Run these commands from `snyper backend` in PowerShell.

```powershell
Copy-Item .env.example .env
npm ci
docker compose up -d --wait db
npm run db:migrate
npm run db:seed:dev
```

Before running `npm run dev`, set these values in the local `.env` file.

- `APP_ORIGIN` is the exact browser origin, without a trailing slash. In HTTP development on `127.0.0.1` or `localhost`, both hosts are accepted on the configured port. Vite forwards `/api/v1` to Express on port `4000`. Production requires HTTPS.
- `OTP_HMAC_SECRET` is a dedicated 32-byte secret in hexadecimal. Generate it locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
- `ACCESS_TOKEN_SECRET` is a separate 32-byte secret in hexadecimal for signing access JWTs. Run the same generation command again for this value.
- Set `AUTH_EMAIL_FROM` to an address on your verified Resend domain and set `RESEND_API_KEY` to a key with sending access for that domain. These settings cover signup, password reset, consultations, and contact form emails. [Resend setup](https://resend.com/docs/send-with-nodejs)

The default health endpoint is `http://127.0.0.1:4000/health`. It returns `200` when PostgreSQL responds and `503` when the database is unavailable. The Compose credentials and loopback ports in `.env.example` are for local development and testing.

## Render web service

Set the root directory to `snyper backend`, build with `npm ci --include=dev && npm run build`, and start with `npm start`. Use Node.js 24 and set the health check path to `/health`. The API recognizes Render web services from `RENDER` and `RENDER_SERVICE_TYPE`, binds to `0.0.0.0`, and uses Render's `PORT`. On older builds, set `HOST=0.0.0.0` explicitly. [Render port binding](https://render.com/docs/web-services#port-binding)

Set `CONTACT_EMAIL_TO` to the team inbox (for example, `support@snyprr.ai`) to enable contact email. See the [contact API and setup](docs/CONTACT.md).

Before deploying the Resend-only backend, set `AUTH_EMAIL_FROM=no-reply@snyprr.in` and add the production `RESEND_API_KEY` in the web service's Environment settings. Remove the obsolete `AUTH_EMAIL_PROVIDER` and `GOOGLE_APP_PASSWORD` variables for that deployment. After deployment, request a signup code for a fresh test address and a password reset code for an existing test account. Confirm receipt in the inbox and check sending status in Resend. [Render environment variables](https://render.com/docs/configure-environment-variables)

For Co-pilot structured replies, apply the reply-presentation migration to the database used by Render and confirm the live service includes the updated Co-pilot code. The migration adds storage for `presentation`, and the running API populates it on new replies that carry structured blocks. Existing replies without `presentation` remain text-only.

Before deploying the Co-pilot continuity update, run `npm run db:migrate` against Render's PostgreSQL database. Migration `0028_copilot_care_continuity` adds the nullable `copilot_chats.care_pending_until` column. Existing chats require no backfill, and the previous backend can run with the new column while the deploy rolls out. The build and start commands do not apply migrations.

## Migrations and seeds

Apply migration 0035_browser_sessions before deploying the updated API. It preserves existing session IDs, current refresh hashes, and expiration. Grant the API database role access to the new session columns if permissions are column-scoped. Production session limits are staged off until SESSION_LIMITS_ENABLED=true. Enable after all backend instances are updated and the impact on existing sessions has been reviewed. Local development enables limits by default. SESSION_REFRESH_RECOVERY_ENABLED=false returns refresh to strict one-use rotation. Keep the additive columns and signing key on rollback. Revoked sessions stay revoked.

For a schema change, update the corresponding table file under `src/db/schemas/` and run `npm run db:generate -- --name=describe_change`. Review the generated SQL and include it with the Drizzle metadata when committing the change. Apply committed migrations with `npm run db:migrate`. The custom overlap migration uses PostgreSQL's `btree_gist` extension. The database migration account needs permission to install it. [Drizzle migrations](https://orm.drizzle.team/docs/migrations)

Migration `0033_unique_user_phone` requires one account per normalized phone number. Before applying it to an existing database, count duplicate groups without printing phone numbers.

```sql
SELECT count(*) AS duplicate_phone_groups
FROM (SELECT phone FROM users GROUP BY phone HAVING count(*) > 1) AS duplicates;
```

If the count is above zero, have an authorized operator resolve the affected account records before retrying. The migration aborts on duplicates and preserves account data. The updated backend can run before the migration. Once the constraint is active, its signup handler returns `PHONE_ALREADY_IN_USE` so the user can correct the number with the same email verification grant.

`npm run db:seed` inserts missing roles, plans and reference features. The `economic_calendar` and `market_news` features are enabled for FREE, STANDARD and PREMIUM. `ONE_ON_ONE_CONSULTATION` is enabled for PREMIUM. The seed preserves existing catalog values and can be rerun. See [Consultation API and operations](docs/CONSULTATIONS.md).

Use `npm run admin:provision -- --create` from a local operator shell to create the first hosted administrator directly in PostgreSQL. It prints the account ID for backend configuration. The hosted administrator signs in with email and password at `/login` and can manage users and subscriptions under **Dashboard → Users**. [Administrator setup](docs/AUTH.md#hosted-administrator)

Calendar reads and polling default to disabled. After migration and seed, configure the publisher list and a public organisation contact URL. Add `fred` and set `FRED_API_KEY` to enable U.S. CPI and Employment Situation schedules. Their figures come from BLS API v1. Use `npm run calendar:sync` for a bounded initial import. See [Calendar configuration, coverage and API](docs/CALENDAR.md) before enabling reads.

Market news reads and polling also default to disabled. See [News configuration, attribution and API](docs/NEWS.md) before enabling them.

Telegram setup alerts default to disabled. Apply the migrations and follow the [Telegram setup and operations guide](docs/TRADE_SETUPS.md#telegram-setup-alerts) to configure a bot. Keep Telegram secrets on the backend.

## Local admin account

After applying migrations, run `npm run db:seed:dev` with the development settings from `.env.example`. This inserts the shared `admin@snyper.test` account in the local Compose database. Use password `SnyperDev-Admin-2026!` with the normal `POST /api/v1/auth/signin` endpoint. The same account tools are available to that account in the loopback development environment. [Admin API contracts](docs/AUTH.md#admin-account-api)

The same command adds six fictional accounts for testing. The addresses are `demo.free@snyper.test`, `demo.standard@snyper.test`, `demo.premium@snyper.test`, `demo.expired@snyper.test`, `demo.suspended@snyper.test`, and `demo.new@snyper.test`. The shared local password is `SnyperDev-User-2026!`. The expired account falls back to FREE, and the suspended account is denied sign-in. Rerunning the seed preserves existing accounts and subscription history.

## Backend structure

Business domains live under `src/modules/`. Routes compose HTTP middleware, controllers handle requests and responses, services coordinate business rules and transactions, and repositories contain database queries. Database definitions live under `src/db/schemas/`, with reference and development seeds under `src/db/seeds/`. The email module contains provider adapters, and auth formats its signup and recovery messages. [Engineering conventions](AGENTS.md)

## Co-pilot foundation

Co-pilot is disabled by default. To run it locally, use a dedicated development database and Node 24. Apply `npm run db:migrate`, run `npm run db:seed` for the plan catalog, and run `npm run db:setup:copilot-checkpoints` before starting the API. The checkpoint command is rerunnable and uses the separate `copilot_checkpoints` schema.

In the local backend `.env`, set `COPILOT_ENABLED=true`, `COPILOT_CHAT_ENABLED=true`, a dedicated non-production `GROQ_COPILOT_API_KEY`, and the staged `GROQ_MODEL_MAIN=openai/gpt-oss-120b` and `GROQ_MODEL_FAST=openai/gpt-oss-20b` values. Restart the backend and sign in to `/ai-copilot`. Use synthetic inputs with the staging project. Set `COPILOT_CHAT_ENABLED=false` to suspend conversation generation while keeping profile, export and wallet access available.

Paid plans receive 1,000 included credits each UTC month by default. Configure `COPILOT_MONTHLY_PAID_CREDITS` and `COPILOT_PAID_PLAN_CODES` (defaults to `STANDARD,PREMIUM`). Included credits expire at month-end and are spent before staff grants. The server holds one credit during a turn, settles it only for a completed teaching reply, and releases holds on failed, refused or stopped turns. Authorized administrators can grant credits by exact account email in the Co-pilot review panel. Online recharge requires the client's checkout provider and commercial terms.

The worker keeps one in-flight reply per account and enforces a six-per-minute limit and a rolling `COPILOT_MAX_DAILY_TURNS` limit (default 60). Chats cap at 30 messages from the user or 150,000 measured generation tokens by default. `COPILOT_MAX_TURNS`, `COPILOT_MAX_CHAT_TOKENS` and `COPILOT_COMPACTION_TOKENS` govern these limits and when older history is summarized. Status events are streamed immediately. Generated text is buffered and published only after moderation.

Integration tests use the disposable `db-test` service and a synthetic Graph and provider fixture. The GitHub backend workflow requires no Groq secrets. [Co-pilot authentication contract](docs/AUTH.md#co-pilot-foundation) · [Phase plan](../docs/06-plan.md)

The web app offers optional setup after sign-in and signup. Opening Co-pilot requires a completed profile, and users can resume saved drafts in either entry point. Saving a step updates its revision and expiry. Completion unlocks chat when chat is enabled. Profile deletion clears drafts, chat content, journal records and saved coaching preferences. The financial ledger retains credit events without chat content.

`COPILOT_PROFILE_NOTES_ENABLED` defaults to `false`. Enable it only for a deployment with approved AI data-processing controls. When both the flag and a user's separate consent are present, the onboarding maintenance loop generates a note from a small set of structured answers. The worker checks the current revision and lease before publishing its result. Expired drafts are removed by the maintenance loop while the feature is enabled.

Set `COPILOT_LEARNING_ENABLED=true` to offer an optional user-confirmed coaching focus across chats. Co-pilot uses the current saved focus only after explicit consent. Withdrawing consent removes it immediately from the stored profile preferences.

The conversation graph routes contextual intent to teaching notes, deterministic calculators and public research tools. It does not read the trading journal or Watchlist for answers. The legacy journal API remains available for existing integrations during retirement. Trade comparisons use only explicit user-supplied details and compatible public data. Co-pilot cannot read an exchange account or report actual holdings, orders or P&L.

The worker loads position facts and verbatim turns from the current chat. Compaction summarizes older turns as historical context. Explicitly carried context is labeled separately and cannot establish a current trade. Saved experience adjusts teaching depth. Saved coaching issues and onboarding goals are included only when the current request invites that context. There is no generated-response cache. Public market observations have their own short-lived cache.

Previous-trade review, open-ended mentoring, and capital goals use model generation. A capital goal with comparable reported amounts gets an exact return calculation before generation. A short asset follow-up can keep that goal active. The report distinguishes booked gains from later reported market moves. Existing-position management can use reasoning over validated market data, while partial-exit arithmetic and an incompatible size, direction, or instrument can be addressed directly. Conflicting margin and quantity suppress a P&L estimate until the inputs are resolved.

The graph can make one bounded repair after a rejected draft. The repair receives the original conversation and evidence. If it cannot be approved, a verified calculation or relevant position or trade evidence can still be returned. A failed turn with no grounded reply releases its credit hold. Set `COPILOT_TRACE=true` in development to log graph nodes, detected and final intents, context presence, tool names, validation results and final presentation types. These traces omit chat text, values, credentials, account identifiers and prompts.

For recognized existing-position questions, the graph recovers explicitly reported details from recent turns in the same chat. A new position, a completed trade, a topic change or two hours since the reported position ends continuity. Corrections take precedence over earlier values. The worker uses a verified Binance Spot trade for Spot or margin, and a Binance USDT perpetual mark price for supported Futures positions. A Spot short is treated as an unresolved instrument. A compatible Spot comparison can illustrate a borrowed short conditionally while the chat asks whether the user sold holdings or borrowed the asset. [Binance Spot](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints) · [Binance Futures](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Mark-Price)

Position estimates use the reported entry and unit quantity before applying fees and the user's INR conversion rate. If the user gives a flat fee without specifying how it was charged, the estimate treats it as the total and shows the per-execution alternative. USD comparisons with USDT state the approximation. Unknown fees leave a gross estimate. Reported details, public references, modeled figures and assumptions have separate fields in the version 1 presentation. Position blocks are produced by validated server code. The generated-draft review still applies to generated replies.

Supported assets default to a 4-hour Binance Spot snapshot when the user omits a timeframe. A current-price request prefers a recent validated public trade from the existing setup tracker's WebSocket and uses Binance REST when that feed is disabled, disconnected or too old. Candle context comes separately from completed Binance candles. Two seven-candle windows define the observed structure, and the mean of 14 true ranges uses the preceding close of each candle. Both require sufficient contiguous candles. The graph publishes timestamps and available evidence without substituting a candle close for a live quote.

Technical requests can show simple 14-period RSI and a 20-candle moving average when enough contiguous candles are present. A comparison request can read up to three explicit timeframes. The worker reuses a validated public candle snapshot for at most eight seconds and expires it at the next candle boundary. Model-stage counts, public tool reads, invalid optional presentations, generation tokens, and first-token time are logged without conversation content.

`NEWS_ENABLED` and `CALENDAR_ENABLED` enable Co-pilot reads from configured and entitled official feeds. Requests can narrow the news lookback or calendar window. Calendar results can show scheduled times in IST, while an event with only a publisher date keeps that date and indicates that the time is unavailable. Headlines and event schedules provide context without establishing that an event caused a price move. The graph streams progress and publishes only approved or deterministic text and validated reply components.

Use `COPILOT_LIVE_STAGING=true` with `node scripts/check-copilot-live.ts <case> <shared-run-log.jsonl>` for synthetic non-production checks. Run cases sequentially with the same log. Failed runs and reruns count toward the ten-answer cap. Run `position`, `position_futures`, then `position_followup` to use the preceding replies from that log. The log records provider statuses, per-call tokens when available, answer and observed latency. Generation fallbacks are disabled in this verification script to avoid uncounted provider retries.

For the full browser position replay, start a separate development API with `node --import ./test/fixtures/copilot-market-replay.mjs src/server.ts` against the disposable PostgreSQL service on port 55433 with `SETUP_WORKERS_ENABLED=false`. The preload supplies a fixed SOL Spot price of 130 USDT and an ETH Futures mark of 1,702 USDT to the existing market readers. Run [the Playwright replay](../snyperfrontend/test/copilot-position.browser.js) with a synthetic onboarded account. Use `mode: 'live'` and a separate development API without the preload to exercise the authorized public feeds.

The [mentor Playwright suite](../snyperfrontend/test/copilot-mentor.browser.js) drives the same disposable app with the staged Groq models. Pass a Playwright browser, the test origin, an output directory and a synthetic onboarded account. Run `core`, `goal-revisions`, `position`, `mentor`, and `layout` with separate accounts or respect the per-account admission window. The `goal-revisions` case checks deadline and starting-capital corrections and carries them through an asset follow-up. Use `minimumIntervalMs` to pace live-provider requests. The `math` and `calculator` cases also exercise the local calculation paths when a provider is unavailable. Inspect the transcripts and screenshots for factual grounding, topic continuity, natural language, safety, and whether each visual adds value.

Original principle notes work with local keyword retrieval out of the box. For semantic retrieval, provision pgvector and an approved local embedding runtime first, set `COPILOT_EMBEDDING_MODEL` and optionally `COPILOT_EMBEDDING_ORIGIN`, then run `npm run db:setup:copilot-knowledge` using the migration role. The endpoint must be loopback and the model must return 768-dimensional vectors. Only original teaching notes go into the vector index. Query vectors are computed locally and discarded. The worker uses the keyword path when the optional index is unavailable. [Ollama embedding API](https://docs.ollama.com/api/embed) · [pgvector](https://github.com/pgvector/pgvector)

## Verification

```powershell
npm run typecheck
npm run build
npm test
docker compose --profile test up -d --wait db-test
npm run test:integration
docker compose --profile test stop db-test
```

The test service uses port `55433` and temporary storage. The integration suites create randomly named databases on that service, apply the committed migrations, exercise schema and authentication behavior, and drop the databases they created. Set `TEST_DATABASE_URL` to the test connection from `.env.example`. Tests capture emails in memory and can run without Resend credentials.
