# Snyper frontend

The React and Tailwind app uses the Express API for accounts, sessions, subscriptions, and local administration. Charts, news, trading, and Copilot still use local preview data.

## Run locally

Follow the [repository setup guide](../README.md) for a fresh checkout with PostgreSQL and the shared test data.

1. Start PostgreSQL, apply migrations, and configure the backend using the [backend setup guide](../snyper%20backend/README.md). Set `APP_ORIGIN=http://127.0.0.1:5173` and start the backend on port `4000` with `npm run dev`.
2. In `snyperfrontend`, run `npm ci` and `npm run dev`. Open `http://127.0.0.1:5173`. The landing page is public and `/dashboard` requires sign-in.
3. To use the local admin screens, run `npm run db:seed:dev` in the backend folder and use the [development admin account](../snyper%20backend/README.md#local-admin-account) on the normal sign-in form.

Signup and password recovery send codes through the configured Resend or Gmail sender. Run `npm run typecheck` and `npm run build` to check the frontend locally.

## Landing chat

Snyperr chat offers product navigation, plan information, and general account guidance on the public landing page. It processes questions locally using the [curated FAQ and route list](src/components/chatbot/landingChatbot.knowledge.ts).

Minimizing keeps the draft and conversation in memory. Resetting the chat, refreshing, leaving the landing page, or changing authentication identity starts a fresh conversation. Run `npm run test:chatbot` with Node 24 to check the matcher.
