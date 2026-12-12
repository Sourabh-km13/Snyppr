# Snyper frontend

The React and Tailwind app uses the Express API for accounts, sessions, subscriptions, and local administration. The Charts workspace uses public Binance Spot candle history and live market streams; other preview features may still use local fixtures.

## Run locally

Follow the [repository setup guide](../README.md) for a fresh checkout with PostgreSQL and the shared test data.

1. Start PostgreSQL, apply migrations, and configure the backend using the [backend setup guide](../snyper%20backend/README.md). Set `APP_ORIGIN=http://127.0.0.1:5173` and start the backend on port `4000` with `npm run dev`.
2. In `snyperfrontend`, run `npm ci` and `npm run dev`. Open `http://127.0.0.1:5173`. The landing page is public and `/dashboard` requires sign-in.
3. To use the local admin screens, run `npm run db:seed:dev` in the backend folder and use the [development admin account](../snyper%20backend/README.md#local-admin-account) on the normal sign-in form.

Signup and password recovery send codes through the configured Resend or Gmail sender. Run `npm run typecheck`, `npm run test:charts` and `npm run build` to check the frontend locally.

## GoCharting local prototype

In the normal Vite development server on `localhost` or `127.0.0.1`, the Charts workspace attempts to initialise the public GoCharting SDK demo documented in its Quick Start. No private npm token, payment, or additional configuration is needed to start that evaluation. Use seeded local development accounts. An early SDK readiness callback or transient store error is retried on the same widget first; up to three initialization attempts are made before the existing chart is shown with the final error and an explicit retry. The chart toolbar's eraser clears personal drawings for the current chart and persists the removal on this device; published setup levels are retained. The expand action enters an in-page chart focus mode on `/dashboard`, leaving pair selection and analytical tools visible. The website theme controls the chart background and the SDK's separate theme and Compare controls are removed. Setting `VITE_GOCHARTING_DEMO=false` in a local frontend environment file uses the incumbent renderer instead.

The demo SDK is not loaded from a production build or a public host, and its credential must not be used for a wider deployment. See [Charts integration and verification](docs/CHARTS.md) for the data contracts, capability gates and acceptance checks.
