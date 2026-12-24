# One-on-one consultations

Premium subscribers can request a private Google Meet through `/consultations`. Add an optional topic of up to 1,000 characters. The team chooses a time and emails the requester. Signed-in users can read their own open consultation and history after their subscription expires. `/admin/consultations` requires the designated admin's hosted session described in [AUTH.md](AUTH.md). Selecting a name opens the account details available on the consultation record.

## Local setup and deployment

Use Node 24. From `snyper backend`, run `npm run db:migrate` followed by `npm run db:seed`. Run `npm run db:seed:dev` instead of the reference seed when local demo accounts are needed. Migration `0014_consultations.sql` registers `ONE_ON_ONE_CONSULTATION` and adds explicit mappings for any existing reference plans. The idempotent seed supplies the mappings on fresh databases. PREMIUM is enabled, FREE and STANDARD are disabled. Consultation creation requires an effective enabled plan even for an administrator. Other features retain their existing admin override policy.

Notifications use the existing `AUTH_EMAIL_FROM` and `RESEND_API_KEY` configuration by default. The existing explicit Gmail configuration also delivers consultation emails. There are no new environment variables. The test suites use capture transports and require no email credentials.

After seeding local accounts, run `npm run db:seed:consultations` to populate the Requested, Upcoming, Awaiting completion, and History views. The command requires the local Compose development database and the expected fixture accounts. It inserts each example once and skips conflicting rows. Seeded meetings use placeholder Meet URLs and dates relative to the first insertion. The seed creates zero email delivery records.

## Lifecycle and persistence

| Current status | Action | Result |
| --- | --- | --- |
| `REQUESTED` | Schedule a future time and provide a Google Meet link | `SCHEDULED` |
| `REQUESTED` | Reject with a reason | `REJECTED` |
| `SCHEDULED` | Confirm completion once the meeting has ended | `COMPLETED` |
| `SCHEDULED` | Cancel with a reason | `CANCELLED` |

`consultations` stores the UUID, requester and most recent processing admin, status, optional topic, timestamps, duration, meeting link and decision reasons. PostgreSQL stores timestamps with timezone. API responses serialize dates as ISO 8601. Scheduling and display use Asia/Kolkata. Duration options are served by the summary API and are 15, 30, 45, 60 and 90 minutes. The backend calculates the end, including when a consultation spans midnight. The stored URL is the HTTPS `meet.google.com` meeting-code link with optional input query parameters and fragments removed.

Requested and scheduled rows count as unresolved. The partial unique index allows one unresolved consultation per user. The shared calendar excludes overlapping `SCHEDULED` intervals through the PostgreSQL GiST exclusion constraint on `[start_at, end_at)`. API scheduling takes a transaction-scoped calendar lock before checking availability so simultaneous requests for the same slot return one booking and one HTTP 409 conflict. Adjacent intervals can share a boundary. Updates are conditional on the previous status, and completion also checks the database timestamp against the scheduled end. `SCHEDULED` meetings that have passed their end are displayed as Awaiting completion. They still block a new request until an administrator completes or cancels them. History contains terminal decisions. Calendar results include scheduled and completed intervals. Completed meetings do not block availability.

## API

All paths below are relative to `/api/v1`. Endpoints require a current Bearer session and return `Cache-Control: no-store`. Administrative endpoints require the current elevated admin session. Errors use `{ error: { code, message } }`. Reads for an unknown or other user's consultation return 404. Invalid input returns 400, insufficient privileges or entitlement returns 403, and duplicate requests, meeting conflicts, stale transitions, and early completion return 409.

| Method and path | Details |
| --- | --- |
| `POST /consultations` | Accepts `{ userNote?: string }`. Returns `201` and `{ consultation }`. |
| `GET /consultations` | Paginated terminal history with `{ items, page, limit, hasMore, active, eligible, timeZone }`. `active` is the caller's unresolved consultation or `null`. Supports `page`, `limit`, and `sort`. |
| `GET /consultations/:id` | Returns `{ consultation }` for the owner. The join URL is included for a scheduled consultation. |
| `GET /consultations/notifications` | Returns `{ items, unreadCount, hasMore }` for the owner, including after subscription expiry. Supports `page`, `limit`, and `unread=true`. Events come from the scheduled, rejected, and cancelled timestamps on the consultation. |
| `POST /consultations/notifications/:id/:event/read` | Marks an owned event as read. `id` is the consultation UUID and `event` is `SCHEDULED`, `REJECTED`, or `CANCELLED`. Returns 204, including on repeat requests, or 404 for an unavailable event. |
| `POST /consultations/notifications/read-all` | Marks all currently visible-to-the-owner events as read and returns 204. |
| `GET /admin/consultations` | Returns `{ items, page, limit, hasMore }`. Supports `section` (`requested`, `upcoming`, `awaiting`, `history`), `status`, case-insensitive `search` by name or email, `sort` (`newest`, `oldest`), and optional timestamp bounds `from` (inclusive) and `to` (exclusive). Requested rows use their creation time as the date filter. Other rows use the meeting start where available. Requested and history rows sort by creation time. Upcoming and awaiting rows sort by meeting time. |
| `GET /admin/consultations/summary` | Returns `{ counts, durations, timeZone }`. |
| `GET /admin/consultations/calendar` | Returns `{ meetings }` with summary information for intervals intersecting the supplied `from` and `to` instants. The range can cover up to 42 days. |
| `GET /admin/consultations/:id` | Returns `{ consultation }` with the account name, email, and currently effective plan. |
| `PATCH /admin/consultations/:id/schedule` | Accepts `{ startAt, durationMinutes, meetingUrl }`. Supply an ISO 8601 timestamp with an explicit timezone offset or `Z`. |
| `PATCH /admin/consultations/:id/reject` and `/cancel` | Accept `{ reason }`, 1 to 500 characters after trimming. |
| `PATCH /admin/consultations/:id/complete` | Explicitly confirms completion after the scheduled end. |
| `POST /admin/consultations/:id/retry-email` | Retries the pending or failed notification for the current status. |

Pagination is one-based, defaults to 25 results per page, and accepts a maximum limit of 100. Admin writes return `{ consultation }`, including notification status when applicable. The frontend refreshes active admin views at 30-second intervals and on focus. Customer lists refresh on focus and poll at 60-second intervals while the request is under review.

## Notification delivery

The in-app Notifications page derives events from committed consultation updates, including existing consultation history. Read receipts are stored separately from email delivery. Unread counts and reads are scoped to the signed-in owner. The page refreshes on focus and every 30 seconds while visible.

Scheduling, rejection, and cancellation write notification intent to `consultation_emails` in the same transaction as the status update. The provider call takes place after commit. The row records attempt count, last attempted timestamp, and the latest failure or provider acceptance. A failed send leaves the consultation decision committed. The admin can retry delivery from the consultation view. A claim prevents simultaneous retry calls. An interrupted claim becomes eligible for another attempt after two minutes. Retries use the same Resend idempotency key per consultation event, limited by the provider's retention window. The Gmail transport has no provider idempotency, so an interrupted send with an unknown result can deliver twice after a retry. Acceptance by the provider is recorded as `sent` and the app does not track inbox placement. No background worker scans for retries.
