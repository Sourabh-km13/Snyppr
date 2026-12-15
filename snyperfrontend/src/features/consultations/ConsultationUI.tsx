import { useRef, useState, type ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { X } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import type { Consultation, ConsultationStatus } from './consultation-api';
import './consultations.css';

const labels: Record<ConsultationStatus, string> = {
  REQUESTED: 'Requested', SCHEDULED: 'Scheduled', COMPLETED: 'Completed', CANCELLED: 'Cancelled', REJECTED: 'Rejected',
};

export function ConsultationStatusBadge({ status, label }: { status: ConsultationStatus; label?: string }) {
  return <span className="consult-status" data-status={status}>{label ?? labels[status]}</span>;
}

export function AdminConsultationStatus({ record }: { record: Consultation }) {
  const now = Date.now();
  const started = record.startAt && Date.parse(record.startAt) <= now;
  const ended = record.endAt && Date.parse(record.endAt) <= now;
  const label = record.status === 'SCHEDULED' ? ended ? 'Awaiting completion' : started ? 'In progress' : undefined : undefined;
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

export function ConsultationDialog({ title, description, children, busy = false, close }: {
  title: string; description: string; children: ReactNode; busy?: boolean; close: () => void;
}) {
  const trigger = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) close(); }}>
    <Dialog.Portal container={document.querySelector<HTMLElement>('.trading-workspace')}>
      <Dialog.Overlay className="consult-overlay" />
      <Dialog.Content className="consult-dialog" onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (trigger.current?.isConnected) trigger.current.focus();
          else document.getElementById('consult-page-heading')?.focus();
        }}>
        <header className="consult-dialog-heading"><div><Dialog.Title>{title}</Dialog.Title><Dialog.Description>{description}</Dialog.Description></div>
          <Dialog.Close asChild><Button className="consult-icon" variant="ghost" aria-label="Close dialog" disabled={busy}><X aria-hidden="true" /></Button></Dialog.Close>
        </header>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
