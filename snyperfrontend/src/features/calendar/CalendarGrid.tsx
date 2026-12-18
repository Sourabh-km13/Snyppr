import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { daysIn, formatDay, isActive, plusDays, shiftMonth, weekStart, type CalendarEvent, type CalendarRange } from './calendar-model';
import { Importance, timing } from './CalendarEvents';

const shortTitles: Record<string, string> = {
  pce: 'PCE & income', gdpAdvance: 'GDP · first', gdpSecond: 'GDP · second', gdpThird: 'GDP · third',
  trade: 'Trade', ukCpi: 'CPI', ukGdp: 'Monthly GDP', ukLabour: 'Labour market', ukRetail: 'Retail sales',
  hicpFlash: 'Flash HICP', hicp: 'HICP', euGdpFirst: 'GDP · first', euGdpFlash: 'GDP · flash',
  euGdp: 'GDP & jobs', euJobs: 'Unemployment', usCpi: 'CPI', jobs: 'Nonfarm payrolls',
  fomc: 'Fed decision', petroleum: 'Crude stocks',
};

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
type Props = {
  range: CalendarRange; supported: CalendarRange; view: 'month' | 'week'; selected: string; today: string; zone: string;
  eventsByDay: Map<string, CalendarEvent[]>; choose: (day: string) => void; open: (id: string, trigger: HTMLElement) => void; showDay: (day: string) => void;
};

export function CalendarGrid({ range, supported, view, selected, today, zone, eventsByDay, choose, open, showDay }: Props) {
  const [focusDay, setFocusDay] = useState(selected);
  const pendingFocus = useRef<string | undefined>(undefined);
  const grid = useRef<HTMLDivElement>(null);
  const days = daysIn(range);
  const fallback = days.find(day => day >= supported.from && day < supported.to);
  const tabDay = days.includes(focusDay) ? focusDay : days.includes(selected) ? selected : fallback;
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    const button = grid.current?.querySelector<HTMLButtonElement>('[data-date="' + pendingFocus.current + '"]');
    if (button) { button.focus(); pendingFocus.current = undefined; }
  });

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      showDay(day);
      return;
    }
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let target: string;
    if (event.key in offsets) target = plusDays(day, offsets[event.key]!);
    else if (event.key === 'Home') target = weekStart(day);
    else if (event.key === 'End') target = plusDays(weekStart(day), 6);
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      const delta = event.key === 'PageUp' ? -1 : 1;
      target = shiftMonth(day, delta * (event.shiftKey ? 12 : 1));
    } else return;
    event.preventDefault();
    if (target < supported.from || target >= supported.to) return;
    pendingFocus.current = target;
    setFocusDay(target);
    if (target < range.from || target >= range.to) choose(target);
  }

  return <div ref={grid} className={'mc-grid mc-' + view} role="grid" aria-label={view === 'month' ? 'Month calendar' : 'Week calendar'}>
    <div className="mc-grid-row mc-weekdays" role="row">{weekdays.map(day => <span key={day} role="columnheader">{day}</span>)}</div>
    {Array.from({ length: days.length / 7 }, (_, index) => <div key={days[index * 7]} className="mc-grid-row" role="row">
      {days.slice(index * 7, index * 7 + 7).map(day => {
        const events = eventsByDay.get(day) ?? [];
        const active = events.filter(isActive);
        const hasHigh = active.some(event => event.importance === 'high');
        const available = day >= supported.from && day < supported.to;
        const visible = view === 'week' ? events : events.slice(0, 3);
        return <div key={day} className="mc-cell" role="gridcell" aria-selected={day === selected}
          data-past={day < today} data-selected={day === selected} data-adjacent={view === 'month' && day.slice(0, 7) !== selected.slice(0, 7)}>
          <button type="button" className="mc-date" data-date={day} aria-current={day === today ? 'date' : undefined}
            aria-label={formatDay(day, { dateStyle: 'full' }) + (available ? ', ' + active.length + ' listed events'
              + (hasHigh ? ', includes high priority' : '') + '. Open day details' : ', outside coverage window')}
            tabIndex={day === tabDay ? 0 : -1} disabled={!available}
            onFocus={() => setFocusDay(day)} onKeyDown={event => moveFocus(event, day)} onClick={() => showDay(day)}>
            <span>{Number(day.slice(-2))}</span>
            <small>{available && active.length > 0 && <>{hasHigh && <Importance value="high" />}{active.length}</>}</small>
          </button>
          <div className="mc-cell-events">
            {visible.map(event => <button key={event.id} type="button" tabIndex={-1} aria-label={event.title + ', ' + event.importance + ' priority'} className="mc-event-chip" data-impact={event.importance}
              onClick={click => open(event.id, click.currentTarget)} title={event.title}>
              {view === 'week' && <small>{timing(event, zone)}</small>}
              <span className="mc-chip-title"><Importance value={event.importance} /> {event.currency} {shortTitles[event.seriesKey] ?? event.title}</span>
            </button>)}
            {visible.length < events.length && <button type="button" tabIndex={-1} className="mc-more" onClick={() => showDay(day)}>+{events.length - visible.length} more</button>}
          </div>
        </div>;
      })}
    </div>)}
  </div>;
}
