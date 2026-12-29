import { useCallback, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useAuthStore } from '@/state/useAuthStore';
import { Button } from '@/components/workspace-ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/workspace-ui/dropdown-menu';
import { AnimatedTabs } from '@/components/motion/AnimatedTabs';
import { AnimatedContent } from '@/components/motion/AnimatedContent';
import { AnimatedList } from '@/components/motion/AnimatedList';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { DialogHeading, WorkspaceDialog } from '@/components/workspace-ui/dialog';
import { notify } from '@/components/feedback/notify';
import { actOnConsultation, adminConsultationKey, adminRefresh, getAdminConsultation, getAdminConsultations, getConsultationSummary,
  type AdminConsultation, type Decision, type Section } from './consultation-api';
import { ConsultationCalendar } from './ConsultationCalendar';
import { ConsultationAction } from './ConsultationAction';
import { ConsultationDatePicker } from './ConsultationDatePicker';
import { AdminConsultationStatus, ConsultationError, ConsultationPagination, ConsultationSkeleton } from './ConsultationUI';
import { consultationDeadline, dayWindow, meetingDate, meetingTimes, requestAge } from './consultation-time';

const sections: Record<Section, string> = { requested: 'Awaiting scheduling', upcoming: 'Upcoming', awaiting: 'Awaiting outcome', history: 'History' };
const sectionKeys = Object.keys(sections) as Section[];
const sortOptions = [
  { value: '', label: 'Queue default' }, { value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' },
];
const emptyTitle: Record<Section, string> = {
  requested: 'No meetings requested yet', upcoming: 'No upcoming consultations', awaiting: 'No meetings awaiting an outcome', history: 'No consultation history',
};
const empty: Record<Section, string> = {
  requested: 'New Premium consultation requests will appear here.',
  upcoming: 'Scheduled and in-progress meetings will appear here.',
  awaiting: 'Ended meetings will appear here for the team to review.',
  history: 'Closed requests and recorded meeting outcomes will appear here.',
};
const savedLabels: Record<Decision, string> = {
  schedule: 'Meeting scheduled', reject: 'Consultation declined', cancel: 'Consultation cancelled',
  complete: 'Consultation completed', 'did-not-take-place': 'Outcome recorded', 'retry-email': 'Notification sent',
};
type Act = (record: AdminConsultation, decision: Decision, trigger: HTMLButtonElement) => void;
type Action = { record: AdminConsultation; decision: Decision };
type Overlay = { id: string } | Action;

function ConsultationActions({ record, act }: { record: AdminConsultation; act: Act }) {
  return <div className="consult-row-actions">
    {record.status === 'REQUESTED' && <>
      <Button className="consult-button" variant="secondary" onClick={event => act(record, 'schedule', event.currentTarget)}>Schedule</Button>
      <Button className="consult-button" variant="outline" onClick={event => act(record, 'reject', event.currentTarget)}>Decline</Button>
    </>}
    {record.status === 'SCHEDULED' &&
      <Button className="consult-button" variant="outline" onClick={event => act(record, 'cancel', event.currentTarget)}>Cancel</Button>}
    {record.status === 'AWAITING_OUTCOME' && <>
      <Button className="consult-button" variant="secondary" onClick={event => act(record, 'complete', event.currentTarget)}>Confirm completed</Button>
      <Button className="consult-button" variant="outline" onClick={event => act(record, 'did-not-take-place', event.currentTarget)}>Mark did not take place</Button>
    </>}
    {(record.emailStatus === 'failed' || record.emailStatus === 'pending') &&
      <Button className="consult-button" variant="outline" onClick={event => act(record, 'retry-email', event.currentTarget)}>Retry email</Button>}
  </div>;
}


function AdminDetails({ account, id, zone, open, act }: { account: string | undefined; id: string; zone: string; open: boolean; act: Act }) {
  const query = useQuery({ ...adminRefresh, queryKey: [...adminConsultationKey(account), 'detail', id],
    queryFn: ({ signal }) => getAdminConsultation(id, signal), enabled: open, gcTime: 0 });
  const record = query.data?.consultation;
  const reason = record?.didNotTakePlaceReason ?? record?.rejectionReason ?? record?.cancellationReason;
  const decisionAt = record?.didNotTakePlaceAt ?? record?.completedAt;
  return <>
    <DialogHeading title={record?.user.name ?? 'Consultation details'} description="Account and consultation information" />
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
        {record.status === 'REQUESTED' && record.requestExpiresAt && <div><dt>Request age</dt><dd>{requestAge(record.createdAt, record.serverTime)}</dd></div>}
        {record.status === 'REQUESTED' && record.requestExpiresAt && <div><dt>Expires</dt><dd>{consultationDeadline(record.requestExpiresAt, zone)} IST</dd></div>}
        {record.status === 'AWAITING_OUTCOME' && record.outcomeDueAt && <div><dt>Review deadline</dt><dd>{consultationDeadline(record.outcomeDueAt, zone)} IST</dd></div>}
        {decisionAt && <div><dt>Outcome recorded</dt><dd>{consultationDeadline(decisionAt, zone)} IST</dd></div>}
        {reason && <div><dt>Reason</dt><dd>{reason}</dd></div>}
        {record.emailStatus && <div><dt>Email</dt><dd className="capitalize">{record.emailStatus}</dd></div>}
      </dl>
      <ConsultationActions record={record} act={act} />
    </>}
  </>;
}

export default function AdminConsultationsPage() {
  const account = useAuthStore(state => state.currentUser?.id);
  const client = useQueryClient();
  const key = adminConsultationKey(account);
  const summary = useQuery({ ...adminRefresh, queryKey: [...key, 'summary'], queryFn: ({ signal }) => getConsultationSummary(signal),
    notifyOnChangeProps: 'all', gcTime: 0 });
  const [section, setSection] = useState<Section>('requested');
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState(new URLSearchParams());
  const [from, setFrom] = useState('');
  const [through, setThrough] = useState('');
  const [sort, setSort] = useState('');
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const returnFocus = useRef<HTMLButtonElement>(null);
  const [updated, setUpdated] = useState<{ id: string; revision: number; exitScope?: string }>();
  const fixedOrder = section === 'requested' || section === 'awaiting';
  const params = new URLSearchParams(filters);
  if (fixedOrder) params.delete('sort');
  params.set('section', section);
  params.set('page', String(page));
  const queue = useQuery({ ...adminRefresh, queryKey: [...key, 'list', params.toString()],
    queryFn: ({ signal }) => getAdminConsultations(params, signal), gcTime: 0 });
  const zone = summary.data?.timeZone ?? 'Asia/Kolkata';
  const records = queue.data?.items ?? [];
  const sortLabel = sortOptions.find(option => option.value === sort)?.label ?? sortOptions[0]!.label;
  const save = useMutation({
    mutationFn: ({ record, decision, body }: Action & { body: object; scope: string }) => actOnConsultation(record.id, decision, body),
    onSuccess: ({ consultation }, { decision, scope }) => {
      if (useAuthStore.getState().currentUser?.id !== account) return;
      client.setQueryData([...key, 'detail', consultation.id], { consultation });
      setUpdated(previous => ({
        id: consultation.id, revision: (previous?.revision ?? 0) + 1,
        exitScope: decision === 'retry-email' ? undefined : scope,
      }));
      setDialogOpen(false);
      void client.invalidateQueries({ queryKey: key });
      const title = savedLabels[decision];
      if (consultation.emailStatus === 'failed' || consultation.emailStatus === 'pending') {
        const failed = consultation.emailStatus === 'failed';
        notify.warning({
          title: decision === 'retry-email' ? 'Notification still undelivered' : title,
          description: failed ? 'Email delivery failed. You can retry it from the consultation.' : 'Email delivery is pending.',
        });
      } else {
        notify.success(title);
      }
    },
    onError: () => { void client.invalidateQueries({ queryKey: key }); },
  });

  const openDetail = useCallback((id: string, trigger: HTMLButtonElement) => {
    returnFocus.current = trigger;
    setOverlay({ id });
    setDialogOpen(true);
  }, []);

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const search = String(form.get('search') ?? '').trim();
    const next = new URLSearchParams();
    if (search) next.set('search', search);
    if (from) next.set('from', dayWindow(from).from);
    if (through) next.set('to', dayWindow(through).to);
    if (sort) next.set('sort', sort);
    setFilters(next);
    setPage(1);
  }
  function act(record: AdminConsultation, decision: Decision, trigger?: HTMLButtonElement) {
    if (trigger) returnFocus.current = trigger;
    save.reset();
    setOverlay({ record, decision });
    setDialogOpen(true);
  }

  return <div className="consult-page consult-admin">
    <header className="consult-page-heading">
      <h2 id="consult-page-heading" tabIndex={-1}>Consultations</h2>
    </header>
    {summary.isError && <ConsultationError error={summary.error} retrying={summary.isFetching} retry={() => { void summary.refetch(); }} />}
    <div className="consult-admin-workspace">
      <div className="consult-admin-queue-column">
      <AnimatedTabs label="Consultation queues" className="consult-stats" panelClassName="consult-queue-tabpanel"
        value={section} onValueChange={next => { setSection(next); setPage(1); }}
        items={sectionKeys.map(value => ({ value, label: sections[value],
          count: summary.data ? <AnimatedNumber value={summary.data.counts[value]} animateOnMount /> : '—' }))}>
      <section className="consult-panel consult-queue" aria-labelledby="consult-queue-heading">
        <div className="consult-queue-header"><h2 id="consult-queue-heading">{sections[section]}</h2>
          {section === 'awaiting' && <p className="consult-secondary">Record the outcome after checking with the host.</p>}
          <form className="consult-filters" data-fixed-order={fixedOrder} onSubmit={filter}>
            <label>Search<input type="search" name="search" maxLength={120} placeholder="Name or email" /></label>
            <ConsultationDatePicker label="From" value={from} onChange={setFrom} zone={zone} />
            <ConsultationDatePicker label="Through" value={through} onChange={setThrough} zone={zone} />
            {!fixedOrder && <div className="consult-field">
              <span className="consult-field-label">Sort</span>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" className="consult-field-trigger" aria-label={`Sort, ${sortLabel}`}>
                    <span>{sortLabel}</span><ChevronDown aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="consult-sort-menu" align="start" sideOffset={6} collisionPadding={8}>
                  <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
                    {sortOptions.map(option => <DropdownMenuRadioItem key={option.value} value={option.value}>{option.label}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>}
            <Button className="consult-button" variant="outline" type="submit">Apply filters</Button>
          </form>
        </div>
        <AnimatedContent transitionKey={params.toString()} mode="fade" ready={!queue.isPending}>
          {queue.isPending && <ConsultationSkeleton />}
          {queue.isError && <ConsultationError error={queue.error} retrying={queue.isFetching} retry={() => { void queue.refetch(); }} />}
          <AnimatedList className="consult-queue-list" scope={params.toString()} updated={updated}
            items={queue.isSuccess ? records : []}>{record => <>
            <div className="consult-person"><span className="consult-avatar" aria-hidden="true">{record.user.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span>
              <div><button type="button" className="consult-person-link" onClick={event => openDetail(record.id, event.currentTarget)}>{record.user.name}</button><small>{record.user.email}</small></div>
            </div>
            <div className="consult-row-information"><div><span className={`consult-plan${record.user.plan === 'PREMIUM' ? ' consult-premium' : ''}`}>{record.user.plan}</span><AdminConsultationStatus record={record} /></div>
              <small>{record.startAt && record.endAt ? `${meetingDate(record.startAt, zone)} · ${meetingTimes(record.startAt, record.endAt, zone)} IST` : `Requested ${meetingDate(record.createdAt, zone)}`}</small>
              {record.status === 'REQUESTED' && record.requestExpiresAt &&
                <small>Waiting {requestAge(record.createdAt, record.serverTime)} · Expires <time dateTime={record.requestExpiresAt}>{consultationDeadline(record.requestExpiresAt, zone)} IST</time></small>}
              {record.status === 'AWAITING_OUTCOME' && record.outcomeDueAt &&
                <small>Review by <time dateTime={record.outcomeDueAt}>{consultationDeadline(record.outcomeDueAt, zone)} IST</time></small>}
              {record.userNote && <p>{record.userNote}</p>}
              {record.emailStatus === 'failed' && <small className="consult-email-failed">Email delivery failed</small>}
            </div>
            <ConsultationActions record={record} act={act} />
          </>}</AnimatedList>
          {queue.isSuccess && !records.length && <div className="consult-empty"><strong>{filters.size || page > 1 ? 'No matching consultations' : emptyTitle[section]}</strong><p>{filters.size ? 'Adjust the filters to see more results.' : empty[section]}</p></div>}
        </AnimatedContent>
        <ConsultationPagination page={page} hasMore={Boolean(queue.data?.hasMore)} loading={queue.isPending} onPage={setPage} />
      </section>
      </AnimatedTabs>
      </div>
      <ConsultationCalendar account={account} zone={zone} open={openDetail} />
    </div>
    <WorkspaceDialog className="consult-dialog" open={dialogOpen} onOpenChange={setDialogOpen} busy={save.isPending}
      returnFocus={returnFocus} fallbackFocus={() => document.getElementById('consult-page-heading')}>
      {overlay && ('id' in overlay
        ? <AdminDetails account={account} id={overlay.id} zone={zone} open={dialogOpen} act={(record, decision) => act(record, decision)} />
        : summary.data ? <ConsultationAction key={`${overlay.record.id}:${overlay.decision}`} account={account} record={overlay.record}
          action={overlay.decision} summary={summary.data} open={dialogOpen} close={() => setDialogOpen(false)}
          pending={save.isPending} error={save.error}
          save={body => { if (!save.isPending) save.mutate({ ...overlay, body, scope: params.toString() }); }} />
          : <>
            <DialogHeading title="Consultation settings" description="Load the scheduling settings to continue." />
            {summary.isError ? <ConsultationError error={summary.error} retrying={summary.isFetching} retry={() => { void summary.refetch(); }} /> : <ConsultationSkeleton />}
          </>)}
    </WorkspaceDialog>
  </div>;
}
