import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, CalendarDays, Clock3, MessageSquare, Video } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '@/state/useAuthStore';
import { ApiError } from '@/api/http';
import { creditsQueryKey } from '@/api/credits';
import { browserSessionId } from '@/api/session-identity';
import { Button } from '@/components/workspace-ui/button';
import { SuccessIndicator } from '@/components/motion/SuccessIndicator';
import consultationExpert from '../landing/showcase/expert.webp';
import { consultationKey, getConsultations, requestConsultation, type Consultation, type ConsultationHistory } from './consultation-api';
import { ConsultationError, ConsultationPagination, ConsultationSkeleton, ConsultationStatusBadge } from './ConsultationUI';
import { consultationDeadline, meetingDate, meetingTimes } from './consultation-time';

function ActiveConsultation({ record, zone }: { record: Consultation; zone: string }) {
  const scheduled = record.status === 'SCHEDULED' && record.startAt && record.endAt;
  return <section className="consult-panel consult-active" aria-labelledby="consult-current">
    <div className="consult-masthead"><div className="consult-feature-icon">{scheduled ? <CalendarDays aria-hidden="true" /> : <Clock3 aria-hidden="true" />}</div>
      <ConsultationStatusBadge status={record.status} label={scheduled ? 'Scheduled' : 'Under review'} />
    </div>
    <h2 id="consult-current" tabIndex={-1}>{scheduled ? meetingDate(record.startAt!, zone, 'full') : 'Your request is under review'}</h2>
    {scheduled ? <>
      <p className="consult-meeting-time">{meetingTimes(record.startAt!, record.endAt!, zone)} <span>· {record.durationMinutes} min</span></p>
      <p className="consult-secondary">India Standard Time ({zone})</p>
      <p className="consult-secondary">{record.emailStatus === 'sent' ? 'We sent the meeting details to your account email.' : 'Your booking is confirmed. You can use the meeting link below.'}</p>
      {record.meetingUrl && <Button asChild className="consult-button"><a href={record.meetingUrl} target="_blank" rel="noopener noreferrer"><Video aria-hidden="true" /> Join Google Meet <ArrowUpRight aria-hidden="true" /></a></Button>}
    </> : <>
      <p className="consult-secondary">Requested {meetingDate(record.createdAt, zone)}. We’ll email you when we have an update.</p>
      {record.requestExpiresAt && <p className="consult-secondary">Expires <time dateTime={record.requestExpiresAt}>{consultationDeadline(record.requestExpiresAt, zone)} IST</time></p>}
      {record.userNote && <p className="consult-note">{record.userNote}</p>}
    </>}
  </section>;
}

export default function ConsultationsPage() {
  const account = useAuthStore(state => state.currentUser?.id);
  const accessToken = useAuthStore(state => state.accessToken);
  const sessionId = browserSessionId(accessToken, account);
  const client = useQueryClient();
  const invalidateCredits = () => {
    if (account && sessionId) void client.invalidateQueries({ queryKey: creditsQueryKey(account, sessionId) });
  };
  const [page, setPage] = useState(1);
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState('');
  const key = consultationKey(account);
  const query = useQuery({ queryKey: [...key, page], queryFn: ({ signal }) => getConsultations(page, signal),
    enabled: Boolean(account), refetchOnWindowFocus: 'always',
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[1] === account ? previous : undefined,
    refetchInterval: ({ state }) => {
      const data = state.data;
      if (!data) return false;
      const deadline = data.active?.endAt ?? data.active?.requestExpiresAt;
      if (!deadline || !data.serverTime) return 60_000;
      const remaining = Date.parse(deadline) - Date.parse(data.serverTime) - (Date.now() - state.dataUpdatedAt);
      return Math.min(60_000, Math.max(250, remaining + 250));
    },
    refetchIntervalInBackground: false, gcTime: 0 });
  const request = useMutation({ mutationFn: requestConsultation,
    onSuccess: async ({ consultation }) => {
      client.setQueriesData<ConsultationHistory>({ queryKey: key }, previous => previous && { ...previous, active: consultation });
      setNote('');
      setNotice('Consultation request submitted.');
      invalidateCredits();
      await client.invalidateQueries({ queryKey: key });
    },
    onError: error => {
      if (error instanceof ApiError && (error.status === 403 || error.status === 409)) {
        invalidateCredits();
        void client.invalidateQueries({ queryKey: key });
      }
    },
  });
  useEffect(() => {
    if (notice) document.getElementById('consult-current')?.focus();
  }, [notice]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.isPending) return;
    setNotice('');
    request.mutate(note.trim());
  }
  const accessLost = query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403);
  const data = accessLost ? undefined : query.data;
  const requestInForm = data?.eligible && !data.active;
  const readError = query.isError && <ConsultationError error={query.error} retrying={query.isFetching} retry={() => { void query.refetch(); }} />;
  return <div className="consult-page consult-customer">
    <img className="consult-artwork" src={consultationExpert} alt="" width={780} height={878} />
    <header className="consult-page-heading"><h1 id="consult-page-heading" tabIndex={-1}>One-on-one consultations</h1>
      <p>Bring your questions to a private conversation with the Snyprr team.</p>
    </header>
    <div className="consult-request-feedback"><SuccessIndicator visible={Boolean(notice)} label={notice} /></div>
    {query.isPending && page === 1 && <ConsultationSkeleton />}
    {page === 1 && readError}
    {request.isError && !requestInForm && <ConsultationError error={request.error} />}
    {data && <>
      {data.active ? <ActiveConsultation record={data.active} zone={data.timeZone} /> :
        <section className="consult-panel consult-invitation" aria-labelledby="consult-invitation">
          <div className="consult-invitation-content">
            <div className="consult-masthead"><div className="consult-feature-icon"><MessageSquare aria-hidden="true" /></div><span className="consult-plan consult-premium">Elite</span></div>
            <h2 id="consult-invitation">Make time for your questions</h2>
            <p className="consult-secondary">{data.eligible
              ? 'Talk through your questions about the platform, market research, or your trading workflow in a private Google Meet. The team will review your request, choose a time, and email you the details.'
              : 'Elite includes private consultations about the platform, market research, and your trading workflow. Plan changes are managed by Snyprr support.'}</p>
            {data.eligible ? <form className="consult-form" onSubmit={submit} aria-busy={request.isPending}>
              <label htmlFor="consult-topic">What would you like to discuss? <span>Optional</span></label>
              <textarea id="consult-topic" maxLength={1000} rows={3} value={note} onChange={event => setNote(event.target.value)} placeholder="Share a topic to help the team prepare." />
              {request.isError && <ConsultationError error={request.error} />}
              <p className="consult-secondary">Uses 100 credits per request (refunded if rejected or cancelled). Limited to 2 consultations per month.</p>
              <div><Button className="consult-button" type="submit" loading={request.isPending} loadingText="Submitting…">Request consultation</Button></div>
            </form> : <div className="flex flex-wrap gap-2">
              <Button asChild className="consult-button"><Link to="/profile">View current plan <ArrowUpRight aria-hidden="true" /></Link></Button>
              <Button asChild variant="outline" className="consult-button"><Link to="/contact">Contact support</Link></Button>
            </div>}
          </div>
        </section>}
    </>}
    {(data || page > 1) && <section className="consult-history" aria-labelledby="consult-history-heading">
        <h2 id="consult-history-heading">Consultation history</h2>
        {page > 1 && readError}
        {query.isPending || query.isPlaceholderData ? <ConsultationSkeleton label="Loading consultation history" /> :
          data && (!data.items.length ? <div className="consult-panel consult-empty"><p>{page === 1 ? 'No previous consultations yet.' : 'No consultations on this page.'}</p></div> :
          <ul className="consult-panel consult-history-list">{data.items.map(record => <li key={record.id}>
            <div><strong>{meetingDate(record.startAt ?? record.createdAt, data.timeZone)}</strong>
              {(record.didNotTakePlaceReason || record.rejectionReason || record.cancellationReason || record.userNote) &&
                <p>{record.didNotTakePlaceReason || record.rejectionReason || record.cancellationReason || record.userNote}</p>}</div>
            <ConsultationStatusBadge status={record.status} />
          </li>)}</ul>)}
        <ConsultationPagination page={page} hasMore={Boolean(data?.hasMore)} loading={query.isPending || query.isPlaceholderData} onPage={setPage} />
    </section>}
  </div>;
}
