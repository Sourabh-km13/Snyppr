import { createContext, useContext, useId, useMemo, useState } from 'react';
import { Pie, PieChart, ResponsiveContainer, Sector, type PieSectorShapeProps } from 'recharts';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { cssEasing, milliseconds, motionTokens } from '@/lib/motion/tokens';

type AccountMetrics = {
  users: { total: number; active: number; suspended: number };
  subscriptions: Record<string, number>;
};

type Slice = { label: string; value: number; fill: string };
const formatCount = new Intl.NumberFormat();
const selection = createContext<string | null>(null);
const chartMargin = { top: 0, right: 0, bottom: 0, left: 0 };

function AccountSector(props: PieSectorShapeProps) {
  const selected = useContext(selection);
  return <g className="admin-account-sector" data-dimmed={Boolean(selected && selected !== props.name)}>
    <Sector {...props} />
  </g>;
}

function AccountDonut({ title, total, slices }: { title: string; total: number; slices: Slice[] }) {
  const titleId = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const active = slices.find(slice => slice.label === selected);
  const empty = slices.every(slice => slice.value === 0);

  return <section className="admin-account-chart" aria-labelledby={titleId}>
    <h3 id={titleId}>{title}</h3>
    <div className="admin-account-chart-content">
      <div className="admin-account-donut">
        <div className="admin-account-ring" aria-hidden="true" data-empty={empty}>
          {!empty && <selection.Provider value={selected}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart margin={chartMargin} accessibilityLayer={false}>
                <Pie data={slices} nameKey="label" dataKey="value" innerRadius="78%" outerRadius="100%"
                  startAngle={90} endAngle={-270} stroke="none" rootTabIndex={-1} shape={AccountSector}
                  isAnimationActive={!reduced} animationDuration={milliseconds(motionTokens.duration.chart)}
                  animationEasing={cssEasing(motionTokens.easing.standard)} />
              </PieChart>
            </ResponsiveContainer>
          </selection.Provider>}
        </div>
        <div className="admin-account-chart-total" role="status">
          <strong><AnimatedNumber value={active?.value ?? total} animateOnMount /></strong><span>{active?.label ?? 'Total'}</span>
        </div>
      </div>
      <ul className="admin-account-legend">
        {slices.map(slice => <li key={slice.label}>
          <button type="button" aria-pressed={selected === slice.label}
            onClick={() => setSelected(current => current === slice.label ? null : slice.label)}>
            <span className="admin-account-swatch" style={{ background: slice.fill }} aria-hidden="true" />
            <span>{slice.label}</span><strong>{formatCount.format(slice.value)}</strong>
          </button>
        </li>)}
      </ul>
    </div>
  </section>;
}

export default function AccountCharts({ users, subscriptions }: AccountMetrics) {
  const { active, suspended } = users;
  const { FREE = 0, STANDARD = 0, PREMIUM = 0 } = subscriptions;
  const status = useMemo(() => [
    { label: 'Active', value: active, fill: 'var(--desk-up)' },
    { label: 'Suspended', value: suspended, fill: 'var(--desk-down)' },
  ], [active, suspended]);
  const plans = useMemo(() => [
    { label: 'Free', value: FREE, fill: 'var(--desk-muted)' },
    { label: 'Standard', value: STANDARD, fill: 'var(--desk-up)' },
    { label: 'Premium', value: PREMIUM, fill: 'var(--desk-purple)' },
  ], [FREE, STANDARD, PREMIUM]);
  return <div className="admin-account-charts">
    <AccountDonut title="Account status" total={users.total} slices={status} />
    <AccountDonut title="Current plans" total={plans.reduce((sum, slice) => sum + slice.value, 0)} slices={plans} />
  </div>;
}
