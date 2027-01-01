import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { consultationEmails } from '../../db/schemas/consultation-emails.schema.ts';
import { consultations } from '../../db/schemas/consultations.schema.ts';
import { AuthError } from '../auth/auth.errors.ts';
import { emailBrandHeader, escapeEmailHtml as escape } from '../email/email-branding.ts';
import type { EmailTransport } from '../email/email.transport.ts';
import { consultationNotificationEvents, consultationTimeZone } from './consultation.constants.ts';
import type { readAdminConsultation } from './consultation.repository.ts';

type RecordWithUser = NonNullable<Awaited<ReturnType<typeof readAdminConsultation>>>;
type EmailEvent = typeof consultationEmails.$inferSelect.event;
export type ConsultationEmailOptions = { from: string; origin: string };
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeZone: consultationTimeZone });
const time = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: consultationTimeZone });

export function consultationMessage({ from, origin }: ConsultationEmailOptions, record: RecordWithUser, event: EmailEvent) {
  const consultationsUrl = new URL('/consultations', origin).href;
  const content: Record<EmailEvent, { title: string; description: string; reason?: string | null }> = {
    SCHEDULED: { title: 'Your consultation is confirmed', description: 'Your one-on-one consultation with Snyppr is booked. Join a few minutes early to check your microphone.' },
    REJECTED: { title: 'We couldn’t schedule your consultation', description: 'We’ve closed this request. You can submit a new request when you’re eligible.', reason: record.rejectionReason },
    CANCELLED: { title: 'Your consultation was cancelled', description: 'Your scheduled Snyppr meeting has been cancelled. You can check your history or request another session in Consultations.', reason: record.cancellationReason },
    EXPIRED: { title: 'Your consultation request expired', description: 'Your request was open for 48 hours without a confirmed meeting. You can submit a new request when you’re eligible.' },
    COMPLETED: { title: 'Your consultation is complete', description: 'The Snyppr team confirmed that your consultation took place. Thanks for meeting with us.' },
    DID_NOT_TAKE_PLACE: { title: 'Your consultation didn’t take place', description: 'The Snyppr team reviewed the booking and closed it as a missed meeting.', reason: record.didNotTakePlaceReason },
    UNVERIFIED: { title: 'Your consultation review window closed', description: 'The Snyppr team could not confirm whether your meeting took place within the review window. You can see the outcome in your consultation history.' },
  };
  const { title, description, reason } = content[event];
  const subject = `Snyppr | ${title}`;
  const details: Array<[string, string]> = [];
  if (record.startAt && record.endAt) {
    const startDate = date.format(record.startAt);
    const endDate = date.format(record.endAt);
    const starts = time.format(record.startAt);
    const ends = time.format(record.endAt);
    if (startDate === endDate) details.push(['Date', startDate], ['Time', `${starts} to ${ends}`]);
    else details.push(['Starts', `${startDate} at ${starts}`], ['Ends', `${endDate} at ${ends}`]);
    details.push(['Time zone', 'India Standard Time (IST)']);
    if (record.durationMinutes) details.push(['Duration', `${record.durationMinutes} minutes`]);
  }
  const link = event === 'SCHEDULED' ? record.meetingUrl : null;
  const greeting = `Hi ${record.user.name},`;
  const text = [title, greeting, description,
    ...(details.length ? [details.map(([label, value]) => `${label}: ${value}`).join('\n')] : []),
    ...(reason ? [`Reason: ${reason}`] : []),
    ...(link ? [`Join on Google Meet: ${link}`] : []),
    `View consultations: ${consultationsUrl}`, 'The Snyppr team',
  ].join('\n\n');
  const html = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f5f3;color:#212322;font:16px/1.55 Arial,sans-serif">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #d8d9d6;border-radius:16px">
      <tr><td style="padding:24px;font:16px/1.55 Arial,sans-serif;color:#212322">
        ${emailBrandHeader(origin, 'Snyppr')}
        <h1 style="margin:0 0 16px;font-size:26px;line-height:1.2">${escape(title)}</h1>
        <p style="margin:0 0 12px;overflow-wrap:anywhere">${escape(greeting)}</p>
        <p style="margin:0 0 20px">${escape(description)}</p>
        ${details.length ? `<div style="background:#f5f5f3;border:1px solid #d8d9d6;border-radius:10px;padding:12px 16px;margin:0 0 20px">
          ${details.map(([label, value]) => `<p style="margin:4px 0"><strong>${label}</strong><br>${escape(value)}</p>`).join('')}
        </div>` : ''}
        ${reason ? `<p style="margin:0 0 20px;overflow-wrap:anywhere"><strong>Reason</strong><br>${escape(reason).replace(/\r?\n/g, '<br>')}</p>` : ''}
        ${link ? `<p style="margin:0 0 16px"><a href="${escape(link)}" style="display:inline-block;background:#6936bc;color:#fff;border:1px solid #6936bc;padding:10px 16px;border-radius:8px;font-weight:bold;text-decoration:none">Join on Google Meet</a></p>` : ''}
        <p style="margin:0 0 24px"><a href="${escape(consultationsUrl)}" style="color:#6936bc;font-weight:bold;text-decoration:underline">View consultations</a></p>
        <p style="margin:0;padding-top:16px;border-top:1px solid #d8d9d6;color:#5c605e;font-size:14px">The Snyppr team</p>
      </td></tr>
    </table>
  </td></tr>
</table>`;
  return { from, to: record.user.email, subject, text, html };
}

export function createConsultationEmail(db: Database, transport: EmailTransport, email: ConsultationEmailOptions, reportFailure: () => void) {
  return async function deliver(record: RecordWithUser, retry = false) {
    const event = consultationNotificationEvents.find(candidate => candidate === record.status);
    if (!event) {
      throw new AuthError(409, 'EMAIL_UNAVAILABLE', 'There is no notification to send for this status.');
    }
    const key = and(eq(consultationEmails.consultationId, record.id), eq(consultationEmails.event, event));
    const [claim] = await db.update(consultationEmails).set({ attempts: sql`${consultationEmails.attempts} + 1`,
      attemptedAt: sql`statement_timestamp()`, failedAt: null }).where(and(
      key, isNull(consultationEmails.sentAt),
      or(isNull(consultationEmails.attemptedAt), sql`${consultationEmails.failedAt} IS NOT NULL`,
        sql`${consultationEmails.attemptedAt} < statement_timestamp() - interval '2 minutes'`),
      sql`EXISTS (SELECT 1 FROM ${consultations} WHERE ${consultations.id} = ${record.id} AND ${consultations.status} = ${event})`,
    )).returning({ attempt: consultationEmails.attempts });
    if (!claim) {
      if (retry) throw new AuthError(409, 'EMAIL_UNAVAILABLE', 'The notification was already sent, is being sent, or is no longer current.');
      return;
    }
    const claimedAttempt = and(key, eq(consultationEmails.attempts, claim.attempt));
    try {
      await transport.send(consultationMessage(email, record, event), `consultation/${record.id}/${event}`);
    } catch {
      reportFailure();
      await db.update(consultationEmails).set({ failedAt: sql`statement_timestamp()` }).where(claimedAttempt);
      return;
    }
    await db.update(consultationEmails).set({ sentAt: sql`statement_timestamp()` }).where(claimedAttempt);
  };
}
