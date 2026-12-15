import { useId, useState, type AriaAttributes } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Popover } from 'radix-ui';
import { DayPicker } from 'react-day-picker';
import { Button } from '@/components/workspace-ui/button';

const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function dateValue(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

// shadcn's date picker composition: a Radix Popover with a DayPicker calendar.
export function SetupDeadline({ id, value, onChange, inDialog, ...aria }: {
  id: string; value: string; onChange: (value: string) => void; inDialog?: boolean;
} & Pick<AriaAttributes, 'aria-invalid' | 'aria-describedby'>) {
  const timeId = useId();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState<Date>();
  const [time, setTime] = useState('');
  const selected = value ? new Date(value) : undefined;
  const content = <Popover.Content className="setup-deadline-popover" align="start" sideOffset={6} aria-label="Entry deadline">
      <DayPicker className="setup-calendar" mode="single" autoFocus selected={day} onSelect={setDay}
        defaultMonth={day} disabled={{ before: new Date(new Date().setHours(0, 0, 0, 0)) }}
        components={{ Chevron: ({ orientation }) => orientation === 'left'
          ? <ChevronLeft size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" /> }} />
      <div className="setup-deadline-time">
        <label htmlFor={timeId}>Time <span>· Local</span></label>
        <input id={timeId} name="entry-time" type="time" value={time} onChange={event => setTime(event.target.value)} />
      </div>
      <div className="setup-deadline-actions">
        {value && <Button variant="ghost" type="button" onClick={() => { onChange(''); setOpen(false); }}>Clear</Button>}
        <Button type="button" disabled={!day || !time} onClick={() => {
          if (day && time) onChange(dateValue(day) + 'T' + time);
          setOpen(false);
        }}>Done</Button>
      </div>
    </Popover.Content>;
  return <Popover.Root open={open} onOpenChange={next => {
    if (next) { setDay(selected); setTime(value.slice(11, 16)); }
    setOpen(next);
  }}>
    <Popover.Trigger asChild>
      <Button type="button" variant="outline" id={id} className="setup-deadline-trigger" data-deadline-trigger
        aria-label={selected ? 'Entry deadline, ' + dateFormatter.format(selected) : 'Choose entry deadline'} {...aria}>
        <CalendarDays size={16} aria-hidden="true" />
        <span>{selected ? dateFormatter.format(selected) : 'Choose date & time'}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
    </Popover.Trigger>
    {inDialog ? content : <Popover.Portal>{content}</Popover.Portal>}
  </Popover.Root>;
}
