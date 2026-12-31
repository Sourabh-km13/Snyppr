async (page, { origin = 'http://127.0.0.1:5173' } = {}) => {
  const levels = ['Low', 'Medium', 'High'];
  const now = new Date('2026-12-16T11:00:00Z');
  const day = '2026-12-16';
  const time = now.toISOString();
  const range = { from: '2026-12-13', to: '2026-12-20' };
  const url = 'https://example.test/calendar';
  const source = { institution: 'Fixture publisher', url, licence: url, notice: 'Fixture', checkedAt: time,
    degraded: false, freshness: 'fresh' };
  const events = levels.map((level, index) => ({
    id: '11111111-1111-4111-8111-11111111111' + index, title: level + ' fixture release',
    currency: 'USD', displayDate: day, scheduledAt: time, forecast: null, impact: level.toLowerCase(), previous: null,
  }));
  const userId = 'calendar-filter-browser-user';
  const apiPattern = origin + '/api/v1/**';
  let useForecasts = true;

  async function fixture(route) {
    const meta = { serverNow: time, timeZone: 'UTC', supported: range, range };
    switch (new URL(route.request().url()).pathname) {
      case '/api/v1/auth/refresh':
        return route.fulfill({ json: { accessToken: 'browser-test-session' } });
      case '/api/v1/users/me':
        return route.fulfill({ json: { id: userId, email: 'calendar@example.test', fullName: 'Calendar Test', role: 'USER', plan: 'FREE' } });
      case '/api/v1/calendar/events':
        return route.fulfill({ json: { events: events.map(event => ({ ...event, importance: event.impact, revision: 1,
          seriesKey: 'fixture', source: 'fixture', region: 'US', institution: source.institution, category: 'inflation',
          explanation: 'Fixture release', sourceUrl: url, referencePeriod: null, sourceDate: day, precision: 'timed',
          status: 'scheduled', reviewedOn: null, figures: [], releasedAt: null, exportEligible: false })),
        meta: { ...meta, sources: [], figureStreams: [] } } });
      case '/api/v1/calendar/market-events':
        return route.fulfill({ json: { events: useForecasts ? events : [], meta: { ...meta, source } } });
      default:
        return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Not found.' } } });
    }
  }

  async function checkRows(selected) {
    for (const level of levels) {
      const row = page.getByRole('row', { name: new RegExp(level + ' fixture release') });
      await row.waitFor({ state: !selected || selected === level ? 'visible' : 'detached' });
    }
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
        for (useForecasts of [true, false]) {
          await page.goto(origin + '/calendar?tz=UTC');
          await page.getByRole('region', { name: useForecasts ? 'Forecasts by day' : 'Economic releases' }).waitFor();
          if (await page.locator('html').getAttribute('data-theme') !== theme) throw new Error('Theme did not load');
          await checkRows();
          const trigger = page.getByRole('button', { name: 'Filter', exact: true });
          const panel = page.getByRole('group', { name: 'Impact', exact: true });
          const apply = page.getByRole('button', { name: 'Apply filters' });
          let applied;
          for (const level of [...levels, 'All impacts']) {
            await trigger.click();
            await panel.getByText(level, { exact: true }).click();
            const radio = panel.getByRole('radio', { name: level, exact: true });
            if (!await radio.isChecked()) throw new Error(level + ' was not selected');
            await checkRows(applied);
            await apply.press('Enter');
            if (!(await trigger.evaluate(button => button === document.activeElement))) throw new Error('Apply did not restore focus');
            applied = level === 'All impacts' ? undefined : level;
            await checkRows(applied);
          }
          await trigger.click();
          await panel.getByText('Low', { exact: true }).click();
          await panel.getByRole('radio', { name: 'Low', exact: true }).press('Escape');
          await panel.waitFor({ state: 'detached' });
          await checkRows();
        }
      }
    }
  } finally {
    await page.unroute(apiPattern, fixture);
  }
  return 'Verified exact impact filtering for forecasts and official releases';
};
