import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/state/useAuthStore';
import { Button } from '@/components/workspace-ui/button';
import { adminConsultationKey, adminRefresh, getAdminConsultation, getAdminConsultations, getConsultationSummary,
  type AdminConsultation, type Decision, type Section } from './consultation-api';
import { ConsultationCalendar } from './ConsultationCalendar';
import { ConsultationAction } from './ConsultationAction';
import { AdminConsultationStatus, ConsultationDialog, ConsultationError, ConsultationPagination, ConsultationSkeleton } from './ConsultationUI';
import { dayWindow, meetingDate, meetingTimes } from './consultation-time';

const sections: Record<Section, string> = { requested: 'Requested', upcoming: 'Upcoming', awaiting: 'Awaiting completion', history: 'History' };
const sectionKeys = Object.keys(sections) as Section[];
const emptyTitle: Record<Section, string> = {
  requested: 'No meetings requested yet', upcoming: 'No upcoming consultations', awaiting: 'No meetings awaiting completion', history: 'No consultation history',
};
const empty: Record<Section, string> = {
  requested: 'New Premium consultation requests will appear here.',
  upcoming: 'Scheduled and in-progress meetings will appear here.',
  awaiting: 'Meetings that have ended will appear here for completion.',
  history: 'Completed, rejected, and cancelled consultations will appear here.',
};

function ConsultationActions({ record, act }: { record: AdminConsultation; act: (record: AdminConsultation, decision: Decision) => void }) {
  const ended = record.endAt && Date.parse(record.endAt) <= Date.now();
  return <div className="consult-row-actions">
    {record.status === 'REQUESTED' && <>
      <Button className="consult-button" variant="secondary" onClick={() => act(record, 'schedule')}>Schedule</Button>
      <Button className="consult-button" variant="outline" onClick={() => act(record, 'reject')}>Reject</Button>
    </>}
    {record.status === 'SCHEDULED' && <>
      {ended && <Button className="consult-button" variant="secondary" onClick={() => act(record, 'complete')}>Complete</Button>}
      <Button className="consult-button" variant="outline" onClick={() => act(record, 'cancel')}>Cancel</Button>
    </>}
    {(record.emailStatus === 'failed' || record.emailStatus === 'pending') &&
      <Button className="consult-button" variant="outline" onClick={() => act(record, 'retry-email')}>Retry email</Button>}
  </div>;
}


function AdminDetails({ account, id, zone, close, act }: { account: string | undefined; id: string; zone: string; close: () => void;
  act: (record: AdminConsultation, action: Decision) => void; }) {
  const query = useQuery({ ...adminRefresh, queryKey: [...adminConsultationKey(account), 'detail', id],
    queryFn: ({ signal }) => getAdminConsultation(id, signal), gcTime: 0 });
  const record = query.data?.consultation;
  return <ConsultationDialog title={record?.user.name ?? 'Consultation details'} description="Account and consultation information" close={close}>
    {query.isPending && <ConsultationSkeleton label="Loading consultation details" />}
    {query.isError && <ConsultationError error={query.error} retrying={query.isFetching} retry={() => { void query.refetch(); }} />}
    {record && query.isSuccess && <>
      <dl className="consult-detail-list">
        <div><dt>Account email</dt><dd>{record.user.email}</dd></div>
        <div><dt>Current plan</dt><dd>{record.user.plan}</dd></div>
        <div><dt>Requested</dt><dd>{meetingDate(record.createdAt, zone)}</dd></div>
        <div><dt>Status</dt><dd><AdminConsultationStatus record={record} /></dd></div>
        <div><dt>Topic</dt><dd>{record.userNote || 'No topic provided'}</dd></div>
        {record.startAt && record.endAt && <div><dt>Meeting</dt><dd>{meetingDate(record.startAt, zone)} · {meetingTimes(record.startAt, record.endAt, zone)} · IST</dd></div>}
        {record.meetingUrl && record.status === 'SCHEDULED' && <div><dt>Meeting link</dt><dd><a href={record.meetingUrl} target="_blank" rel="noopener noreferrer">Open Google Meet</a></dd></div>}
        {(record.rejectionReason || record.cancellationReason) && <div><dt>Reason</dt><dd>{record.rejectionReason || record.cancellationReason}</dd></div>}
        {record.emailStatus && <div><dt>Email</dt><dd className="capitalize">{record.emailStatus}</dd></div>}
      </dl>
      <ConsultationActions record={record} act={act} />
    </>}
  </ConsultationDialog>;
}

export default function AdminConsultationsPage() {
  const account = useAuthStore(state => state.currentUser?.id);
  const key = adminConsultationKey(account);
  const summary = useQuery({ ...adminRefresh, queryKey: [...key, 'summary'], queryFn: ({ signal }) => getConsultationSummary(signal),
    notifyOnChangeProps: 'all', gcTime: 0 });
  const [section, setSection] = useState<Section>('requested');
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState(new URLSearchParams());
  const [detail, setDetail] = useState<string | null>(null);
  const [action, setAction] = useState<{ record: AdminConsultation; decision: Decision } | null>(null);
  const [notice, setNotice] = useState('');
  const params = new URLSearchParams(filters);
  params.set('section', section);
  params.set('page', String(page));
  const queue = useQuery({ ...adminRefresh, queryKey: [...key, 'list', params.toString()],
    queryFn: ({ signal }) => getAdminConsultations(params, signal), gcTime: 0 });
  const zone = summary.data?.timeZone ?? 'Asia/Kolkata';
  const records = queue.data?.items ?? [];

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const name of ['search', 'sort', 'from', 'to']) {
      const value = String(form.get(name) ?? '').trim();
      if (value) next.set(name, name === 'from' || name === 'to' ? dayWindow(value)[name] : value);
    }
    setFilters(next);
    setPage(1);
  }
  function act(record: AdminConsultation, decision: Decision) {
    setDetail(null);
    setNotice('');
    setAction({ record, decision });
  }

  return <div className="consult-page consult-admin">
    <header className="consult-page-heading">
      <h2 id="consult-page-heading" tabIndex={-1}>Consultations</h2>
    </header>
    {notice && <p className="consult-feedback" role="status">{notice}</p>}
    {summary.isError && <ConsultationError error={summary.error} retrying={summary.isFetching} retry={() => { void summary.refetch(); }} />}
    <div className="consult-admin-workspace">
      <div className="consult-admin-queue-column">
      <div className="consult-stats" role="group" aria-label="Consultation queues">{sectionKeys.map(item =>
        <button type="button" key={item} aria-pressed={section === item} onClick={() => { setSection(item); setPage(1); }}>
          <span>{sections[item]}</span><strong>{summary.data?.counts[item] ?? '—'}</strong>
        </button>)}</div>
      <section className="consult-panel consult-queue" aria-labelledby="consult-queue-heading">
        <div className="consult-queue-header"><h2 id="consult-queue-heading">{sections[section]}</h2>
          {section === 'awaiting' && <p className="consult-secondary">Confirm completion or cancel the meeting so the user can request another consultation.</p>}
          <form className="consult-filters" onSubmit={filter}>
            <label>Search<input type="search" name="search" maxLength={120} placeholder="Name or email" /></label>
            <label>From<input type="date" name="from" /></label>
            <label>Through<input type="date" name="to" /></label>
            <label>Sort<select name="sort" defaultValue=""><option value="">Queue default</option><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label>
            <Button className="consult-button" variant="outline" type="submit">Apply filters</Button>
          </form>
        </div>
        {queue.isPending && <ConsultationSkeleton />}
        {queue.isError && <ConsultationError error={queue.error} retrying={queue.isFetching} retry={() => { void queue.refetch(); }} />}
        {queue.isSuccess && (!records.length ? <div className="consult-empty"><strong>{filters.size || page > 1 ? 'No matching consultations' : emptyTitle[section]}</strong><p>{filters.size ? 'Adjust the filters to see more results.' : empty[section]}</p></div> :
          <ul className="consult-queue-list">{records.map(record => <li key={record.id}>
            <div className="consult-person"><span className="consult-avatar" aria-hidden="true">{record.user.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span>
              <div><button type="button" className="consult-person-link" onClick={() => setDetail(record.id)}>{record.user.name}</button><small>{record.user.email}</small></div>
            </div>
            <div className="consult-row-information"><div><span className={`consult-plan${record.user.plan === 'PREMIUM' ? ' consult-premium' : ''}`}>{record.user.plan}</span><AdminConsultationStatus record={record} /></div>
              <small>{record.startAt && record.endAt ? `${meetingDate(record.startAt, zone)} · ${meetingTimes(record.startAt, record.endAt, zone)} IST` : `Requested ${meetingDate(record.createdAt, zone)}`}</small>
              {record.userNote && <p>{record.userNote}</p>}
              {record.emailStatus === 'failed' && <small className="consult-email-failed">Email delivery failed</small>}
            </div>
            <ConsultationActions record={record} act={act} />
          </li>)}</ul>)}
        <ConsultationPagination page={page} hasMore={Boolean(queue.data?.hasMore)} loading={queue.isPending} onPage={setPage} />
      </section>
      </div>
      <ConsultationCalendar account={account} zone={zone} open={setDetail} />
    </div>
    {detail && <AdminDetails account={account} id={detail} zone={zone} close={() => setDetail(null)} act={act} />}
    {action && (summary.data ? <ConsultationAction account={account} record={action.record} action={action.decision} summary={summary.data}
      close={() => setAction(null)} saved={record => {
        setAction(null);
        setNotice(record.emailStatus === 'failed' ? 'Consultation saved. Email delivery failed and can be retried.'
          : action.decision === 'retry-email' ? 'Notification sent.' : 'Consultation updated.');
      }} /> : <ConsultationDialog title="Consultation settings" description="Load the scheduling settings to continue." close={() => setAction(null)}>
      {summary.isError ? <ConsultationError error={summary.error} retrying={summary.isFetching} retry={() => { void summary.refetch(); }} /> : <ConsultationSkeleton />}
    </ConsultationDialog>)}
  </div>;
}
