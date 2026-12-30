# Snyprr.ai Co-pilot product requirements

Part 8 · Step 4 · Approval draft

## Purpose and audience

An AI mentor for retail crypto traders who want a repeatable process. Success means an observable change in habits, such as recording a planned stop or observing a session limit. User profit, trading frequency and credit consumption are excluded from engagement goals. Proposed launch audience is India-resident adults using English, pending confirmation and the India release review.

## User stories and flows

| Story | Flow and acceptance |
| --- | --- |
| As a new user, I want to choose when to set up the mentor. | Complete the existing account flow. Offer “Set up Co-pilot” and “Skip for now”. The route shows the lock and resume action until an eligible, consented profile is complete. Direct API calls enforce the same gate. |
| As a trader, I want the questions to fit my experience. | Explain purpose and the 5–8 minute estimate. Ask consent before saving. Versioned answers select the next question. Show progress for the current path, save completed answers, re-evaluate branches after edits and let the user resume after sign-in. Let them omit exact sensitive amounts, use ranges and revisit answers. |
| As a returning user, I want a conversation I can trust. | At `/ai-copilot`, show the AI mentor identity, education disclaimer, history, current credit and cost, starter prompts and an accessible composer. A starter prompt fills the composer and can be edited before submitting. Ask one useful follow-up. Support markdown lists, quotes, code-style math and accessible tables. Use explicit retry and offline recovery. |
| As a user with an active turn, I want control over it. | Submit once. Display accepted/queued, typing, calculator or journal progress and Stop. Under the proposed safety default, publish the answer after moderation. Confirm a stop, preserve my message, clear the hold, and let me retry without resending or double-debiting. Disconnection lets me reconnect to the persisted turn. |
| As a user near a conversation limit, I want an easy next step. | Show the long-chat banner before lock. Reopen a locked transcript read-only, and create a new chat in one action. Offer a preview of an optional carryover summary, including what it contains and a clear confirmation. New chat uses the onboarding profile and the selected carryover only. Rename and delete chats, with deletion confirmation. |
| As a user managing credits, I want costs I can predict. | Show my available balance, pending holds, included balance/reset date when applicable, and a Recharge action in the credit view. Active STANDARD and PREMIUM accounts provisionally receive 1,000 included credits per month. Meter a completed turn at one unit. Free care, fixed policy redirects, crashes and cancelled turns have no charge. Preserve the draft at zero balance and suppress purchase prompts during distress. Use monthly allowances and staff grants in a restricted pilot. Public paid launch includes Recharge through approved hosted checkout, reconciliation, history and refund support. |
| As a user who is distressed or shared a secret, I want immediate help. | Show direct support independent of credits, profile completion, conversation lock and provider health. Keep the path available from the locked or empty state. Pause coaching when risk is elevated, never prompt for additional money or a trade, and show verified local resources for the user's current country where available. Warn about compromised credentials without echoing them. |
| As a user, I want to learn from my own records. | Review or explicitly confirm a journal entry. View weekly rule adherence and optional streaks from recorded evidence, including incomplete data. Show a reviewed principle of the day and offer a weekly recap in-app. Start with reminders off. |
| As a user, I want control over my data. | View/edit/export profile and chats, withdraw profile consent or delete profile, and independently delete chats and journal records. Confirm the effects of profile removal on derived data and access. Allow restarting onboarding. Per-chat memory uses only authorized context. |
| As an operator, I want to support users and review defects responsibly. | Search for an existing user and grant credits with an amount, reason and audit entry. Review guarded usage, metering, recharge and margin. With separate MFA-backed permission, read opted-in, redacted excerpts from flagged threads and record review outcomes. Publish persona and note revisions via reviewed release and rerun evals. |

## Exceptions

- A country outside the launch list, uncertain location or declined personalisation yields a clear explanation and route back to settings. General support remains reachable. Eligibility and crisis location are separate. A user who is travelling can select their current location for support without changing their profile.
- Draft or profile versions that changed in a second tab return a version conflict and offer to reload or retain local edits. Hidden branch values are removed before completion. Deleted or suspended users and revoked sessions deny further requests. Cross-user identifiers return a generic missing response.
- Distinguish in-app simulation from real market data. Explain insufficient inputs, unsupported instruments, stale tax notes and ambiguous units. Tool examples use labelled illustrative numbers or the user's supplied assumptions. The mentor cannot issue coin picks, individual trade instructions, live prices, advice on keeping an open position, or a forecast.
- For a queue delay, outage or moderation rejection, preserve the sanitized user message and give a meaningful status. Give a choice to reconnect, retry or start a new chat as applicable. Avoid focus jumps on incoming content. Keep mobile keyboards and fixed elements from obscuring the composer or focused controls.

## Workspace direction

1. **Taste.** Keep the reading lane and composer central. History is visible on desktop and accessible in a drawer at narrower widths. Prioritize the latest answer and editable draft. Keep profile and ledger details in their own views.
2. **Impeccable.** Use Operate mode, current IBM Plex Sans, semantic status and restrained purple actions. Keep hierarchy legible in both themes. Use tabular numbers, readable measure, labelled credit and warning states, and scrollable tables with accessible names when the container cannot reflow further.
3. **Unslop.** Keep identity, disclaimer and next action visible. Remove preview copy about real analysis on the enabled mentor route. Omit decorative activity, duplicate cards, gamified countdowns and filler suggestions.
4. **Emil.** Reuse shared button, dialog and notification behavior. Send and Stop respond immediately. Use transient text statuses and reduced-motion-safe indicators. On narrow devices use 44px targets, a 16px input and safe-area insets. Support Tab/Shift+Tab, Enter in single-line forms, Ctrl/⌘+Enter for the composer, Escape and focus return in overlays. Announce status and completion politely without announcing every chunk.

Deep link to chat ID and current panel with authenticated URL state, restoring scroll on history navigation. Apply the skip link and visible focus conventions. Verify long, empty, dense, error and reduced-motion states. [Design contract](../DESIGN.md) · [Motion system](../snyperfrontend/docs/motion-design-system.md)

## Explicit v1 exclusions

Stocks, non-crypto F&O, forex, execution, exchange/wallet connections, current market feeds, presale and referral flows, imported journals, tax calculations or filing recommendations, voice, public launch outside the approved market, and background extraction across chats. Phase 2 learning will require its own opt-in and approval. A real-money paid release includes credit sales even if a restricted pilot uses grants.
