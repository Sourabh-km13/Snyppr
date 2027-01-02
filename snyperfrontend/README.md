# Snyprr frontend

The product name is **snyprr** (shown as **Snyprr** in title case). Legacy storage keys, request headers, and repository paths retain their existing names for compatibility.

The React and Tailwind app uses the Express API for accounts, sessions, subscriptions, local administration, the official-source market calendar, and central bank headlines. The Charts workspace uses public Binance candles and live streams for Spot crypto pairs and the USDⓈ-M Gold and Silver perpetuals. Parts of the trading workspace still use preview data.

## Run locally

Follow the [repository setup guide](../README.md) for a fresh checkout with PostgreSQL and the shared test data.

1. Start PostgreSQL, apply migrations, and configure the backend using the [backend setup guide](../snyper%20backend/README.md). Set `APP_ORIGIN=http://127.0.0.1:5173` and start the backend on port `4000` with `npm run dev`.
2. In `snyperfrontend`, run `npm ci` and `npm run dev`. Open `http://127.0.0.1:5173`. The landing page is public and `/dashboard` requires sign-in.
3. To use the local admin screens, run `npm run db:seed:dev` in the backend folder and use the [development admin account](../snyper%20backend/README.md#local-admin-account) on the normal sign-in form.

Signup and password recovery send codes through the configured Resend sender. In development and production, signup shows an explicit error for registered addresses and Forgot Password shows an explicit error for unregistered addresses. With the loopback backend and local Docker database, the forms also show recovery restrictions for ineligible accounts, code expiry, and confirmation when Resend accepts a code email. The Forgot Password page opens the new-password form after the user verifies the email code. Run `npm run typecheck`, `npm run test:charts`, `npm run test:workspace`, `npm run test:calendar`, `npm run test:chatbot`, and `npm run build` to check the frontend locally.

The landing page shows the shared loader until the page code loads and the session check finishes. If the check fails or times out, the public homepage opens with guest navigation. Protected pages use the shared error screen and its retry action when the session check fails temporarily. Signed-in visitors see the account icon, which opens Charts for customers. Guests see **Sign In** and **Sign Up**, available in the navigation menu on mobile. The workspace account menu contains Notifications, Settings, Support, Upgrade your plan, and Sign out for customers. Settings opens the account workspace with Profile, Telegram, and Security tabs. Admins and customers sign in with email and password at `/login`. A signed-in visit to `/login` opens the appropriate workspace or requested calendar event.

The current subscription is shown in **Profile**. Search for **Subscriptions** in the workspace to find Profile. Explorer and Edge customers can use **View pricing** to open the homepage pricing section. Bookmarked `/subscriptions` URLs redirect signed-in users to `/profile`.

**Support** links to common help destinations and shows requests saved to the signed-in account. **New request** opens a composer with the signed-in account details available for review or editing. The **Topic** menu supports arrow keys to move, Enter to select, and Escape to return to the form. Closing the composer preserves the draft while the Support page stays open. A paid-plan or developer inquiry opens the composer with the topic preselected. Requests are emailed to support. Request history remains available after reloading or returning on another device.

On wide screens, sign-in, sign-up, and Forgot Password give equal space to the portraits on the left and the form on the right. On narrow screens, the tagline sits above the form and the portraits fade into the page background. Other authentication screens use typing-responsive terrain, with a still image on narrow screens, with reduced motion, or when WebGL is unavailable. Run `playwright-cli run-code --filename test/auth-layout.browser.js` in a signed-out local browser session to check form navigation and the artwork.

Each account has a unique phone number. When signup rejects a number already in use, the form shows the error beside Contact Number and lets the user enter another number with the same email verification.

Start password recovery by choosing **Forgot password?** on the sign-in page. Signed-in customers can choose **Reset password** in the Security tab to receive a code at their account email and go straight to code verification. The new password and its confirmation each have their own visibility button. Updating the password signs the account out on every device and returns the current browser to sign-in. Older `/forgot-password` bookmarks lead to sign-in.

Run `playwright-cli run-code --filename test/auth-recovery.browser.js` to check signup, the account menu, Security settings, and the complete sign-in recovery flow with browser-local API fixtures.

Sign-in and password recovery use the shared page loader if restoring a session takes more than 180 ms. The form or redirect is ready as soon as the check finishes. Run `playwright-cli run-code --filename test/session-check-status.browser.js` to check fast and slow responses and reduced motion. Run `playwright-cli run-code --filename test/landing-loading.browser.js` to check the public homepage and protected-page retry.

The app starts in dark mode and restores the user's saved theme on subsequent visits.

## Deploy to Vercel

Use `snyperfrontend` as the Vercel project root when deploying from the repository. The Vite configuration in `vercel.json` serves client-side routes on direct visits and forwards `/api/v1` to the Render backend. For sign-in, set Render's `APP_ORIGIN` to the exact public HTTPS frontend origin. [Backend auth setup](../snyper%20backend/docs/AUTH.md#production-charts-administrator)

Page HTML revalidates with `Cache-Control: no-cache` on `/index.html` and client routes. Vite's content-hashed assets remain independently cacheable. Missing assets are served as missing files instead of falling through to the SPA rewrite. After deployment, check a direct page request such as `/login/forgot-password` for the HTML header and a nonexistent `/assets/` filename for an HTTP 404. An older open tab can still request a removed chunk after a release. [Vite production load errors](https://vite.dev/guide/build.html#load-error-handling)

The root router and the boundary around app providers share an eagerly loaded error screen. A failed route import or Vite preload triggers one automatic reload per build per tab while online. Retry reloads the document for failed chunks, retries the current route for render failures, or remounts the app after a provider failure. The offline message updates when connectivity returns. Existing feature-specific API retry controls still handle expected request failures. Production boundary logs contain fixed messages and no raw error details. Run `npm run test:errors` to check import detection and the retry guard.

To verify a Co-pilot release, confirm that Vercel's Production deployment and the live Render service both include the Co-pilot changes. Start a new turn with `mera rr calculate kr`. It should show an inline reward-to-risk calculator. If the reply is text-only, check the turn response for a `calculator` block in `presentation.blocks`. If the block is present, check the frontend deployment. If it is absent, check the backend deployment and its Co-pilot logs.

Use the [motion design system](docs/motion-design-system.md) for shared interactions in the user and admin workspaces. Run `npm run test:motion` to check the motion tokens and notification lifecycle.

With `COPILOT_ENABLED=true` in the backend, signup offers Co-pilot setup or **Skip for now**. **Save and exit** stores partial answers after consent. The trading profile offers edit, download and deletion. Once setup is complete and `COPILOT_CHAT_ENABLED=true`, **AI Copilot** opens the Anchor workspace beneath the shared website navigation, with owned chat history, moderated replies, credits and calculators. Historical journal replies remain readable in the transcript. The chat uses the DESIGN.md palette in both themes and self-hosted Newsreader for mentor prose. The empty composer is centered, and a new chat is created when the user sends. Anchor's single avatar appears alongside the latest reply, uses idle/blink when ready or waiting, and crossfades between processing phases. Users can pause the avatar, and reduced motion automatically pauses the orb and shows complete replies immediately. Run `npm run test:copilot` for onboarding, playback and reply-contract checks. [Co-pilot API](../snyper%20backend/docs/AUTH.md#co-pilot-foundation)

For a supported Binance Spot pair, an **Open Chart** reply action selects that pair in Charts. Customers can then choose **Find Setup** to check for published analysis. Verified admins land in Admin Charts. Following the link itself makes no setup-check request and spends no credits.

Administrators land on `/admin` after sign-in. **Dashboard** and the workspace logo return there from any workspace page. Admin Charts, Performance, News, and Calendar use `/admin/charts`, `/admin/performance`, `/admin/news`, and `/admin/calendar`. The shared Anchor workspace remains at `/ai-copilot`. Co-pilot review and credit grants are available from `/admin` when chat is enabled. Use the dashboard's **Consultations** tab at `/admin?view=consultations` to manage bookings. For administrators, customer routes `/consultations`, `/notifications`, and `/contact` redirect to `/admin`. The admin account menu links to Settings and Sign out.

Start a new chat from the history panel. Anchor uses your onboarding answers to tailor it. Existing conversations are accessible through history, and prior coaching preferences remain available to review and delete. The Charts link preserves the supported Spot pair, and replies use the current conversation’s language.

### Co-Pilot browser regression

Sign-in and signup offer standalone mentor setup at `/ai-copilot/setup` for eligible accounts with incomplete profiles. **Skip for now** is remembered for that account in the current browser. Opening `/ai-copilot` still requires setup before chat, with workspace navigation available throughout. **Continue** checkpoints each submitted answer, and **Save and exit** stores the current selection. Saved drafts resume from the latest checkpoint after a refresh or departure. Completed profiles open Anchor with a welcome and a suggested prompt based on their coaching focus. Open **Mentor preferences** from chat history to edit individual answers, download data or delete the profile.

The first personalization question asks what the trader wants to accomplish. Setup previews a corresponding first conversation, and chat surfaces an editable starter such as building a risk checklist or reviewing a past trade. This makes the first coaching task the end of the setup path. [Userpilot’s path-to-value guide](https://userpilot.medium.com/user-onboarding-process-101-steps-for-creating-a-great-user-onboarding-experience-9677d67197d1)

Other interaction references were editable AI guidance in [ChatGPT](https://help.openai.com/en/articles/8096356-chatgpt-custom-instructions), [Claude](https://support.claude.com/en/articles/10185728-use-claude-s-personalization-features), and [Perplexity](https://www.perplexity.ai/en-GB/hub/blog/ai-memory), and gradual introduction in [Linear’s start guide](https://linear.app/docs/start-guide) and [Notion’s first-page guide](https://www.notion.com/help/create-your-first-page).

With the local Vite server running, use `playwright-cli run-code --filename test/copilot-scroll.browser.js` to verify that the transcript and history scroll within the workspace when starting or reopening a chat. The check uses browser-local API fixtures.

On the local Vite server with a disposable API database, sign in as a paid demo user and finish the profile. Send “How much gain is needed to recover from a hypothetical 25% drawdown?” and wait for the **Explore drawdown recovery** form. With that chat open in a Playwright CLI session, run `playwright-cli run-code --filename test/copilot-upgrade.browser.js`. It exercises both themes at desktop, tablet, mobile, and wide sizes, checks reduced-motion media, validates focus on incomplete submission, and runs the calculator by keyboard.

The Phase 2 Playwright flows in `test/copilot-phase2.browser.js`, `test/copilot-phase2-ui.browser.js`, and `test/copilot-phase2-recovery.browser.js` accept a Playwright `page` and an options object. Run the local Vite server on `127.0.0.1:5173` with a configured demo API and a disposable database. Place the synthetic account details in `scratchpad/copilot-phase2/fixture-auth.json` at the repository root. Use one completed paid profile per scenario key (`A`–`H`, `beginner`, `intermediate`, `advanced`, and `market`), with the appropriate experience answers for the profile comparison. Pass the case key as `caseId` to the conversation flow. Run the visual flow after cases B–E so saved figure replies are available. The recovery flow interrupts one event stream, uses the visible reconnect action, and then stops and retries a separate turn. Keep fixture credentials, traces and conversation artifacts in the ignored scratchpad.

**Dashboard → Users** shows account records for authorized local and hosted admins. Search by name or email, filter by current plan, and select an account to open its card with subscription history and activity. To end a current paid term, select **Revoke**, enter a reason, and review the account and reason before selecting **Revoke subscription**. [Admin API contracts](../snyper%20backend/docs/AUTH.md#admin-account-api)

New reviewed replies appear in short phrases with a brief fade on the newest text and a small pause at sentence and paragraph breaks. Only the active reply updates during the reveal. The transcript follows new lines while the reader is at the end. Comparison rows appear whole and keep numerical columns aligned. **Show full reply** reveals the answer at the reader's current scroll position. Reduced motion and background tabs display the complete answer immediately. Saved replies open in full.

Position replies can show entry and verified reference prices on a two-point price scale, estimated profit or loss, market evidence, management scenarios and a completed trade review. Technical evidence is expandable. The Partial Exit Explorer models the selected size in the browser and updates the remaining price exposure without another chat turn.

The Goal reality check uses verified starting and target capital, required total return, capital multiple, and the reported time limit. The card keeps full figures in both themes. Run `test/copilot-mentor.browser.js` against the disposable API and staged provider to capture the reply prose, structured blocks, screenshots, and console errors for mentor scenarios.

Anchor loads the newest 24 messages by default. **Earlier messages** opens a keyboard-accessible archive of older pages with direct links to each page. The conversation and any unsent draft remain available when the archive closes. `test/copilot-memory.browser.js` accepts a Playwright browser and a disposable account with a seeded long conversation. It checks transcript paging, draft preservation, focus return, and the rendered reward-to-risk result at representative viewport sizes.

`test/copilot-anchor-upgrade.browser.js` uses a Playwright browser, a local app origin and two synthetic onboarded accounts. It checks panic triage, Futures lot follow-ups, copy, Charts navigation and focus, comparison values, and the first reply in a fresh chat.

All twelve Co-pilot calculators share the same form in the Calculators dialog and in chat. Chat can prefill explicitly reported inputs, and **Try an example** lets beginners try a calculation before entering their own figures. The authenticated calculator endpoint runs the math. Assumptions and exact figures are available in the result details.

Reviewed replies can also show verified market and journal figures, sources, educational steps, practice choices, and user-confirmed journal or memory actions. Figures and sources are included when copying a reply. Choosing a follow-up submits a normal conversation turn. Saving or removing personal data requires a separate action inside the reply.

Open **Sessions** in the admin dashboard to review your signed-in browsers. The current session is labeled. You can revoke one session or sign out all other browsers. Approximate location appears when the API has verified location metadata.

## GoCharting setup

The Charts workspace uses GoCharting. Local Vite development uses GoCharting's public evaluation bundle on loopback hosts such as `localhost` or `127.0.0.1`. A hosted build also uses that public demo bundle by default, including on Vercel. Use seeded local accounts. Set `VITE_GOCHARTING_DEMO=false` to require the configured SDK instead of the public demo.

For Vercel, the public demo works without build variables. To use a licensed SDK instead, set these frontend build variables in **Production** and in any authorized **Preview** environment, then redeploy.

| Variable | Value |
| --- | --- |
| `VITE_GOCHARTING_SDK_URL` | HTTPS URL or same-origin path of the approved browser script that exposes `window.GoChartingSDK.createChart`. |
| `VITE_GOCHARTING_LICENSE_KEY` | GoCharting's browser license key for the deployed hostname. |

Vite includes both values in the browser build. Use the browser credential supplied by GoCharting. Keep private package registry tokens and other secrets out of `VITE_` variables. If the demo is disabled, or only one licensed value is configured, Charts shows its unavailable state. Transient SDK failures are retried automatically, followed by a **Retry chart** button. [Charts integration and verification](docs/CHARTS.md)

## Consultations

See [Consultation screens](docs/CONSULTATIONS.md) for customer and admin navigation, scheduling, and verification.

## Market calendar

Enable calendar reads and import data using the [backend calendar guide](../snyper%20backend/docs/CALENDAR.md). Market news uses the same calendar feed for the selected date and links to release details. A disabled or unavailable backend shows an availability message. Calendar preferences are stored on this device per account. Event links use the stable ID and resolve again after sign-in.

### Telegram setup alerts

Open **Settings → Telegram** from the account menu. Explorer and Edge accounts see an Elite upgrade message. With Elite, verify a private chat with a code from the bot, then turn on **Setup alerts**. The message opens Charts on the published pair. Use the ordinary setup check and its credit or subscription rules. See the [backend Telegram guide](../snyper%20backend/docs/TRADE_SETUPS.md#telegram-setup-alerts) for configuration.

With the local frontend running, use `playwright-cli run-code --filename test/telegram-settings.browser.js` to check the plan gate and verification entry point with browser-local fixtures.

When FRED is enabled on the backend, U.S. CPI and Employment Situation releases appear at 8:30 a.m. Eastern with FRED attribution. Published figures come from the BLS API.

Use the arrow keys to move through dates and Enter to open the day dialog. The Simple and Detailed controls in the release list header switch between a list and a figures table when the range has published figures and the list has releases. Counts describe listed releases only. Expand **Sources and coverage** for details on omitted US reports, limited dates and delayed updates.

The next-seven-days overview shows the highest-priority release with a confirmed time, its previous figure when available, and markets to watch. It stays independent of schedule filters. Agenda is the default view for new preferences and lists the selected week in chronological order. Week and Month show a grid and the selected day's releases. The time zone appears under the range title and can be changed in Filters. On wide screens the detail and session clock stay in a sticky side panel. Phones open release details in a dialog.

The session clock uses conventional local FX hours for Sydney, Tokyo, London and New York, clipped to the New York FX week. It accounts for daylight-saving changes. Source notes describe publisher coverage, and release details show published figures and neutral changes from previous values when available. The frontend refreshes visible ranges from Snyprr every five minutes and on stale focus. Publisher fetching follows the independent backend schedule.

In Forecasts, a compact next-seven-days outlook appears above the session clock, with the highest-priority confirmed official release, countdown and market context.

The Forecasts table and Today's releases on the News page link to each market event's verified publisher when available. Forecasts also shows the latest available actuals, forecast differences and official previous revisions when the backend has matched observations. Missing figures stay blank. **Jump to today** returns to the current week and focuses today's rows, or the next available day under the active filters. Impact levels use visible High, Medium and Low labels across calendar views. See the [calendar enrichment coverage and refresh policy](../snyper%20backend/docs/CALENDAR.md#forex-factory-forecasts-opt-in-rights-unresolved).

Run `npm run test:calendar` with Node 24 for date, filter, status and session calculations.

In **Filter**, click anywhere on an impact option to choose **All impacts**, **Low**, **Medium**, or **High**. The schedule applies your exact impact and currency selections when you click **Apply filters**. Press Escape or click outside to discard pending selections.

With the local frontend running, `playwright-cli run-code --filename test/calendar-filters.browser.js` checks both schedule sources using browser-local fixtures.

## Market news

The signed-in Market news page uses the [market news API](../snyper%20backend/docs/NEWS.md) for the configured official economic and central-bank feeds. It features a recent policy release when available, with the remaining headlines grouped by day in the calendar's display time zone. The header counts today's loaded headlines for the selected filters. Headlines link to the original publisher, and readers can expand the latest 100 in groups of 40. Source and type filters persist for each account on this device. The page refreshes every minute while open and holds newly fetched headlines until the reader chooses to show them. Today's releases shows all impact levels from the opted-in Forex Factory forecast feed and linked official actuals when available, falling back to the official calendar when the forecast feed is unavailable.

Run `npm run test:news` with Node 24 for the response contract, local-day grouping and headline updates. With the local frontend running, use `playwright-cli run-code --filename test/market-publishers.browser.js` to check the Calendar and News publisher links with browser-local fixtures.

## Public homepage

The `/about` page uses the homepage's masked heading treatment and a flowing values carousel. Hover or focus the cards to pause automatic movement; drag horizontally or use the arrow keys to navigate. Reduced motion presents a static, horizontally scrollable list. Run `node --experimental-strip-types --test test/flow-physics.test.ts` to check wrapping and inertia. With the frontend on port 5173, run `playwright-cli run-code --filename test/about-carousel.browser.js` in a signed-out Playwright CLI session to check the carousel.

The five-chapter feature showcase follows Signal Loom. Native scrolling pins the stage through AI analysis, Copilot preview, FX sessions, news and calendar, and Elite consultation. On desktop, the chapter narrative sits beside the animated product captures; on phones, it sits above them. The session clock appears in two time zones, and the news feed and calendar are paired as dated application snapshots. On phones, the chart and setup ticket appear as stacked crops from the same capture. **Inspect capture** opens the published BTC demo setup and its expanded analysis. The showcase uses local captures and works while signed out.

As the consultation screen unpins, its lower edge meets the mission section. Scroll back to reverse the transition. Below About, FAQ rows open independently and link to the public contact page. The mission headline reveals line by line. While the testimonial section is visible, the next quote moves to the front along the rising arc every three seconds. Hover over the front card or focus the cards to pause rotation, or use the Pause control to keep it paused. Previous and Next remain available, and the focused cards accept the left and right arrow keys. Reduced motion disables automatic rotation and changes quotes immediately.

The homepage pricing section at `/#pricing` shows Explorer (one seven-day trial with 20 credits), Edge (₹999/month with 500 credits), and Elite (₹1,499/month with 1,500 credits). These display names map to the existing FREE, STANDARD, and PREMIUM plan codes. Online checkout is unavailable. Paid plan inquiries prefill the topic and subject on the public contact page or signed-in Support. Both forms email support through the backend. The Terms page directs refund questions to `/contact-us`. Run `playwright-cli run-code --filename test/pricing-contact-menu.browser.js` to check these routes and the account menu with browser-local fixtures.

The Signal Loom hero at `/` presents AI setups, Copilot chat, crypto charts, news and calendar, and educational consultations. Dragging horizontally across the artwork changes the highlighted thread. The primary action links guests to signup and signed-in users to the dashboard.

The ticker uses public Binance Spot ticker subscriptions for the eight Spot USDT pairs available in Charts. It displays the last trade price and rolling 24-hour percentage change. Connecting or interrupted feeds show a status in place of a price. Hover over or focus the ticker to pause its scrolling. Reduced-motion mode shows a static, horizontally scrollable ticker and uses the still artwork. The same artwork remains visible if WebGL is unavailable or the context is lost.

Run `node --experimental-strip-types --test test/loom-features.test.ts` with Node 24 for the drag selection checks. Run `node --experimental-strip-types --test test/showcase-timeline.test.ts` for chapter and handoff timing. With the local frontend on port 5173, open a signed-out Playwright CLI session and run `playwright-cli run-code --filename test/lower-home.browser.js` in that session to check the lower homepage.

## Landing chat

Snyprr chat offers product previews, plan comparisons, and general account guidance on the public landing page. It explains Explorer trial credits, Edge and Elite monthly credits, and where signed-in users can check their current plan. It processes questions locally and can respond to a supported question alongside a brief decline on a separate request.

Visitors can also ask about Find Setup charges and unlocks, configuring Elite Telegram alerts, requesting an Elite consultation, and where to find the paid-plan inquiry form. The bot directs account steps to the corresponding workspace page and explains that the contact forms email the support team.

Open **Ask Snyprr** to type a question or choose a starter about the product, its features, or plans. Pointer activation opens the panel with a short fade and rise. Every answer completes 1.5 s after you send: a 400 ms typing indicator, then an even 1.1 s character stream. Reduced-motion mode shows the panel and answer immediately. Use the copy button below a finished reply to copy its text. Replies can include links. A row of follow-up suggestions stays above the composer after every reply, and it shows the clarification choices when the chat needs to clarify your request. The composer stays visible while the conversation scrolls, and the panel adjusts when the on-screen keyboard opens. Click outside the panel to minimize it, or use the header controls to reset or minimize the chat. Escape also minimizes it and returns focus to the launcher.

The last 20 submitted turns and the panel’s open state stay in browser session storage for the current tab. They survive switching away and back, refreshing, and navigating back to the landing page. A browser that restores a closed tab can also restore its session data. Resetting or changing authentication identity clears the prior transcript. Unsubmitted drafts stay in component memory, including while minimized. If the browser blocks storage, the conversation can still survive in-site navigation in the current page context.

The widget sends no chat data over the network and writes none to URLs or logs. It makes a best-effort check for obvious contact details and some labeled credentials. When detected, it omits the entire visitor message from the transcript and session storage and uses any remaining safe wording to offer generic help. Leave personal details, passwords, and codes out of the chat.

The [knowledge inventory](src/components/chatbot/landingChatbot.knowledge.ts) is the source for answer text, approved route actions, preview qualifications, sources and exact aliases. A small classifier recognizes requests: hashed character and word n-gram features with a softmax layer, trained offline and shipped as static weights in [landingChatbot.model.ts](src/components/chatbot/landingChatbot.model.ts). It runs locally in the browser with no runtime dependency. The [matcher](src/components/chatbot/landingChatbot.matcher.ts) preserves independently recognizable requests, checks whether confusable wording points to another product or subject, and uses the current topic and presented choices to resolve follow-ups. It also enforces privacy redaction, the financial-advice policy and the two-answer limit. The widget loads as its own chunk alongside the landing page.

To teach the chat a new phrasing or feature, add reviewed visitor wordings under the right label in [landingChatbot.examples.json](src/components/chatbot/landingChatbot.examples.json). Add new answers and routes to the knowledge inventory with their sources. Then run `npm run train:chatbot` with Node 24 and commit the regenerated model. Keep the examples distinct from every scored fixture; a test checks this, and another fails if the model is stale. Verify each action in the router. The chatbot directs account plan questions to Profile and visitors looking for the retired Watchlist preview to Performance for closed setup history.

Run `npm run test:chatbot` with Node 24 for focused checks and the original [development regressions](test/landingChatbot.corpus.json). After freezing the matcher and copy, have the independent reviewer approve a fresh holdout. Score the approved fixture with `npm run test:chatbot:holdout -- <reviewed-json-path>`. The report includes category accuracy and case IDs for detected error types. Verify factual claims, links, browser behavior, and privacy separately.
Calendar offers Agenda, Week, Month and Forecasts views. Forecasts needs the backend flag `CALENDAR_FOREXFACTORY_ENABLED`. Activate a date to open all listed releases for that day. News shows high-impact economic releases by default with a date selector and an All events option. Expand Central bank headlines for publisher filters and archived headlines. Unavailable figures are displayed as a dash.
