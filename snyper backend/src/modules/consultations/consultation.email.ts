import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { consultationEmails } from '../../db/schemas/consultation-emails.schema.ts';
import { consultations } from '../../db/schemas/consultations.schema.ts';
import { AuthError } from '../auth/auth.errors.ts';
import type { EmailTransport } from '../email/email.transport.ts';
import { consultationNotificationEvents, consultationTimeZone } from './consultation.constants.ts';
import type { readAdminConsultation } from './consultation.repository.ts';

type RecordWithUser = NonNullable<Awaited<ReturnType<typeof readAdminConsultation>>>;
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeZone: consultationTimeZone });
const time = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: consultationTimeZone });
const escape = (value: string) => value.replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]!);

function message(from: string, record: RecordWithUser, event: typeof consultationEmails.$inferSelect.event) {
  const subjects = {
    SCHEDULED: 'Your Snyppr consultation is scheduled',
    REJECTED: 'An update on your Snyppr consultation request',
    CANCELLED: 'Your Snyppr consultation was cancelled',
    EXPIRED: 'Your Snyppr consultation request expired',
    COMPLETED: 'Your Snyppr consultation was completed',
    DID_NOT_TAKE_PLACE: 'An outcome for your Snyppr consultation',
    UNVERIFIED: 'Your Snyppr consultation was closed as unverified',
  };
  const subject = subjects[event];
  let schedule = '';
  if (record.startAt && record.endAt) {
    const startDate = date.format(record.startAt);
    const endDate = date.format(record.endAt);
    const endTime = startDate === endDate ? time.format(record.endAt) : `${endDate} at ${time.format(record.endAt)}`;
    schedule = `${startDate} · ${time.format(record.startAt)} to ${endTime} · ${record.durationMinutes} minutes · India Standard Time (${consultationTimeZone})`;
  }
  const paragraphs = [`Hi ${record.user.name},`];
  if (event === 'SCHEDULED') paragraphs.push('Your one-on-one consultation is confirmed.', schedule, 'Open Google Meet a few minutes before your consultation and check your microphone.');
  if (event === 'REJECTED') paragraphs.push('We were unable to schedule your consultation.', record.rejectionReason!);
  if (event === 'CANCELLED') paragraphs.push('Your scheduled consultation has been cancelled.', schedule, record.cancellationReason!);
  if (event === 'EXPIRED') paragraphs.push('Your request expired after 48 hours. You can submit a new request from Consultations if your plan includes consultations.');
  if (event === 'COMPLETED') paragraphs.push('The Snyppr team confirmed that your consultation took place.', schedule);
  if (event === 'DID_NOT_TAKE_PLACE') paragraphs.push('The Snyppr team recorded that your consultation did not take place.', schedule, record.didNotTakePlaceReason!);
  if (event === 'UNVERIFIED') paragraphs.push('The team was unable to verify the outcome of your consultation within the review window.', schedule);
  const link = event === 'SCHEDULED' ? record.meetingUrl : null;
  const html = `<div style="background:#f6f4fb;padding:24px 12px;font:16px/1.55 Arial,sans-serif;color:#181423"><div style="max-width:560px;margin:auto;background:#fff;border:1px solid #e9e3f2;border-radius:16px;padding:24px"><p style="margin:0;color:#5b2cb3;font-weight:bold">Snyppr</p><h1 style="font-size:24px;line-height:1.2">${subject}</h1>${paragraphs.map(paragraph => `<p style="white-space:pre-wrap;overflow-wrap:anywhere">${escape(paragraph)}</p>`).join('')}${link ? `<p><a href="${escape(link)}" style="display:inline-block;background:#5b2cb3;color:white;padding:11px 16px;border-radius:8px;text-decoration:none">Join on Google Meet</a></p>` : ''}</div></div>`;
  return { from, to: record.user.email, subject, text: [...paragraphs, ...(link ? [link] : []), 'Snyppr'].join('\n\n'), html };
}

export function createConsultationEmail(db: Database, transport: EmailTransport, from: string, reportFailure: () => void) {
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
      await transport.send(message(from, record, event), `consultation/${record.id}/${event}`);
    } catch {
      reportFailure();
      await db.update(consultationEmails).set({ failedAt: sql`statement_timestamp()` }).where(claimedAttempt);
      return;
    }
    await db.update(consultationEmails).set({ sentAt: sql`statement_timestamp()` }).where(claimedAttempt);
  };
}
