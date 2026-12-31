# Snyper local development

Snyper runs as a React frontend, an Express API, and a PostgreSQL database. Each developer runs their own local database and recreates the shared test accounts from the seed files.

## 1. Set up PostgreSQL and the backend

Install Node.js 24 and Docker with the Compose plugin. Start Docker Desktop or your Docker engine. From the repository root in PowerShell, run the following.

```powershell
Set-Location 'snyper backend'
npm ci

if (-not (Test-Path -LiteralPath '.env')) {
  $snyperEnv = Get-Content -Raw -LiteralPath '.env.example'
  foreach ($snyperKey in 'OTP_HMAC_SECRET', 'ACCESS_TOKEN_SECRET') {
    $snyperSecret = node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
    $snyperEnv = $snyperEnv.Replace("$snyperKey=", "$snyperKey=$snyperSecret")
  }
  $snyperEnv = $snyperEnv.Replace('AUTH_EMAIL_FROM=', 'AUTH_EMAIL_FROM=snyper@example.test')
  $snyperEnv = $snyperEnv.Replace('RESEND_API_KEY=', 'RESEND_API_KEY=local-test-unconfigured')
  Set-Content -LiteralPath '.env' -Value $snyperEnv -Encoding ascii
}

docker compose up -d --wait db
npm run db:migrate
npm run db:seed:dev
npm run dev
```

Docker starts PostgreSQL 17 on `127.0.0.1:55432` and stores its data in a named volume. The example `DATABASE_URL` uses database `snyper`, user `snyper`, and password `snyper-local`. The seed inserts the reference roles and plans, the demo accounts, and subscription history. Rerunning it preserves existing accounts and grants. Keep `.env` local to each developer.

The setup block configures email placeholders so developers can sign in with the seeded accounts immediately. To receive signup and password-reset codes, configure a verified Resend sender in your local `.env` before starting the API. [Backend configuration](snyper%20backend/README.md#local-setup)

## 2. Start the frontend

In a second terminal at the repository root, run the following.

```powershell
Set-Location 'snyperfrontend'
npm ci
npm run dev
```

Open [Snyper](http://127.0.0.1:5173) or [localhost](http://localhost:5173). Vite forwards API requests to port `4000`. Keep one backend process on that port. If you see `EADDRINUSE`, check the existing process before starting another. Check [API and database health](http://127.0.0.1:4000/health) if sign-in fails.

## 3. Sign in with shared development data

| Email | Scenario | Password |
| --- | --- | --- |
| `admin@snyper.test` | Local administrator | `SnyperDev-Admin-2026!` |
| `demo.free@snyper.test` | Active FREE | `SnyperDev-User-2026!` |
| `demo.standard@snyper.test` | Active STANDARD | `SnyperDev-User-2026!` |
| `demo.premium@snyper.test` | Active PREMIUM | `SnyperDev-User-2026!` |
| `demo.expired@snyper.test` | Expired STANDARD, now FREE | `SnyperDev-User-2026!` |
| `demo.suspended@snyper.test` | Suspended account | `SnyperDev-User-2026!` |
| `demo.new@snyper.test` | New FREE account | `SnyperDev-User-2026!` |

The development administrator lands on **Dashboard** at `/admin` after sign-in. Use **Users** for fixture users, subscriptions, and audit activity. Use **Consultations** to manage bookings and **Admin Charts** to publish and manage setups. From `snyper backend`, run `npm run db:seed:consultations` after the development seed to add sample consultations. The suspended account is useful for checking the sign-in error. Paid demo terms are dated relative to the day each fixture is first inserted. To give existing local developer accounts temporary paid access, set `DEVELOPMENT_PAID_EMAILS` in the backend's local environment and rerun the development seed. [Trade Setup configuration](snyper%20backend/docs/TRADE_SETUPS.md)

The fixture source is [`development.seed.ts`](snyper%20backend/src/db/seeds/development.seed.ts). Each developer's manually created accounts, sessions, and changes stay in their own database. The base `db:seed` command installs reference catalogs only.

## 4. Open the market calendar

Set `CALENDAR_ENABLED=true` in `snyper backend/.env`, restart the API, and sign in to open `/calendar`. Calendar settings are listed in `snyper backend/.env.example`. An older `.env` may need them added manually.

`CALENDAR_SOURCES` selects which schedules to display and import. The default includes BEA, ONS, Eurostat, the Federal Reserve, EIA and seven reviewed central bank decision schedules. If the local database already holds imported releases, you can view them with `CALENDAR_SYNC_ENABLED=false`. To populate a fresh database or refresh from publishers, follow the [calendar activation guide](snyper%20backend/docs/CALENDAR.md#activation-and-rollback). Sync needs `CALENDAR_SYNC_ENABLED=true` and your organisation's public HTTPS contact page as `CALENDAR_CONTACT_URL`.

`CALENDAR_FOREXFACTORY_ENABLED=true` enables the weekly JSON calendar import with the same worker and exposes the saved forecasts. Keep it off in public environments until redistribution is approved. To populate publisher headlines, enable `NEWS_ENABLED` and `NEWS_SYNC_ENABLED` and set `NEWS_CONTACT_URL`. The app's refresh controls read the saved snapshots. [Market data and Telegram rollout](snyper%20backend/docs/MARKET_DATA_ROLLOUT.md)

Add `fred` to `CALENDAR_SOURCES` and set `FRED_API_KEY` to opt in to U.S. CPI and Employment Situation schedules at 8:30 a.m. Eastern. Figures for those releases come from the BLS API.

## Deploy the frontend to Vercel

The [frontend deployment workflow](.github/workflows/deploy-frontend.yml) deploys to Vercel when a push to `main` changes `snyperfrontend/` or the workflow itself. To deploy the latest `main` manually, select **Deploy frontend to Vercel → Run workflow** in GitHub Actions. Render handles backend deployments independently.

Use a Vercel project with the Git connection and Root Directory unset. Add `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, and a deployment token named `VERCEL_TOKEN` under the GitHub repository's Actions secrets. Configure the frontend's production environment variables in Vercel. The workflow builds from `snyperfrontend/` and uploads the build output to that project.
