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

Set `COPILOT_ENABLED=true` and `COPILOT_CHAT_ENABLED=true` for the local backend. Use the four dedicated non-production keys `GROQ_COPILOT_API_KEY_1` through `GROQ_COPILOT_API_KEY_4` for round robin. The single-key configuration remains available for local deployments. Anchor pins drafting, classification, review, repair, compaction and optional onboarding notes to `openai/gpt-oss-120b`. Set `COPILOT_CHAT_ENABLED=false` to suspend generation while preserving profile, export and wallet access.

Co-pilot uses the shared account credit balance. FREE accounts receive 20 credits valid for seven days after signup, STANDARD receives 500 monthly, and PREMIUM receives 1,500 monthly. The server holds one credit during a turn, settles it only for a billable teaching reply, and releases holds for failed, refused or stopped turns. Authorized administrators can grant credits by exact account email in the Co-pilot review panel. Online recharge requires the client's checkout provider and commercial terms. [Global credit rules](docs/AUTH.md#co-pilot-foundation)

The worker keeps one in-flight reply per account and enforces a six-per-minute limit and a rolling `COPILOT_MAX_DAILY_TURNS` limit (default 60). Chats cap at 30 messages from the user or 150,000 measured provider tokens across stages by default. For long-thread prototype testing, set `COPILOT_MAX_TURNS=250` and `COPILOT_MAX_CHAT_TOKENS=1000000`. Daily limits, provider quotas and available credits still apply. `COPILOT_COMPACTION_TOKENS` estimates when to summarize older history using four UTF-8 bytes per token, capped at 20,000 bytes. A costly repair alone does not trigger compaction. Status events are streamed immediately. Generated text is buffered and published only after moderation.

Integration tests use the disposable `db-test` service and a synthetic Graph and provider fixture. The GitHub backend workflow requires no Groq secrets. [Co-pilot authentication contract](docs/AUTH.md#co-pilot-foundation) · [Phase plan](../docs/06-plan.md)

The web app offers optional setup after sign-in and signup. Opening Co-pilot requires a completed profile, and users can resume saved drafts in either entry point. Saving a step updates its revision and expiry. Completion unlocks chat when chat is enabled. Profile deletion clears drafts, chat content, journal records and saved coaching preferences. The financial ledger retains credit events without chat content.

`COPILOT_PROFILE_NOTES_ENABLED` defaults to `false`. Enable it only for a deployment with approved AI data-processing controls. When both the flag and a user's separate consent are present, the onboarding maintenance loop generates a note from a small set of structured answers. The worker checks the current revision and lease before publishing its result. Expired drafts are removed by the maintenance loop while the feature is enabled.

Anchor personalizes new chats from the onboarding profile. Legacy chat preferences remain available to review, export and remove. Older clients can start a fresh chat using the former carryover shape.

### Co-pilot diagnostics and LangSmith

The worker meters Groq prompts and completions for classification, extraction, drafting, review, repair and summary compaction. Each stage includes duration and HTTP attempt count, including pool rotations. Missing usage is flagged. Provider totals are separate from customer credit charges. Existing turn rows retain their historical counts. A deterministic reply can use zero tokens.

Optional [LangSmith tracing](https://docs.langchain.com/langsmith/trace-with-api) uses the US endpoint. In the backend environment set `COPILOT_LANGSMITH_API_KEY` and optionally `COPILOT_LANGSMITH_WORKSPACE_ID` for a multi-workspace key. The default project is `snyppr-copilot-dev` (`COPILOT_LANGSMITH_PROJECT`). Restart the worker after configuration. Leave the dedicated key blank to disable export. Keep global LangChain auto-tracing off to avoid separate capture of raw prompts.

Inspect **Anchor turn** runs grouped by thread. Filter metadata by route, state, repaired, fallback or incomplete_usage, then compare stage durations, HTTP requests and token counts. A dropped export logs a warning without interrupting the reply. No feedback scores are inferred from a successful HTTP request. For conversation quality, review synthetic replay answers alongside these metrics.

The conversation graph routes contextual intent to teaching notes, deterministic calculators and public research tools. It does not read the trading journal or Watchlist for answers. The legacy journal API remains available for existing integrations during retirement. Trade comparisons use only explicit user-supplied details and compatible public data. Co-pilot cannot read an exchange account or report actual holdings, orders or P&L.

Short concept explanations use three brief paragraphs. They define the concept in plain language, give the reader one worked hypothetical example with small rupee amounts where useful, and end with a practical takeaway that adds something new. Built-in lessons and generated teaching honor requests for shorter answers or quick facts. Paper examples assume stated fills and funding rates for teaching calculations.

Mentor turns use a response plan and selected user evidence from the reasoning node. The writer receives the latest request and up to four recent messages with their roles. Draft and repair receive the same selected evidence. Feedback on earlier advice also receives the previous suggestion as conversation context. The strict reviewer checks the selected evidence and can distinguish a clarification about two possible trades from a request to recall a forgotten reason. When an adjacent user report clearly describes a late entry after an alert or a profitable exit with a later rise, the graph can format the reported facts as a journal entry they can copy.

Ordinary replies start with the answer and explain the reason, method, example or assumption needed to use it. The question determines the depth. Explicit requests for brevity in recent chat history guide drafting and review. They also suppress optional generated cards unless the user asks for choices. Verified data cards and essential risk details remain available. For supported paper-coaching requests, a rejected edit can return the complete grounded exercise without a second writer call.

The writer uses a script-specific repair when an answer uses the wrong language. A complete draft can still be reviewed if the streaming response omits usage. The provider stage records that usage as incomplete. A draft stopped by the provider's length limit goes through repair or a grounded reply. Supported mixed account requests keep independent educational answers.

The worker loads recent owned turns and uses one bounded same-chat transcript lookup for recognized financial references, including a financial question inside a mixed turn. Scoped corrections are replayed from user statements. Reported, proposed and paper trades are kept distinct when recalling actual amounts or fills. If the archive is unavailable, the reply asks for the financial inputs again and still delivers any independently supported answer. Compaction provides teaching context. It does not establish exact financial facts. Carryover and learned preferences are excluded from generation. The current conversation determines the language before the onboarding default.

Previous-trade review, open-ended mentoring, and capital goals use model generation. A capital goal with comparable reported amounts gets an exact return calculation before generation. A short asset follow-up can keep that goal active. The report distinguishes booked gains from later reported market moves. Existing-position management can use reasoning over validated market data, while partial-exit arithmetic and an incompatible size, direction, or instrument can be addressed directly. Conflicting margin and quantity suppress a P&L estimate until the inputs are resolved.

The graph can make one bounded repair after a rejected draft. The repair receives the original conversation and evidence. If it cannot be approved, a verified calculation or relevant position or trade evidence can still be returned. A failed turn with no grounded reply releases its credit hold. Set `COPILOT_TRACE=true` in development to log graph nodes, detected and final intents, context presence, tool names, validation results and final presentation types. These traces omit chat text, values, credentials, account identifiers and prompts.

For synthetic browser replays in the local workspace, set `ANCHOR_REPLAY_CAPTURE_DRAFTS=true` and name the cases explicitly when running `scratchpad/anchor-answer-benchmark.mjs`. Its private local JSONL includes candidate prose captured before validation, the published reply, and provider status and rate-limit headers. Candidate capture is confined to that harness. Use only the disposable database and the free staging project.

When the staging daily quota runs out, retain the captured turns and audit the first stage that went wrong for each failure. Fix shared routing, evidence or validation issues and exercise them with local fixtures. Use the reset headers to plan the next bounded live replay and report its actual model for each draft. Keep fixture results separate from live grades.

For recognized existing-position questions, the graph recovers explicitly reported details from recent turns in the same chat. A new position, a completed trade, a topic change or two hours since the reported position ends continuity. Corrections take precedence over earlier values. The worker uses a verified Binance Spot trade for Spot or margin, and a Binance USDT perpetual mark price for supported Futures positions. A Spot short is treated as an unresolved instrument. A compatible Spot comparison can illustrate a borrowed short conditionally while the chat asks whether the user sold holdings or borrowed the asset. [Binance Spot](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints) · [Binance Futures](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Mark-Price)

Position estimates use the reported entry and unit quantity before applying fees and the user's INR conversion rate. If the user gives a flat fee without specifying how it was charged, the estimate treats it as the total and shows the per-execution alternative. USD comparisons with USDT state the approximation. Unknown fees leave a gross estimate. Reported details, public references, modeled figures and assumptions have separate fields in the version 1 presentation. Position blocks are produced by validated server code. The generated-draft review still applies to generated replies.

Supported assets default to a 4-hour Binance Spot snapshot when the user omits a timeframe. A current-price request prefers a recent validated public trade from the existing setup tracker's WebSocket and uses Binance REST when that feed is disabled, disconnected or too old. Candle context comes separately from completed Binance candles. Two seven-candle windows define the observed structure, and the mean of 14 true ranges uses the preceding close of each candle. Both require sufficient contiguous candles. The graph publishes timestamps and available evidence without substituting a candle close for a live quote.

Technical requests can show simple 14-period RSI and a 20-candle moving average when enough contiguous candles are present. A comparison request can read up to three explicit timeframes. The worker reuses a validated public candle snapshot for at most eight seconds and expires it at the next candle boundary. Model-stage counts, public tool reads, invalid optional presentations, generation tokens, and first-token time are logged without conversation content.

`NEWS_ENABLED` and `CALENDAR_ENABLED` enable Co-pilot reads from configured and entitled official feeds. Requests can narrow the news lookback or calendar window. Calendar results can show scheduled times in IST, while an event with only a publisher date keeps that date and indicates that the time is unavailable. Headlines and event schedules provide context without establishing that an event caused a price move. The graph streams progress and publishes only approved or deterministic text and validated reply components.

After offline verification, use `COPILOT_LIVE_STAGING=true` with `node scripts/check-copilot-live.ts upgrade:<case> <shared-local-log.jsonl> candidate` on authorized non-production staging. Each sequence feeds the previous observed reply to the next turn. The shared log caps all attempts at 10 turns and 16 actual provider requests, including retries and rotations, and records phase, timing, usage, and observed reply. Staging model or routing discrepancies stop the run before the first request.

Existing named cases and `anchor:<case-id>` also work. The `baseline` and `candidate` labels keep records attributable within the shared cap. [Sequential fixtures](test/fixtures/anchor-upgrade.ts)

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
