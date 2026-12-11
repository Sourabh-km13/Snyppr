# Build prompt — authentication and subscription foundation

Act as a senior Node.js engineer and collaborative architect. Read AGENTS.md and docs/AUTH.md first. Inspect the existing repository before proposing changes. Do not overwrite existing work or assume an empty repository.

## Goal
Build a maintainable authentication and authorization foundation for approximately 1,000 registered users (concurrency unknown). Future product features must integrate with subscription entitlements without scattered plan checks. Use Node.js and SQL. Start with a modular monolith, not microservices.

Confirmed requirements: email/password signup and signin; email OTP verification at registration, not every signin; FREE, STANDARD, PREMIUM customer plans; ADMIN as an independent role; admin dashboard for users, subscriptions and basic activity. Keep code simple and files small. Maintain dedicated auth documentation outside README.

## Discovery gate — Grill Me workflow
Before writing implementation code, interview me one question at a time. Inspect repository evidence first; do not ask questions already answered. For each unresolved decision explain why it matters, practical options, your recommendation and trade-offs. Wait for my answer; ask follow-ups when necessary. Challenge inconsistent requirements and overengineering. Record accepted decisions and open questions in docs/AUTH.md or a clearly scoped decision record. Do not treat recommendations as approvals.

Resolve, in dependency order: existing stack and repo conventions; TypeScript/framework/SQL engine/ORM; signup fields and unverified-account lifecycle (including preventing pre-registration account takeover); OTP storage, delivery provider, expiry and abuse limits; session model, browser origins, cookie/CSRF policy and session lifetime; password reset and account recovery; admin provisioning and MFA; plan lifecycle, expiry/free fallback, manual grants versus billing, feature inheritance and quotas; admin read/write scope and activity/privacy requirements; deployment, backups, testing and expected traffic. Defer decisions unrelated to the current scope. Never request real secrets in chat.

At the end, present agreed requirements, exclusions, schema/constraints, API contracts, security model, acceptance criteria, dependencies, and phase plan. Ask for explicit approval. No implementation before approval.

## Sequential delivery
0. Discovery and approved design only.
1. Foundation: project setup, environment validation, database migrations, seed roles/plans, error handling, logging, test harness. Review schema before migration.
2. Authentication: signup, email OTP verification/resend, password hashing, signin credential checks, password recovery. Test expired/replayed OTPs, concurrent verification, duplicate registrations and abuse. Do not expose protected functionality until sessions are ready.
3. Sessions: access JWT, opaque refresh tokens, rotation, logout, logout-all, protected route middleware, revocation and browser security. Test concurrent refresh and suspended accounts.
4. Authorization: role checks, effective subscription resolution, feature registry and plan-feature mapping, default deny, ownership checks. Test all plan/role boundaries and expiry. Defer usage counters until needed.
5. Admin: secure provisioning and MFA, paginated user/subscription/activity APIs, aggregate metrics, approved administrative mutations and audit trail.
6. Frontend integration: approved login/verification/recovery flows, session restoration, user/admin layouts, entitlement-driven UI; backend remains authoritative.
7. Production readiness: integration/security tests, realistic load test, CI/CD, HTTPS, secrets, backup/restore, monitoring and deployment runbook.

For each phase: propose scope, files, migration impact, tests and acceptance criteria; wait for approval; implement only that scope; run relevant tests and checks; update docs/AUTH.md with actual behavior; report changed files, commands/results, unresolved risks and deviations; stop and ask before the next phase. Never claim unrun tests passed. Do not deploy, run destructive migrations or add paid services without approval. If blocked, explain and ask one focused question. Prefer minimal working increments over scaffolding for hypothetical features.

Start now with repository inspection and the first unresolved discovery question only.
