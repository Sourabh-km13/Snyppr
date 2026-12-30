import { catalogue, cpiChanges, figurePublicationDelay, measures, measureStream, publishers, type EventRow, type Measure, type Series, type Source } from './catalogue.ts';
import type { MarketRow } from './forexfactory.ts';

type PublisherLink = { institution: string; url: string; notice: string };
type MarketMeasure = Exclude<Measure, 'CUUR0000SA0'>;
type Mapping = { source: PublisherLink; measure?: MarketMeasure };
const mappings = new Map<string, Mapping>();
const key = (currency: string, title: string) => `${currency}:${title.trim().replace(/\s+/g, ' ').toLowerCase()}`;

function link(institution: string, url: string, notice = `Source: ${institution}.`): PublisherLink {
  return { institution, url, notice };
}

function register(currency: string, titles: string[], { institution, url, notice }: PublisherLink, measure?: MarketMeasure) {
  for (const title of titles) {
    const id = key(currency, title);
    if (mappings.has(id)) throw new Error('Duplicate market indicator mapping');
    mappings.set(id, { source: { institution, url, notice }, measure });
  }
}

// Reviewed exact indicator names, rather than fuzzy matches between incompatible releases.
const bls = link('U.S. Bureau of Labor Statistics', 'https://www.bls.gov/bls/newsrels.htm');
const cpi = link(bls.institution, 'https://www.bls.gov/cpi/');
const jobs = link(bls.institution, 'https://www.bls.gov/ces/');
register('USD', ['CPI y/y'], cpi, 'usCpiAnnual');
register('USD', ['CPI m/m'], cpi, 'usCpiMonthly');
register('USD', ['Core CPI y/y'], cpi, 'usCoreCpiAnnual');
register('USD', ['Core CPI m/m'], cpi, 'usCoreCpiMonthly');
register('USD', ['Non-Farm Employment Change', 'Nonfarm Payrolls'], jobs, 'CES0000000001');
register('USD', ['Unemployment Rate'], link(bls.institution, 'https://www.bls.gov/cps/'), 'LNS14000000');
register('USD', ['Average Hourly Earnings m/m', 'JOLTS Job Openings', 'PPI m/m', 'Core PPI m/m', 'Import Prices m/m', 'Employment Cost Index q/q'], bls);
register('USD', ['Unemployment Claims'], link('U.S. Department of Labor', 'https://www.dol.gov/newsroom/releases'));
register('USD', ['Retail Sales m/m', 'Core Retail Sales m/m', 'Durable Goods Orders m/m', 'Core Durable Goods Orders m/m', 'Building Permits', 'Housing Starts', 'Business Inventories m/m', 'Wholesale Inventories m/m'],
  link('U.S. Census Bureau', 'https://www.census.gov/economic-indicators/'));
register('USD', ['Core PCE Price Index m/m', 'PCE Price Index m/m', 'Personal Spending m/m', 'Personal Income m/m', 'Advance GDP q/q', 'Prelim GDP q/q', 'Final GDP q/q', 'Trade Balance', 'Current Account'], publishers.bea);
register('USD', ['Federal Funds Rate', 'FOMC Statement', 'FOMC Press Conference', 'FOMC Meeting Minutes'], publishers.fed);
register('USD', ['Industrial Production m/m', 'Capacity Utilization Rate'], link(publishers.fed.institution, 'https://www.federalreserve.gov/releases/g17/'));
register('USD', ['Crude Oil Inventories'], publishers.eia);
register('USD', ['Natural Gas Storage'], link(publishers.eia.institution, 'https://ir.eia.gov/ngs/ngs.html'));
register('USD', ['ADP Weekly Employment Change', 'ADP Non-Farm Employment Change'], link('ADP Research', 'https://adpemploymentreport.com/'));
register('USD', ['Empire State Manufacturing Index'], link('Federal Reserve Bank of New York', 'https://www.newyorkfed.org/survey/empire/empiresurvey_overview'));
register('USD', ['Philly Fed Manufacturing Index'], link('Federal Reserve Bank of Philadelphia', 'https://www.philadelphiafed.org/surveys-and-data/regional-economic-analysis/manufacturing-business-outlook-survey'));
register('USD', ['TIC Long-Term Purchases'], link('U.S. Department of the Treasury', 'https://home.treasury.gov/data/treasury-international-capital-tic-system-home-page'));
register('USD', ['API Weekly Statistical Bulletin'], link('American Petroleum Institute', 'https://www.api.org/energy-insights/statistics/wsb'));
register('USD', ['NAHB Housing Market Index'], link('National Association of Home Builders', 'https://www.nahb.org/news-and-economics/housing-economics/indices/housing-market-index'));
register('USD', ['Pending Home Sales m/m', 'Existing Home Sales'], link('National Association of Realtors', 'https://www.nar.realtor/press-releases/nar-statistical-news-release-schedule'));
register('USD', ['Prelim UoM Consumer Sentiment', 'Revised UoM Consumer Sentiment', 'Prelim UoM Inflation Expectations', 'Revised UoM Inflation Expectations'], link('University of Michigan Surveys of Consumers', 'https://www.sca.isr.umich.edu/'));
register('USD', ['CB Leading Index m/m'], link('The Conference Board', 'https://www.conference-board.org/topics/business-cycle-indicators/'));
register('USD', ['Chicago PMI'], link('ISM Chicago', 'https://chicago.ismworld.org/news-publications/reports/research-survey'));

register('GBP', ['CPI y/y'], publishers.ons, 'D7G7');
register('GBP', ['Core CPI y/y'], publishers.ons, 'DKO8');
register('GBP', ['CPI m/m'], publishers.ons, 'D7OE');
register('GBP', ['PPI Input m/m', 'PPI Output m/m', 'RPI y/y', 'GDP m/m', 'Prelim GDP q/q', 'Final GDP q/q', 'Retail Sales m/m', 'Unemployment Rate', 'Average Earnings Index 3m/y', 'Claimant Count Change', 'HMRC Payrolls Change', 'Manufacturing Production m/m', 'Industrial Production m/m', 'Goods Trade Balance', 'Current Account', 'HPI y/y'], publishers.ons);
register('GBP', ['Official Bank Rate', 'MPC Official Bank Rate Votes', 'Monetary Policy Summary', 'BOE Inflation Letter'], publishers.boe);
register('GBP', ['Rightmove HPI m/m'], link('Rightmove', 'https://www.rightmove.co.uk/news/house-price-index/'));
register('GBP', ['Nationwide HPI m/m'], link('Nationwide', 'https://www.nationwide.co.uk/house-price-index/'));
register('GBP', ['CB Leading Index m/m'], link('The Conference Board', 'https://www.conference-board.org/topics/business-cycle-indicators/uk/'));
register('GBP', ['GfK Consumer Confidence'], link('GfK / NIQ', 'https://nielseniq.com/global/en/landing-page/consumer-confidence-barometer/'));
register('EUR', ['CPI Flash Estimate y/y', 'Core CPI Flash Estimate y/y', 'Final CPI y/y', 'Final Core CPI y/y', 'Prelim Flash GDP q/q', 'Flash GDP q/q', 'Revised GDP q/q', 'Unemployment Rate', 'Industrial Production m/m', 'Retail Sales m/m', 'Trade Balance'], publishers.eurostat);
register('EUR', ['Main Refinancing Rate', 'Deposit Facility Rate', 'Monetary Policy Statement', 'ECB Press Conference', 'Current Account'], publishers.ecb);
register('EUR', ['German WPI m/m', 'German PPI m/m', 'German Prelim CPI m/m', 'German Final CPI m/m', 'German Retail Sales m/m', 'German Prelim GDP q/q'], link('Federal Statistical Office of Germany (Destatis)', 'https://www.destatis.de/EN/Home/_node.html'));
register('EUR', ['German ZEW Economic Sentiment', 'ZEW Economic Sentiment'], link('ZEW – Leibniz Centre for European Economic Research', 'https://www.zew.de/en/'));
register('EUR', ['German ifo Business Climate'], link('ifo Institute', 'https://www.ifo.de/en/survey/ifo-business-climate-index-germany'));
register('EUR', ['Italian Trade Balance'], link('Istat', 'https://www.istat.it/en/'));
register('EUR', ['EU Economic Summit'], link('European Council', 'https://www.consilium.europa.eu/en/meetings/calendar/'));
register('EUR', ['Belgian NBB Business Climate'], link('National Bank of Belgium', 'https://www.nbb.be/en/about-national-bank/practical-information/nbb-surveys'));
register('EUR', ['Spanish Flash CPI y/y'], link('Instituto Nacional de Estadística', 'https://www.ine.es/en/prensa/ipc_prensa_en.htm'));
register('CHF', ['KOF Economic Barometer'], link('KOF Swiss Economic Institute', 'https://kof.ethz.ch/en/forecasts-and-indicators/indicators/kof-economic-barometer.html'));
register('CAD', ['Overnight Rate', 'BOC Rate Statement', 'BOC Monetary Policy Report', 'BOC Press Conference'], publishers.boc);
register('CAD', ['CPI m/m', 'CPI y/y', 'Core CPI m/m', 'Median CPI y/y', 'Trimmed CPI y/y', 'Common CPI y/y', 'GDP m/m', 'Employment Change', 'Unemployment Rate', 'Retail Sales m/m', 'Core Retail Sales m/m', 'Manufacturing Sales m/m', 'Wholesale Sales m/m', 'Trade Balance', 'Current Account', 'IPPI m/m', 'RMPI m/m', 'Foreign Securities Purchases', 'Building Permits m/m'],
  link('Statistics Canada', 'https://www.statcan.gc.ca/en/bcp/daily-key-data-tables'));
register('CAD', ['Housing Starts'], link('Canada Mortgage and Housing Corporation', 'https://www.cmhc-schl.gc.ca/media-newsroom'));
register('AUD', ['Cash Rate', 'RBA Rate Statement', 'RBA Monetary Policy Statement', 'Monetary Policy Meeting Minutes'], publishers.rba);
register('AUD', ['CPI q/q', 'CPI y/y', 'Trimmed Mean CPI q/q', 'Monthly CPI Indicator y/y', 'GDP q/q', 'Employment Change', 'Unemployment Rate', 'Wage Price Index q/q', 'Retail Sales m/m', 'Trade Balance', 'Building Approvals m/m', 'Current Account', 'PPI q/q'],
  link('Australian Bureau of Statistics', 'https://www.abs.gov.au/statistics/economy/key-indicators'));
register('AUD', ['Westpac Consumer Sentiment'], link('Westpac / Melbourne Institute', 'https://www.westpac.com.au/news/money-matters/'));
register('NZD', ['Official Cash Rate', 'RBNZ Rate Statement', 'RBNZ Monetary Policy Statement', 'RBNZ Press Conference'], publishers.rbnz);
register('NZD', ['CPI q/q', 'CPI y/y', 'GDP q/q', 'Employment Change q/q', 'Unemployment Rate', 'Trade Balance', 'Current Account', 'Retail Sales q/q', 'Core Retail Sales q/q', 'FPI m/m'],
  link('Stats NZ', 'https://www.stats.govt.nz/topics/economy/'));
register('NZD', ['GDT Price Index'], link('Global Dairy Trade', 'https://www.globaldairytrade.info/en/gdt-events/gdt-price-index'));
register('NZD', ['ANZ Business Confidence'], link('ANZ', 'https://www.anz.co.nz/about-us/economic-markets-research/business-outlook/'));
register('JPY', ['BOJ Policy Rate', 'Monetary Policy Statement', 'BOJ Press Conference', 'Tankan Manufacturing Index', 'Tankan Non-Manufacturing Index'], publishers.boj);
register('JPY', ['National Core CPI y/y', 'Tokyo Core CPI y/y', 'Unemployment Rate', 'Household Spending y/y'], link('Statistics Bureau of Japan', 'https://www.stat.go.jp/english/'));
register('JPY', ['Core Machinery Orders m/m'], link('Cabinet Office of Japan', 'https://www.esri.cao.go.jp/en/stat/juchu/juchu-e.html'));
register('JPY', ['Trade Balance'], link('Japan Ministry of Finance', 'https://www.customs.go.jp/toukei/info/tsdl_e.htm'));
register('JPY', ['Tertiary Industry Activity m/m', 'Prelim Industrial Production m/m', 'Revised Industrial Production m/m'], link('Japan Ministry of Economy, Trade and Industry', 'https://www.meti.go.jp/english/statistics/'));
register('CHF', ['SNB Policy Rate', 'SNB Monetary Policy Assessment', 'SNB Press Conference', 'SNB Quarterly Bulletin'], publishers.snb);
register('CHF', ['CPI m/m', 'CPI y/y', 'PPI m/m'], link('Swiss Federal Statistical Office', 'https://www.bfs.admin.ch/bfs/en/home.html'));
register('CHF', ['SECO Consumer Climate'], link('State Secretariat for Economic Affairs (SECO)', 'https://www.seco.admin.ch/en/consumer-sentiment'));
register('CHF', ['SECO Economic Forecasts'], link('State Secretariat for Economic Affairs (SECO)', 'https://www.seco.admin.ch/economic-forecasts'));
register('CNY', ['CPI y/y', 'PPI y/y', 'GDP y/y', 'Fixed Asset Investment ytd/y', 'Industrial Production y/y', 'Retail Sales y/y', 'Unemployment Rate', 'Manufacturing PMI', 'Non-Manufacturing PMI', 'New Home Prices m/m', 'NBS Press Conference'],
  link('National Bureau of Statistics of China', 'https://www.stats.gov.cn/english/PressRelease/'));

// S&P Global compiles these PMI releases, including country-specific sponsored editions.
const pmi = link('S&P Global PMI', 'https://pmi.spglobal.com/Public/Release/ReleaseDates?language=en&os=0');
for (const currency of ['AUD', 'JPY', 'EUR', 'GBP', 'USD']) {
  register(currency, ['Flash Manufacturing PMI', 'Flash Services PMI', 'Flash Composite PMI', 'Final Manufacturing PMI', 'Final Services PMI'], pmi);
}
register('EUR', ['French Flash Manufacturing PMI', 'French Flash Services PMI', 'German Flash Manufacturing PMI', 'German Flash Services PMI',
  'French Final Manufacturing PMI', 'French Final Services PMI', 'German Final Manufacturing PMI', 'German Final Services PMI'], pmi);

// Speaker names change between meetings. These prefixes identify the organizing institution only.
const speechPublishers = [
  { currency: 'USD', pattern: /^FOMC Member .+ Speaks$/i, source: link('Federal Reserve System', 'https://www.federalreserve.gov/newsevents/calendar.htm') },
  { currency: 'GBP', pattern: /^MPC Member .+ Speaks$/i, source: link(publishers.boe.institution, 'https://www.bankofengland.co.uk/news/speeches') },
  { currency: 'CAD', pattern: /^BOC (?:Gov|Deputy Gov) .+ Speaks$/i, source: link(publishers.boc.institution, 'https://www.bankofcanada.ca/press/speeches/') },
  { currency: 'AUD', pattern: /^RBA (?:Gov|Deputy Gov|Assist Gov) .+ Speaks$/i, source: link(publishers.rba.institution, 'https://www.rba.gov.au/speeches/list.html') },
  { currency: 'EUR', pattern: /^ECB (?:President|Member) .+ Speaks$/i, source: link(publishers.ecb.institution, 'https://www.ecb.europa.eu/press/key/html/index.en.html') },
];

function marketMapping(currency: string, title: string): Mapping | undefined {
  const known = mappings.get(key(currency, title));
  if (known) return known;
  const speech = speechPublishers.find(entry => entry.currency === currency && entry.pattern.test(title.trim()));
  if (!speech) return;
  const { institution, url, notice } = speech.source;
  return { source: { institution, url, notice } };
}

type MarketUnit = '%' | 'thousand jobs';
function display(value: string | null, unit: MarketUnit) {
  return value === null ? null : value + (unit === '%' ? '%' : 'K');
}

export function forecastSurprise(actual: string, forecast: string | null, unit: MarketUnit) {
  if (!forecast || !/^[+-]?\d+(?:\.\d+)?$/.test(actual)) return null;
  const match = /^([+-]?\d+(?:\.\d+)?)(%|K|M)$/.exec(forecast);
  if (!match || (unit === '%' ? match[2] !== '%' : match[2] === '%')) return null;
  const expected = Number(match[1]) * (match[2] === 'M' ? 1000 : 1);
  const difference = Number(actual) - expected;
  if (!Number.isFinite(difference)) return null;
  const decimals = Math.min(8, Math.max(actual.split('.')[1]?.length ?? 0, match[1]!.split('.')[1]?.length ?? 0));
  const rounded = Number(difference.toFixed(decimals));
  return `${rounded > 0 ? '+' : ''}${rounded}${unit === '%' ? ' pp' : 'K'}`;
}

// Reconcile at read time from committed snapshots. New figures and revisions appear automatically,
// including on forecast rows imported before the enrichment feature was enabled.
type EnrichableMarketRow = Pick<MarketRow, 'currency' | 'title' | 'scheduledAt' | 'forecast'> & Partial<Pick<MarketRow, 'impact'>>;
const trackingDuration = 60 * 60_000;

export function enrichMarketEvents<T extends EnrichableMarketRow>(rows: T[], official: EventRow[], sources: Source[], now: Date) {
  const enabled = new Set(sources);
  const byOccurrence = new Map<string, EventRow[]>();
  const publisherByTitle = new Map<string, PublisherLink | null>();
  for (const row of official) {
    if (!row.scheduledAt || !enabled.has(row.source as Source)) continue;
    const instant = row.scheduledAt.toISOString();
    const occurrence = `${row.seriesKey}:${instant}`;
    const matches = byOccurrence.get(occurrence) ?? [];
    matches.push(row);
    byOccurrence.set(occurrence, matches);
    if (row.status !== 'scheduled' || !Object.hasOwn(catalogue, row.seriesKey)) continue;
    const series = catalogue[row.seriesKey as Series];
    if (series.source !== row.source) continue;
    const publisher = publishers[series.source];
    const sourceKey = `${instant}:${key(publisher.currency, series.title)}`;
    publisherByTitle.set(sourceKey, publisherByTitle.has(sourceKey) ? null : link(publisher.institution, publisher.url, publisher.notice));
  }
  return rows.map(row => {
    const mapping = marketMapping(row.currency, row.title);
    const source = mapping?.source ?? publisherByTitle.get(`${row.scheduledAt.toISOString()}:${key(row.currency, row.title)}`) ?? null;
    const empty = { source, actual: null, officialPrevious: null, revisedPrevious: null, surprise: null,
      referencePeriod: null, asOf: null, preliminary: null, figureUrl: null, calculated: false, trackingWindow: null };
    if (!mapping?.measure) return { ...row, enrichment: { ...empty, status: source ? 'source_only' as const : 'unmapped' as const } };
    const measure = measures[mapping.measure];
    const publisher = catalogue[measure.series].source;
    const candidates = byOccurrence.get(`${measure.series}:${row.scheduledAt.toISOString()}`) ?? [];
    const match = candidates.length === 1 && candidates[0]?.source === publisher ? candidates[0] : undefined;
    const verified = match?.status === 'scheduled' && !!match.referencePeriod;
    const starts = row.scheduledAt.getTime() + figurePublicationDelay(mapping.measure);
    const ends = starts + trackingDuration;
    const trackingWindow = row.impact === 'high' && verified
      ? { from: new Date(starts).toISOString(), to: new Date(ends).toISOString() } : null;
    const base = { ...empty, figureUrl: measure.url, trackingWindow };
    const value = verified ? match.observations[mapping.measure] : undefined;
    const observedAt = value ? Date.parse(value.asOf) : NaN;
    if (!value || row.scheduledAt > now || !Number.isFinite(observedAt) || observedAt < row.scheduledAt.getTime() || observedAt > now.getTime()) {
      const pending = enabled.has(publisher) && (row.scheduledAt > now || !!trackingWindow && now.getTime() < ends);
      return { ...row, enrichment: { ...base, status: pending ? 'pending' as const : 'unavailable' as const } };
    }
    const unit = measure.unit;
    return { ...row, enrichment: { ...base, status: 'released' as const,
      actual: display(value.actual, unit), officialPrevious: display(value.previous, unit), revisedPrevious: display(value.revisedPrevious, unit),
      surprise: forecastSurprise(value.actual, row.forecast, unit), referencePeriod: match!.referencePeriod,
      asOf: value.asOf, preliminary: value.preliminary, calculated: Object.hasOwn(cpiChanges, mapping.measure) || mapping.measure === 'CES0000000001',
    } };
  });
}

export function activeMarketFigureStreams(rows: EnrichableMarketRow[], official: EventRow[], sources: Source[], now: Date) {
  const streams = new Set<Measure>();
  for (const row of enrichMarketEvents(rows, official, sources, now)) {
    const window = row.enrichment.trackingWindow;
    const measure = marketMapping(row.currency, row.title)?.measure;
    if (window && measure && Date.parse(window.from) <= +now && +now < Date.parse(window.to)) streams.add(measureStream(measure));
  }
  return streams;
}
