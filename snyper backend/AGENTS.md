# Engineering instructions

Applies to all developers and coding agents working in this repository. Follow approved decisions in docs/AUTH.md. If instructions conflict with actual requirements or repository constraints, surface the conflict before changing architecture.

## Architecture and naming
- Keep the Node.js, Express, PostgreSQL, and Drizzle backend a modular monolith. Put business domains under `src/modules/<domain>/`. Keep app assembly in `src/app.ts` and runtime composition in `src/server.ts`.
- Register endpoints and compose middleware in `<domain>.routes.ts`. Parse HTTP input, handle cookies and headers, and format responses in focused controller files such as `signup.controller.ts`. Keep validation in files such as `auth.validator.ts` and reusable request policies in files such as `auth.middleware.ts`.
- Put business rules and transaction boundaries in Express-independent services such as `session.service.ts`. Put reusable or complex Drizzle queries in concrete repositories such as `session.repository.ts`. Pass the existing transaction to repositories for work that must commit together. A simple read controller can call a repository directly.
- Define database tables under `src/db/schemas/` with one explicitly named file per table where practical, such as `users.schema.ts`. Keep related enums near the table that owns them. Keep committed SQL migrations and Drizzle metadata under `drizzle/`. Organize seed entry points and data under `src/db/seeds/`. Keep reference catalogs and local development fixtures in separate seeds.
- Keep shared delivery infrastructure in `src/modules/email/`. Domains own their message content. Keep smaller modules flat. Use `controllers/`, `services/`, `repositories/`, or `utils/` subdirectories when they make a module easier to navigate.
- Use names that identify both responsibility and subject, including for utilities and configuration files. Prefer focused files and readable functions over line-count targets. Introduce interfaces when they describe a real boundary. Avoid circular imports, abstract base classes, generic repositories, and pass-through layers. Validate environment and inputs, use consistent errors, and keep logs redacted.

## Identity, roles and subscriptions
- Customer plans: FREE, STANDARD, PREMIUM. Roles: USER, ADMIN. Never model paid plans as administrative roles. Public signup cannot assign privileged roles or paid plans.
- SQL is authoritative for account status, sessions and subscriptions. JWTs identify user/session, not authoritative entitlements. Check current session/account state on protected requests and current effective entitlements on restricted requests. Use indexed queries first; add caching only with measured need and a defined invalidation/expiry strategy.
- Keep users, roles (or approved role enum), plans, subscriptions, features, plan_features and sessions logically distinct. Use migrations, foreign keys, unique keys, indexes and transactions. Enforce at most one effective subscription per user, with explicit validity dates and approved FREE fallback. Preserve subscription history. No overlapping effective grants.
- Feature keys are stable identifiers registered via migration or seed. `plan_features` stores an explicit enabled flag for each unique plan-code and feature-key pair. Missing or disabled mappings denote denial for customer roles. Active admins have access to registered product features. Unknown keys deny access for every role. Introduce numerical limits only when approved for a specific feature. Keep plan mappings explicit for each tier.

## Adding an API or feature
1. Identify public, authenticated, administrative or entitlement-restricted access. Default to deny for protected functionality.
2. Define input/output schema and validate untrusted input. Use parameterized SQL/ORM; never trust user-supplied user IDs, roles or plans.
3. Compose authenticate, requireRole or requireFeature as applicable; enforce resource ownership/tenant scope in service/query even for paid users. Admin access must be explicitly authorized, not inferred from a paid plan.
4. For new gated features, register the feature key and explicit mappings for all plans in a reviewed migration/seed. Use requireFeature(key), not hardcoded plan comparisons. UI restrictions are convenience only.
5. Enforce numerical quotas atomically with the business operation; define quota units and period. Do not add usage tracking until required.
6. Add tests for unauthenticated, unauthorized, allowed, expired/suspended and cross-user access, plus relevant concurrency cases. Update API and auth docs if contracts change.

## Adding or changing a subscription
- Keep grant lifecycle rules in services and the effective-plan query in the subscriptions repository for reuse by account reads, admin metrics, and entitlements. Put new table definitions under `src/db/schemas/` and approved reference mappings in the reviewed migration or seed.
- Add a plan record with stable code, explicit feature mappings and approved billing/validity rules. Existing features should not require controller changes merely to support another plan.
- Change grants transactionally; close previous grants, preserve history, handle expiry and downgrade, audit the actor and reason. Never trust client payment success; future billing must verify provider webhooks and process idempotently.
- Review effects on existing users and quotas; invalidate any authorization cache. Test the full plan matrix. Do not silently grant features or edit production plan data outside approved operations.

## Authentication and security
- Passwords: approved Argon2id (preferred) or bcrypt settings; never plaintext or fast hashes. OTPs: cryptographically random, purpose/account/challenge-bound HMAC with separate server secret, expiry, limited attempts and atomic one-time consumption. Rate-limit by account/identifier and IP; resends must not reset broader abuse limits. Prevent account enumeration and pre-registration takeover; only verified users get normal sessions.
- Refresh tokens: high-entropy opaque values, hashed in SQL, rotated atomically, revocable per session. Define concurrent refresh/reuse behavior; do not claim reuse detection without tracking needed state. Access JWTs short-lived, verify signature/algorithm/expiry and issuer/audience as configured. Cookies Secure/HttpOnly with appropriate SameSite, CSRF/origin protections. Never store refresh tokens in localStorage.
- Provision admin accounts through the approved restricted process. Use the password-only exception in `docs/AUTH.md` for the designated hosted administrator. Require MFA for other production admin access. Audit sensitive mutations; minimize personal data. Never log credentials, OTPs, token values or secrets. Never return password/token hashes in API responses.
- Use least privilege, HTTPS, secret management and tested backups. Do not add paid dependencies, deploy or perform destructive changes without approval.

## Delivery and documentation
- Work one approved phase at a time. Stop after implementation, tests and review summary. Do not silently expand scope or rewrite unrelated code.
- README is for setup and general project overview; docs/AUTH.md is the source for auth flows, contracts, schema, security and operational behavior. Mark planned versus implemented clearly. Update docs with each relevant change.
- Run relevant lint/typecheck/tests and report actual results, changed files, assumptions, blockers and risks. Prefer simple code over premature optimization.
