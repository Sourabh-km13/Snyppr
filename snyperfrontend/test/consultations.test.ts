import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarDayMeetings, dayWindow, meetingEnd, meetingInstant, meetingTimes, overlaps } from '../src/features/consultations/consultation-time.ts';
import type { Meeting } from '../src/features/consultations/consultation-api.ts';

test('scheduling uses Kolkata dates and previews a meeting crossing midnight', () => {
  const start = meetingInstant('2026-12-18', '23:45');
  const end = meetingEnd(start, 45).toISOString();
  assert.equal(end, '2026-12-18T19:00:00.000Z');
  assert.match(meetingTimes(start, end, 'Asia/Kolkata'), /19 Dec 2026/);
  assert.deepEqual(dayWindow('2026-12-31'), { from: '2026-12-31T00:00:00+05:30', to: '2027-01-01T00:00:00+05:30' });
});

test('calendar availability blocks intersections and permits adjacent slots', () => {
  const meeting = { startAt: '2026-12-18T10:30:00+05:30', endAt: '2026-12-18T11:00:00+05:30' };
  const time = (value: string) => Date.parse(meetingInstant('2026-12-18', value));
  assert.equal(overlaps(time('10:45'), time('11:15'), meeting), true);
  assert.equal(overlaps(time('11:00'), time('11:30'), meeting), false);
  assert.equal(overlaps(time('10:00'), time('10:30'), meeting), false);
});

test('calendar marks scheduled days across midnight and leaves completed-only days unmarked', () => {
  const scheduled: Meeting = { id: 'scheduled', name: 'Scheduled', status: 'SCHEDULED',
    startAt: meetingInstant('2026-12-18', '23:45'), endAt: meetingInstant('2026-12-19', '00:15'), durationMinutes: 30 };
  const completed: Meeting = { id: 'completed', name: 'Completed', status: 'COMPLETED',
    startAt: meetingInstant('2026-12-17', '23:30'), endAt: meetingInstant('2026-12-18'), durationMinutes: 30 };

  assert.deepEqual(calendarDayMeetings('2026-12-17', [completed, scheduled]), { list: [completed], scheduledCount: 0 });
  assert.deepEqual(calendarDayMeetings('2026-12-18', [completed, scheduled]), { list: [scheduled], scheduledCount: 1 });
  assert.deepEqual(calendarDayMeetings('2026-12-19', [completed, scheduled]), { list: [scheduled], scheduledCount: 1 });
});
