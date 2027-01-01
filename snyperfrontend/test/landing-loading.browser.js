async (page, { origin = 'http://127.0.0.1:5173' } = {}) => {
  const refreshUrl = origin + '/api/v1/auth/refresh';
  const meUrl = origin + '/api/v1/users/me';
  const landingModule = origin + '/src/features/landing/LandingPage.tsx';

  for (const [width, theme, outcome] of [
    [1440, 'neo-dark', 401],
    [768, 'neo-light', 200],
    [390, 'neo-dark', 503],
    [390, 'neo-light', 'network'],
    [768, 'neo-light', 409],
    [1440, 'neo-light', 'refresh-timeout'],
    [768, 'neo-dark', 'account-timeout'],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: theme === 'neo-light' ? 'reduce' : 'no-preference' });
    await page.goto('about:blank');

    let finishCheck;
    const sessionCheck = new Promise(resolve => { finishCheck = resolve; });
    const signedIn = outcome === 200 || outcome === 'account-timeout';
    await page.route(refreshUrl, async route => {
      await sessionCheck;
      if (outcome === 'network') return route.abort('internetdisconnected');
      await route.fulfill(signedIn || outcome === 'refresh-timeout'
        ? { json: { accessToken: 'local-test-session' } }
        : { status: outcome, json: { error: { code: outcome === 409 ? 'REFRESH_ALREADY_ROTATED' : outcome === 401 ? 'INVALID_REFRESH_TOKEN' : 'AUTH_UNAVAILABLE' } } });
    });
    let finishAccount;
    const pendingAccount = new Promise(resolve => { finishAccount = resolve; });
    await page.route(meUrl, async route => {
      if (outcome === 'account-timeout') await pendingAccount;
      await route.fulfill({ json: {
        id: 'local-test-user', email: 'landing@example.test', fullName: 'Local Test', role: 'USER', plan: 'FREE',
      } });
    });

    try {
      const refresh = page.waitForRequest(refreshUrl);
      await page.goto(origin, { waitUntil: 'commit' });
      await refresh;
      await page.evaluate(path => import(path), landingModule);
      const loader = page.getByRole('status').filter({ hasText: 'Loading...' });
      await loader.waitFor();
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      const headline = page.locator('.landing-loom').getByRole('heading', { level: 1 }).first();
      const visibleDuringRestore = await headline.waitFor({ timeout: 750 }).then(() => true, error => {
        if (error.name !== 'TimeoutError') throw error;
        return false;
      });
      if (visibleDuringRestore || await page.getByRole('banner').count()) {
        throw new Error('The homepage was displayed before session restoration finished');
      }
      if (theme === 'neo-light' && await loader.getByText('Loading...', { exact: true }).evaluate(element => getComputedStyle(element).animationName) !== 'none') {
        throw new Error('The loader should respect reduced motion');
      }
      if (outcome !== 'refresh-timeout') finishCheck();
      await headline.waitFor({ timeout: 15000 });
      await loader.waitFor({ state: 'hidden' });
      if (await page.getByRole('heading', { name: 'Something went wrong' }).count()) {
        throw new Error('The public homepage displayed an error screen after a session check.');
      }
      const header = page.getByRole('banner');
      if (outcome === 200) {
        await header.getByRole('link', { name: 'Open dashboard' }).waitFor();
      } else {
        if (width < 768) await header.getByRole('button', { name: 'Toggle navigation' }).press('Enter');
        await header.getByRole('link', { name: 'Sign In', exact: true }).waitFor();
        await header.getByRole('link', { name: 'Sign Up', exact: true }).waitFor();
      }
    } finally {
      finishCheck();
      finishAccount();
      await page.unroute(refreshUrl);
      await page.unroute(meUrl);
    }
  }

  let available = false;
  await page.route(refreshUrl, route => route.fulfill(available
    ? { status: 401, json: { error: { code: 'INVALID_REFRESH_TOKEN' } } }
    : { status: 503, json: { error: { code: 'AUTH_UNAVAILABLE' } } }));
  try {
    await page.goto(origin + '/profile');
    await page.getByRole('heading', { name: 'Something went wrong' }).waitFor();
    await page.getByText("We couldn't load this page. Please try again.").waitFor();
    await page.getByRole('link', { name: 'Go to homepage' }).waitFor();
    available = true;
    await page.getByRole('button', { name: 'Try again' }).press('Enter');
    await page.waitForURL(origin + '/login');
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
  } finally {
    await page.unroute(refreshUrl);
  }
};
