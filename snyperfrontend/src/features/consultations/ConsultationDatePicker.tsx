import { useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { Popover } from 'radix-ui';
import { DayPicker, TZDate } from 'react-day-picker';
import { Button } from '@/components/workspace-ui/button';
import { formatDay, localDay } from '../calendar/calendar-model';
import { meetingInstant } from './consultation-time';

export function ConsultationDatePicker({ label, value, onChange, zone, min }: {
  label: string; value: string; onChange: (value: string) => void; zone: string; min?: string;
}) {
  const [open, setOpen] = useState(false);
  const popover = useRef<HTMLDivElement>(null);
  const selected = value ? new TZDate(meetingInstant(value), zone) : undefined;
  const earliest = min ? new TZDate(meetingInstant(min), zone) : undefined;
  const displayDate = value ? formatDay(value, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Any date';

  return <div className="consult-field">
    <span className="consult-field-label">{label}</span>
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button type="button" variant="outline" className="consult-field-trigger" aria-label={`${label}, ${displayDate}`}>
          <CalendarDays aria-hidden="true" />
          <span>{displayDate}</span>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content ref={popover} className="motion-popover consult-date-popover" aria-label={`${label} calendar`} align="start" sideOffset={6}
          collisionPadding={8} onOpenAutoFocus={event => {
            const dayButton = popover.current?.querySelector<HTMLButtonElement>('.rdp-day_button[tabindex="0"]');
            if (dayButton) { event.preventDefault(); dayButton.focus(); }
          }} onCloseAutoFocus={event => {
            const focused = document.activeElement;
            if (focused && focused !== document.body && focused.isConnected) event.preventDefault();
          }}>
          <DayPicker className="consult-date-picker" mode="single" required weekStartsOn={1} timeZone={zone}
            selected={selected} defaultMonth={selected} startMonth={earliest} disabled={earliest ? { before: earliest } : undefined}
            onSelect={date => { onChange(localDay(date.getTime(), zone)); setOpen(false); }}
            components={{ Chevron: ({ orientation }) => orientation === 'left'
              ? <ChevronLeft size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" /> }} />
          {!min && value && <div className="consult-date-actions">
            <Button type="button" variant="ghost" onClick={() => { onChange(''); setOpen(false); }}>Clear date</Button>
          </div>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  </div>;
}
