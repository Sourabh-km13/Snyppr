import assert from 'node:assert/strict';

const baseUrl = 'http://127.0.0.1:5173';

function sessionId(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sid;
}

async function signIn(page, account, destination) {
  await page.goto(baseUrl + '/login');
  await page.getByLabel('Email Address').fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  const signed = page.waitForResponse(response => response.url().endsWith('/auth/signin') && response.ok());
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.waitForURL(destination);
  return (await (await signed).json()).accessToken;
}

export default async function browserSessions(browser, { admin, free, screenshot, qa = () => {} }) {
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const tablet = await browser.newContext({ viewport: { width: 834, height: 1112 }, colorScheme: 'light' });
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce' });
  await mobile.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined });
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
    Object.defineProperty(AbortSignal, 'any', { value: undefined });
    Object.defineProperty(AbortSignal, 'timeout', { value: undefined });
  });
  try {
    const owner = await desktop.newPage();
    const original = await signIn(owner, admin, '**/admin');
    const second = await tablet.newPage();
    const secondToken = await signIn(second, admin, '**/admin');
    const third = await mobile.newPage();
    await signIn(third, admin, '**/admin');
    assert.notEqual(sessionId(original), sessionId(secondToken));

    await owner.locator('a[href="/admin?view=sessions"]').click();
    await owner.getByText('Current session', { exact: true }).waitFor();
    assert.match(await owner.title(), /Snyprr|Admin/i);
    for (const page of [second, third]) {
      await page.goto(baseUrl + '/admin?view=sessions');
      await page.getByText('Current session', { exact: true }).waitFor();
    }
    const light = second.getByRole('button', { name: 'Use light theme' });
    if (await light.isVisible()) await light.click();
    assert.equal(await second.locator('html').getAttribute('data-theme'), 'neo-light');
    assert.ok(await third.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches));
    for (const [name, page] of [['desktop', owner], ['tablet', second], ['mobile', third]]) {
      const width = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
      assert.ok(width.content <= width.viewport + 1, name + ' has horizontal overflow');
      assert.equal(await page.locator('vite-error-overlay').count(), 0);
      await screenshot?.(name, page);
      qa(name + ' Sessions route rendered without horizontal overflow');
    }

    const anotherTab = await desktop.newPage();
    const restored = anotherTab.waitForResponse(response => response.url().endsWith('/auth/refresh') && response.ok());
    await anotherTab.goto(baseUrl + '/admin?view=sessions');
    await anotherTab.getByText('Current session', { exact: true }).waitFor();
    assert.equal(sessionId((await (await restored).json()).accessToken), sessionId(original));
    assert.equal(await anotherTab.getByRole('button', { name: /^Revoke .* session signed in/ }).count(), 2);
    qa('A second tab restored the original session ID');

    await anotherTab.route('**/api/v1/users/me', route => route.fulfill({
      status: 503, json: { error: { code: 'AUTH_UNAVAILABLE', message: 'Try again.' } },
    }));
    await anotherTab.reload();
    await anotherTab.getByRole('button', { name: 'Try again', exact: true }).waitFor();
    await anotherTab.unroute('**/api/v1/users/me');
    await anotherTab.getByRole('button', { name: 'Try again', exact: true }).click();
    await anotherTab.getByText('Current session', { exact: true }).waitFor();
    assert.equal(new URL(anotherTab.url()).pathname, '/admin');
    qa('A temporary account lookup failure recovered through Try again without signing out');

    const fallbackTab = await mobile.newPage();
    await Promise.all([third.reload(), fallbackTab.goto(baseUrl + '/admin?view=sessions')]);
    for (const page of [third, fallbackTab]) await page.getByText('Current session', { exact: true }).waitFor();
    await fallbackTab.close();
    qa('Two tabs restored with Web Locks and BroadcastChannel disabled');

    await owner.getByRole('button', { name: /^Revoke .* session signed in/ }).first().focus();
    await owner.keyboard.press('Enter');
    const individual = owner.getByRole('dialog', { name: 'Revoke this session?' });
    await individual.waitFor();
    assert.equal(await owner.evaluate(() => document.activeElement?.textContent), 'Revoke this session?');
    await owner.keyboard.press('Escape');
    await individual.waitFor({ state: 'hidden' });
    assert.match(await owner.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''), /^Revoke/);

    await owner.getByRole('button', { name: /^Revoke .* session signed in/ }).first().click();
    await individual.getByRole('button', { name: 'Revoke session', exact: true }).click();
    await individual.waitFor({ state: 'hidden' });
    assert.equal(await owner.getByRole('button', { name: /^Revoke .* session signed in/ }).count(), 1);
    qa('Individual revocation removed exactly one other session');

    await owner.getByRole('button', { name: 'Sign out all other sessions' }).click();
    const bulk = owner.getByRole('dialog', { name: 'Sign out all other sessions?' });
    await bulk.getByRole('button', { name: 'Sign out', exact: true }).click();
    await bulk.waitFor({ state: 'hidden' });
    assert.equal(await owner.getByRole('button', { name: /^Revoke .* session signed in/ }).count(), 0);
    await third.reload();
    await third.waitForURL('**/login');
    await second.reload();
    await second.waitForURL('**/login');
    await owner.getByText('Current session', { exact: true }).waitFor();
    qa('Bulk sign-out preserved the caller and blocked both remote browsers');

    await owner.getByRole('button', { name: 'Sign out current session' }).click();
    await owner.getByRole('dialog', { name: 'Sign out this session?' }).getByRole('button', { name: 'Sign out', exact: true }).click();
    await owner.waitForURL('**/login');
    await anotherTab.waitForURL('**/login');
    qa('Signing out the current session updated both same-browser tabs');

    const firstFree = await signIn(second, free, '**/dashboard');
    const secondFree = await signIn(third, free, '**/dashboard');
    assert.notEqual(sessionId(firstFree), sessionId(secondFree));
    await second.reload();
    await second.waitForURL('**/login');
    await second.getByRole('status').filter({ hasText: 'Your session ended after another sign-in.' }).waitFor();
    assert.equal(new URL(third.url()).pathname, '/dashboard');
    qa('A second Free browser displaced the first and showed the eviction notice');
  } finally {
    await Promise.all([desktop.close(), tablet.close(), mobile.close()]);
  }
}
