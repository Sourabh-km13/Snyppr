async page => {
  const origin = 'http://127.0.0.1:5173';
  const dashboardLink = page.getByRole('banner').getByRole('link', { name: 'Open dashboard' });

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: width === 390 ? 'reduce' : 'no-preference' });
    await page.goto(origin);
    await dashboardLink.waitFor();
    for (const theme of ['dark', 'light']) {
      const toggle = page.getByRole('button', { name: `Switch to ${theme} mode` });
      if (await toggle.isVisible()) await toggle.click();
      if (!await dashboardLink.isVisible()) throw new Error('Dashboard link is missing');
      if (width === 390) {
        const navigation = page.getByRole('button', { name: 'Toggle navigation' });
        await navigation.click();
        if (await page.getByRole('link', { name: 'Sign In', exact: true }).count()) {
          throw new Error('Sign-in is visible in signed-in mobile navigation');
        }
        await navigation.click();
      }
      if (await page.locator('a[href="/login"], a[href="/signup"]').count()) {
        throw new Error('Signed-in landing page contains an auth link');
      }
    }
  }

  await dashboardLink.focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(url => url.pathname === '/dashboard' || url.pathname === '/admin/charts');
  const accountMenu = page.getByRole('button', { name: 'Account menu' });
  await accountMenu.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Sign out' }).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Account menu');

  await page.goto(origin + '/login');
  await page.waitForURL(url => url.pathname === '/admin' || url.pathname === '/dashboard');

  const guestContext = await page.context().browser().newContext({ viewport: { width: 390, height: 844 } });
  try {
    const guest = await guestContext.newPage();
    await guest.goto(origin);
    await guest.getByRole('button', { name: 'Toggle navigation' }).click();
    await guest.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Sign In' }).click();
    await guest.getByRole('heading', { name: 'Welcome back' }).waitFor();
  } finally {
    await guestContext.close();
  }
  return 'Signed-in landing, dashboard account menu, login redirect, and guest sign-in passed';
}
