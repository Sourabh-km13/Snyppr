export const calendarEventIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function calendarEventLink(id: string | null) {
  return id && calendarEventIdPattern.test(id) ? '/calendar?event=' + id : undefined;
}
