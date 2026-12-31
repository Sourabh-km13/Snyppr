async (page, { origin = 'http://127.0.0.1:5173' } = {}) => {
  const userId = 'telegram-browser-user';
  const accessToken = 'header.' + Buffer.from(JSON.stringify({ sub: userId, sid: 'telegram-session' })).toString('base64url') + '.signature';
  const apiPattern = origin + '/api/v1/**';
  let plan = 'FREE';
  let challenges = 0;
  let linked = false;
  let enabled = false;
  const challengeId = '11111111-1111-4111-8111-111111111111';
  function status() {
    const eligible = plan === 'PREMIUM';
    return { eligible, available: eligible, linked, state: linked ? 'linked' : 'disconnected', enabled,
      effective: enabled, reason: enabled ? null : eligible ? 'disabled' : 'unavailable', context: 'a'.repeat(64) };
  }
  async function fixture(route) {
    switch (new URL(route.request().url()).pathname) {
      case '/api/v1/auth/refresh':
        return route.fulfill({ json: { accessToken } });
      case '/api/v1/users/me':
        return route.fulfill({ json: { id: userId, email: 'telegram@example.test', fullName: 'Browser Test', role: 'USER', plan } });
      case '/api/v1/setups/telegram/status':
        return route.fulfill({ json: status() });
      case '/api/v1/setups/telegram/link-challenges':
        challenges += 1;
        return route.fulfill({ status: 201, json: { challengeId,
          expiresAt: new Date(Date.now() + 60_000).toISOString(), startUrl: 'https://t.me/snyprr_test_bot?start=v1_' + 'a'.repeat(43) } });
      case '/api/v1/setups/telegram/link-challenges/' + challengeId + '/confirm':
        if (plan !== 'PREMIUM' || route.request().postDataJSON().code !== '01234567') throw new Error('Unexpected verification request');
        linked = true;
        return route.fulfill({ json: status() });
      case '/api/v1/setups/telegram/preferences':
        if (plan !== 'PREMIUM' || !linked) throw new Error('Unexpected preference request');
        enabled = route.request().postDataJSON().enabled;
        return route.fulfill({ json: status() });
      default:
        return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Not found.' } } });
    }
  }
  await page.route(apiPattern, fixture);
  try {
    await page.goto(origin);
    for (const [width, height] of [[1440, 900], [820, 1180], [390, 844]]) {
      await page.setViewportSize({ width, height });
      for (const theme of ['neo-dark', 'neo-light']) {
        await page.evaluate(value => localStorage.setItem('snyprr_theme', value), theme);
        await page.emulateMedia({ reducedMotion: theme === 'neo-light' ? 'reduce' : 'no-preference' });
        for (plan of ['FREE', 'STANDARD', 'PREMIUM']) {
          linked = false;
          enabled = false;
          await page.goto(origin + '/settings/telegram');
          const connect = page.getByRole('button', { name: 'Connect Telegram' });
          if (plan === 'PREMIUM') {
            await connect.press('Enter');
            await page.getByRole('link', { name: 'Open Telegram' }).waitFor();
            await page.getByRole('textbox', { name: 'Verification code' }).fill('01234567');
            await page.getByRole('button', { name: 'Verify chat' }).click();
            const alerts = page.getByRole('switch', { name: 'Setup alerts' });
            if (await alerts.isChecked()) throw new Error('Verification enabled alerts without consent');
            await alerts.press('Space');
            await page.getByText('On. You can also send /stop to the bot to turn alerts off.', { exact: true }).waitFor();
          } else {
            await page.getByRole('heading', { name: 'Premium feature' }).waitFor();
            if (await connect.count() || await page.getByRole('switch', { name: 'Setup alerts' }).count()) {
              throw new Error(plan + ' can see Telegram controls');
            }
            const pricing = page.getByRole('link', { name: 'View pricing' });
            await pricing.focus();
            if (!(await pricing.evaluate(link => link === document.activeElement))) throw new Error('Pricing link cannot receive focus');
          }
          if (await page.locator('html').getAttribute('data-theme') !== theme) throw new Error('Theme did not load');
        }
      }
    }
    if (challenges !== 6) throw new Error('Only the six Premium flows should request a challenge');
  } finally {
    await page.unroute(apiPattern, fixture);
  }
  return 'Verified Telegram Premium access across viewport sizes and themes';
};
