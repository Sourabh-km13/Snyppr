async (browser, { origin, account, chatId, example, correction, directory, cases, profiles = [], financialTrader }) => {
  const observations = [];
  const signIn = async (page, trader) => {
    await page.goto(`${origin}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel('Email Address').fill(trader.email);
    await page.getByLabel('Password', { exact: true }).fill(trader.password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.waitForURL(url => url.origin === origin && url.pathname !== '/login', { waitUntil: 'domcontentloaded' });
  };
  for (const { width, height, theme, motion, send = false, throttle = false } of cases) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: motion });
    await context.addInitScript(value => localStorage.setItem('snyprr_theme', value), theme);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      if (throttle) {
        const devtools = await context.newCDPSession(page);
        await devtools.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        await devtools.send('Network.emulateNetworkConditions', { offline: false, latency: 80, downloadThroughput: 1_000_000, uploadThroughput: 250_000 });
      }
      await signIn(page, account);
      await page.goto(`${origin}/ai-copilot?view=chat&chat=${chatId}`, { waitUntil: 'domcontentloaded' });
      const archive = page.getByRole('link', { name: 'Earlier messages', exact: true });
      const composer = page.getByRole('textbox', { name: 'Message Anchor' });
      await composer.fill(send ? correction : 'Draft text stays here.');
      await archive.focus();
      const hit = await archive.boundingBox();
      if (!hit || hit.height < 44 || hit.width < 44) throw new Error('The archive control must have a full touch target.');
      await archive.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Earlier messages' });
      await dialog.waitFor();
      const archivePageReady = async () => {
        const cursor = new URL(page.url()).searchParams.get('before');
        await dialog.locator(`[data-page-cursor="${cursor}"][aria-busy="false"] .copilot-archive-messages > li`).first().waitFor();
      };
      await archivePageReady();
      const firstPage = page.url();
      await dialog.getByRole('link', { name: 'Older messages' }).click();
      await page.waitForURL(url => url.href !== firstPage);
      await archivePageReady();
      await page.goBack();
      await page.waitForURL(firstPage);
      await archivePageReady();
      const themeApplied = await page.locator('html').getAttribute('data-theme');
      if (themeApplied !== theme) throw new Error(`Expected ${theme}, received ${themeApplied}.`);
      const bounds = await dialog.evaluate(element => ({ scroll: element.scrollWidth, client: element.clientWidth }));
      if (bounds.scroll > bounds.client + 1) throw new Error('The archive has horizontal overflow.');
      if (await dialog.locator('.copilot-archive-messages > li').count() > 24) throw new Error('Archive page exceeded its message limit.');
      if (send) {
        const older = dialog.getByRole('link', { name: 'Older messages' });
        for (let step = 0; step < 25 && await older.count(); step++) {
          const previous = page.url();
          await older.click();
          await page.waitForURL(url => url.href !== previous);
          await archivePageReady();
        }
        await dialog.getByText(example, { exact: true }).waitFor();
      }
      if (directory) await page.screenshot({ path: `${directory}/archive-${theme}-${width}.png` });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Earlier messages');
      if (await composer.inputValue() !== (send ? correction : 'Draft text stays here.')) throw new Error('Browsing history lost the draft.');
      const reply = page.getByRole('article', { name: 'Anchor reply' });
      if (send) await page.getByRole('button', { name: 'Send', exact: true }).click();
      await reply.getByText(/0\.375/).first().waitFor({ timeout: 30_000 });
      await reply.getByText(/1,600.*2,000.*1,450/s).first().waitFor({ timeout: 30_000 });
      await reply.locator('.copilot-metric-figures').getByText('0.375 ×', { exact: true }).waitFor();
      if (send) await page.waitForFunction(() => {
        const log = document.querySelector('.copilot-transcript')?.getBoundingClientRect();
        const firstLine = document.querySelector('.copilot-anchor-reply .copilot-markdown p')?.getBoundingClientRect();
        return Boolean(log && firstLine && firstLine.top >= log.top && firstLine.top < log.bottom);
      });
      if (await page.getByRole('log', { name: 'Conversation' }).getByText(correction, { exact: true }).count() !== 1) {
        throw new Error('The paged transcript did not show exactly one copy of the submitted message.');
      }
      if (directory) await page.screenshot({ path: `${directory}/reply-${theme}-${width}.png` });
      if (errors.length) throw new Error(errors.join('\n'));
      observations.push({ width, theme, motion, throttle, reply: await reply.locator('.copilot-markdown').innerText() });
    } finally {
      await context.close();
    }
  }
  for (const trader of profiles) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await signIn(page, trader);
      await page.goto(`${origin}/ai-copilot`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('textbox', { name: 'Message Anchor' }).fill('What is the difference between ATR and RSI?');
      const submitted = page.waitForResponse(response => response.request().method() === 'POST' && /\/copilot\/chats\/[^/]+\/turns$/.test(response.url()));
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      if ((await submitted).status() !== 202) throw new Error('The teaching turn was not accepted.');
      const reply = page.getByRole('article', { name: 'Anchor reply' });
      await reply.getByText(trader.expected).first().waitFor({ timeout: 30_000 });
      if (directory) await page.screenshot({ path: `${directory}/teaching-${trader.experience}.png` });
      if (errors.length) throw new Error(errors.join('\n'));
      observations.push({ experience: trader.experience, reply: await reply.locator('.copilot-markdown').innerText() });
    } catch (error) {
      if (directory) await page.screenshot({ path: `${directory}/teaching-${trader.experience}-failure.png` });
      throw error;
    } finally {
      await context.close();
    }
  }
  if (financialTrader) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.setItem('snyprr_theme', 'neo-light'));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await signIn(page, financialTrader);
      await page.goto(`${origin}/ai-copilot`, { waitUntil: 'domcontentloaded' });
      const composer = page.getByRole('textbox', { name: 'Message Anchor' });
      const turns = [
        { prompt: 'ETH short hai entry 1600, target 1500, SL 2000, quantity 10 ETH. RR kya hoga?',
          ratio: '0.25 ×', reward: '1,000', loss: '4,000', win: '80%', distance: '100 price units' },
        { prompt: 'Target 1450 kar du toh?', ratio: '0.375 ×', reward: '1,500', loss: '4,000', win: '72.73%', distance: '150 price units' },
        { prompt: 'Hypothetical ETH futures short hai, entry 1900, target 1700, SL 2100, quantity 10 ETH. RR kya hoga?',
          ratio: '1 ×', reward: '2,000', loss: '2,000', win: '50%', distance: '200 price units' },
        { prompt: 'Target ko 1600 kar dete hain, ab RR kya hai?', clarification: 'Kaunsa example, 1,600 entry wala ya 1,900 entry wala?' },
        { prompt: '1900 wala', ratio: '1.5 ×', reward: '3,000', loss: '2,000', win: '40%', distance: '300 price units' },
      ];
      for (const { prompt, ratio, reward, loss, win, distance, clarification } of turns) {
        await composer.fill(prompt);
        const submitted = page.waitForResponse(response => response.request().method() === 'POST' && /\/copilot\/chats\/[^/]+\/turns$/.test(response.url()));
        await composer.press('Control+Enter');
        if ((await submitted).status() !== 202) throw new Error('The standalone risk scenario was not accepted.');
        const reply = page.getByRole('article', { name: 'Anchor reply' }).last();
        if (clarification) {
          await reply.getByText(clarification, { exact: true }).waitFor({ timeout: 30_000 });
          if (await reply.locator('.copilot-metric-figures').count()) throw new Error('An ambiguous correction revealed a calculated ratio.');
          observations.push({ persona: 'Hinglish trader', prompt, reply: clarification });
          continue;
        }
        const card = reply.locator('.copilot-metric-figures');
        await card.getByText(ratio, { exact: true }).waitFor({ timeout: 30_000 });
        const prose = await reply.locator('.copilot-markdown').innerText({ timeout: 30_000 });
        for (const value of [ratio, reward, loss, win]) {
          await card.getByText(value, { exact: value === ratio }).first().waitFor();
        }
        for (const value of [reward, loss, win]) if (!prose.includes(value)) throw new Error(`The prose lost a value rendered on the card: ${value}`);
        if (!/gross profit.*gross loss/s.test(prose) && /kar du toh|wala/u.test(prompt)) throw new Error('The reply did not preserve Hinglish during the follow-up.');
        const overflow = await card.evaluate(element => element.scrollWidth > element.clientWidth + 1);
        if (overflow) throw new Error('Risk metrics overflow on mobile.');
        if (directory) await page.screenshot({ path: `${directory}/trade-risk-${ratio.split(' ')[0]}-neo-light-390.png` });
        const details = reply.locator('summary').filter({ hasText: 'View price distances' });
        await details.focus();
        await details.press('Enter');
        await reply.getByRole('table').getByRole('row', { name: /^Reward distance/ }).getByText(distance, { exact: true }).waitFor();
        await details.press('Enter');
        observations.push({ persona: 'Hinglish trader', prompt, reply: prose, card: await card.innerText() });
      }
      if (errors.length) throw new Error(errors.join('\n'));
    } catch (error) {
      if (directory) await page.screenshot({ path: `${directory}/trade-risk-failure.png` });
      const transcript = await page.getByRole('log', { name: 'Conversation' }).innerText().catch(() => '');
      throw new Error(`Financial replay failed. Transcript: ${transcript}`, { cause: error });
    } finally {
      await context.close();
    }
  }
  return observations;
}
