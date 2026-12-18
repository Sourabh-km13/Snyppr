import { useMemo } from 'react';
import { formatDay, formatTime, localDay, type CalendarEvent } from './calendar-model';
import { fxOpen, sessionDay, weekendReopen } from './sessions';

export function SessionClock({ now, zone, preview, stopPreview }: {
  now: number; zone: string; preview?: CalendarEvent; stopPreview: () => void;
}) {
  const day = preview?.displayDate ?? localDay(now, zone);
  const { start, end, tracks } = useMemo(() => sessionDay(day, zone), [day, zone]);
  const marker = preview ? (preview.scheduledAt ? Date.parse(preview.scheduledAt) : null) : now;
  const hasMarker = marker !== null && marker >= start && marker < end;
  const position = (time: number) => (time - start) / Math.max(1, end - start) * 100;
  const active = hasMarker ? tracks.filter(track => track.spans.some(span => span.start <= marker && span.end > marker)).map(track => track.name) : [];
  const reopen = hasMarker && !fxOpen(marker) ? weekendReopen(marker) : null;
  const boundaries = tracks.flatMap(track => track.spans.flatMap(span => [
    { time: span.start, label: track.name + ' opens' }, { time: span.end, label: track.name + ' closes' },
  ])).filter(point => hasMarker && point.time > marker && point.time < end).sort((a, b) => a.time - b.time);
  const overlap = tracks[2]!.spans.flatMap(a => tracks[3]!.spans.map(b => ({
    start: Math.max(a.start, b.start), end: Math.min(a.end, b.end),
  }))).filter(span => span.start < span.end);
  const spanStyle = (span: { start: number; end: number }) => ({
    left: position(span.start) + '%', width: (position(span.end) - position(span.start)) + '%',
  });
  const tickLabels = [0, .25, .5, .75, 1].map(fraction => formatTime(start + fraction * (end - start), zone));
  return <section className="mc-panel mc-session" aria-labelledby="mc-session-title">
    <header className="mc-panel-head"><div>
      <h2 id="mc-session-title" tabIndex={-1}>Market sessions</h2>
      <p className="mc-muted">{formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
      {preview && <button type="button" className="mc-control" onClick={stopPreview}>Back to now</button>}
    </header>
    <p className="mc-session-state">{preview ? 'Release preview · ' : 'Now · '}
      {hasMarker ? formatTime(marker, zone) + ' · ' + (active.length ? active.join(' + ') : fxOpen(marker) ? 'FX open outside tracked sessions' : 'FX closed for the weekend') : 'Time unconfirmed'}
    </p>
    <div className="mc-timeline">
      <div className="mc-ticks" aria-hidden><span /> <div>{tickLabels.map((label, i) => <span key={i}>{label}</span>)}</div></div>
      {!!overlap.length && <div className="mc-overlap-track" aria-hidden>
        {overlap.map(span => <span className="mc-overlap" key={span.start} style={spanStyle(span)} />)}
      </div>}
      {tracks.map(track => <div className="mc-track" key={track.name}>
        <span>{track.name}</span>
        <div className="mc-lane">
          {track.spans.map(span => <span key={span.start} className="mc-band" aria-hidden
            data-open={hasMarker && span.start <= marker && marker < span.end} style={spanStyle(span)} />)}
          {hasMarker && <span className="mc-needle" aria-hidden style={{ left: position(marker) + '%' }} />}
          <span className="sr-only">{track.spans.map(span => formatTime(span.start, zone) + ' to ' + (span.end === end ? 'end of day' : formatTime(span.end, zone))).join(', ') || 'Closed'}</span>
        </div>
      </div>)}
    </div>
    <div className="mc-session-footer">
      <p>London–New York overlap {overlap.length ? overlap.map(span => formatTime(span.start, zone) + '–' + formatTime(span.end, zone)).join(', ') : 'unavailable on this date'}.
        {end - start !== 86_400_000 && <> This local day spans {(end - start) / 3_600_000} hours due to a clock change.</>}
      </p>
      {reopen && <p>FX reopens {formatDay(localDay(reopen, zone), { weekday: 'long' })} at {formatTime(reopen, zone)}.</p>}
      {!reopen && boundaries[0] && <p>Next on this date · {boundaries[0].label} at {formatTime(boundaries[0].time, zone)}.</p>}
      <p>Indicative FX sessions. Holidays and venue hours can differ.</p>
    </div>
  </section>;
}
