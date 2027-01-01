# Authentication and authorization

Status — Customer authentication is implemented. The hosted deployment uses one operator-provisioned administrator who signs in with email and password. The designated administrator can view user records and revoke paid subscriptions.

## Confirmed requirements
Email/password authentication, first-time email OTP verification, mandatory full name and phone number at signup, FREE/STANDARD/PREMIUM subscription tiers, independent ADMIN role, and admin visibility into users, subscriptions, and basic activity. Node.js and SQL for approximately 1,000 registered users. Concurrency is unknown.

## Decision register
- 2026-12-11 — Express approved as the HTTP framework for the Node.js backend. It follows the routing and middleware conventions of the legacy API.
- 2026-12-11 — TypeScript approved for the backend, matching the frontend and legacy API.
- 2026-12-11 — PostgreSQL approved as the SQL database engine, matching the legacy stack and supporting database constraints for subscription validity.
- 2026-12-11 — Drizzle ORM with Drizzle Kit approved for PostgreSQL queries and migrations. New environments must have a reproducible migration and seed workflow.
- Proposed setup workflow for review: generate and commit SQL migrations, review the SQL, then apply the committed migrations to a new database. Run an explicit, rerunnable seed for the approved roles and plans. Add feature mappings once approved. Keep development fixtures separate from reference data and provision administrators through the dedicated admin process.
- 2026-12-11 — Signup requires full name, phone number, email, and password. Verify the email address with an OTP at registration. Phone verification is outside the confirmed requirements.
- 2026-12-11 — Verify email ownership first. After email OTP verification, collect the full name, phone number, and password. Create the account only after signup is completed.
- 2026-12-11 — Accept Indian mobile numbers only at signup. Use the existing 10-digit input and store the normalized number with the `+91` prefix.
- 2026-12-31 — Each normalized phone number may belong to one account. The verified email address still identifies the account.
- 2026-12-11 — Store OTP challenges in PostgreSQL. Enforce expiration, limited attempts, and atomic one-time consumption. Expired challenges need a cleanup policy.
- 2026-12-11 — Resend approved for transactional verification email. Sender domain and credentials are deployment configuration.
- 2026-12-27 — Resend is the sole transactional email provider. Configure `AUTH_EMAIL_FROM` and `RESEND_API_KEY` in the backend environment.
- 2026-12-11 — Signup OTPs use six digits and expire in five minutes. Allow five attempts per code and one send per email per 60 seconds, with hourly caps of five sends per email and 30 per IP. Resends invalidate the previous code and preserve the separate cross-resend failed-attempt limits.
- 2026-12-11 — The frontend and API share one public HTTPS origin in production. The browser uses relative `/api/v1` URLs. The same-origin decision leaves hosting and reverse proxy choices open.
- 2026-12-11 — Hybrid browser sessions approved. The access JWT expires in 15 minutes and lives only in non-persisted Zustand state. The client sends it in the `Authorization: Bearer` header. Use an opaque refresh token in a Secure, HttpOnly cookie with a 30-day refresh lifetime. Store only its hash in PostgreSQL and rotate it atomically. Restore the session on page reload via refresh and share one in-flight refresh request within a tab. Logout revokes the current session. Logout-all revokes all of the user's sessions. Apply CSRF protection to cookie-authenticated endpoints.
- 2026-12-11 ? Exactly one request may rotate a given refresh token. Clients without an attempt header retain the original one-use protocol. The browser session upgrade below adds bounded recovery of the same successor for a matching attempt.
- 2026-12-11 — Refresh sessions have a fixed 30-day lifetime from sign-in. Rotation preserves the original expiry, and each replacement cookie is limited to the remaining session lifetime. Protected requests check the current session expiry in PostgreSQL.
- 2026-12-11 — Require an exact match against the configured public `Origin` and a custom request header on state-changing cookie-authenticated requests. Reject missing or mismatched origins. Use a host-only `Secure`, `HttpOnly`, `SameSite=Lax` refresh cookie. The production browser API is same-origin.
- 2026-12-11 — Email OTP verification issues a single-use, opaque signup grant in an HttpOnly cookie. Generate it with a cryptographically secure random generator, store only its hash, bind it to the verified email and the signup purpose, and expire it after 10 minutes. Signup completion derives the email from the grant. In one PostgreSQL transaction, consume the grant, create the verified user, and assign the default FREE subscription. Clear the grant cookie after commit. Apply the agreed CSRF checks. Reuse the planned PostgreSQL temporary credential storage where appropriate, with separate purposes for OTP challenges and signup grants.
- 2026-12-11 — Password recovery uses an email code delivered through the configured mail provider. Reuse the PostgreSQL OTP infrastructure with a distinct password-reset purpose. Signup and recovery credentials cannot be used interchangeably.
- 2026-12-11 — A successful password reset signs the user out on every device. Update the password and revoke all of the user's sessions in one PostgreSQL transaction. The user signs in with the new password afterward.
- Password recovery starts from **Forgot password?** on the sign-in page. Verifying the emailed code exchanges it for a single-use recovery grant. Updating the password consumes the grant and revokes all sessions in one PostgreSQL transaction.
- 2026-12-11 — Keep the preview's password policy for signup and reset. Require at least eight characters and a strength score of at least three. The current signup meter awards one point for reaching eight characters and one for each character group present: ASCII uppercase, ASCII lowercase, digits, and characters outside ASCII letters and digits. Enforce the same acceptance rule in both backend flows.
- 2026-12-11 — Use Argon2id for password hashing. The initial baseline is 19 MiB of memory, two iterations, and parallelism of one. Benchmark the baseline on the deployment target before production.
- 2026-12-11 — Apply the same OTP expiry, per-code attempt cap, and send limits to signup and password recovery. Across resends, limit failed verification attempts to 10 per email per purpose and 100 per IP in a rolling hour. These limits apply to OTP flows and do not lock the account or block normal signin.
- 2026-12-11 — Public signup creates USER accounts. The explicit loopback development seed provisions the shared local ADMIN fixture. The reference seed supplies lookup data.
- 2026-12-24 — The internal hosted demo uses email and password for the designated administrator. The legacy operations router stays restricted to the loopback development database and origin.
- 2026-12-31 — Enable account, subscription, and activity tools for the designated hosted administrator using the existing password-only sign-in and hosted session policy. Keep revocation audited and require a separate review step in the frontend.
- 2026-12-11 — New accounts start on FREE. Until the separate payment workflow is integrated, provision STANDARD or PREMIUM subscriptions through restricted PostgreSQL operations. The ADMIN role may revoke paid subscriptions using the existing admin authorization checks. No separate permission or admin grant endpoint is needed. Record revocations and preserve subscription history.
- 2026-12-11 — Administrative revocation ends paid access immediately and falls back to FREE. Close the paid grant and record the actor, reason, and effective time in the same transaction. Preserve the subscription history.
- 2026-12-11 — Manual STANDARD and PREMIUM grants require an explicit end date. Entitlement checks fall back to FREE at the end of the grant even if no background expiry job has run.
- 2026-12-11 — Launch entitlements are binary. Each plan explicitly enables or disables each registered feature. Missing mappings deny access. Defer numerical limits and usage counters until a specific quota is approved.
- 2026-12-11 — Start Phase 4 with an empty production feature registry. Register each product feature and all three plan mappings when the corresponding API and access policy are approved. Exercise the plan matrix with test-only data.
- 2026-12-11 — Limit admin dashboard activity to account and subscription events: account creation, password resets, admin role changes, and paid plan assignments, expirations, and revocations. Display only the identifiers, timestamps, and sanitized metadata needed for support and auditing. Product usage telemetry is outside this scope.
- 2026-12-11 — Retain admin activity records for 90 days. Subscription history is stored separately as the source of plan state and is not subject to the dashboard activity retention policy.
- 2026-12-11 — Use local PostgreSQL through Docker for development and integration tests. Test migrations and seeds on a disposable database isolated from development data.
- 2026-12-11 — Reject expired, consumed, and invalidated OTP challenges and signup grants immediately. Purge their records 24 hours after they became unusable. Keep abuse counters separate so credential cleanup cannot reset rate limits.
- Production hosting, backups, workload validation, admin MFA, and payment integration remain design items for their relevant phases.

Signed-in Support history requires a live customer session. The backend
assigns ownership from the session and lists only that customer's requests.
[Contact email and history contract](CONTACT.md)

## Auth flows
### Approved signup flow

1. Trim and lowercase the email address. Create a signup challenge only when that address has no account. PostgreSQL enforces one account per canonical email, including concurrent signup attempts. A resend invalidates the previous code and preserves broader abuse limits.
2. Verify and consume the OTP once. Return a cryptographically random, opaque grant in an HttpOnly cookie. Store the grant hash in PostgreSQL with its verified email, signup purpose, and 10-minute expiry. The grant is valid only for signup completion.
3. Accept the full name, Indian mobile number, and password. Enforce the agreed CSRF checks, validate the grant, and take the email from the grant record. Consume the grant, create the verified USER account, assign the default FREE subscription, and create its standard session in one transaction. A rollback leaves these changes unapplied. After commit, clear the grant cookie and return the access JWT and refresh cookie. The frontend loads the new account and opens the dashboard.

The browser opens signup completion after email verification. A direct visit starts at the email form. The API enforces the grant and origin requirements on every completion request.

### Sign-in and session restoration

1. Sign-in verifies the password and current account status, creates a session, and returns a 15-minute access JWT and a refresh cookie. The session expires 30 days after sign-in.
2. `POST /auth/refresh` uses the cookie to restore a session on page reload or renew the access token. It replaces the stored refresh hash atomically and limits the new cookie to the remaining session lifetime. Concurrent requests presenting the same cookie have one rotation winner. The browser protocol can recover the same replacement after a lost response.
3. `GET /users/me` uses the Bearer token and checks session and account state in PostgreSQL. It returns the current role and effective plan, with FREE when no subscription is effective. A suspended account cannot sign in, refresh, or access protected routes.
4. Logout uses the Bearer token's stable session ID to revoke one session. Logout-all revokes all sessions for the authenticated account. Both clear the refresh cookie after revocation. A browser with an expired access token can refresh to obtain the Bearer token for logout.

The React client keeps the access JWT in non-persisted Zustand state, restores the session at startup, and shares one in-flight refresh request within each tab. A protected request rejected for expired access or by a legacy auth guard can retry once with a credential for the same session. Browser calls use relative `/api/v1` URLs. The local Vite proxy forwards these calls to Express and preserves the browser origin used for CSRF checks. [Vite proxy configuration](https://vite.dev/config/server-options#server-proxy)

### Concurrent browser sessions

- After a successful sign-in, PostgreSQL permits one active session for FREE, two for STANDARD or PREMIUM, and unlimited sessions for authorized admins. Admission revokes the oldest eligible sessions before inserting the new one. A current refresh cookie proves which session the browser is replacing, including on account switch. Tabs and refreshes share a session ID. Ordering uses creation time and session ID as a tie-breaker.
- Immediate paid termination and the maintenance sweep keep the newest eligible session when the account becomes Free. Protected requests and refresh enforce the current effective subscription before the sweep runs. Cancellation preserves the paid cap through the effective term. Apply manual subscription changes under the affected user-row lock. A paid renewal with no observed Free interval during downtime uses the effective term at restart.
- Refresh accepts optional X-Snyper-Refresh-Attempt and X-Snyper-Expected-Session UUID headers. A matching attempt can recover the same successor for 30 seconds while it is current. Only hashes are stored. A different attempt presenting the immediate predecessor receives REFRESH_ALREADY_ROTATED. A mismatch with the expected session receives SESSION_CHANGED. Both are 409 responses and neither writes a cookie.
- Protected requests distinguish ACCESS_TOKEN_EXPIRED, SESSION_REVOKED, SESSION_EXPIRED, and ACCOUNT_DISABLED. Unknown refresh credentials return INVALID_REFRESH_TOKEN. FEATURE_FORBIDDEN preserves browser auth. Known transient database failures return 503 AUTH_UNAVAILABLE. Sensitive writes validate the actor under the account lock before mutation. The lock order is existing rate/grant scopes, sorted user IDs, then session/subscription and domain rows.
- Browser tabs coordinate cookie writes with Web Locks and signal session changes with BroadcastChannel or a storage event. Session credentials remain in the HttpOnly cookie and memory. The foreground check uses /users/me. Account changes cancel pending work and clear cached account data.

| Operation or edge case | Token and session result | Browser result |
| --- | --- | --- |
| Signup email verification | Creates a one-time signup grant. No authenticated session exists yet. | Continue to the account details form. |
| Complete signup or sign in successfully | Creates a new `sid`, JWT, and refresh cookie. A validated prior browser session is revoked as part of replacement. | Open the signed-in workspace or onboarding. |
| Failed sign-in | Leaves every existing session and credential alone. | Show the credential or rate-limit error in the initiating tab. |
| Free signs in on a second browser | Keeps the new `sid` and revokes the old one. | The old browser sees the sign-in displacement notice on its next check. |
| Paid signs in on a third browser | Keeps two eligible IDs and revokes the oldest. | The newest two continue. |
| Admin signs in on more browsers | Creates separate IDs. Each hosted session keeps its own idle and absolute limits. | All eligible admin browsers stay signed in. |
| Reload, open a tab, or open a protected URL directly | The cookie restores the existing `sid`. Access stays in memory. | Check the session before showing the protected page. |
| Incognito or separate browser profile | A separate cookie jar starts with no session. Explicit sign-in gets its own `sid`. | Sign in and apply the account's usual cap. |
| Access JWT expires | A valid refresh rotates the cookie and returns an access JWT for the same `sid`. | Retry the protected request once, normally without prompting. |
| Refresh expires or the cookie is missing | Restoration is denied. A JWT can still work until its own expiry if only the cookie disappeared and the session remains live. | Reauthenticate when the browser needs to restore or renew. |
| Absolute expiry or hosted admin inactivity | Both credentials become unusable even if the JWT has time remaining. | Sign in again. Passive activity does not renew admin assurance. |
| Revoked session presents either credential | PostgreSQL rejects the `sid`. No replacement cookie is issued. | End the old workspace session and show a sign-in notice. |
| Simultaneous successful sign-ins | User-row locking serializes admission. An earlier response can carry credentials for a session that a later sign-in already displaced. | Only the winning sessions continue. |
| Simultaneous refreshes or repeated protected requests | One rotation per current cookie. Conflicts use a bounded retry. All valid replacements stay on the same `sid`. | Tabs and requests recover using the shared cookie. |
| Old refresh token reused | The immediate predecessor is recognized briefly. Only the matching attempt can recover the same successor. Other attempts leave the live session alone. | A browser without a recoverable token must sign in. |
| Refresh response lost | A rolled-back transaction preserves the original credential. A committed rotation can replay its response for the same attempt within 30 seconds. | Reconnect silently if recovery works, otherwise sign in. |
| Login, logout, or revocation overlaps refresh | The user lock orders the writes. Refresh cannot revive a revoked session. | A late response cannot restore the old authenticated workspace. |
| Sensitive write overlaps revocation | A write that gains the lock and passes validation first may commit. A revoke that wins first blocks the write. | Show the committed result or the session-ended notice. |
| Logout or account switch across tabs | Logout revokes the shared `sid`. A switch replaces the old ID and invalidates the old request generation. | Tabs clear the old workspace, then sign out or restore the new account. |
| Paid tier change, upgrade, cancellation, or expiration | Upgrades and paid tier changes preserve IDs. A scheduled cancellation keeps paid capacity until term end. Downgrade retains the newest eligible ID and revokes older ones. | Account and feature access refresh with the effective plan. A displaced browser must sign in. |
| Password reset, suspension, or role change | Revokes prior sessions. Reinstating an account does not reactivate them. | Sign in again once eligible. |
| Backend restarts or rolls out the additive migration | Eligible existing IDs, hashes, signing keys, and expiration remain valid. Only surplus sessions are revoked when the cap is activated. | Eligible users stay signed in. |
| Database is temporarily unavailable | Protected operations fail closed with a retryable error. An unavailable database is not evidence of revocation. | Keep local auth state and offer retry. Never replay an ambiguous write automatically. |
| Admin revokes one browser or signs out all others | Revokes the owned target IDs and leaves the current ID valid. | The list updates. Other browsers discover revocation on their next check. |
| Browser or location metadata is missing | Session admission and credentials are unaffected. | Show unknown browser or OS where appropriate and omit location. |

### Password recovery

Forgot Password creates a password recovery challenge only for an existing active customer account. The challenge binds the code to the canonical email, user ID, and recovery purpose. Verification consumes the code and converts the challenge to a recovery grant with a ten-minute expiry. The API stores the grant hash and sends the opaque credential in a separate HttpOnly cookie. Requesting a fresh code for the same address invalidates the outstanding challenge or grant.

After verification, the page shows the new-password fields. At completion, the API checks the grant against the submitted address and confirms the same eligible account still exists. It consumes the recovery grant, replaces the password hash, and revokes all sessions in a single PostgreSQL transaction. If the current browser was signed in as that account, it clears the in-memory session before opening sign-in. Sign-in confirms the verified password hash again under the account row lock before creating a session.

Signed-in customers can start **Reset password** from the **Security** tab. The server resolves the email and account ID from the live session. The form starts at code verification after the provider accepts the email. Both entry points share the recovery challenge, grant, and rate limits. Completing the signed-in reset clears the recovery and refresh cookies, and the frontend returns to sign-in. Operator-managed administrator passwords use the provisioning flow described below.

Signup and password-reset codes are sent in HTML and plain text. The HTML version uses the Snyprr logo from `APP_ORIGIN`, and both versions include the expiry and sign off as The Snyprr team.

## Schema and proposed extensions

| Phase | Records and constraints |
| --- | --- |
| 1 · Implemented | `roles` and `plans` have stable, unique codes. `users` has a unique canonical email, full name, unique normalized `+91` phone, password hash, role foreign key, verification timestamp, account status, and timestamps. `subscriptions` references the user and plan and preserves its start time, scheduled and effective end times, and reason for early termination. Paid grants require an end time. |
| 2 · Implemented | `otp_challenges` has a purpose, canonical email, code HMAC, attempt count, expiry, and terminal timestamp. A partial unique index permits one current challenge per email and purpose. Reset challenges reference the existing user. `signup_grants` has a unique hash, verified email, verification time, expiry, and consumption timestamp. `otp_rate_events` stores separately indexed, HMAC-keyed send and failure events for rolling windows. |
| 3 · Implemented | `sessions` references its user and stores the unique SHA-256 hash of the current refresh token, creation time, fixed expiry, last refresh time, and revocation time. A partial user index supports logout-all and password reset. An expiry index supports the periodic cleanup, which deletes expired rows. Revoked rows are kept until their original expiry. |
| 4 · Implemented | `features` uses a stable key as its primary key. `plan_features` requires a registered plan and feature, an explicit enabled flag, and a unique plan/feature pair enforced by a composite primary key. |
| 5 · Implemented | `activity_events` stores event type, actor and subject identifiers, optional subscription ID, timestamp, and approved metadata. The timestamp and ID index supports listing and 90-day cleanup. Subscription history remains in `subscriptions`. |

Use half-open time ranges for subscription coverage. A PostgreSQL exclusion constraint prevents overlapping ranges for the same user, including concurrent writes. An initial FREE row can be open-ended. Assigning paid access closes that row and opens a finite paid row in a transaction. A missing current grant resolves to the seeded FREE plan, so expiry and revocation take effect on read. Preserve previously granted end times and the actual reason and time a row was closed. [PostgreSQL range constraints](https://www.postgresql.org/docs/current/rangetypes.html#RANGETYPES-CONSTRAINT)

## API contracts

Paths below are relative to `/api/v1`. The signup and recovery forms use the same request endpoint for initial sends and resends.

Requests from the configured frontend origin with the Snyper request header return `409 ACCOUNT_ALREADY_EXISTS` for signup with a registered email and `404 ACCOUNT_NOT_FOUND` for Forgot Password with an unregistered email, including in production. The signup form links to sign-in, where users can start recovery. The Forgot Password form displays “No account exists for this email. Check the address or create an account.” These responses disclose registration status. Send limits apply before the lookup result is returned.

Requests without the configured origin or Snyper request header receive a generic acknowledgement. Production Forgot Password also uses that acknowledgement for registered addresses. Only eligible requests start asynchronous delivery. Signup and reset codes are required to proceed.

Loopback development with the local Docker database gives additional outcomes to requests from the configured frontend origin that include the Snyper request header. An accepted email send returns `200` with `{ delivery: "sent", message }` after the provider accepts it for delivery. Inbox delivery happens separately. The API returns `403 PASSWORD_RESET_UNAVAILABLE` for an ineligible account and `503 OTP_DELIVERY_FAILED` if the provider rejects the email. Verification and reset return `400 OTP_EXPIRED` for the matching expired code and `400 OTP_INVALID` for other invalid codes. Send and verification limits still apply.

| Method and path | Request and authentication | Success |
| --- | --- | --- |
| `POST /auth/signup` | Public, `{ email }` | `202` with a generic acknowledgement |
| `POST /auth/verify-email` | CSRF checks and `{ email, code }` | `204` and a signup grant cookie |
| `POST /auth/complete-signup` | Signup grant cookie, CSRF checks, and `{ fullName, phone, password }` | `201` with `{ id, accessToken, expiresIn: 900 }`, a refresh cookie, and a cleared grant cookie. `409 PHONE_ALREADY_IN_USE` if another account has the number. The signup grant remains usable until its original expiry. |
| `POST /auth/forgot-password` | Public, `{ email }` | `202` with a generic acknowledgement |
| `POST /auth/forgot-password/verify` | CSRF checks and `{ email, code }` | `204` and an HttpOnly recovery grant cookie |
| `POST /auth/forgot-password/complete` | Recovery grant cookie, CSRF checks, and `{ email, newPassword }` | `204` after consuming the grant and revoking all sessions |
| `POST /auth/reset-password` | Active customer Bearer session and CSRF checks. No request body. Also used for resends. | `204` after the provider accepts the code email to the account address |
| `POST /auth/reset-password/verify` | Active customer Bearer session, CSRF checks, and `{ code }` | `204` and an HttpOnly recovery grant cookie |
| `POST /auth/reset-password/complete` | Active customer Bearer session, CSRF checks, recovery grant cookie, and `{ newPassword }` | `204` after consuming the grant, revoking all sessions, and clearing the recovery and refresh cookies |
| `POST /auth/signin` | CSRF checks and `{ email, password }` | `200` with `{ accessToken, expiresIn: 900 }` and a refresh cookie |
| `POST /auth/refresh` | Refresh cookie and CSRF checks, with optional attempt and expected-session headers | `200` with `{ accessToken, expiresIn: 900 }`. A rotation or predecessor recovery sets the replacement cookie. A retry that already presents the successor keeps its cookie. |
| `POST /auth/logout` | Access Bearer token and CSRF checks | `204` after revoking the session identified by the JWT and clearing the cookie |
| `POST /auth/logout-all` | Access Bearer token and CSRF checks | `204` after revoking all sessions for the authenticated user and clearing the cookie |
| `GET /users/me` | Access Bearer token | `200` with `{ id, email, fullName, phone, role, plan }` |

OTP codes are six-character strings. Error bodies use `{ error: { code, message } }`. Use `400` for malformed input or invalid, expired, or reused OTPs, `401` for missing or invalid auth credentials, `403` for forbidden access or failed CSRF checks, and `429` with `Retry-After` for rate limits. Sign-in returns `INVALID_CREDENTIALS` for unknown email, wrong password, and suspended accounts. Sign-in is throttled after 10 failed attempts per account identifier or 100 per observed IP in a rolling hour. In hosted deployments that address can be a proxy address until ingress trust is verified. The rate limiter uses HMAC-keyed scopes in the existing `otp_rate_events` table, with separate budgets for sign-in and OTP operations. [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)

Over HTTPS, the backend uses the host-only `__Host-snyper_signup` and `__Host-snyper_refresh` cookies with `Secure`, `HttpOnly`, `SameSite=Lax`, and `Path=/`. Loopback HTTP development uses `snyper_signup` and `snyper_refresh`. Signup completion reads the signup cookie. Session refresh reads the refresh cookie. All cookie-setting and cookie-authenticated routes require `X-Snyper-Request: 1` and an exact allowed `Origin`. For local HTTP in development, `localhost` and `127.0.0.1` are accepted on the configured port. Each host keeps its own cookies. Auth and account responses use `Cache-Control: no-store`. [MDN cookie prefix rules](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#cookie_prefixes)

Signup and recovery enforce the eight-character minimum and existing strength rule, with an input ceiling of 256 UTF-16 code units. Signup accepts names up to 120 code units and ten-digit Indian mobile numbers. Public account fields cannot set roles or plans.

## Hosted administrator

In the hosted demo, set `NODE_ENV=production`, `APP_ORIGIN` to the public HTTPS frontend origin, and `ADMIN_ACCOUNT_ID` to the stable ID of the designated admin. A partial unique index enforces a single ADMIN. Public signup uses the database's USER default. Run the app with a restricted SQL login. Give the runtime the required user insert and update columns and exclude `role_code` from both grants. Grant reads of the current role and expected access to sessions. Keep migration and operator connections separate.

To create the first administrator directly in PostgreSQL, confirm the designated identity and email out of band. In a restricted local operator shell, set `ADMIN_IDENTITY_CONFIRMED=true`, `ADMIN_EMAIL`, `ADMIN_FULL_NAME`, and `ADMIN_PHONE` (10 Indian mobile digits). Supply `ADMIN_OPERATOR_DATABASE_URL` and a unique `ADMIN_INITIAL_PASSWORD` of 16–128 characters through the operator's secret manager. Run `npm run admin:provision -- --create`. The command creates the ADMIN account and FREE subscription together and prints the resulting `ADMIN_ACCOUNT_ID`. The operator confirmation supplies the verification timestamp. Website signup and email OTP are unnecessary for this mode. Existing accounts and the single-admin constraint prevent duplicate provisioning.

Sign in on `/login` with the designated administrator's email and password. `POST /auth/signin` issues the normal access token and refresh cookie and audits successful hosted admin sign-in. A valid admin `GET /users/me` response includes `adminAccess` and `developmentAdmin` capabilities for navigation. Existing admin records keep their account ID and password hash. Historical credential tables and audit events stay in PostgreSQL for migration compatibility.

From a restricted local shell, run `npm run admin:provision` with `ADMIN_OPERATOR_DATABASE_URL` and `ADMIN_ACCOUNT_ID` to assign the role to an existing verified account. To rotate the admin password, also supply a unique `ADMIN_ROTATION_PASSWORD` of 16–128 characters. Both operations revoke the account's prior sessions in the same transaction. Public email recovery applies to customer accounts.

Production checks the designated account, its current ADMIN role, active status, and hosted admin session on privileged requests. The session has an eight-hour absolute maximum and expires after 30 minutes without a deliberate privileged write. Passive market and setup polling does not renew it. Admin password failures are rate-limited by account and IP. The trusted same-origin proxy should set security headers and allow only the chart, font and media origins required by the deployed frontend. Use HTTPS, `frame-ancestors 'none'`, and a restrictive Content Security Policy validated against the real deployed assets.

Use **Dashboard → Users** to browse accounts and open an account card for its subscription history and recent activity. The restricted runtime SQL login needs read access to the listed account, subscription, and activity fields, permission to update subscription `ends_at` and `termination_reason`, and permission to insert revocation events into `activity_events`. Account provisioning continues to use the operator connection.

Wait draft preparation, review, publication, and clearing require verified Charts admin access. Pair status exposes only availability and an opaque signal ID until the account has explicitly unlocked that publication. Completed Find Setup checks deduct 3 global credits for FREE, STANDARD, and PREMIUM accounts — including no-setup results — while ADMIN checks and revisiting already-unlocked setups remain free. Private notes and drafts require verified admin access. Directional unlocks stay valid after plan expiry and can be used in the archive. Paid archive access also covers closed setups that the account did not unlock while live. Wait access ends when the published revision is removed or replaced.

## Admin account API

Run `npm run db:seed:dev` after migrations with `NODE_ENV=development` and the local Compose development database. It creates `admin@snyper.test` with the documented development password, an Argon2id hash, the ADMIN role, and a FREE subscription. Repeating the command preserves the fixture. It reports a conflict if an existing account at that email has a different role, status, or password. Admins sign in through `POST /auth/signin` and send the resulting Bearer token on admin requests. The API is mounted when a hosted admin identity is configured or when the bind address, app origin, and database meet the loopback development policy. The **Users** view uses the `adminAccess` capability. [OWASP access-control guidance](https://devguide.owasp.org/en/04-design/02-web-app-checklist/07-access-controls/)

| Method and path | Response |
| --- | --- |
| `GET /admin/dashboard` | `200` with `users` counts for `total`, `active`, and `suspended`, and `subscriptions` counts by effective FREE, STANDARD, and PREMIUM plan |
| `GET /admin/users` | `200` with account ID, `email`, `fullName`, `phone`, role, status, effective plan, and creation time. Optional `search` matches a case-insensitive substring of name or email. Optional `plan` filters by the current effective `FREE`, `STANDARD`, or `PREMIUM` plan. |
| `GET /admin/subscriptions` | `200` with grant ID, user ID, `user` contact details (`fullName`, `email`, `phone`), plan, start, effective end, scheduled end, termination reason, and creation time. Optional `userId` scopes grants to one account. |
| `GET /admin/activity` | `200` with event ID, kind, user or database actor, subject user ID, subscription ID when applicable, timestamp, and event details. `subject` contains `fullName`, `email`, and `phone`. `actor` contains `fullName` and `email`. Either object is `null` when there is no corresponding user. Optional `userId` selects activity for that subject, including naturally expired grants. |
| `POST /admin/subscriptions/:id/revoke` | Accepts `{ reason }` with 1–240 characters on one line. Returns `204` after closing the current paid grant and recording the actor and reason in the same transaction. |

Admin paths are relative to `/api/v1`. Lists accept one-based `page` and `limit` with defaults of `1` and `25` and a maximum limit of `100`. The envelope is `{ items, page, limit, hasMore }`, ordered by newest timestamp and then ID. Responses use `Cache-Control: no-store`. Invalid input returns `400`. Protected routes return `401` for invalid sessions and `403` for a signed-in account without the ADMIN role. Revocation returns `404` for an unknown grant and `409` for a grant outside its current paid term. Concurrent revocations commit one event. `/users/me` and entitlement checks see the new effective plan immediately.

Operators grant paid access directly in PostgreSQL. In one transaction, close any existing effective term, then insert the new STANDARD or PREMIUM grant with explicit scheduled and effective end times. The exclusion constraint enforces non-overlap. The admin API supports ending paid access through revocation. [PostgreSQL range constraints](https://www.postgresql.org/docs/17/rangetypes.html#RANGETYPES-CONSTRAINT)

The admin feed includes account creation, password resets, ADMIN role changes, paid assignments, expirations, and revocations. PostgreSQL triggers capture account creation and direct role and assignment changes, including the database login for new operator actions. The migration backfills recent creation and assignment events from existing rows. Activity displays natural expirations from the scheduled ends in subscription history. A periodic sweep purges stored events after 90 days, and the read query applies the same window to all displayed events. [PostgreSQL trigger functions](https://www.postgresql.org/docs/17/plpgsql-trigger.html)

The admin Sessions tab uses `GET /admin/sessions`, `POST /admin/sessions/:id/revoke`, and `POST /admin/sessions/revoke-others` under `/api/v1`. The list contains only the acting account's live sessions and shows the current session first. Individual and bulk revocations use same-origin request checks and commit audit activity in the same transaction. The existing logout endpoint signs out the current session. The static Vercel rewrite does not establish forwarding trust at Render, so location remains empty until an authenticated forwarding path is available and verified.

## Security controls

OTPs use a purpose-bound HMAC-SHA256 with a dedicated secret. Signup grants and refresh tokens use 32 cryptographically random bytes and are stored as SHA-256 hashes. Access JWTs use JOSE with HS256, a separate 32-byte signing key, `APP_ORIGIN` as issuer, `snyper-api` as audience, and `at+jwt` as token type. Verification checks the signature, required claims, 15-minute lifetime, subject UUID, and session UUID. Protected requests check the account and session in PostgreSQL. Request logs omit passwords, codes, tokens, cookies, and secrets. [JOSE claim verification](https://github.com/panva/jose/blob/main/docs/jwt/verify/interfaces/JWTVerifyOptions.md) · [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

## Entitlement contract

`GET /users/me` and `requireFeature(db, featureKey)` use the same PostgreSQL subscription lookup. A grant is effective from its start time up to its end time. A missing effective grant resolves to FREE. Expiry and revocation take effect on the next request, including requests that reuse the same access token.

Compose `requireSession` before `requireRole('ADMIN')` or `requireFeature(db, featureKey)`. The session check loads the current account role from PostgreSQL on each protected request. By default, active administrators have access to registered product features independently of their subscription. Creating a one-on-one consultation uses `allowAdminOverride: false` to require an enabled mapping for the current plan for every account. Consultation management separately requires `requireAdmin`. Unknown features return `403 FORBIDDEN` for every role. Missing or invalid sessions return `401 INVALID_SESSION`. Paid plans carry no administrative role. Resource ownership checks apply independently. [Consultation API](CONSULTATIONS.md) · [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

The account endpoint scopes its query to the authenticated user ID. When adding APIs for user-owned resources, include the authenticated owner ID alongside the resource ID in the database query. Register each approved feature and its explicit FREE, STANDARD, and PREMIUM mappings in the reviewed migration or seed for that product API.

The [calendar](CALENDAR.md) is the first registered product feature. After migration `0008`, run the reference seed to register `economic_calendar` and enable it for all three customer plans. Existing disabled mappings survive reseeding. Both list and detail routes require a current session followed by the feature guard, including on cached data. The event catalogue is shared across authorised accounts. No per-user data, credits or new token claims are involved.

### Co-pilot foundation

With `COPILOT_ENABLED=true`, `GET /api/v1/copilot/bootstrap` requires an active bearer session and the registered `ai_copilot` entitlement. The explicit initial mappings enable the feature for FREE, STANDARD and PREMIUM. The endpoint returns `{ plan, monthlyIncludedCredits, onboardingStatus, chatEnabled, chatAccess }` with `Cache-Control: no-store`. `plan` comes from the same effective account lookup as `/users/me`. Global credits live in `credit_events` (migration `0031_global_credits.sql`) and are readable by every authenticated user at `GET /api/v1/users/credits` (and `/api/v1/copilot/credits`): FREE accounts receive 20 credits valid for 7 days from `users.created_at` with no renewal after expiry, STANDARD receives 500 credits monthly (UTC), and PREMIUM receives 1,500 credits monthly (UTC). Completed Find Setup checks deduct 3 credits (including no-setup results) for FREE, STANDARD, and PREMIUM; completed Co-pilot replies deduct 1 credit; consultation requests deduct 100 credits (limited to 2 per UTC month, automatically refunded on rejection, cancellation, expiry, or `DID_NOT_TAKE_PLACE`, even if the original lot expired). Insufficient credits return `409 CREDITS_REQUIRED` with `"You don't have enough credits."` for consultations and never allow negative balances. Failed, cancelled, or unapproved requests do not deduct credits. The app assigns ownership from the authenticated session. Disable the integration with `COPILOT_ENABLED=false`.

Conversation creation reuses an owned, unnamed empty chat when available. History omits empty chats without carried context. The first accepted user message provides a short deterministic title in the existing turn transaction; older unnamed conversations show the same derived title. Explicitly renamed chats retain their names. This does not add any model call or alter credit usage.

`onboardingStatus` is `required`, `in_progress` or `complete`. `chatAccess` is `onboarding_required` until the user has a current completed profile, then `available` when chat is enabled or `unavailable` when it is disabled. The same session and feature guards apply to the profile operations below. Identity comes from the bearer session, including when a request contains a query string.

The web app requests `GET /onboarding/draft?flow=mentor` for the seven-question setup and sends `flow: "mentor"` on draft saves, completion and profile edits. The default questionnaire and write shape remain available to older clients. Both flows share the same consent, ownership, draft revision and completion gate. Existing drafts carry forward answers present in the shorter bank. Existing profiles retain chat access and can add the new language or coaching preferences from the profile screen. Chat uses a confirmed language preference as a default and follows an explicit language request in the conversation.

| Endpoint under `/api/v1/copilot` | Contract |
| --- | --- |
| `GET /onboarding/draft` | Current question bank, consent version, mentor-note availability and saved draft or `null`. Expired drafts are omitted. |
| `PUT /onboarding/draft` | Save partial eligible answers after explicit consent. Accepts current bank/consent versions, `{ revision, answers, step, consentAccepted: true }`. A first save uses `revision: null`. Hidden branch answers are removed. |
| `DELETE /onboarding/draft` | Discard the current draft by `revision`. Returns `204`. |
| `POST /onboarding/complete` | Accepts `{ revision, bankVersion, answers, noteConsent }`. Validates all reachable required answers, atomically creates the profile, and removes the draft. Returns `201`. |
| `GET /profile` and `PATCH /profile` | Reads the owned profile or replaces its answers using the profile revision and the same shape as completion. Changes invalidate any prior mentor note. |
| `DELETE /profile` | Takes the current revision. Deletes the profile, derived note and any remaining draft together. Returns `204` and bootstrap reports onboarding required again. |
| `GET /data-export` | Downloads the owner's profile, draft, chats, journal, saved coaching focus and report references as JSON. |
| `GET /credits` | Returns the current wallet and periods from the authenticated account's allowance and grant events. |
| `POST /support/check` | Screens the current message without reserving a credit or calling the provider. Optional owned `chatId` checks conversation-scoped safety continuity. Optional `establishConversation: true` can return a chat ID with a local urgent notice when chat access is available. Supply at most one option. |
| `GET /chats`, `POST /chats` | Lists owned conversations or creates one. A carryover request includes the source ID and exact preview revision. |
| `GET /chats/:chatId`, `PATCH /chats/:chatId`, `DELETE /chats/:chatId` | Reads, renames or deletes one owned conversation. |
| `GET /chats/:chatId/carryover-preview` | Previews the exact text and revision to confirm before carrying it into a new conversation. |
| `POST /chats/:chatId/turns` | Screens explicit urgent care and credentials locally, then queues an authenticated, profile-gated turn with a client request key and one credit hold. |
| `GET /turns/:turnId`, `GET /turns/:turnId/events`, `POST /turns/:turnId/cancel` | Reads, watches or stops an owned turn. The event stream uses bearer auth and supports reconnect with `Last-Event-ID`. Active events contain status and no draft text. |
| `POST /calculators/:calculator` | Runs a typed local calculator after onboarding. The numeric fields come from the user. |
| `GET /journal`, `POST /journal`, `DELETE /journal/:entryId`, `DELETE /journal` | Reads the owned journal, confirms one idempotent entry, removes an entry, or clears all owned journal rows with `{ confirm: true }`. |
| `GET /learning`, `PUT /learning`, `DELETE /learning` | Reads status, confirms a coaching focus, or clears the owned coaching preferences and consent. |
| `PATCH /learning/preferences`, `DELETE /learning/preferences/:field` | Confirms `{ consent: true, change }` for an allowlisted field, or removes that field from the owned record. Saving requires learning to be enabled. |
| `POST /reports/:messageId` | Shares the selected Co-pilot excerpt for up to seven days after explicit consent. |
| `POST /admin/credits/grants`, `GET /admin/review`, `GET /admin/review/:reportId` | Requires the existing admin role and session checks. Grants are idempotent and excerpt access creates an audit event. |

Revisions are opaque UUIDs. Edits and deletes with an old revision return `409 COPILOT_REVISION_CONFLICT`. Incomplete or ineligible submissions return `422`. The current questionnaire accepts adults living in India. Onboarding uses a separate versioned consent from account signup. Skipping setup does not create a draft or a profile. Drafts expire 30 days after the last save. Profile note generation requires both `COPILOT_PROFILE_NOTES_ENABLED=true` and separate user opt-in. The note request uses selected structured preferences and excludes account fields and free-text answers.

Reviewed assistant messages and terminal turn responses can include `presentation` with schema version 1. Older messages have a null presentation and render as Markdown. Active turn events carry neither an answer nor a presentation. The server builds numerical and source blocks from verified tools and limits model proposals to educational text and follow-up choices. Raw HTML or code supplied as a presentation is rejected. Choices submit a new user-visible conversation turn and never invoke privileged writes.

Version 1 also accepts the eight allowlisted calculator IDs `reward_risk`, `drawdown`, `size`, `expectancy`, `partial_exit`, `break_even`, `fee_pnl`, and `exposure`. Metric cells may have an optional `movement` for signed figures. The frontend validates reply blocks independently before display. It submits calculator inputs to the authenticated calculator API without creating a chat turn or spending credits. Deploy the updated reply parser before or with the backend.

Phase 2 adds server-authored `price_history`, `price_comparison`, and `sequence` blocks to version 1. A price history contains ordered closed-candle observations. A position comparison requires a compatible reported Spot entry and a fresh Binance Spot reference. A sequence contains reported trade milestones, a requested practice routine, or a modeled partial-exit breakdown. These types are assembled by application code. Model-authored optional presentations retain the existing allowlist and review gate.

Price history and entry comparisons may include an optional `language` value of `en`, `hi`, or `hinglish`. Saved replies without the field use the English labels. Reply copy identifies the market type and timestamp. The market provider is an internal implementation detail.

The `chart_navigation` block accepts an allowlisted Charts symbol, title and reply language. The server emits it for supported Spot setup requests. The frontend builds the local chart link from this data. The link selects the pair. Find Setup or an included analysis continues to use the existing Charts access rules. Opening the link neither checks for a setup through a mutation nor spends credits. Explicitly requested calendar time zones use the validated event field. Deploy the updated reply parser before enabling new block emission, or deploy the two applications together. The backend should accept support preflight options before an updated frontend sends them.

Coaching preferences cover language, trading markets, experience, and learning focus with confirmation time and provenance. The model can propose a bounded change, and the user confirms it in the reply before storage. Edits and deletion are owner-scoped and available from an in-reply management panel. Journal deletion affects journal rows. Previously saved conversation text can be removed using conversation deletion or full profile deletion. News and calendar research require the corresponding service to be enabled and the account's current feature entitlement.

Co-Pilot can analyze a supported Binance Spot pair using completed public candles, observed ranges, structure and volume. A current quote prefers a fresh validated public Binance WebSocket trade and can fall back to a separate fresh Binance REST trade. The economic calendar and configured official news are separate research sources under their existing access rules. External trades can be discussed using explicit user-supplied numbers and labelled market reference movement. Co-Pilot does not have exchange balances, fills, positions or trade history. The conversation worker retires Journal retrieval and journal actions. Watchlist is outside the structured intent and tool contract. Existing Journal APIs and historic exports remain available according to their existing policies.

Generated education is reviewed before publication. A rejected draft can be repaired once against the same facts and constraints. If the graph has verified response material, it can return that material directly. If there is no grounded response after review, the turn can end in `failed` with `OUTPUT_REVIEW`. Unapproved draft text is never published, and failed turns release the held credit.

The worker can use up to six recent preceding user turns from the same owned conversation to resolve a position clarification within two hours. Position details are attributed to the user. A closure, changed asset, or unrelated turn breaks continuity. Where available, a Futures query can read validated symbol-specific public Binance USDⓈ-M mark, index, reported funding rate, and open interest observations. A Futures clarification keeps the reported position facts separate from those public observations. No brokerage credentials, private endpoints, or account P&L are used. Historical review can show exit and later market movement supplied by the user, with figures kept on their reported bases.

The questionnaire follows the selected experience level and instrument. The version 1 draft and profile contracts accept the additive optional coaching choices. A deterministic version 1 teaching fingerprint projects validated, relevant facts from the current answers and preferences (with confirmed chat preferences taking precedence over onboarding answers for experience, language, and markets). Goals, challenges, and market preferences are included only when the user explicitly references them. Knowledge retrieval uses the normalized experience tier (`beginner`, `intermediate`, or `advanced`), and ambiguous short follow-ups fall back to the confirmed or onboarding chat language. Free text, capital ranges, and loss history are excluded from this projection. Revising the profile or changing a confirmed preference affects the next eligible reply.

Requests for admin or published trades exit before the research graph runs. A new setup request with a validated pair can return the local chart navigation action. Co-Pilot does not read admin-published setups or provide actionable tips, signals, entry, stop or target instructions.

The short-lived owner- and conversation-scoped safety marker stores a deadline without the user's disclosure. Pending follow-up notices bypass billing and generation. An explicit current safety update can resolve the marker. The marker expires after 30 minutes, is excluded from exports and carryover, and never becomes a coaching preference. Semantic urgent-care fallback releases any hold and redacts the disclosure in the stored transcript. Older care turns are excluded from new model context and carryover.

## Telegram setup alerts

The authenticated Telegram settings API uses the live account and session. Only accounts with an effective PREMIUM subscription can verify a private chat and separately opt in, including administrators. The challenge is bound to the originating session, and verification ceases when that session expires or is revoked. Telegram requests export neither chat IDs nor raw session IDs. An opaque session context prevents a stale browser action from applying to another sign-in. Chart links from the bot follow the existing setup check and access policy. [Telegram contracts and operations](TRADE_SETUPS.md#telegram-setup-alerts)

## Implementation and verification log

The backend uses domain modules under `src/modules/`. Auth endpoint registration is in `modules/auth/auth.routes.ts`, HTTP handlers are in `modules/auth/controllers/`, and logic and persistence are in `modules/auth/services/` and `modules/auth/repositories/`. The email module provides the Resend transport, and auth owns OTP formatting. `modules/subscriptions/subscription.repository.ts` provides the effective-plan query. Table definitions live in `src/db/schemas/` and seeders live in `src/db/seeds/`.

The architecture refactor passed type checking, the build, 10 app and configuration tests, and 29 PostgreSQL integration tests. Drizzle detected no schema drift. Checksums matched for all committed migration SQL, snapshots, and the journal. The normal migration command and two reference seed runs passed on disposable PostgreSQL. A compiled-server smoke test covered sign-in, refresh, account lookup, and logout. OTP email formatting and delivery IDs were verified with an in-memory transport.

Phase 0 documented the design and received approval to begin Phase 1.

### Phase 1 · Foundation

- The Express API runs on Node.js 24 and uses TypeScript and Drizzle with the PostgreSQL driver. `GET /health` checks database connectivity and returns `200` with `{"status":"ok"}` or `503` with `{"status":"unavailable"}`. Request logs contain a server-generated request ID, method, route pattern, status, and duration.
- `0000_foundation.sql` creates the role, plan, user, and subscription tables. `0001_subscription_overlap.sql` adds `btree_gist` and the per-user exclusion constraint. The setup workflow uses committed SQL with `db:migrate` and independent, rerunnable reference data with `db:seed`. See the [setup README](../README.md) for configuration names and commands.
- Verified locally on PostgreSQL 17 in Docker. `npm run typecheck`, `npm run build`, `npm test` (7 tests), and `npm run test:integration` (5 tests) passed. The CLI migration applied to the fresh disposable database and `db:seed` succeeded twice. The compiled server returned HTTP `200` from `/health` against PostgreSQL.
- Tests verify a fresh schema and seed, unchanged catalog values on reruns, duplicate email and phone rejection, paid expiry, adjacent subscription terms, rejection of overlapping grants including concurrent inserts, configuration validation, and request logging that excludes credentials and other request content.

### Phase 2 · Authentication

- Migration `0002_auth_challenges.sql` adds OTP challenges, hashed signup grants, and rolling rate-limit events. The backend serves signup, email verification, signup completion, and both password recovery routes. Signup persists the user, FREE subscription, and grant consumption together. Password reset persists the replacement Argon2id hash and OTP consumption together. Credential verification is available internally for Phase 3 signin.
- PostgreSQL transaction locks serialize OTP operations for the same email and purpose or source IP. Both purposes share the IP cap. Resending preserves failed-attempt counts. A periodic sweep purges credentials after the approved 24-hour retention and removes rate events only when they leave their rolling window. Configure a trusted proxy before deployment behind a reverse proxy so IP limits use the intended client address.
- Email delivery starts after the database transaction. The request returns a generic acknowledgement without waiting for the provider. Delivery is best-effort and a failed delivery invalidates its own challenge. Automated tests use an in-memory mailer. Live email delivery requires a test with the configured sender.
- Verified locally on PostgreSQL 17. Type checking, the production build, 8 app/configuration tests, and 12 PostgreSQL integration tests passed. The Drizzle CLI migration and seed passed on the disposable test service. The compiled backend returned `200` at `/health` and rejected a signup verification request without the required origin and header with `403`.
- Tests cover concurrent OTP verification and signup completion, grant email binding, replay and expiry, rate limits across resends, provider failure, cleanup, credential validation, and code-based password reset. Phase 3 adds public signin, session restoration and rotation contracts, logout, logout-all, authenticated account lookup, and atomic session revocation within password reset.

### Phase 3 · Sessions

- `0003_sessions.sql` adds the session table and its indexes. `src/modules/auth` implements sign-in, rotation, bearer middleware, and revocation. `src/modules/users` implements the account endpoint. Runtime configuration validates the required `ACCESS_TOKEN_SECRET` separately from `OTP_HMAC_SECRET`.
- PostgreSQL tests cover concurrent rotation, expired bearer tokens and sessions, suspended users, JWT validation, exact-origin and custom-header checks, sign-in limits, account lookup, per-session and cross-device logout, and the race between sign-in and password reset. A concurrent refresh and logout-all test verifies every resulting credential is rejected after revocation.
- Type checking, the production build, 8 app and configuration tests, and 20 PostgreSQL integration tests passed. The Drizzle CLI applied the migrations and seeded the disposable PostgreSQL service. The compiled backend passed health, sign-in, refresh, account lookup, and logout checks over loopback HTTP.
- The dependency audit reports four moderate findings in the Drizzle Kit development dependency chain. The production dependency audit reports zero findings.

### Phase 4 · Authorization

- Migration `0004_entitlements.sql` creates the feature and plan-mapping tables. The reference seed still supplies the two roles and three plans. Integration tests insert feature fixtures into isolated databases.
- `src/modules/auth` provides the role guard. `src/modules/entitlements` implements the plan-feature guard. `src/modules/subscriptions` shares the effective-plan SQL with account lookup. The existing `/users/me` response keeps its Phase 3 contract.
- Integration tests exercise the three-plan matrix, disabled and missing mappings, enforcement with the same token after role or mapping changes, account ownership, suspended accounts, future and expired grants, and immediate revocation with subscription history preserved.
- Type checking, the build, 8 app and configuration tests, and 25 PostgreSQL integration tests passed. The Drizzle CLI applied all five migrations to disposable PostgreSQL. Two seed runs yielded exactly two roles, three plans, and empty feature tables.

### Phase 5 · Admin

- `0005_activity_events.sql` adds the activity feed table, recent event backfill, and database triggers. `src/modules/admin` implements the dashboard, paginated reads, and transactional paid revocation. `db:seed:dev` provisions the shared local login through PostgreSQL.
- Tests cover ordinary sign-in for the seeded admin, idempotent seeding, the development runtime gate, live ADMIN checks, pagination, audit retention, rollback on failed audit writes, and concurrent revocation.
- Type checking, the build, 9 app and configuration tests, and 29 PostgreSQL integration tests passed. The migration and two development seed runs passed against local Compose PostgreSQL. The compiled backend accepted the seeded account on the standard sign-in route and served all four admin reads in development. Those reads returned `404` in production mode, and the development seed exited before connecting in production mode.

### Phase 6 · Frontend

- React uses the real API for sign-in, email-first signup, password recovery, session restoration, and both logout modes. Protected routes wait for session restoration. The current account, role and plan come from `/users/me`.
- The local admin account signs in through the same form. The ADMIN-only screen displays dashboard counts and paginated users, subscriptions, and activity. Paid revocation requires a reason and reloads the affected data. The backend checks authorization independently on every admin request.
- Profile and subscription screens display backend data. Market, trading, and other product modules still use preview data. The feature registry stays empty until product APIs and their plan mappings are approved.
- Frontend type checking and build passed, along with all 29 PostgreSQL integration tests. A Chrome smoke test at a 390-pixel viewport and at desktop size exercised signup, recovery, account and admin navigation, session restoration, concurrent refresh, paid revocation, and logout-all. Browser tests captured OTPs with a test mailer on disposable PostgreSQL. Live Resend delivery was outside this check.

## Delivery and approval

| Phase | Scope and acceptance criteria |
| --- | --- |
| 1 · Foundation | Under `snyper backend`, add the package manifest and lockfile, TypeScript and test configuration, local Docker PostgreSQL setup, environment validation and redacted request logging, a health endpoint, `src/db` schema and seed code, committed Drizzle migrations, and a setup README. Apply migrations to a fresh local database and rerun the seed twice with exactly USER, ADMIN, FREE, STANDARD, and PREMIUM catalog records. Verify duplicate emails and phone numbers fail, paid grants require expiry, overlapping subscriptions fail, and invalid configuration fails at startup. Run type checking, build, and tests. |
| 2 · Authentication | Build email-first signup, OTP delivery and verification, signup completion, credential verification, and the password recovery flow. Test expired and replayed credentials, resends and rate limits, duplicate and concurrent signup completion, atomic FREE assignment, and generic public responses. Complete recovery's session-revocation integration when sessions are added in Phase 3. |
| 3 · Sessions | Add access JWTs, refresh rotation, CSRF checks, logout, logout-all, and protected account lookup. Test concurrent refresh, reset/session races, revoked and expired sessions, suspended accounts, and missing or mismatched origins. |
| 4 · Authorization | Enforce ADMIN role, ownership, and approved binary plan mappings. Test the plan matrix, expiry and revocation fallback, missing mappings, and cross-user access. |
| 5 · Admin | Seed the local development admin, serve protected dashboard and list endpoints, revoke paid grants atomically with an audit event, and retain activity for 90 days. The hosted deployment checks the designated account and admin session on privileged account and Charts routes. |
| 6 · Frontend | Connect the approved forms and session flow. Verify in-memory Zustand state, reload restoration, single-flight refresh, and logout behavior. |
| 7 · Production readiness | Choose hosting and secret management, benchmark Argon2id, verify email and HTTPS setup, test backup and restore, and validate traffic and monitoring. The planning estimate is 1,000 registered users. Peak concurrency is unknown. |

Phase 1 depends on Node.js, Docker PostgreSQL, Express, TypeScript, Drizzle ORM and Drizzle Kit, and a local test harness. Generate and review migrations before applying them to local development or disposable test databases. Use an explicit seed that inserts missing catalog codes without modifying existing records.

Phase 1 scope ends at the foundation. Signup, email delivery, sessions, authorization, admin features, and frontend integration have separate approval gates. Live billing, numeric quotas, product telemetry, and production deployment are outside the foundation scope.
