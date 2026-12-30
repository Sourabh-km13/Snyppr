import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CalendarCheck, CalendarX, CheckCheck } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import { useNotifications, useMarkNotificationAsRead, useMarkAllNotificationsAsRead, type ConsultationNotification } from '../../hooks/useNotificationsQuery';
import { ConsultationError, ConsultationPagination, ConsultationSkeleton } from '../consultations/ConsultationUI';
import { meetingDate, meetingTime } from '../consultations/consultation-time';

const timeZone = 'Asia/Kolkata';
const titles: Record<ConsultationNotification['event'], string> = {
  SCHEDULED: 'Your consultation was scheduled',
  REJECTED: 'Your consultation request was declined',
  CANCELLED: 'Your consultation was cancelled',
  EXPIRED: 'Your consultation request expired',
  COMPLETED: 'Your consultation was completed',
  DID_NOT_TAKE_PLACE: 'Your consultation did not take place',
  UNVERIFIED: 'Your consultation was closed as unverified',
};
const formatEventDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function messageFor(item: ConsultationNotification) {
  if (item.event === 'SCHEDULED' && item.startAt) {
    return `${meetingDate(item.startAt, timeZone)} at ${meetingTime(item.startAt, timeZone)} IST`;
  }
  if (item.event === 'EXPIRED') return 'Your request expired after 48 hours. You can request another consultation if your plan includes it.';
  if (item.event === 'UNVERIFIED') return 'The review window closed before the team could verify the outcome.';
  return item.reason;
}

export default function NotificationsPage() {
  const [unread, setUnread] = useState(false);
  const [page, setPage] = useState(1);
  const feed = useNotifications(page, unread, true);
  const markRead = useMarkNotificationAsRead();
  const markAll = useMarkAllNotificationsAsRead();
  const writing = markRead.isPending || markAll.isPending;

  function changeFilter(value: boolean) {
    setUnread(value);
    setPage(1);
  }

  return <section className="mx-auto max-w-[776px] space-y-5 py-4 sm:py-8" aria-labelledby="notifications-heading">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        <h1 id="notifications-heading" className="text-2xl font-semibold tracking-tight sm:text-3xl">Notifications</h1>
        <p className="text-sm text-muted-foreground">Updates about your consultations.</p>
      </div>
      <Button variant="outline" className="min-h-11 px-3" disabled={writing || !feed.data?.unreadCount}
        onClick={() => markAll.mutate(undefined, { onSuccess: () => setPage(1) })}>
        <CheckCheck aria-hidden="true" /> {markAll.isPending ? 'Marking as read…' : 'Mark all as read'}
      </Button>
    </header>

    <div className="flex flex-wrap gap-2" role="group" aria-label="Filter notifications">
      <Button className="min-h-11 px-4" aria-pressed={!unread} variant={unread ? 'outline' : 'secondary'} onClick={() => changeFilter(false)}>All</Button>
      <Button className="min-h-11 px-4" aria-pressed={unread} variant={unread ? 'secondary' : 'outline'} onClick={() => changeFilter(true)}>
        Unread{feed.data ? ` (${feed.data.unreadCount})` : ''}
      </Button>
    </div>

    {(markRead.error || markAll.error) && <ConsultationError error={markRead.error ?? markAll.error} />}
    {feed.isPending && <ConsultationSkeleton label="Loading notifications" />}
    {feed.isError && <ConsultationError error={feed.error} retry={() => { void feed.refetch(); }} retrying={feed.isFetching} />}
    {feed.isSuccess && (feed.data.items.length > 0 ? <ul className="overflow-hidden rounded-2xl border border-border bg-popover">
      {feed.data.items.map(item => {
        const Icon = item.event === 'SCHEDULED' || item.event === 'COMPLETED' ? CalendarCheck : CalendarX;
        const message = messageFor(item);
        return <li key={`${item.consultationId}:${item.event}`} className="grid grid-cols-[36px_minmax(0,1fr)] gap-3 border-b border-border px-4 py-3 last:border-b-0 sm:gap-4 sm:px-5">
          <span aria-hidden="true" className="grid size-9 place-items-center rounded-[10px] bg-[var(--desk-purple-bg)] text-[var(--desk-purple)]"><Icon size={17} /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-sm font-semibold">{titles[item.event]}</h2>
              {!item.read && <span className="rounded-full bg-[var(--desk-purple-bg)] px-2 py-0.5 text-xs font-medium text-[var(--desk-purple)]">Unread</span>}
              <time dateTime={item.createdAt} className="text-xs text-muted-foreground">{formatEventDate.format(new Date(item.createdAt))}</time>
            </div>
            {message && <p className="mt-1 break-words text-sm text-muted-foreground">{message}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="link" className="min-h-11 px-0 text-[var(--desk-purple)]"><Link to="/consultations"
                onClick={() => { if (!item.read && !writing) markRead.mutate(item); }}>View consultations</Link></Button>
              {!item.read && <Button type="button" variant="ghost" className="min-h-11" disabled={writing} onClick={() => markRead.mutate(item)}>Mark as read</Button>}
            </div>
          </div>
        </li>;
      })}
    </ul> : <div className="rounded-2xl border border-border bg-popover px-5 py-7">
      <Bell aria-hidden="true" size={20} className="mb-3 text-muted-foreground" />
      <h2 className="font-semibold">{unread ? 'No unread notifications' : 'No notifications yet'}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{unread ? 'You’re all caught up.' : 'Your consultation updates will appear here.'}</p>
    </div>)}
    <ConsultationPagination label="Notification pages" page={page} hasMore={Boolean(feed.data?.hasMore)} loading={feed.isPending} onPage={setPage} />
  </section>;
}
