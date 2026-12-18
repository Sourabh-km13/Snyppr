import { Check, Clock3, Target, X } from 'lucide-react';
import { formatPrice } from './market';
import { readableDate, type Setup } from './setup-api';

const milestones = {
  PUBLISHED: { label: 'Setup published', Icon: Check },
  ENTRY: { label: 'Entry observed', Icon: Check },
  TP1: { label: 'First target reached', Icon: Target },
  TP2: { label: 'Final target reached', Icon: Target },
  STOP: { label: 'Stop-loss hit', Icon: X },
  EXPIRED: { label: 'Entry expired', Icon: Clock3 },
  CANCELLED: { label: 'Setup cancelled', Icon: X },
  MANUALLY_CLOSED: { label: 'Setup closed by admin', Icon: X },
};

export default function TradeJourney({ setup, precision }: { setup: Setup; precision: number }) {
  const events: Setup['events'] = [{ kind: 'PUBLISHED', time: setup.publishedAt }, ...setup.events];
  events.sort((left, right) => Date.parse(left.time) - Date.parse(right.time));
  return <section className="ticket-section">
    <h3>Trade journey</h3>
    <ol className="ticket-journey">
      {events.map((event) => {
        const milestone = milestones[event.kind as keyof typeof milestones];
        const Icon = milestone?.Icon ?? Check;
        return <li key={event.kind + event.time} data-outcome={event.kind}>
          <span className="ticket-milestone" aria-hidden="true"><Icon size={14} /></span>
          <div>
            <strong>{milestone?.label ?? 'Setup updated'}</strong>
            <time dateTime={event.time}>{readableDate(event.time)}</time>
            {event.reason && <p>{event.reason}</p>}
          </div>
          {event.price && <span className="ticket-event-price">{formatPrice(event.price, { precision })}</span>}
        </li>;
      })}
      {!setup.closedAt && <li className="ticket-journey-pending" aria-current="step">
        <span className="ticket-milestone" aria-hidden="true"><Clock3 size={14} /></span>
        <div><strong>{setup.state === 'WAITING' ? 'Waiting for entry' : 'Trade active'}</strong>
          {setup.trackingState === 'CURRENT' && <p>{setup.state === 'WAITING' ? 'A trade inside the zone starts the setup.' : 'Tracking the remaining targets and stop.'}</p>}
        </div>
      </li>}
    </ol>
    {setup.trackedThroughAt && <p className="ticket-caption">Tracked through <time dateTime={setup.trackedThroughAt}>{readableDate(setup.trackedThroughAt)}</time></p>}
  </section>;
}
