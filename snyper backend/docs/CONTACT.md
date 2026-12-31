# Contact email

The public contact page, signed-in Support form, and assistant escalation use
`POST /api/v1/contact`. The route accepts JSON with `name`, `email`, `category`,
`subject`, `message`, and `source`. Source is a form label and carries no account
identity or privileges. The route uses the same allowed origins and
`X-Snyper-Request: 1` header as the sign-in API.

Set `CONTACT_EMAIL_TO` to the support inbox on the backend. Delivery uses the
existing `RESEND_API_KEY` and verified `AUTH_EMAIL_FROM` sender. The visitor's
validated email address becomes Reply-To. The message is delivered as plain text.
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

The backend does not persist messages in PostgreSQL. The in-app history holds
successful requests for the current browser session and clears on reload.
To confirm deployment configuration, submit a test message and check the inbox
and the Reply-To address.
