async page => {
  const baseUrl = 'http://127.0.0.1:5173';
  const quietSession = { status: 401, json: { error: { code: 'INVALID_REFRESH_TOKEN', message: 'Sign in to continue.' } } };
  let finishRefresh;
  await page.route('**/api/v1/auth/refresh', async route => {
    if (finishRefresh) await finishRefresh;
    await route.fulfill(quietSession);
  });

  const status = page.getByRole('status').filter({ hasText: 'Loading...' });
  await page.goto(`${baseUrl}/login`);
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
  await status.waitFor({ state: 'detached' });

  const views = [
    { path: '/login', heading: 'Welcome back', viewport: { width: 1440, height: 900 }, motion: 'no-preference' },
    { path: '/login/forgot-password', heading: 'Forgot your password?', viewport: { width: 834, height: 1112 }, motion: 'no-preference' },
    { path: '/login/forgot-password', heading: 'Forgot your password?', viewport: { width: 390, height: 844 }, motion: 'reduce' },
  ];

  for (const { path, heading, viewport, motion } of views) {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: motion });
    let release;
    finishRefresh = new Promise(resolve => { release = resolve; });
    const formHeading = page.getByRole('heading', { name: heading });
    try {
      await page.goto(baseUrl + path, { waitUntil: 'domcontentloaded' });
      await page.locator('.auth-form').waitFor({ state: 'attached' });
      await status.waitFor();
      if (await formHeading.isVisible()) throw new Error('The form appeared before session restoration finished.');
      const spinner = status.locator('div[aria-hidden="true"]');
      const animation = await spinner.evaluate(element => getComputedStyle(element).animationName);
      if ((animation === 'none') !== (motion === 'reduce')) throw new Error('The spinner ignored the motion preference.');
      const bounds = await status.boundingBox();
      if (!bounds || bounds.width !== viewport.width || bounds.height !== viewport.height) throw new Error('The loader does not cover the viewport.');
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error('The auth page overflows.');
    } finally {
      release();
      finishRefresh = undefined;
    }
    await formHeading.waitFor();
    await status.waitFor({ state: 'detached' });
    await page.keyboard.press('Tab');
    if (!await page.locator(':focus-visible').count()) throw new Error('The page has no visible keyboard focus after restoring.');
  }
  await page.unroute('**/api/v1/auth/refresh');
};
