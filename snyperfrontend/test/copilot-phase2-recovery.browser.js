async (page, options = {}) => {
  const fs = await import('node:fs/promises');
  const directory = options.directory ?? 'scratchpad/copilot-phase2';
  const account = options.account ?? JSON.parse(await fs.readFile(directory + '/fixture-auth.json', 'utf8')).A;
  const root = options.root ?? 'http://127.0.0.1:5173';
  const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' });
  try {
    const app = await context.newPage();
    await app.goto(root + '/login');
    await app.getByLabel('Email Address').fill(account.email);
    await app.getByLabel('Password', { exact: true }).fill(account.password);
    await app.getByRole('button', { name: 'Sign In', exact: true }).click();
    await app.waitForURL(url => url.pathname !== '/login', { waitUntil: 'domcontentloaded' });
    await app.goto(root + (options.chatId ? `/ai-copilot?view=chat&chat=${options.chatId}` : '/ai-copilot'));
    let disconnected = false;
    let observedInitialTurn = false;
    await app.route(/\/copilot\/turns\/[a-f0-9-]+$/, async route => {
      if (observedInitialTurn) return route.continue();
      observedInitialTurn = true;
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response });
      const turn = await response.json();
      if (turn.state === 'queued' || turn.state === 'working') return route.fulfill({ response, json: turn });
      // Deliver an earlier observation when the worker finished before the first status read.
      await route.fulfill({ response, json: { ...turn, state: 'working', reply: null, replyId: null, presentation: null } });
    });
    await app.route('**/turns/*/events', async route => {
      if (disconnected) return route.continue();
      disconnected = true;
      await route.abort('connectionreset');
    });
    const composer = app.getByRole('textbox', { name: 'Message Anchor' });
    const transcript = app.getByRole('log', { name: 'Conversation' });
    await composer.fill(options.firstQuestion ?? 'Hello Anchor');
    await composer.press('Enter');
    await app.getByRole('button', { name: 'Reconnect', exact: true }).click({ timeout: 15_000 });
    await transcript.locator('.copilot-message-assistant').first().waitFor();
    if (!disconnected || await transcript.locator('.copilot-message-assistant').count() !== 1) throw Error('Stream recovery did not produce one reply');
    await composer.fill(options.delayedQuestion ?? 'Compare the BTC Spot 1h and 4h candles and volume.');
    await composer.press('Enter');
    const cancellation = app.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/cancel'));
    await app.getByRole('button', { name: 'Stop reply', exact: true }).click();
    if (!(await cancellation).ok()) throw Error('The browser did not cancel the real turn');
    await app.getByText('Reply stopped.', { exact: true }).waitFor();
    if (await transcript.locator('.copilot-message-assistant').count() !== 1) throw Error('Stopped reply published a partial draft');
    await app.getByRole('button', { name: 'Retry reply', exact: true }).click();
    await transcript.locator('.copilot-message-assistant').nth(1).waitFor();
    if (await transcript.locator('.copilot-message-assistant').count() !== 2) throw Error('Retry failed to produce exactly one additional reply');
    await app.reload({ waitUntil: 'domcontentloaded' });
    await transcript.locator('.copilot-message-assistant').nth(1).waitFor();
    if (await transcript.locator('.copilot-message-assistant').count() !== 2) throw Error('Reopening failed to restore both completed replies');
    return { streamRecovered: true, stopped: true, retried: true, reopened: true };
  } finally {
    await context.close();
  }
}
