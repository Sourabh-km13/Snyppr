import { Clock3 } from 'lucide-react';
import { useUIStore } from '@/state/useUIStore';
import type { WaitSummary } from './setup-api';
import { readableDate } from './setup-api';
import { waitZoneColors } from './setup-levels';
import { formatPrice, type Market } from './market';

export function WaitCard({ wait, market }: { wait: WaitSummary; market: Market }) {
  const colors = useUIStore(state => waitZoneColors[state.theme]);
  const price = (value: string) => formatPrice(value, { precision: market.precision });
  return <article className="setup-ticket" data-side="WAIT">
    <div className="ticket-heading">
      <h3>Trade setup</h3>
      {wait.publishedAt && <time className="ticket-status" dateTime={wait.publishedAt}>{readableDate(wait.publishedAt)}</time>}
    </div>
    <section className="ticket-entry">
      <div className="ticket-entry-level">
        <span><span>Signal</span><span className="ticket-direction"><Clock3 size={18} aria-hidden="true" />Wait</span></span>
        <strong className="ticket-figure">No entry signal</strong>
      </div>
    </section>
    {wait.zones.length > 0 && <table className="ticket-levels ticket-zones">
      <caption className="sr-only">Marked chart zones</caption>
      <colgroup><col /><col /></colgroup>
      <thead><tr><th scope="col">Zone</th><th scope="col">Price range (USDT)</th></tr></thead>
      <tbody>{wait.zones.map((zone, index) => <tr key={index}>
        <th scope="row"><span><i aria-hidden="true" className="setup-level-swatch" style={{ color: colors[zone.color] }} />{zone.name}</span></th>
        <td className="ticket-level-price">{price(zone.low)} – {price(zone.high)}</td>
      </tr>)}</tbody>
    </table>}
    <section className="ticket-thesis">
      <h3>AI analysis</h3>
      <p>{wait.summary}</p>
    </section>
  </article>;
}
