import type { economicEvents } from '../../db/schemas/economic-events.schema.ts';

const bls = {
  institution: 'U.S. Bureau of Labor Statistics', currency: 'USD', region: 'US',
  licence: 'https://www.bls.gov/developers/termsOfService.htm',
  notice: 'BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov.',
};
export const publishers = {
  bea: {
    institution: 'U.S. Bureau of Economic Analysis', currency: 'USD', region: 'US',
    feed: 'https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics',
    url: 'https://www.bea.gov/news/schedule', licence: 'https://www.bea.gov/help/faq/147',
    notice: 'Source: U.S. Bureau of Economic Analysis.',
  },
  ons: {
    institution: 'Office for National Statistics', currency: 'GBP', region: 'UK',
    feed: 'https://www.ons.gov.uk/calendar/releasecalendar',
    url: 'https://www.ons.gov.uk/releasecalendar', licence: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
    notice: 'Source: Office for National Statistics. Contains public sector information licensed under the Open Government Licence v3.0.',
  },
  eurostat: {
    institution: 'Eurostat', currency: 'EUR', region: 'EU / euro area',
    feed: 'https://ec.europa.eu/eurostat/o/calendars/eventsIcal?theme=0&category=2',
    url: 'https://ec.europa.eu/eurostat/news/release-calendar', licence: 'https://ec.europa.eu/eurostat/help/copyright-notice',
    notice: 'Source: Eurostat, Euro indicators release calendar. Selected and relabelled by Snyperr. Eurostat is not responsible for these changes.',
  },
  'bls-cpi': { ...bls, feed: 'https://www.bls.gov/schedule/news_release/cpi.htm', url: 'https://www.bls.gov/schedule/news_release/cpi.htm' },
  'bls-jobs': { ...bls, feed: 'https://www.bls.gov/schedule/news_release/empsit.htm', url: 'https://www.bls.gov/schedule/news_release/empsit.htm' },
  fed: {
    institution: 'Federal Reserve Board', currency: 'USD', region: 'US',
    feed: 'https://www.federalreserve.gov/json/calendar.json',
    url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',
    licence: 'https://www.federalreserve.gov/disclaimer.htm', notice: 'Source: Federal Reserve Board.',
  },
  eia: {
    institution: 'U.S. Energy Information Administration', currency: 'USD', region: 'US',
    feed: 'https://www.eia.gov/petroleum/supply/weekly/schedule.php', url: 'https://www.eia.gov/petroleum/supply/weekly/schedule.php',
    licence: 'https://www.eia.gov/about/copyrights_reuse.php', notice: 'Source: U.S. Energy Information Administration, Weekly Petroleum Status Report schedule.',
  },
};
export type Source = keyof typeof publishers;

function series(source: Source, title: string, category: string, explanation: string, importance: 'high' | 'medium' = 'high') {
  return { source, title, category, explanation, importance };
}
export const catalogue = {
  pce: series('bea', 'US personal income and outlays (PCE)', 'inflation', 'Includes household spending and the PCE price index.'),
  gdpAdvance: series('bea', 'US GDP · advance estimate', 'growth', 'First estimate of quarterly output.'),
  gdpSecond: series('bea', 'US GDP · second estimate', 'growth', 'Updates quarterly output as more data arrive.', 'medium'),
  gdpThird: series('bea', 'US GDP · third estimate', 'growth', 'Third estimate for the same quarter.', 'medium'),
  trade: series('bea', 'US international trade', 'trade', 'Goods and services exports and imports.', 'medium'),
  ukCpi: series('ons', 'UK consumer price inflation', 'inflation', 'Annual change in consumer prices across the UK.'),
  ukGdp: series('ons', 'UK monthly GDP', 'growth', 'Monthly estimate of UK output.'),
  ukLabour: series('ons', 'UK labour market', 'employment', 'Estimates of employment, unemployment and pay.', 'medium'),
  ukRetail: series('ons', 'Great Britain retail sales', 'consumption', 'Measures retail spending and sales volumes.', 'medium'),
  hicpFlash: series('eurostat', 'Euro area inflation · flash', 'inflation', 'First estimate of harmonised consumer price inflation.'),
  hicp: series('eurostat', 'Inflation (HICP)', 'inflation', 'Harmonised index of consumer prices for European economies.', 'medium'),
  euGdpFirst: series('eurostat', 'EU and euro area GDP · preliminary flash', 'growth', 'Early estimate of quarterly output.'),
  euGdpFlash: series('eurostat', 'EU and euro area GDP and employment · flash', 'growth', 'Updated output and employment estimates.', 'medium'),
  euGdp: series('eurostat', 'GDP main aggregates and employment', 'growth', 'Detailed output and employment estimates.', 'medium'),
  euJobs: series('eurostat', 'European unemployment', 'employment', 'Comparable unemployment statistics.', 'medium'),
  usCpi: series('bls-cpi', 'US consumer price index', 'inflation', 'All-items CPI for urban consumers. The index level is measured in points.'),
  jobs: series('bls-jobs', 'US employment situation · nonfarm payrolls', 'employment', 'Payroll changes and the household survey unemployment rate are separate measures.'),
  fomc: series('fed', 'FOMC policy decision', 'policy', 'Scheduled policy announcement. The rate outcome is unconfirmed.'),
  petroleum: series('eia', 'US crude oil inventories', 'energy', 'Weekly Petroleum Status Report covering US crude stocks and petroleum supply.', 'medium'),
};
export type Series = keyof typeof catalogue;
export type EventRow = typeof economicEvents.$inferSelect;
export type Release = Pick<EventRow, 'occurrenceKey' | 'sourceDate' | 'scheduledAt' | 'referencePeriod' | 'sequence' | 'status'> & { seriesKey: Series };

const blsApi = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
export const measures = {
  D7G7: { series: 'ukCpi', label: 'All-items CPI, annual change', unit: '%', url: 'https://www.ons.gov.uk/generator?format=csv&uri=%2Feconomy%2Finflationandpriceindices%2Ftimeseries%2Fd7g7%2Fmm23' },
  CUUR0000SA0: { series: 'usCpi', label: 'CPI-U, all items, US city average, unadjusted (1982–84 = 100)', unit: 'index points', url: blsApi + 'CUUR0000SA0' },
  CES0000000001: { series: 'jobs', label: 'Nonfarm payrolls, monthly change, seasonally adjusted', unit: 'thousand jobs', url: blsApi + 'CES0000000001' },
  LNS14000000: { series: 'jobs', label: 'Unemployment rate, seasonally adjusted', unit: '%', url: blsApi + 'LNS14000000' },
} as const;
export type Measure = keyof typeof measures;
export const measureKeys = Object.keys(measures) as Measure[];
