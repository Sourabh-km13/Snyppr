async (page, options = {}) => {
  const fs = await import('node:fs/promises');
  const directory = options.directory ?? 'scratchpad/copilot-phase2';
  const fixtures = JSON.parse(await fs.readFile(directory + '/fixture-auth.json', 'utf8'));
  const root = 'http://127.0.0.1:5173';
  const results = [];
  for (const [key, selector, thread] of [
    ['B', '[data-kind="price_history"]', /^bhai mera eth me long/i],
    ['C', '[data-kind="sequence"][class]', /^bhai har baar main jaldi/i],
    ['D', '[data-kind="sequence"][class]', /^kal sol me 5 percent/i],
    ['E', '[data-kind="calculator"]', /^60%?\s+win rate/i],
  ]) {
    const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 960 } });
    try {
      const app = await context.newPage();
      await app.goto(root + '/login');
      await app.getByLabel('Email Address').fill(fixtures[key].email);
      await app.getByLabel('Password', { exact: true }).fill(fixtures[key].password);
      await app.getByRole('button', { name: 'Sign In', exact: true }).click();
      await app.waitForURL(url => url.pathname !== '/login', { waitUntil: 'domcontentloaded' });
      await app.goto(root + '/ai-copilot');
      await app.locator('a[href*="chat="]').filter({ hasText: thread }).first().click();
      const block = app.locator(selector).first();
      await block.waitFor();
      const widths = key === 'B' ? [[320, 720], [390, 844], [820, 1180], [1440, 960], [2560, 1440]] : [[390, 844], [1440, 960]];
      for (const [width, height] of widths) {
        await app.setViewportSize({ width, height });
        for (const theme of key === 'B' ? ['dark', 'light'] : [width === 390 ? 'light' : 'dark']) {
          await app.emulateMedia({ reducedMotion: width < 900 ? 'reduce' : 'no-preference' });
          await app.evaluate(mode => {
            if (document.documentElement.dataset.theme !== 'neo-' + mode) {
              document.querySelector(`button[aria-label="Use ${mode} theme"]`)?.click();
            }
          }, theme);
          await app.waitForFunction(mode => document.documentElement.dataset.theme === 'neo-' + mode, theme);
          await block.scrollIntoViewIfNeeded();
          if (await app.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw Error(`${key} overflows at ${width}px`);
          if (await block.evaluate(element => element.scrollWidth > element.clientWidth + 1)) throw Error(`${key} has clipped reply content at ${width}px`);
          if (key === 'B') {
            const disclosure = block.locator('summary');
            await disclosure.focus();
            await app.keyboard.press('Tab');
            await app.keyboard.press('Shift+Tab');
            if (!await disclosure.evaluate(element => document.activeElement === element && getComputedStyle(element).outlineStyle === 'solid')) {
              throw Error('Chart disclosure is missing its visible keyboard focus');
            }
            await disclosure.press('Enter');
            await block.getByRole('table').waitFor();
            await disclosure.press('Enter');
            const duration = await disclosure.locator('svg').evaluate(icon => getComputedStyle(icon).transitionDuration);
            if ((Number.parseFloat(duration) < .001) !== (width < 900)) throw Error(`Disclosure motion preference failed at ${width}px (${duration})`);
            if (width < 480 && (await disclosure.boundingBox()).height < 44) throw Error('Mobile disclosure target is smaller than 44 px');
          }
          await block.screenshot({ path: `${directory}/${key}-${width}-${theme}-figure.png`, scale: 'css' });
          results.push({ key, width, theme });
        }
      }
      if (key === 'B') {
        const chatId = new URL(app.url()).searchParams.get('chat');
        let injected = false;
        await app.route(`**/copilot/chats/${chatId}`, async route => {
          const response = await route.fetch();
          const conversation = await response.json();
          const reply = conversation.messages.find(message => message.presentation?.blocks.some(item => item.kind === 'price_history'));
          if (reply) {
            reply.presentation.blocks = [{ kind: 'price_history', title: 'Malformed candle series', points: [] },
              ...reply.presentation.blocks.slice(0, 3)];
            injected = true;
          }
          await route.fulfill({ response, json: conversation });
        });
        await app.reload();
        await block.waitFor();
        if (!injected || await app.getByText('Malformed candle series', { exact: true }).count()) throw Error('Malformed figure was not isolated');
        results.push({ key, invalidFigureIsolated: true });
      }
      if (key === 'E') {
        const win = block.getByRole('textbox', { name: 'Average win', exact: true });
        const cost = block.getByRole('textbox', { name: 'Total fees per trade' });
        if (await win.inputValue() !== '20' || await cost.inputValue() !== '2') throw Error('Expectancy did not start with the reported inputs');
        await win.press('Enter');
        const outcome = block.locator('.copilot-calculator-main dd');
        await outcome.filter({ hasText: /^[-−]2\b/ }).waitFor();
        await win.fill('25');
        await block.getByText('Values changed. Calculate to update the result.').waitFor();
        await outcome.filter({ hasText: /^[-−]2\b/ }).waitFor();
        await win.press('Enter');
        await outcome.filter({ hasText: /^1\b/ }).waitFor();
        await block.screenshot({ path: `${directory}/E-calculator-recalculated.png`, scale: 'css' });
        const full = block.locator('summary').filter({ hasText: 'View full numbers' });
        await full.press('Enter');
        await block.getByText('23.333333333333', { exact: false }).waitFor();
        results.push({ key, calculatorRecalculated: true });
      }
    } finally {
      await context.close();
    }
  }
  return results;
}
