import type { economicEvents } from '../../db/schemas/economic-events.schema.ts';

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
  fred: {
    institution: 'Federal Reserve Bank of St. Louis (FRED)', currency: 'USD', region: 'US',
    feed: 'https://api.stlouisfed.org/fred/release/dates', url: 'https://fred.stlouisfed.org/releases/calendar',
    licence: 'https://fred.stlouisfed.org/docs/api/terms_of_use.html',
    notice: 'This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.',
  },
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
  ecb: {
    institution: 'European Central Bank', currency: 'EUR', region: 'EU / euro area', feed: null,
    url: 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html',
    licence: 'https://www.ecb.europa.eu/services/using-our-site/disclaimer/html/index.en.html',
    notice: 'Source: European Central Bank. Meeting dates copied from the official schedule.',
  },
  boe: {
    institution: 'Bank of England', currency: 'GBP', region: 'UK', feed: null,
    url: 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates',
    licence: 'https://www.bankofengland.co.uk/legal',
    notice: 'Source: Bank of England. Meeting dates copied from the official schedule.',
  },
  boc: {
    institution: 'Bank of Canada', currency: 'CAD', region: 'Canada', feed: null,
    url: 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/',
    licence: 'https://www.bankofcanada.ca/terms/',
    notice: 'Source: Bank of Canada. Meeting dates copied from the official schedule.',
  },
  boj: {
    institution: 'Bank of Japan', currency: 'JPY', region: 'Japan', feed: null,
    url: 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm',
    licence: 'https://www.boj.or.jp/en/about/copyright.htm',
    notice: 'Source: Bank of Japan. Meeting dates copied from the official schedule.',
  },
  snb: {
    institution: 'Swiss National Bank', currency: 'CHF', region: 'Switzerland', feed: null,
    url: 'https://www.snb.ch/en/services-events/digital-services/event-schedule',
    licence: 'https://www.snb.ch/en/srv/disclaimer_copyright',
    notice: 'Source: Swiss National Bank. Meeting dates copied from the official schedule.',
  },
  rba: {
    institution: 'Reserve Bank of Australia', currency: 'AUD', region: 'Australia', feed: null,
    url: 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html',
    licence: 'https://www.rba.gov.au/copyright/',
    notice: 'Source: Reserve Bank of Australia. Meeting dates copied from the official schedule.',
  },
  rbnz: {
    institution: 'Reserve Bank of New Zealand', currency: 'NZD', region: 'New Zealand', feed: null,
    url: 'https://www.rbnz.govt.nz/news-and-events/how-we-release-information/ocr-decision-dates-and-financial-stability-report-dates-to-feb-2028',
    licence: 'https://www.rbnz.govt.nz/en/about-our-site/terms-of-use',
    notice: 'Source: Reserve Bank of New Zealand. Meeting dates copied from the official schedule.',
  },
};
export type Source = keyof typeof publishers;
export type BankSource = { [Key in Source]: (typeof publishers)[Key]['feed'] extends null ? Key : never }[Source];

function series(source: Source, title: string, category: string, explanation: string, importance: 'high' | 'medium' = 'high') {
  return { source, title, category, explanation, importance };
}
const rateDecision = 'Scheduled interest rate decision. The outcome is not shown until confirmed.';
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
  usCpi: series('fred', 'US consumer price index', 'inflation', 'All-items CPI for urban consumers. The index level is measured in points.'),
  jobs: series('fred', 'US employment situation · nonfarm payrolls', 'employment', 'Payroll changes and the household survey unemployment rate are separate measures.'),
  fomc: series('fed', 'FOMC policy decision', 'policy', 'Scheduled policy announcement. The rate outcome is unconfirmed.'),
  ecbRate: series('ecb', 'ECB monetary policy decision', 'policy', rateDecision),
  boeRate: series('boe', 'BoE monetary policy decision', 'policy', rateDecision),
  bocRate: series('boc', 'BoC policy rate decision', 'policy', rateDecision),
  bojRate: series('boj', 'BoJ monetary policy decision', 'policy', rateDecision),
  snbRate: series('snb', 'SNB monetary policy decision', 'policy', rateDecision),
  rbaRate: series('rba', 'RBA cash rate decision', 'policy', rateDecision),
  rbnzRate: series('rbnz', 'RBNZ official cash rate decision', 'policy', rateDecision),
  petroleum: series('eia', 'US crude oil inventories', 'energy', 'Weekly Petroleum Status Report covering US crude stocks and petroleum supply.', 'medium'),
};
export type Series = keyof typeof catalogue;
export type EventRow = typeof economicEvents.$inferSelect;
export type Release = Pick<EventRow, 'occurrenceKey' | 'sourceDate' | 'scheduledAt' | 'referencePeriod' | 'sequence' | 'status'> & { seriesKey: Series };

// Exact names verified in the FRED release catalogue on 2026-12-15.
export const fredReleaseIds = { usCpi: 10, jobs: 50 } as const;

const blsApi = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
export const measures = {
  D7G7: { series: 'ukCpi', label: 'All-items CPI, annual change', unit: '%', url: 'https://www.ons.gov.uk/generator?format=csv&uri=%2Feconomy%2Finflationandpriceindices%2Ftimeseries%2Fd7g7%2Fmm23' },
  D7OE: { series: 'ukCpi', label: 'All-items CPI, monthly change', unit: '%', url: 'https://www.ons.gov.uk/generator?format=csv&uri=%2Feconomy%2Finflationandpriceindices%2Ftimeseries%2Fd7oe%2Fmm23' },
  DKO8: { series: 'ukCpi', label: 'Core CPI, annual change', unit: '%', url: 'https://www.ons.gov.uk/generator?format=csv&uri=%2Feconomy%2Finflationandpriceindices%2Ftimeseries%2Fdko8%2Fmm23' },
  CUUR0000SA0: { series: 'usCpi', label: 'CPI-U, all items, US city average, unadjusted (1982–84 = 100)', unit: 'index points', url: blsApi + 'CUUR0000SA0' },
  usCpiAnnual: { series: 'usCpi', label: 'All-items CPI, annual change, unadjusted', unit: '%', url: blsApi + 'CUUR0000SA0' },
  usCpiMonthly: { series: 'usCpi', label: 'All-items CPI, monthly change, seasonally adjusted', unit: '%', url: blsApi + 'CUSR0000SA0' },
  usCoreCpiAnnual: { series: 'usCpi', label: 'CPI excluding food and energy, annual change, unadjusted', unit: '%', url: blsApi + 'CUUR0000SA0L1E' },
  usCoreCpiMonthly: { series: 'usCpi', label: 'CPI excluding food and energy, monthly change, seasonally adjusted', unit: '%', url: blsApi + 'CUSR0000SA0L1E' },
  CES0000000001: { series: 'jobs', label: 'Nonfarm payrolls, monthly change, seasonally adjusted', unit: 'thousand jobs', url: blsApi + 'CES0000000001' },
  LNS14000000: { series: 'jobs', label: 'Unemployment rate, seasonally adjusted', unit: '%', url: blsApi + 'LNS14000000' },
} as const;
export type Measure = keyof typeof measures;
export const measureKeys = Object.keys(measures) as Measure[];
export const onsFigureTitles = {
  D7G7: 'CPI ANNUAL RATE 00: ALL ITEMS ',
  D7OE: 'CPI MONTHLY RATE 00: ALL ITEMS ',
  DKO8: 'CPI 12mth: Excluding Energy, food, alcoholic beverages & tobacco ',
} as const;

// One leased BLS request supplies the index and the four comparable CPI changes.
export const cpiChanges = {
  usCpiAnnual: { id: 'CUUR0000SA0', months: 12 },
  usCpiMonthly: { id: 'CUSR0000SA0', months: 1 },
  usCoreCpiAnnual: { id: 'CUUR0000SA0L1E', months: 12 },
  usCoreCpiMonthly: { id: 'CUSR0000SA0L1E', months: 1 },
} as const;
export type CpiChange = keyof typeof cpiChanges;
export const cpiBatchKeys = ['CUUR0000SA0', ...Object.keys(cpiChanges)] as Measure[];
export const cpiBatchIds = [...new Set(Object.values(cpiChanges).map(change => change.id))];
export const measureStream = (key: Measure): Measure => Object.hasOwn(cpiChanges, key) ? 'CUUR0000SA0' : key;
export const measureStreams = [...new Set(measureKeys.map(measureStream))];
export const figurePublicationDelay = (key: Measure) => Object.hasOwn(onsFigureTitles, key) ? 15 * 60_000 : 86_400_000;
