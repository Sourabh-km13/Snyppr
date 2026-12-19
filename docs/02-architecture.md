# Co-pilot architecture and contracts

Part 8 · Step 5 · Approval draft

```mermaid
flowchart LR
    UI[React workspace] -->|Same-origin API and SSE| API[Express Co-pilot module]
    API -->|Auth, ownership and transactions| DB[(Postgres 17 and pgvector)]
    API -->|Sanitized turn and job| DB
    DB <--> W[Co-pilot worker in the backend package]
    W --> G[LangGraph.js]
    G <--> DB
    G -->|Minimized context| L[Groq Chat Completions]
    G -->|Local calculations and retrieval| T[Typed tools and note index]
    G -->|Metadata-only traces| O[LangSmith and internal metrics]
    API -->|Checkout after approval| P[Payment provider]
    P -->|Verified webhook| API
```

Keep the modular monolith and one release artifact. Use a Postgres job table and a worker entry point from the same package. Separate runtime concurrency and database pools when deploying the worker process. Review migration order against adjacent schema work. Use a dedicated database schema for checkpointer tables, named database roles and an approved migration runner. Plan for `COPILOT_ENABLED` to default to false, with the dedicated server-side `GROQ_COPILOT_API_KEY` and model IDs in `GROQ_MODEL_MAIN` and `GROQ_MODEL_FAST`. Existing setup analysis retains its current Groq configuration. Define `COPILOT_MONTHLY_PAID_CREDITS` as a validated nonnegative integer defaulting to 1,000. Changes apply to subsequent grants and are recorded with the applied policy version. Telemetry, caps, budgets, retries, model timeouts, feature flags, costs and safety content are versioned config.

## LangGraph execution

| Node | Rules and transitions |
| --- | --- |
| `load_context` | Revalidate active user and assigned job. Resolve only server-owned IDs, session, country, consent, latest profile revision, chat state and recent eligible messages. Load balance and limits as inputs. Route to safety before enforcing chat locks or reserving credit. |
| `safety_check` | Apply deterministic secret and urgent-distress checks, then fast structured classification of care, policy refusal, in-scope or uncertain. Collocate intent classification in the same bounded call where eligible. Crisis/distress routes directly to curated care. If the classifier times out, return static support or a free safe failure, with no ordinary generation. |
| `limit_guard` / `reserve_credit` | After safety, enforce feature, profile and country, chat limits, queue quotas and the one-credit hold. Deterministic free responses skip the hold. Insufficient credits retain the safe user message for retry. |
| `route_intent` | Validate classifier enums and route to concept, emotional coaching, review, calculation, journal, tax, greeting or a policy-safe redirect. A user expressing distress continues to the care branch. |
| `compact_context` | Summarize older turns when the prior measured input reaches the soft budget and verify kept facts before superseding the prior checkpoint. Keep current context on failure within bounded input. |
| `retrieve_knowledge` | Retrieve only for relevant teaching and exact jurisdiction matches. On low relevance, admit use of general education. On missing or expired tax content, use approved professional referral language. |
| `tools` | Local allowlist only. Up to two sequential calls, no arbitrary tool registrations. Validate numeric range and units, bind authenticated ownership, ask one missing-input question and stop. Journal and session mutations require separate explicit user confirmation. |
| `generate_reply` | Stream the approved generation node internally. Keep output in ephemeral memory until approved under the proposed release mode. Strip internal reasoning and tool arguments. Treat quoted user, note and tool text as untrusted data. |
| `post_check` | Check entire output for advice, secret leakage, unsafe live claims, verified note citations, arithmetic and presentation policy. Use deterministic formatting of calculation blocks and structured fast judgment. One bounded regeneration when appropriate. Otherwise send a fixed safe response, release the hold and record the issue code. |
| `update_memory` / `finalize` | Store approved answer, usage record and credit outcome atomically in the app tables. Publish terminal stream event only after the commit. Independently checkpoint workflow progress. Queue Phase 2 extraction only under a separate flag and current consent. |

Graph state is typed and schema-versioned. Checkpoint channels contain `chatId`, `turnId`, `leaseEpoch`, `profileRevision`, `promptVersion`, `summaryVersion`, `intent`, safety outcome, source IDs, tool result IDs, usage refs and run status. Skip checkpointing raw request data, prompt content, provider reasoning and unapproved reply text. Hydrate transient context from owned application rows on replay. App tables are authoritative for visibility, settlement and journal side effects. The worker resumes only a claimed, nonterminal turn with a matching lease. A terminal app state always wins over an older checkpoint. Cap model attempts to seven per job across classifier, tools, compaction, generation and moderation including repairs. Reserve the last attempt for required moderation. Configured application loop cap is two tool calls and at most one repair per stage subject to the global call/timeout budget.

## API sketch

All customer routes below are under `/api/v1/copilot`. Auth uses the existing bearer client and current SQL session checks. JSON schemas reject unknown writable fields, scope queries by owner and use `no-store`. Use `If-Match` or explicit version on mutable drafts and profiles. Mutations require `Idempotency-Key` where replay can create effects. External payment webhooks use provider signature authentication on the raw body, never browser assertions.

| HTTP path | Contract |
| --- | --- |
| `GET /bootstrap` | Feature, eligibility and profile status, credit balance, limits, policy versions, safe starter prompts and help directory availability. |
| `GET`, `PUT`, `DELETE /onboarding/draft` and `POST /onboarding/complete` | Bank version and active answers, current question, progress and draft revision. Complete only with valid consent and reachable required answers. A sanitized mentor note can be pending while the validated profile is usable. |
| `GET`, `PATCH`, `DELETE /profile` and `GET /data-export` | View and manage onboarding profile, consent withdrawal and scoped export. Rebuild derived summary from the new revision. |
| `GET`, `POST /chats` and `GET`, `PATCH`, `DELETE /chats/:chatId` | Cursor pagination, create, read, rename, erase. Chat creation may include an accepted carryover preview reference. |
| `POST /chats/:chatId/carryover-preview` | Bounded, sanitized summary preview with source revision and short TTL. User confirmation binds exact preview and creates an independent new chat. |
| `POST /chats/:chatId/turns` | Accept `{text}` under a request key. Returns `202` and the immutable turn identifier. Replay by key returns the same turn. A different body with the same key returns `409`. |
| `GET /turns/:turnId`, `GET /turns/:turnId/events` | Current safe state or authenticated SSE. Resume by event cursor and idempotently reconcile one terminal event. |
| `POST /turns/:turnId/cancel` and `POST /turns/:turnId/retry` | Cancel if still running. Retry failed/stopped turns with a new attempt ID under a new request key but the same accepted user message. Allow at most one successful paid attempt for that user message. |
| `GET /support` | Approved support content for validated location. Available with an authenticated active session independently of profile, product credit and chat lock. Also surface published general support navigation outside a signed-in chat. |
| `GET /credits` and `GET /credits/entries` | Available and held integer units, current monthly included allowance and reset date, server quote version, recharge availability and redacted paginated ledger projection. |
| `GET /credits/recharge-options`, `POST /checkout` and provider webhook outside this prefix | List server-priced recharge packages with currency, units, total and terms. Create hosted checkout for a current server-owned SKU/version and bind it to an order. Show pending confirmation until the signed provider event and amount reconcile. Refresh the balance from the server after confirmation. Separate rollout flag. |
| `GET /journal`, `POST /journal`, `PATCH`, `DELETE /journal/:id` and `GET /review/weekly` | Own records and summary per declared timezone. Write only after user confirmation. Views show evidence, missing days and denominator. |
| `/api/v1/admin/copilot/*` | Dedicated scopes for analytics, flagged excerpts and dispositions. `POST /api/v1/admin/copilot/credits/grants` accepts a validated user ID, units, reason and request key with a separate admin permission. Use MFA assurance, audited accesses, grant caps, rate limits and short-lived sessions. |

Standard errors include `400` invalid input, `401` ended session, `403` feature/account denial, `404` missing owned record, `409` lock/conflict, `422` incomplete profile where relevant, `402` credits needed on terminal preflight status, `429` admission limit and `503` temporarily unavailable. Async terminal failures use typed codes in the turn resource with `retryable`, correlation ID and safe UI text. Reach care through safety intake even when a chat is locked. For surge or DB outages display the app-shipped support fallback without awaiting an API.

## SSE and failure handling

Use authenticated fetch with an SSE parser so tokens stay in authorization headers. Emit monotonically sequenced `accepted`, `queued`, `status`, terminal `reply`, `care`, `failed` or `cancelled` events. The shipping mode sends one approved reply event with authoritative final state. Continuously emit status while a response is in progress. No provisional markdown appears in the DOM. Future gated mode may emit approved blocks as `reply_delta`. Heartbeat every 15 seconds, disable response buffering/compression for SSE, and revalidate access at connection, heartbeat and terminal delivery. Reconnect via cursor or load persisted terminal state. Disconnect does not mean Stop. Cancel-versus-success is resolved by one transactional state transition. Avoid timer-driven scroll or speech; only autoscroll when the reader was already at the bottom.

Use a 30-second total run deadline after admission and a 30-second queue admission deadline. Use per-call timeouts of 3 seconds for classification and 8 seconds for generation, configurable after measurement. For 429 or transient network errors, honor `Retry-After` with bounded exponential jitter at 250ms and 500ms starting steps within the deadline. A separate configured deployable model can take over after gating and independent quota checks. For invalid credentials/config, open a provider circuit after three consecutive failures, probe after 30 seconds and avoid retry storms. Use a 45-second worker lease with 10-second renewal and fenced writes. Queued content is already redacted. Health separates liveness, DB/saver readiness and provider degraded state. Any stale run reconciles to one final outcome, releases its hold exactly once and exposes retry. Do not resend journal writes on an uncertain outcome. The credit and care paths degrade independently.

## Context and token rules

- Application soft budget is 12,000 input tokens. Compact before the next turn after the previous generation measured at least 7,200 input tokens using provider usage. Keep the newest six completed turn pairs verbatim and the current message. Summarize earlier turns in up to 1,000 output tokens. Use actual provider usage fields, including separately reported cached input and reasoning where supported. Do not treat absence of usage as zero.
- Preserve sourced facts, decisions, numeric units/values, open questions and user-stated emotions. Tag entries with message IDs and keep explicit conflicts with recent corrections. Verify exact numbers and provenance against source turns. Retain prior summary if replacement fails. Separate no-advice/safety policy from summary text. Profile remains independently visible and editable.
- Warn after 24 accepted coaching turns or 120,000 cumulative main-model input plus output tokens. Lock at 30 turns or 150,000 measured main-model tokens, whichever is first. Count accepted coaching turns once per original user message. Preserve care access without incrementing the allowance. When usage is missing, record a gap and rely on exact turn limits. Provider-token thresholds are based on the last completed call, so the crossing turn may exceed the cap by one response. No additional coaching is admitted afterward.
- Bound an individual user message at 2,000 UTF-8 bytes and the complete serialized model input at 24,000 UTF-8 bytes. The byte cap is an independent transport limit. Set a 900 completion-token limit for the main reply. The implementation spike validates prompt size behavior with the selected model. If protected recent context, latest input and required instructions still exceed the envelope, offer carryover and new chat. Never discard a staged draft silently.
