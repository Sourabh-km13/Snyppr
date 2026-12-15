# Snyper frontend

The React and Tailwind app uses the Express API for accounts, sessions, subscriptions, local administration, and the official-source market calendar. The Charts workspace uses public Binance Spot candle history and live market streams; editorial news and parts of the trading workspace still use preview data.

## Run locally

Follow the [repository setup guide](../README.md) for a fresh checkout with PostgreSQL and the shared test data.

1. Start PostgreSQL, apply migrations, and configure the backend using the [backend setup guide](../snyper%20backend/README.md). Set `APP_ORIGIN=http://127.0.0.1:5173` and start the backend on port `4000` with `npm run dev`.
2. In `snyperfrontend`, run `npm ci` and `npm run dev`. Open `http://127.0.0.1:5173`. The landing page is public and `/dashboard` requires sign-in.
3. To use the local admin screens, run `npm run db:seed:dev` in the backend folder and use the [development admin account](../snyper%20backend/README.md#local-admin-account) on the normal sign-in form.

Signup and password recovery send codes through the configured Resend or Gmail sender. Run `npm run typecheck`, `npm run test:charts`, `npm run test:workspace`, `npm run test:calendar`, `npm run test:chatbot`, and `npm run build` to check the frontend locally.

The app starts in dark mode and restores the user's saved theme on subsequent visits.

## GoCharting local prototype

In the normal Vite development server on `localhost` or `127.0.0.1`, the Charts workspace attempts to initialise the public GoCharting SDK demo documented in its Quick Start. No private npm token, payment, or additional configuration is needed to start that evaluation. Use seeded local development accounts. An early SDK readiness callback or transient store error is retried on the same widget first; up to three initialization attempts are made before the existing chart is shown with the final error and an explicit retry. The chart toolbar's eraser clears personal drawings for the current chart and persists the removal on this device; published setup levels are retained. The expand action enters an in-page chart focus mode on `/dashboard`, leaving pair selection and analytical tools visible. The website theme controls the chart background and the SDK's separate theme and Compare controls are removed. Setting `VITE_GOCHARTING_DEMO=false` in a local frontend environment file uses the incumbent renderer instead.

The demo SDK is not loaded from a production build or a public host, and its credential must not be used for a wider deployment. See [Charts integration and verification](docs/CHARTS.md) for the data contracts, capability gates and acceptance checks.

## Consultations

See [Consultation screens](docs/CONSULTATIONS.md) for customer and admin navigation, scheduling, and verification.

## Market calendar

Enable calendar reads and import data using the [backend calendar guide](../snyper%20backend/docs/CALENDAR.md). The Calendar page and News calendar tab share the same checked API responses. A disabled or unavailable backend shows an availability message. Calendar preferences are stored on this device per account. Event links use the stable ID and resolve again after sign-in.

Use the arrow keys to move through dates and Enter to focus the selected agenda. Detailed mode is available when matching observations exist. Counts describe listed releases only. Source notes identify omitted US reports, limited dates and delayed updates.

The session clock uses conventional local FX hours for Sydney, Tokyo, London and New York, clipped to the New York FX week. It accounts for daylight-saving changes. Publisher coverage and latest-vintage figure notes appear alongside releases. The frontend refreshes visible ranges from Snyper every five minutes and on stale focus. Publisher fetching follows the independent backend schedule.

Run `npm run test:calendar` with Node 24 for date, filter, status and session calculations.

## Landing chat

Snyperr chat offers product and preview information, plan names, and general account guidance on the public landing page. It processes questions locally and can respond to a supported question alongside a brief decline on a separate request.

Minimizing keeps the draft and conversation in component memory. Resetting, refreshing, leaving the page, or changing authentication identity starts a fresh conversation. The widget sends no chat data over the network and writes none to browser storage, URLs, or logs. It makes a best-effort check for obvious contact details and some labeled credentials. When detected, it omits the entire visitor message from the transcript and uses any remaining safe wording to offer generic help. Visitors should leave personal details, passwords, and codes out of the chat.

The [knowledge inventory](src/components/chatbot/landingChatbot.knowledge.ts) is the source for answer text, approved route actions, preview qualifications, sources and exact aliases. A small classifier recognizes requests: hashed character and word n-gram features with a softmax layer, trained offline and shipped as static weights in [landingChatbot.model.ts](src/components/chatbot/landingChatbot.model.ts). It runs locally in the browser with no runtime dependency. The [matcher](src/components/chatbot/landingChatbot.matcher.ts) applies the deterministic rules around it: privacy redaction, splitting a message into requests, negation, conversational context, the financial-advice policy, clarification and the two-answer limit. The widget loads as its own chunk alongside the landing page.

To teach the chat a new phrasing or feature, add reviewed visitor wordings under the right label in [landingChatbot.examples.json](src/components/chatbot/landingChatbot.examples.json). Add new answers and routes to the knowledge inventory with their sources. Then run `npm run train:chatbot` with Node 24 and commit the regenerated model. Keep the examples distinct from every scored fixture; a test checks this, and another fails if the model is stale. Verify each action in the router. About and Subscriptions remain approved navigation. The About page’s trial copy and Subscriptions’ preview pricing and benefit copy need a separate product review. The chatbot omits those commercial claims.

Run `npm run test:chatbot` with Node 24 for focused checks and the original [development regressions](test/landingChatbot.corpus.json). After freezing the matcher and copy, have the independent reviewer approve a fresh holdout. Score the approved fixture with `npm run test:chatbot:holdout -- <reviewed-json-path>`. The report includes category accuracy and case IDs for detected error types. Verify factual claims, links, browser behavior, and privacy separately.
