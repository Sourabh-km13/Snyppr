import { useId, useState } from 'react';

type AccountMetrics = {
  users: { total: number; active: number; suspended: number };
  subscriptions: Record<string, number>;
};

type Slice = { label: string; value: number; color: string };
const formatCount = new Intl.NumberFormat();

function AccountDonut({ title, total, slices }: { title: string; total: number; slices: Slice[] }) {
  const titleId = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const active = slices.find(slice => slice.label === selected);
  const chartTotal = slices.reduce((sum, slice) => sum + slice.value, 0);
  let position = 0;
  const stops = chartTotal > 0 ? slices.filter(slice => slice.value > 0).map(slice => {
    const start = position;
    position += slice.value / chartTotal * 100;
    const color = active && active !== slice ? `color-mix(in srgb, ${slice.color} 35%, var(--desk-panel))` : slice.color;
    return `${color} ${start}% ${position}%`;
  }) : [];
  const background = stops.length ? `conic-gradient(${stops.join(', ')})` : 'var(--desk-subtle)';

  return <section className="admin-account-chart" aria-labelledby={titleId}>
    <h3 id={titleId}>{title}</h3>
    <div className="admin-account-chart-content">
      <div className="admin-account-donut">
        <div className="admin-account-ring" aria-hidden="true" style={{ background }} />
        <div className="admin-account-chart-total" role="status">
          <strong>{formatCount.format(active?.value ?? total)}</strong><span>{active?.label ?? 'Total'}</span>
        </div>
      </div>
      <ul className="admin-account-legend">
        {slices.map(slice => <li key={slice.label}>
          <button type="button" aria-pressed={selected === slice.label}
            onClick={() => setSelected(current => current === slice.label ? null : slice.label)}>
            <span className="admin-account-swatch" style={{ background: slice.color }} aria-hidden="true" />
            <span>{slice.label}</span><strong>{formatCount.format(slice.value)}</strong>
          </button>
        </li>)}
      </ul>
    </div>
  </section>;
}

export default function AccountCharts({ users, subscriptions }: AccountMetrics) {
  const status = [
    { label: 'Active', value: users.active, color: 'var(--desk-up)' },
    { label: 'Suspended', value: users.suspended, color: 'var(--desk-down)' },
  ];
  const plans = [
    { label: 'Free', value: subscriptions.FREE ?? 0, color: 'var(--desk-muted)' },
    { label: 'Standard', value: subscriptions.STANDARD ?? 0, color: 'var(--desk-up)' },
    { label: 'Premium', value: subscriptions.PREMIUM ?? 0, color: 'var(--desk-purple)' },
  ];
  return <div className="admin-account-charts">
    <AccountDonut title="Account status" total={users.total} slices={status} />
    <AccountDonut title="Current plans" total={plans.reduce((sum, slice) => sum + slice.value, 0)} slices={plans} />
  </div>;
}
