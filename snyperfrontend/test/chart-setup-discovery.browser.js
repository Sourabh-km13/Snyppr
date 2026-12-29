async page => {
  const origin = 'http://127.0.0.1:5173';
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const context = await page.context().browser().newContext();
  try {
    const app = await context.newPage();
    await app.route('https://gocharting.com/sdk/**', route => route.abort());
    let scenario;
    let requested;
    await app.route(origin + '/api/v1/**', route => {
      const request = route.request();
      const path = new URL(request.url()).pathname.slice('/api/v1'.length);
      switch (path) {
        case '/auth/refresh':
          return route.fulfill({ json: { accessToken: 'chart-test-session' } });
        case '/users/me':
          return route.fulfill({ json: { id: 'chart-test-user', fullName: 'Chart Test', plan: 'FREE', adminAccess: false } });
        case '/setups/access':
          return route.fulfill({ json: { included: false, balance: scenario === 'published' ? 3 : 0 } });
        case '/setups/status/BTCUSDT':
          return route.fulfill({ json: scenario === 'empty' ? { kind: 'NONE', revision: 'none' }
            : requested && scenario === 'published' ? { kind: 'WAIT', revision: 'wait', summary: 'Fixture Wait analysis', zones: [] }
            : { kind: 'LOCKED', signalId: 'wait', revision: 'wait' } });
        case '/setups/check':
          requested = request.postDataJSON();
          if (scenario === 'low-balance') {
            return route.fulfill({ status: 409, json: { error: { code: 'CREDITS_REQUIRED', message: 'You need 3 credits to unlock this signal.' } } });
          }
          return route.fulfill({ json: { setupId: null, balance: 0, debit: scenario === 'published' ? 3 : 0,
            ...(scenario === 'published' ? { waitId: 'wait' } : {}) } });
        default:
          return route.fulfill({ status: 404, json: {} });
      }
    });

    const results = [];
    for (const [width, height] of [[1440, 900], [768, 1024], [390, 844], [2560, 1440]]) {
      await app.setViewportSize({ width, height });
      for (const theme of ['dark', 'light']) {
        await app.emulateMedia({ reducedMotion: theme === 'light' ? 'reduce' : 'no-preference' });
        for (scenario of width === 1440 ? ['empty', 'low-balance', 'published'] : ['low-balance']) {
          requested = undefined;
          await app.goto(origin + '/dashboard?pair=BTCUSDT', { waitUntil: 'domcontentloaded' });
          const panel = app.getByRole('region', { name: 'Trade setup' });
          const button = panel.getByRole('button', { name: 'Find Setup', exact: true });
          await button.waitFor();
          if (await app.locator('html').getAttribute('data-theme') !== `neo-${theme}`) {
            await app.getByRole('button', { name: `Use ${theme} theme` }).click();
          }
          await app.waitForFunction(() => document.querySelector('.setup-check-button')?.disabled === false);
          check(!requested, 'Opening Charts triggered a setup check');
          check(await panel.getByText(/^(No setup|No open setup.*|Signal available|Setup available|Unlock signal|Open setup)$/i).count() === 0,
            `${scenario}: the panel disclosed availability before Find Setup`);
          check(await panel.getByRole('heading', { name: 'AI analysis' }).isVisible(), 'The AI analysis intro is missing');
          await button.scrollIntoViewIfNeeded();
          await button.press('Enter');
          if (scenario === 'published') await app.getByText('Fixture Wait analysis', { exact: true }).waitFor();
          if (scenario === 'empty') await panel.getByRole('heading', { name: 'No open setup for BTC/USDT' }).waitFor();
          if (scenario === 'low-balance') await panel.getByText('You need 3 credits to unlock this signal.').waitFor();
          check(requested?.symbol === 'BTCUSDT' && requested?.signalId === (scenario === 'empty' ? null : 'wait'),
            `${scenario}: Find Setup sent an unexpected check`);
          results.push({ width, theme, scenario });
        }
      }
    }
    return results;
  } finally {
    await context.close();
  }
}
