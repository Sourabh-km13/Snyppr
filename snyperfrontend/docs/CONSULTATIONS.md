# Consultation screens

Free, Standard, and Premium subscribers can open **Consultation** directly from workspace navigation. Free and Standard users without an open consultation see the same upgrade links to subscription plans and Snyper support. Booking requires an active Premium subscription. Customers can still read their own consultations after their plan changes. Meeting times use India Standard Time.

Open **Notifications** from the account menu for scheduling, rejection, and cancellation updates. The page refreshes while open. Opening an update marks it as read, and you can also mark individual updates or the entire feed as read from the list. Read status follows your account across sessions.

In **Administration**, select **Consultations** just below the heading to process the Requested, Upcoming, Awaiting completion, and History queues. The calendar sits beside the queue on wide screens and below it on smaller screens. It supports month, week, and day views. Select an occupied slot or a name in the queue to view its consultation and account details. Development admins can switch to **Users** for interactive account and plan charts, subscriptions, and audit activity. Account results stay fresh for 30 seconds after a fetch. The scheduling dialog shows the calculated end time and the occupied intervals needed to check the proposed booking. After the meeting ends, explicitly confirm completion or cancel with a reason to allow the user to submit another request.

If a consultation page fails to load, use **Reload page**. If a data request fails, use **Try again** in the affected section. History pagination keeps its navigation available during a slow or failed request. Failed submissions preserve the information entered in the form.

Run `npm run test:consultations`, `npm run typecheck`, and `npm run build`. See the [consultation backend contract](../../snyper%20backend/docs/CONSULTATIONS.md) for migration, entitlements, API responses, and notification retry behavior.
