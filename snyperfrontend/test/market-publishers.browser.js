async (page, { origin = 'http://127.0.0.1:5173' } = {}) => {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const now = new Date('2026-12-16T11:00:00Z');
  const timestamp = now.toISOString();
  const id = number => '11111111-1111-4111-8111-' + String(number).padStart(12, '0');
  const calendarLink = { kind: 'calendar', label: 'Forex Factory calendar', url: 'https://www.forexfactory.com/calendar' };
  const bls = { label: 'Bureau of Labor Statistics', url: 'https://www.bls.gov/cpi/' };
  const ons = { institution: 'Office for National Statistics', url: 'https://www.ons.gov.uk/economy/inflationandpriceindices', notice: 'ONS' };
  const marketEvent = { currency: 'USD', impact: 'high', scheduledAt: timestamp, forecast: '0.2%', previous: '0.1%' };
  const events = [
    { ...marketEvent, id: id(1), title: 'US inflation release', sourceLink: { kind: 'publisher', ...bls } },
    { ...marketEvent, id: id(2), title: 'UK inflation release', currency: 'GBP', sourceLink: calendarLink,
      enrichment: { source: ons, status: 'source_only', actual: null, officialPrevious: null, revisedPrevious: null,
        surprise: null, referencePeriod: null, asOf: null, preliminary: null, figureUrl: null, calculated: false } },
    { ...marketEvent, id: id(3), title: 'Unmapped market release', impact: 'low', sourceLink: calendarLink },
  ];
  const headline = { id: id(4), title: 'Consumer prices bulletin', source: 'bls', institution: bls.label,
    url: 'https://www.bls.gov/news.release/cpi.htm', category: 'press', currency: 'USD', publishedAt: timestamp };
  const apiPattern = origin + '/api/v1/**';

  async function fixture(route) {
    const { pathname, searchParams } = new URL(route.request().url());
    const range = { from: searchParams.get('from'), to: searchParams.get('to') };
    const meta = { serverNow: timestamp, timeZone: searchParams.get('timeZone'), range, supported: range };
    switch (pathname) {
      case '/api/v1/auth/refresh':
        return route.fulfill({ json: { accessToken: 'browser-test-session' } });
      case '/api/v1/users/me':
        return route.fulfill({ json: { id: 'market-browser-user', email: 'market@example.test', fullName: 'Market Browser Test', role: 'USER', plan: 'FREE' } });
      case '/api/v1/calendar/events':
        return route.fulfill({ json: { events: [], meta: { ...meta, sources: [], figureStreams: [] } } });
      case '/api/v1/calendar/market-events': {
        const displayDate = new Intl.DateTimeFormat('sv-SE', { timeZone: meta.timeZone }).format(now);
        return route.fulfill({ json: { events: events.map(event => ({ ...event, displayDate })), meta: { ...meta, source: { institution: 'Forex Factory', url: calendarLink.url,
          licence: 'https://www.forexfactory.com/notices', notice: 'Calendar feed', checkedAt: timestamp, degraded: false, freshness: 'fresh' } } } });
      }
      case '/api/v1/news':
        return route.fulfill({ json: { items: [headline], meta: { serverNow: timestamp, feeds: [], sources: [] } } });
      default:
        return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Not found.' } } });
    }
  }

  async function checkPublishers({ showMissingPublisher = false } = {}) {
    const table = page.getByRole('table', { name: /Economic releases, official actual values/ });
    for (const [title, name, url] of [['US inflation release', bls.label, bls.url], ['UK inflation release', ons.institution, ons.url]]) {
      const link = table.getByRole('row', { name: new RegExp(title) }).getByRole('link', { name, exact: true });
      await link.waitFor();
      check(await link.getAttribute('href') === url, title + ' links to the verified publisher');
    }
    const unmapped = table.getByRole('row', { name: /Unmapped market release/ });
    await unmapped.waitFor();
    if (showMissingPublisher) {
      await unmapped.getByText('Publisher unavailable', { exact: true }).waitFor();
    } else {
      check(await unmapped.locator('.mc-market-source').count() === 0, 'Calendar omits the publisher line for unmapped releases');
    }
    check(await unmapped.getByRole('link').count() === 0, 'Unmapped release has no publisher link');
    check(await unmapped.getByRole('img', { name: /Low impact.*Forex Factory/ }).count() === 1, 'Forecast impact keeps its feed attribution');
  }

  async function checkCalendarFilters() {
    const trigger = page.getByRole('button', { name: 'Filter', exact: true });
    const panel = page.getByRole('group', { name: 'Impact', exact: true });
    const apply = page.getByRole('button', { name: 'Apply filters' });
    const lowEvent = page.getByRole('row', { name: /Unmapped market release/ });
    const high = panel.getByRole('radio', { name: 'High', exact: true });
    const low = panel.getByRole('radio', { name: 'Low', exact: true });

    await trigger.click();
    await panel.getByText('High', { exact: true }).click();
    check(await high.isChecked(), 'Clicking the impact label selects its radio');
    check(await lowEvent.isVisible(), 'Selecting an impact leaves results unchanged');
    await apply.click();
    await lowEvent.waitFor({ state: 'detached' });
    check(await trigger.evaluate(button => button === document.activeElement), 'Applying restores focus');

    await trigger.click();
    await panel.getByText('Low', { exact: true }).click();
    check(await low.isChecked(), 'Clicking Low selects it and keeps the panel open');
    check(await lowEvent.count() === 0, 'Low remains unapplied while editing');
    await low.press('Escape');
    await trigger.click();
    check(await high.isChecked(), 'Escape discards the pending change');
    await panel.getByRole('radio', { name: 'All impacts' }).click();
    const usd = page.getByRole('checkbox', { name: 'USD' });
    await usd.press('Space');
    check(await usd.isChecked(), 'Keyboard selection stages a currency');
    check(await lowEvent.count() === 0, 'Selecting a currency leaves results unchanged');
    await apply.click();
    await lowEvent.waitFor();
    await page.getByRole('row', { name: /US inflation release/ }).waitFor();
    await page.getByRole('row', { name: /UK inflation release/ }).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Reset filters' }).click();
  }

  await page.clock.setFixedTime(now);
  await page.route(apiPattern, fixture);
  try {
    await page.goto(origin);
    for (const [width, height] of [[1440, 900], [820, 1180], [390, 844]]) {
      await page.setViewportSize({ width, height });
      for (const theme of ['neo-dark', 'neo-light']) {
        await page.evaluate(theme => localStorage.setItem('snyprr_theme', theme), theme);
        await page.emulateMedia({ reducedMotion: theme === 'neo-light' ? 'reduce' : 'no-preference' });
        await page.goto(origin + '/calendar?tz=UTC');
        await checkPublishers();
        await checkCalendarFilters();
        check(await page.locator('html').getAttribute('data-theme') === theme, 'Selected theme');

        await page.goto(origin + '/news');
        await page.getByRole('heading', { name: 'Publisher headlines' }).waitFor();
        check(await page.getByRole('link', { name: /Forex Factory news/ }).count() === 0, 'No Forex Factory redirect');
        const story = page.getByRole('link', { name: new RegExp(headline.title) });
        check(await story.getAttribute('href') === headline.url, 'Headline opens the original article');
        await story.focus();
        check(await story.evaluate(link => link === document.activeElement), 'Publisher headline is keyboard focusable');
        await checkPublishers({ showMissingPublisher: true });
      }
    }
  } finally {
    await page.unroute(apiPattern, fixture);
  }
  return 'Verified calendar filters, official links, unavailable publishers and removal of the News redirect';
}
