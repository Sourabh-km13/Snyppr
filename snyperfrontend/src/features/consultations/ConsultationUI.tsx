import { useState } from 'react';
import { Button } from '@/components/workspace-ui/button';
import { AnimatedContent } from '@/components/motion/AnimatedContent';
import type { AdminConsultation, ConsultationStatus } from './consultation-api';
import './consultations.css';

const labels: Record<ConsultationStatus, string> = {
  REQUESTED: 'Requested', SCHEDULED: 'Scheduled', COMPLETED: 'Completed', CANCELLED: 'Cancelled', REJECTED: 'Declined',
  AWAITING_OUTCOME: 'Awaiting team review', EXPIRED: 'Expired', DID_NOT_TAKE_PLACE: 'Did not take place', UNVERIFIED: 'Unverified',
};

export function ConsultationStatusBadge({ status, label }: { status: ConsultationStatus; label?: string }) {
  const text = label ?? labels[status];
  return <AnimatedContent as="span" className="consult-status" data-status={status}
    transitionKey={text} mode="fade">{text}</AnimatedContent>;
}

export function AdminConsultationStatus({ record }: { record: AdminConsultation }) {
  const started = record.startAt && Date.parse(record.startAt) <= Date.parse(record.serverTime);
  const label = record.status === 'AWAITING_OUTCOME' ? 'Awaiting outcome'
    : record.status === 'SCHEDULED' && started ? 'In progress' : undefined;
  return <ConsultationStatusBadge status={record.status} label={label} />;
}

export function ConsultationError({ error, retry, retrying = false }: { error: unknown; retry?: () => void; retrying?: boolean }) {
  const message = error instanceof Error ? error.message : 'Something went wrong. Try again shortly.';
  return <div className="consult-error" role="alert"><p>{message}</p>
    {retry && <Button type="button" variant="outline" className="consult-button" aria-disabled={retrying}
      onClick={() => { if (!retrying) retry(); }}>{retrying ? 'Retrying…' : 'Try again'}</Button>}
  </div>;
}

export function ConsultationSkeleton({ label = 'Loading consultations' }: { label?: string }) {
  return <div className="consult-panel consult-skeleton" role="status" aria-label={label}>
    <div /><div /><div />
  </div>;
}

export function ConsultationPagination({ page, hasMore, loading = false, onPage, label = 'Consultation pages' }: { page: number; hasMore: boolean;
  loading?: boolean; onPage: (page: number) => void; label?: string }) {
  const [hasNavigated, setHasNavigated] = useState(false);
  if (page === 1 && !hasMore && !(hasNavigated && loading)) return null;
  const hasNext = hasMore && !loading;
  function move(target: number) {
    setHasNavigated(true);
    onPage(target);
  }
  return <nav className="consult-pagination" aria-label={label}>
    <Button variant="outline" className="consult-button" aria-disabled={page === 1} onClick={() => { if (page > 1) move(page - 1); }}>Previous</Button>
    <span role="status">{loading ? `Loading page ${page}…` : `Page ${page}`}</span>
    <Button variant="outline" className="consult-button" aria-disabled={!hasNext} onClick={() => { if (hasNext) move(page + 1); }}>Next</Button>
  </nav>;
}
