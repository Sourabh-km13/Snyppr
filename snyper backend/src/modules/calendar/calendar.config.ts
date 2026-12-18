import { publishers, type Source } from './catalogue.ts';

export function flag(value: string | undefined, key: string) {
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  throw new Error(key + ' must be true or false');
}

export function isPublicContactUrl(contact: string) {
  return contact.length <= 200 && /^https:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/[\w./-]*)?$/.test(contact) && URL.canParse(contact);
}

export function readCalendarConfig(env: NodeJS.ProcessEnv) {
  const enabled = flag(env.CALENDAR_ENABLED, 'CALENDAR_ENABLED');
  const sync = flag(env.CALENDAR_SYNC_ENABLED, 'CALENDAR_SYNC_ENABLED');
  const sources = [...new Set(env.CALENDAR_SOURCES?.split(',').map((s) => s.trim())
    ?? ['bea', 'ons', 'eurostat', 'fed', 'eia', 'ecb', 'boe', 'boc', 'boj', 'snb', 'rba', 'rbnz'])];
  if (!sources.every((s): s is Source => Object.hasOwn(publishers, s))) throw new Error('Invalid CALENDAR_SOURCES');
  const fredApiKey = sources.includes('fred') ? env.FRED_API_KEY?.trim() : undefined;
  if (sources.includes('fred') && !fredApiKey) throw new Error('FRED_API_KEY is required when CALENDAR_SOURCES includes fred');
  const contact = env.CALENDAR_CONTACT_URL ?? '';
  if (sync && !isPublicContactUrl(contact)) {
    throw new Error('Calendar sync requires a public HTTPS CALENDAR_CONTACT_URL');
  }
  // Forex Factory grants no redistribution rights, so it stays off unless an operator opts in.
  const marketEvents = flag(env.CALENDAR_FOREXFACTORY_ENABLED, 'CALENDAR_FOREXFACTORY_ENABLED');
  return { enabled, sync, sources, marketEvents, fredApiKey, agent: 'SnyperCalendar/1.0 (+' + contact + ')' };
}
