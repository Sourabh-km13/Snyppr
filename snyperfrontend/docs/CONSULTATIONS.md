# Consultation screens

Explorer, Edge, and Elite subscribers can open **Consultation** directly from workspace navigation. Explorer and Edge users without an open consultation see the same upgrade links to subscription plans and Snyper support. Booking requires an active Elite subscription. Customers can still read their own consultations after their plan changes. Meeting times use India Standard Time.

Open **Notifications** from the account menu for scheduling, rejection, and cancellation updates. The page refreshes while open. Opening an update marks it as read, and you can also mark individual updates or the entire feed as read from the list. Read status follows your account across sessions.

The customer booking page centers the booking and history sections in a column up to 776 pixels wide. The page background is black, and the cards use the workspace palette for the selected theme.

In the admin **Dashboard**, select **Consultations** to process the Requested, Upcoming, Awaiting completion, and History queues. Use the date pickers and Sort menu, then select **Apply filters**. The meeting calendar sits beside the queue on wide screens and below it on smaller screens. It supports month, week, and day views. Dates with scheduled meetings are purple, and today is blue. If today has a scheduled meeting, its meeting card keeps the purple accent. Select a meeting or a name in the queue to view its consultation and account details. Opening the customer booking page at `/consultations` as an admin returns you to `/admin`.

Admins can switch to **Users** for interactive account and plan charts, subscriptions, and audit activity. The view transition follows the device's reduced-motion preference. Account results stay fresh for 30 seconds after a fetch. In the scheduling dialog, select a meeting date to check the calculated end time and occupied intervals. After the meeting ends, explicitly confirm completion or cancel with a reason to allow the user to submit another request.

The admin dashboard uses the workspace's near-black background in dark mode across both views. The consultation queue tabs appear directly below the dashboard toolbar.

Use the arrow keys to move between account and queue tabs, then press Enter or Space to select one. Calendar views and meeting duration are radio groups and follow arrow-key selection. Returning to either admin view restores its previously selected filters and inputs. Consultation changes show a shared notification after the server responds. If the consultation was saved and its email failed or remains pending, the notification reports both outcomes. [Motion and feedback](motion-design-system.md)

If a consultation page fails to load, use **Reload page**. If a data request fails, use **Try again** in the affected section. History pagination keeps its navigation available during a slow or failed request. Failed submissions preserve the information entered in the form.

Run `npm run test:consultations`, `npm run typecheck`, and `npm run build`. See the [consultation backend contract](../../snyper%20backend/docs/CONSULTATIONS.md) for migration, entitlements, API responses, and notification retry behavior.
