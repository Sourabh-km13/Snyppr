import { useState, type FormEvent } from 'react';
import { localDay, plusDays } from '../calendar/calendar-model';
import { Button } from '@/components/workspace-ui/button';
import { DialogHeading } from '@/components/workspace-ui/dialog';
import { AnimatedTabs } from '@/components/motion/AnimatedTabs';
import { AnimatedContent } from '@/components/motion/AnimatedContent';
import type { AdminConsultation, ConsultationSummary, Decision } from './consultation-api';
import { useMeetingCalendar } from './ConsultationCalendar';
import { ConsultationDatePicker } from './ConsultationDatePicker';
import { ConsultationError } from './ConsultationUI';
import { dayWindow, meetingDate, meetingEnd, meetingInstant, meetingTime, meetingTimes, overlaps } from './consultation-time';

const labels: Record<Decision, string> = { schedule: 'Schedule consultation', reject: 'Decline request', cancel: 'Cancel consultation', complete: 'Confirm completed', 'did-not-take-place': 'Mark did not take place', 'retry-email': 'Retry notification' };
const descriptions: Record<Decision, string> = {
  schedule: 'Choose a time in India Standard Time and add the Google Meet link.',
  reject: 'The requester will receive an email with your reason.',
  cancel: 'The calendar will release this time and the requester will receive your reason.',
  complete: 'Confirm completion after the host verifies that the session took place. The customer will receive the outcome.',
  'did-not-take-place': 'The customer will receive the outcome and your reason.',
  'retry-email': 'Try delivering the notification for the current consultation status again.',
};

export function ConsultationAction({ account, record, action, summary, close, save, pending, error, open }: {
  account: string | undefined; record: AdminConsultation; action: Decision; summary: ConsultationSummary;
  close: () => void; save: (body: object) => void; pending: boolean; error: Error | null; open: boolean;
}) {
  const zone = summary.timeZone;
  const today = localDay(Date.now(), zone);
  const [day, setDay] = useState(today);
  const [time, setTime] = useState('');
  const [duration, setDuration] = useState(() => summary.durations.includes(30) ? 30 : summary.durations[0]!);
  const [url, setUrl] = useState('');
  const [reason, setReason] = useState('');
  const scheduling = action === 'schedule';
  const requiresReason = action === 'reject' || action === 'cancel' || action === 'did-not-take-place';
  const start = time && day ? meetingInstant(day, time) : '';
  const end = start ? meetingEnd(start, duration) : null;
  const endDay = end && Number.isFinite(+end) ? localDay(+end, zone) : day;
  const window = dayWindow(day || today);
  const availability = useMeetingCalendar(account, window.from, endDay > day ? meetingInstant(plusDays(endDay, 1)) : window.to, open && scheduling && Boolean(day));
  const occupied = (availability.data?.meetings ?? []).filter(meeting => meeting.status === 'SCHEDULED');
  const conflict = end && occupied.some(meeting => overlaps(Date.parse(start), +end, meeting));
  const future = start && Date.parse(start) > Date.now();
  const valid = !scheduling || Boolean(future && end && !conflict && availability.isSuccess && url.trim());
  const availabilityText = availability.isError ? 'Availability could not be checked.' : availability.isPending && day ? 'Checking availability…'
    : !start ? 'Availability appears after you select a start time.' : !future ? 'Choose a start time in the future.'
      : conflict ? 'This interval overlaps an existing meeting.' : 'This interval is available.';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !valid || (requiresReason && !reason.trim())) return;
    save(scheduling ? { startAt: start, durationMinutes: duration, meetingUrl: url.trim() }
      : requiresReason ? { reason: reason.trim() } : {});
  }
  return <>
    <DialogHeading title={labels[action]} description={descriptions[action]} busy={pending} focusOnMount />
    <div className="consult-dialog-account"><strong>{record.user.name}</strong><span>{record.user.email} · {record.user.plan}</span>
      {record.userNote && <p>{record.userNote}</p>}
    </div>
    <form className="consult-form" onSubmit={submit} aria-busy={pending}>
      {scheduling && <>
        <div className="consult-field-grid"><ConsultationDatePicker label="Meeting date" value={day} onChange={setDay} zone={zone} min={today} />
          <label>Starting time<input type="time" required value={time} onChange={event => setTime(event.target.value)} /></label></div>
        <fieldset><legend>Duration</legend>
          <AnimatedTabs kind="choice" label="Duration" variant="segmented" className="consult-duration"
            value={String(duration)} onValueChange={value => setDuration(Number(value))}
            items={summary.durations.map(minutes => ({ value: String(minutes), label: `${minutes} min` }))} />
        </fieldset>
        <div className="consult-availability" data-conflict={Boolean(conflict)} aria-live="polite">
          <div><strong>{end ? `Ends at ${meetingTime(end, zone)}${endDay !== day ? ` on ${meetingDate(end, zone)}` : ''}` : 'Select a start time'}</strong><span>India Standard Time ({zone})</span></div>
          <AnimatedContent as="p" mode="fade" transitionKey={availabilityText}>{availabilityText}</AnimatedContent>
        </div>
        {availability.isError && <ConsultationError error={availability.error} retrying={availability.isFetching} retry={() => { void availability.refetch(); }} />}
        {availability.isSuccess && <details className="consult-occupied" open={occupied.length > 0}>
          <summary>{occupied.length ? `${occupied.length} occupied ${occupied.length === 1 ? 'interval' : 'intervals'}` : 'No occupied intervals'}</summary>
          {occupied.length ? <ul>{occupied.map(meeting => <li key={meeting.id}>{meetingDate(meeting.startAt, zone)} · {meetingTimes(meeting.startAt, meeting.endAt, zone)} · {meeting.name}</li>)}</ul> : <p>The selected date has no scheduled meetings.</p>}
        </details>}
        <label>Google Meet URL<input type="url" autoComplete="off" required maxLength={512} placeholder="https://meet.google.com/abc-defg-hij" value={url} onChange={event => setUrl(event.target.value)} /></label>
      </>}
      {requiresReason && <label>Reason<textarea rows={3} maxLength={500} required value={reason} onChange={event => setReason(event.target.value)} /></label>}
      {error && <ConsultationError error={error} />}
      <footer className="consult-dialog-footer">
        <Button variant="outline" className="consult-button" type="button" onClick={close} disabled={pending}>Back</Button>
        <Button className="consult-button" variant={requiresReason ? 'destructive' : 'default'} type="submit"
          loading={pending} loadingText="Saving…" disabled={!valid || (requiresReason && !reason.trim())}>
          {scheduling ? 'Schedule and send confirmation' : labels[action]}
        </Button>
      </footer>
    </form>
  </>;
}
