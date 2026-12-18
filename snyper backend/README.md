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
- `AUTH_EMAIL_PROVIDER` defaults to `resend`. Set `AUTH_EMAIL_FROM` to your verified sender and set `RESEND_API_KEY`. [Resend setup](https://resend.com/docs/send-with-nodejs)
- Set `AUTH_EMAIL_PROVIDER=gmail` to send through Gmail SMTP. Set `AUTH_EMAIL_FROM` to the Gmail address that owns `GOOGLE_APP_PASSWORD`. [Google App Password setup](https://support.google.com/accounts/answer/185833)

The default health endpoint is `http://127.0.0.1:4000/health`. It returns `200` when PostgreSQL responds and `503` when the database is unavailable. The Compose credentials and loopback ports in `.env.example` are for local development and testing.

## Migrations and seeds

For a schema change, update the corresponding table file under `src/db/schemas/` and run `npm run db:generate -- --name=describe_change`. Review the generated SQL and include it with the Drizzle metadata when committing the change. Apply committed migrations with `npm run db:migrate`. The custom overlap migration uses PostgreSQL's `btree_gist` extension. The database migration account needs permission to install it. [Drizzle migrations](https://orm.drizzle.team/docs/migrations)

`npm run db:seed` inserts missing roles, plans and reference features. The `economic_calendar` and `market_news` features are enabled for FREE, STANDARD and PREMIUM. `ONE_ON_ONE_CONSULTATION` is enabled for PREMIUM. The seed preserves existing catalog values and can be rerun. See [Consultation API and operations](docs/CONSULTATIONS.md).

Calendar reads and polling default to disabled. After migration and seed, configure the publisher list and a public organisation contact URL. Add `fred` and set `FRED_API_KEY` to enable U.S. CPI and Employment Situation schedules. Their figures come from BLS API v1. Use `npm run calendar:sync` for a bounded initial import. See [Calendar configuration, coverage and API](docs/CALENDAR.md) before enabling reads.

Market news reads and polling also default to disabled. See [News configuration, attribution and API](docs/NEWS.md) before enabling them.

Telegram setup alerts default to disabled. Apply the migrations and follow the [Telegram setup and operations guide](docs/TRADE_SETUPS.md#telegram-setup-alerts) to configure a bot. Keep Telegram secrets on the backend.

## Local admin account

After applying migrations, run `npm run db:seed:dev` with the development settings from `.env.example`. This inserts the shared `admin@snyper.test` account in the local Compose database. Use password `SnyperDev-Admin-2026!` with the normal `POST /api/v1/auth/signin` endpoint. Admin API routes are available in the loopback development environment. [Admin API contracts](docs/AUTH.md#development-admin-api)

The same command adds six fictional accounts for testing. The addresses are `demo.free@snyper.test`, `demo.standard@snyper.test`, `demo.premium@snyper.test`, `demo.expired@snyper.test`, `demo.suspended@snyper.test`, and `demo.new@snyper.test`. The shared local password is `SnyperDev-User-2026!`. The expired account falls back to FREE, and the suspended account is denied sign-in. Rerunning the seed preserves existing accounts and subscription history.

## Backend structure

Business domains live under `src/modules/`. Routes compose HTTP middleware, controllers handle requests and responses, services coordinate business rules and transactions, and repositories contain database queries. Database definitions live under `src/db/schemas/`, with reference and development seeds under `src/db/seeds/`. The email module contains provider adapters, and auth formats its signup and recovery messages. [Engineering conventions](AGENTS.md)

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
