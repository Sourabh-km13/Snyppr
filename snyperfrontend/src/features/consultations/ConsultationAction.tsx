import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { localDay, plusDays } from '../calendar/calendar-model';
import { Button } from '@/components/workspace-ui/button';
import { useAuthStore } from '@/state/useAuthStore';
import { actOnConsultation, adminConsultationKey, type AdminConsultation, type ConsultationSummary, type Decision } from './consultation-api';
import { useMeetingCalendar } from './ConsultationCalendar';
import { ConsultationDialog, ConsultationError } from './ConsultationUI';
import { dayWindow, meetingDate, meetingEnd, meetingInstant, meetingTime, meetingTimes, overlaps } from './consultation-time';

const labels: Record<Decision, string> = { schedule: 'Schedule consultation', reject: 'Reject request', cancel: 'Cancel consultation', complete: 'Confirm completion', 'retry-email': 'Retry notification' };
const descriptions: Record<Decision, string> = {
  schedule: 'Choose a time in India Standard Time and add the Google Meet link.',
  reject: 'The requester will receive an email with your reason.',
  cancel: 'The calendar will release this time and the requester will receive your reason.',
  complete: 'Confirm that the meeting took place. The consultation will move to history.',
  'retry-email': 'Try delivering the notification for the current consultation status again.',
};

export function ConsultationAction({ account, record, action, summary, close, saved }: {
  account: string | undefined; record: AdminConsultation; action: Decision; summary: ConsultationSummary;
  close: () => void; saved: (record: AdminConsultation) => void;
}) {
  const zone = summary.timeZone;
  const today = localDay(Date.now(), zone);
  const [day, setDay] = useState(today);
  const [time, setTime] = useState('');
  const [duration, setDuration] = useState(() => summary.durations.includes(30) ? 30 : summary.durations[0]!);
  const [url, setUrl] = useState('');
  const [reason, setReason] = useState('');
  const client = useQueryClient();
  const key = adminConsultationKey(account);
  const scheduling = action === 'schedule';
  const start = time && day ? meetingInstant(day, time) : '';
  const end = start ? meetingEnd(start, duration) : null;
  const endDay = end && Number.isFinite(+end) ? localDay(+end, zone) : day;
  const window = dayWindow(day || today);
  const availability = useMeetingCalendar(account, window.from, endDay > day ? meetingInstant(plusDays(endDay, 1)) : window.to, scheduling && Boolean(day));
  const occupied = (availability.data?.meetings ?? []).filter(meeting => meeting.status === 'SCHEDULED');
  const conflict = end && occupied.some(meeting => overlaps(Date.parse(start), +end, meeting));
  const future = start && Date.parse(start) > Date.now();
  const valid = !scheduling || Boolean(future && end && !conflict && availability.isSuccess && url.trim());
  const decision = useMutation({ mutationFn: (body: object) => actOnConsultation(record.id, action, body),
    onSuccess: ({ consultation }) => {
      if (useAuthStore.getState().currentUser?.id !== account) return;
      client.setQueryData([...key, 'detail', record.id], { consultation });
      void client.invalidateQueries({ queryKey: key });
      saved(consultation);
    },
    onError: () => { void client.invalidateQueries({ queryKey: key }); },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (decision.isPending || !valid) return;
    decision.mutate(scheduling ? { startAt: start, durationMinutes: duration, meetingUrl: url.trim() }
      : action === 'reject' || action === 'cancel' ? { reason: reason.trim() } : {});
  }
  const relyingOnReason = action === 'reject' || action === 'cancel';
  return <ConsultationDialog title={labels[action]} description={descriptions[action]} close={close} busy={decision.isPending}>
    <div className="consult-dialog-account"><strong>{record.user.name}</strong><span>{record.user.email} · {record.user.plan}</span>
      {record.userNote && <p>{record.userNote}</p>}
    </div>
    <form className="consult-form" onSubmit={submit} aria-busy={decision.isPending}>
      {scheduling && <>
        <div className="consult-field-grid"><label>Meeting date<input type="date" required min={today} value={day} onChange={event => setDay(event.target.value)} /></label>
          <label>Starting time<input type="time" required value={time} onChange={event => setTime(event.target.value)} /></label></div>
        <fieldset><legend>Duration</legend><div className="consult-segment consult-duration">{summary.durations.map(minutes =>
          <Button key={minutes} type="button" variant="ghost" className="consult-button" aria-pressed={duration === minutes} onClick={() => setDuration(minutes)}>{minutes} min</Button>)}</div></fieldset>
        <div className="consult-availability" data-conflict={Boolean(conflict)} aria-live="polite">
          <div><strong>{end ? `Ends at ${meetingTime(end, zone)}${endDay !== day ? ` on ${meetingDate(end, zone)}` : ''}` : 'Select a start time'}</strong><span>India Standard Time ({zone})</span></div>
          <p>{availability.isError ? 'Availability could not be checked.' : availability.isPending && day ? 'Checking availability…'
            : !start ? 'Availability appears after you select a start time.' : !future ? 'Choose a start time in the future.'
              : conflict ? 'This interval overlaps an existing meeting.' : 'This interval is available.'}</p>
        </div>
        {availability.isError && <ConsultationError error={availability.error} retrying={availability.isFetching} retry={() => { void availability.refetch(); }} />}
        {availability.isSuccess && <details className="consult-occupied" open={occupied.length > 0}>
          <summary>{occupied.length ? `${occupied.length} occupied ${occupied.length === 1 ? 'interval' : 'intervals'}` : 'No occupied intervals'}</summary>
          {occupied.length ? <ul>{occupied.map(meeting => <li key={meeting.id}>{meetingDate(meeting.startAt, zone)} · {meetingTimes(meeting.startAt, meeting.endAt, zone)} · {meeting.name}</li>)}</ul> : <p>The selected date has no scheduled meetings.</p>}
        </details>}
        <label>Google Meet URL<input type="url" autoComplete="off" required maxLength={512} placeholder="https://meet.google.com/abc-defg-hij" value={url} onChange={event => setUrl(event.target.value)} /></label>
      </>}
      {relyingOnReason && <label>Reason<textarea rows={3} maxLength={500} required value={reason} onChange={event => setReason(event.target.value)} /></label>}
      {decision.isError && <ConsultationError error={decision.error} />}
      <footer className="consult-dialog-footer">
        <Button variant="outline" className="consult-button" type="button" onClick={close} disabled={decision.isPending}>Back</Button>
        <Button className="consult-button" variant={relyingOnReason ? 'destructive' : 'default'} type="submit" disabled={decision.isPending || !valid || (relyingOnReason && !reason.trim())}>
          {decision.isPending ? 'Saving…' : scheduling ? 'Schedule and send confirmation' : labels[action]}
        </Button>
      </footer>
    </form>
  </ConsultationDialog>;
}
