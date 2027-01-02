# Contact email

The public contact page and assistant escalation use `POST /api/v1/contact`.
Signed-in Support uses `POST /api/v1/contact/requests`. Both accept JSON with `category`, `subject`, `message`,
and `source`. Public contact also requires `name` and `email`. Signed-in Support takes the name and email
from the authenticated account and ignores any identity fields supplied by the client. Source is a form label and carries no account
identity or privileges. The route uses the same allowed origins and
`X-Snyper-Request: 1` header as the sign-in API.

Set `CONTACT_EMAIL_TO` to the support inbox on the backend. Delivery uses the
existing `RESEND_API_KEY` and verified `AUTH_EMAIL_FROM` sender. The visitor's
validated email address or the signed-in account email becomes Reply-To. The message is delivered as plain text.
The recipient is set exclusively by backend configuration.

On provider acceptance, the API returns `202` with `{ "id": "<uuid>" }`. This
acknowledges submission to the email provider. Inbox delivery is tracked in
Resend. The API returns `400` for invalid fields, `403` for disallowed browser
origins, `413` for oversized bodies, `429` with Retry-After at the limit, `502`
if delivery could not be confirmed, and `503` when the inbox is unconfigured
or the Resend key is still the local setup placeholder. For unconfirmed
delivery, backend logs include the provider HTTP status when available.
The public endpoint has a rolling cap of 30 delivery attempts per ten minutes
per backend process, shared across callers and reset on restart.

Signed-in Support saves the subject, topic, message and timestamps in PostgreSQL
under the authenticated customer account before attempting delivery. The
history reflects whether provider acceptance was recorded. A failed or
interrupted delivery may appear as unconfirmed. Account deletion cascades
to these records. `GET /api/v1/contact/requests?page=1` returns the requesting
customer's own history as `{ items, hasMore }`, newest first, with 25 records per
page. Public and legacy email-only submissions have no account history.

Apply migration `0034_contact_request_history` and deploy the backend before
the updated frontend. Both authenticated operations require a customer session.
To confirm deployment configuration, submit a test message and check the inbox
and the Reply-To address. Reload Support to check that the request persists.
