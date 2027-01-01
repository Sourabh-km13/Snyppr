# One-on-one consultations

Premium subscribers can request a private Google Meet through `/consultations`. Add an optional topic of up to 1,000 characters. The team chooses a time and emails the requester. Signed-in users can read their own open consultation and history after their subscription expires. The admin **Consultations** view at `/admin?view=consultations` requires the designated admin's hosted session described in [AUTH.md](AUTH.md). Selecting a name opens the account details available on the consultation record.

## Local setup and deployment

Use Node 24. From `snyper backend`, run `npm run db:migrate` followed by `npm run db:seed`. Run `npm run db:seed:dev` instead of the reference seed when local demo accounts are needed. Migration `0014_consultations.sql` registers `ONE_ON_ONE_CONSULTATION` and adds explicit mappings for any existing reference plans. The idempotent seed supplies the mappings on fresh databases. PREMIUM is enabled, FREE and STANDARD are disabled. Consultation creation requires an effective enabled plan even for an administrator. Other features retain their existing admin override policy.

Resend delivers notifications using the shared `AUTH_EMAIL_FROM` and `RESEND_API_KEY` configuration. The test suites use capture transports and require no email credentials.

After seeding local accounts, run `npm run db:seed:consultations` to populate the Awaiting scheduling, Upcoming, Awaiting outcome, and History views. The command requires the local Compose development database and the expected fixture accounts. It inserts each example once and skips conflicting rows. Seeded meetings use placeholder Meet URLs and dates relative to the first insertion. The seed creates zero email delivery records.

## Lifecycle and persistence

| Current status | Action | Result |
| --- | --- | --- |
| `REQUESTED` | Schedule a future time and provide a Google Meet link | `SCHEDULED` |
| `REQUESTED` | Admin declines with a reason | `REJECTED` |
| `REQUESTED` | 48 hours elapse from request creation | `EXPIRED` |
| `SCHEDULED` | Admin cancels before the scheduled end with a reason | `CANCELLED` |
| `SCHEDULED` | Meeting reaches its scheduled end | `AWAITING_OUTCOME` |
| `AWAITING_OUTCOME` | Admin confirms completion after checking with the host | `COMPLETED` |
| `AWAITING_OUTCOME` | Admin records that the meeting did not take place and supplies a reason | `DID_NOT_TAKE_PLACE` |
| `AWAITING_OUTCOME` | Review window closes 72 hours after the scheduled end | `UNVERIFIED` |

`consultations` stores the UUID, requester and most recent processing admin, status, optional topic, timestamps, duration, meeting link and decision reasons. PostgreSQL stores timestamps with timezone. API responses serialize dates as ISO 8601. Scheduling and display use Asia/Kolkata. Duration options are served by the summary API and are 15, 30, 45, 60 and 90 minutes. The backend calculates the end, including when a consultation spans midnight. The stored URL is the HTTPS `meet.google.com` meeting-code link with optional input query parameters and fragments removed.

The partial unique index allows one pending request or ongoing booking per user. Database time determines which requests have expired and which meetings have ended. The customer sees ended meetings under **Awaiting team review** in history and can request another consultation immediately when their plan permits it. Before inserting a request, the backend reconciles that customer's due transitions in the same transaction. Normal background maintenance reconciles due records in batches once per minute and creates notification intents for expiry and unverified outcomes.

The shared calendar excludes overlapping `SCHEDULED` intervals through the PostgreSQL GiST exclusion constraint on `[start_at, end_at)`. API scheduling takes a transaction-scoped calendar lock before checking availability. Concurrent bookings for the same interval produce one booking and one HTTP 409 conflict. Adjacent intervals can share a boundary. Reads apply the deadlines before selecting and paginating queues. Admin writes lock the consultation and check its status and deadlines again against database time. A completion or missed-meeting decision stores the deciding admin and the decision timestamp. The host verifies that the meeting took place before the admin confirms completion.

Apply migration `0028_consultation_deadlines.sql` with the matching API and frontend release. It moves previously ended scheduled meetings into Awaiting outcome and sets their review deadline to 72 hours after migration. Outstanding requests retain their original creation times.

## Future billing

This release has no payment or credit deduction. A future release should use one Snyppr-managed Google Meet space per booking and require evidence that the identified host and customer were present together. Meet join and leave timestamps can establish overlap for identified participants. A scheduled end, a clicked join link, missing records, or unverified identities provide insufficient attendance evidence. An eligible charge also requires the customer's prior agreement to the price and an admin completion decision. Charge at most once per booking. Expired, cancelled, missed and unverified outcomes are ineligible. [Google Meet participant records](https://developers.google.com/workspace/meet/api/guides/participants)

## API

All paths below are relative to `/api/v1`. Endpoints require a current Bearer session and return `Cache-Control: no-store`. Administrative endpoints require the current elevated admin session. Errors use `{ error: { code, message } }`. Reads for an unknown or other user's consultation return 404. Invalid input returns 400, insufficient privileges or entitlement returns 403, and duplicate requests, meeting conflicts, stale transitions, and early completion return 409.

| Method and path | Details |
| --- | --- |
| `POST /consultations` | Accepts `{ userNote?: string }`. Returns `201` and `{ consultation }`. |
| `GET /consultations` | Paginated history with `{ items, page, limit, hasMore, active, eligible, timeZone, serverTime }`. Includes ended meetings awaiting review. `active` is the caller's pending request or ongoing booking, or `null`. `serverTime` supplies the database clock when `active` is present. Supports `page`, `limit`, and `sort`. |
| `GET /consultations/:id` | Returns `{ consultation }` for the owner. The join URL is included for a scheduled consultation. |
| `GET /consultations/notifications` | Returns `{ items, unreadCount, hasMore }` for the owner, including after subscription expiry. Supports `page`, `limit`, and `unread=true`. Events include scheduling, decline, cancellation, expiry, and all recorded outcomes. |
| `POST /consultations/notifications/:id/:event/read` | Marks an owned event as read. `id` is the consultation UUID and `event` is `SCHEDULED`, `REJECTED`, `CANCELLED`, `EXPIRED`, `COMPLETED`, `DID_NOT_TAKE_PLACE`, or `UNVERIFIED`. Returns 204, including on repeat requests, or 404 for an unavailable event. |
| `POST /consultations/notifications/read-all` | Marks all currently visible-to-the-owner events as read and returns 204. |
| `GET /admin/consultations` | Returns `{ items, page, limit, hasMore }`. Supports `section` (`requested`, `upcoming`, `awaiting`, `history`), `status`, case-insensitive `search` by name or email, `sort` (`newest`, `oldest`), and optional timestamp bounds `from` (inclusive) and `to` (exclusive). Requested rows use their creation time as the date filter. Other rows use the meeting start where available. The default admin view is Awaiting scheduling. The `requested` queue always sorts by oldest creation time and `awaiting` by oldest end time. Other sections accept the requested sort direction. |
| `GET /admin/consultations/summary` | Returns `{ counts, durations, timeZone }`. |
| `GET /admin/consultations/calendar` | Returns `{ meetings }` with summary information for intervals intersecting the supplied `from` and `to` instants. The range can cover up to 42 days. |
| `GET /admin/consultations/:id` | Returns `{ consultation }` with the account name, email, and currently effective plan. |
| `PATCH /admin/consultations/:id/schedule` | Accepts `{ startAt, durationMinutes, meetingUrl }`. Supply an ISO 8601 timestamp with an explicit timezone offset or `Z`. |
| `PATCH /admin/consultations/:id/reject` and `/cancel` | Accept `{ reason }`, 1 to 500 characters after trimming. |
| `PATCH /admin/consultations/:id/complete` | Confirms host-verified completion within the outcome review window. |
| `PATCH /admin/consultations/:id/did-not-take-place` | Records a missed meeting within the outcome review window. Requires `{ reason }` with 1 to 500 characters after trimming. |
| `POST /admin/consultations/:id/retry-email` | Retries the pending or failed notification for the current status. |

Pagination is one-based, defaults to 25 results per page, and accepts a maximum limit of 100. Admin writes return `{ consultation }`, including notification status when applicable. A pending request includes `requestExpiresAt` and a scheduled or awaiting meeting includes `outcomeDueAt`. Admin records include `adminId` and a database `serverTime`. The frontend refreshes admin views every 30 seconds and on focus. The customer list refreshes on focus, every 60 seconds while visible, and at the active request or booking deadline.

## Notification delivery

Consultation emails include a branded HTML layout and a plain-text version. The logo and Consultations link use the configured frontend `APP_ORIGIN`. The written Snyppr name remains visible if the reader blocks images. Confirmations show the meeting date, time in IST, duration, and a Google Meet button. Cancellations and other decisions include the recorded reason when available.

The in-app Notifications page derives events from committed consultation updates, including existing consultation history. Read receipts are stored separately from email delivery. Unread counts and reads are scoped to the signed-in owner. The page refreshes on focus and every 30 seconds while visible.

Scheduling, decline, cancellation, expiry, and outcome decisions write notification intent to `consultation_emails` in the same transaction as the status update. The provider call takes place after commit. The row records attempt count, last attempted timestamp, and the latest failure or provider acceptance. A failed send leaves the consultation decision committed. The admin can retry delivery from the consultation view. A claim prevents simultaneous retry calls. An interrupted claim becomes eligible for another attempt after two minutes. Retries use the same Resend idempotency key per consultation event, limited by the provider's retention window. Acceptance by the provider is recorded as `sent` and the app does not track inbox placement. Maintenance sends pending expiry and unverified notifications, including interrupted attempts. The admin can retry a failed email for the current status. In-app events remain available even if email delivery fails.
