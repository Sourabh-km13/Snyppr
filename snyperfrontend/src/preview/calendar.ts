export type ImpactLevel = 'High' | 'Medium' | 'Low' | 'Holiday';

export interface CalendarEvent {
  id:          string;
  title:       string;
  currency:    string;          // ISO currency code e.g. 'USD', 'EUR'
  datetime:    Date;            // UTC Date object
  impact:      ImpactLevel;
  forecast:    string | null;   // e.g. '0.3%', null if not available
  previous:    string | null;   // e.g. '0.2%'
  isUpcoming:  boolean;         // true = hasn't happened yet
  minutesAway: number | null;   // null if in the past; minutes until event
}

export const HIGH_IMPACT_KEYWORDS = [
  'cpi', 'pce', 'inflation', 'interest rate', 'rate decision', 'rate statement',
  'fomc', 'federal reserve', 'fed chair', 'powell',
  'ecb', 'lagarde', 'boe', 'rba', 'boj',
  'nfp', 'non-farm', 'employment', 'unemployment',
  'gdp', 'pmi', 'ism', 'retail sales',
  'jobless claims', 'trade balance',
];

export async function fetchCalendarEvents({ upcomingOnly = false, highImpactOnly = false, limit = 50 } = {}): Promise<CalendarEvent[]> {
  const fixtures: [string, string, ImpactLevel, number, string, string][] = [
    ['Retail Sales', 'USD', 'Medium', -120, '0.3%', '0.2%'],
    ['Consumer Price Index', 'USD', 'High', 90, '0.2%', '0.3%'],
    ['Manufacturing PMI', 'EUR', 'Medium', 360, '50.5', '50.1'],
    ['Interest Rate Decision', 'GBP', 'High', 1440, '4.0%', '4.0%'],
  ];
  return fixtures.map(([title, currency, impact, minutes, forecast, previous], index) => ({
    id: 'sample-event-' + index, title, currency, impact, forecast, previous,
    datetime: new Date(Date.now() + minutes * 60_000), isUpcoming: minutes > 0, minutesAway: minutes > 0 ? minutes : null,
  })).filter((event) => (!upcomingOnly || event.isUpcoming) && (!highImpactOnly || event.impact === 'High')).slice(0, limit);
}

export function clearCalendarCache() {}
