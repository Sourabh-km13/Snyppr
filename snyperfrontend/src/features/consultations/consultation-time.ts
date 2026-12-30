import { localDay, plusDays } from '../calendar/calendar-model.ts';
import type { Meeting } from './consultation-api.ts';

// Asia/Kolkata uses UTC+05:30 for all future meeting dates.
export function meetingInstant(day: string, time = '00:00') {
  return `${day}T${time}:00+05:30`;
}

export function dayWindow(day: string) {
  return { from: meetingInstant(day), to: meetingInstant(plusDays(day, 1)) };
}

export function meetingEnd(start: string, duration: number) {
  return new Date(Date.parse(start) + duration * 60_000);
}

export function overlaps(start: number, end: number, meeting: { startAt: string; endAt: string }) {
  return Date.parse(meeting.startAt) < end && Date.parse(meeting.endAt) > start;
}

export function calendarDayMeetings(day: string, meetings: readonly Meeting[]) {
  const { from, to } = dayWindow(day);
  const start = Date.parse(from);
  const end = Date.parse(to);
  const list = meetings.filter(meeting => overlaps(start, end, meeting));
  const scheduledCount = list.filter(meeting => meeting.status === 'SCHEDULED').length;
  return { list, scheduledCount };
}

export function meetingDate(value: string | number | Date, timeZone: string, style: 'full' | 'medium' = 'medium') {
  return new Intl.DateTimeFormat('en-IN', { timeZone, dateStyle: style }).format(new Date(value));
}

export function meetingTime(value: string | number | Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(value));
}

export function consultationDeadline(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-IN', { timeZone, dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(value));
}

export function requestAge(createdAt: string, serverTime: string) {
  const minutes = Math.max(0, Math.floor((Date.parse(serverTime) - Date.parse(createdAt)) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

export function meetingTimes(start: string, end: string, zone: string) {
  const overnight = localDay(Date.parse(start), zone) !== localDay(Date.parse(end), zone);
  return `${meetingTime(start, zone)} – ${overnight ? `${meetingDate(end, zone)}, ` : ''}${meetingTime(end, zone)}`;
}
