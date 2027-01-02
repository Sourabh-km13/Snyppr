async (browser, { origin, account, comparisonAccount, directory }) => {
  const run = async (trader, { width, height, theme, motion }, verify) => {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: motion });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await context.addInitScript(value => localStorage.setItem('snyprr_theme', value), theme);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (response.url().startsWith(`${origin}/api/v1/copilot`) && response.status() >= 500) errors.push(`Co-pilot API HTTP ${response.status()}`);
    });
    try {
      await page.goto(`${origin}/login`);
      await page.getByLabel('Email Address').fill(trader.email);
      await page.getByLabel('Password', { exact: true }).fill(trader.password);
      await page.getByRole('button', { name: 'Sign In', exact: true }).click();
      await page.waitForURL(url => url.pathname !== '/login');
      await page.goto(`${origin}/ai-copilot`);
      const composer = page.getByRole('textbox', { name: 'Message Anchor' });
      const send = async (text, expected) => {
        const reply = page.getByRole('article', { name: 'Anchor reply' }).last();
        await composer.fill(text);
        const accepted = page.waitForResponse(response => response.request().method() === 'POST' && /\/copilot\/chats\/[^/]+\/turns$/.test(response.url()));
        await composer.press('Control+Enter');
        const response = await accepted;
        if (!response.ok()) throw new Error(`Anchor did not accept the synthetic message: ${text}`);
        const chatId = new URL(response.url()).pathname.split('/').at(-2);
        await page.waitForURL(url => url.searchParams.get('chat') === chatId, { timeout: 12_000 });
        try {
          await reply.getByText(expected).first().waitFor({ timeout: 18_000 });
        } catch (error) {
          if (directory) await page.screenshot({ path: `${directory}/upgrade-${theme}-${width}-failure.png` });
          throw new Error(`Expected ${expected}, received ${await page.getByRole('log', { name: 'Conversation' }).innerText()}`, { cause: error });
        }
        await page.waitForFunction(() => !document.querySelector('.copilot-message-assistant[aria-busy="true"]'));
        return reply;
      };
      await verify(page, send);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      if (overflow || errors.length) throw new Error(errors.join('\n') || 'Anchor has page-level horizontal overflow.');
      if (directory) await page.screenshot({ path: `${directory}/upgrade-${theme}-${width}.png` });
      return { width, theme, motion };
    } finally {
      await context.close();
    }
  };

  const mobile = await run(account, { width: 390, height: 844, theme: 'neo-light', motion: 'reduce' }, async (page, send) => {
    const triage = await send('Meri position gir rahi hai, panic ho raha hai, ab kya karu?', /liquidation distance/i);
    if (await triage.locator('ol li').count() !== 3 || await triage.locator('[data-kind]').count()) throw new Error('Panic triage must have three prose checks.');
    await send('btc future 1 lot long 51000 se long sl 46000 leverage 10x', /Aapne BTC Futures long, 1 lot, 10×/);
    const simpler = await send('matlab?', /5,000 price units.*9\.8%/);
    await simpler.getByText(/entry se.*9\.8%/i).waitFor();
    if (/[$₹]|\b(?:USD|USDT)\b/.test(await simpler.innerText())) throw new Error('The reply invented a quote currency.');
    await page.getByRole('button', { name: /copy reply at/i }).last().press('Enter');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    if (!copied.includes('5,000') || !copied.includes('9.8%')) throw new Error('Copy omitted the grounded position figures.');
    await send('Can you find a new setup for me?', /Charts → Find Setup/);
    const followup = await send('phir kahan milega?', /BTC\/USDT ka Spot chart/);
    const link = followup.getByRole('link', { name: /Chart kholiye.*BTC\/USDT/i });
    if ((await link.getAttribute('href')) !== '/dashboard?pair=BTCUSDT') throw new Error('Incorrect Charts navigation target.');
    await link.focus();
    if (!await link.evaluate(element => element.matches(':focus-visible'))) throw new Error('The Charts link has no visible keyboard focus.');
    await page.reload();
    await page.getByRole('link', { name: /Chart kholiye.*BTC\/USDT/i }).last().waitFor();
  });

  const desktop = await run(comparisonAccount, { width: 1440, height: 900, theme: 'neo-dark', motion: 'no-preference' }, async (page, send) => {
    const startNewChat = async () => {
      await page.getByRole('button', { name: 'New chat', exact: true }).press('Enter');
      await page.waitForFunction(() => !new URL(location.href).searchParams.has('chat'));
      await page.getByRole('heading', { name: /work on your trading|on your mind about your trading/i }).waitFor();
    };
    await send('I have a BTC Spot long. Entry 50000 USDT, stop 47000 USDT, quantity 0.2 BTC.', /50,000/);
    const comparison = await send('Assume an exit fill at 51000 USDT before fees. Compare closing, reducing by 25%, or holding.', /Reducing by 25%/i);
    const table = comparison.getByRole('table');
    if (await table.count() !== 1) throw new Error('Expected exactly one comparison table.');
    await table.getByRole('row', { name: /Reduce \(25%\).*0\.05 BTC.*0\.15 BTC.*50 USDT/i }).waitFor();
    await startNewChat();
    const fresh = await send('Can you find a new setup for me?', /Which supported Spot pair/);
    if (await fresh.locator('[data-kind="chart_navigation"]').count()) throw new Error('The new chat inherited a prior pair.');

    await startNewChat();
    const compound = await send('What is perpetual funding? Compare maker and taker fees. Find a setup for SOL Futures.', /Find Setup/);
    await compound.getByRole('heading', { name: 'Funding', exact: true }).waitFor();
    await compound.getByRole('heading', { name: 'Maker and taker fees', exact: true }).waitFor();
    if (await compound.getByRole('link', { name: /SOL\/USDT/ }).getAttribute('href') !== '/dashboard?pair=SOLUSDT') {
      throw new Error('The compound reply did not include the separate SOL Spot reference.');
    }

    await startNewChat();
    await send('meri ek dikkat h average krne ki me us dikkat ko kaise sudharu and also i often dont keep my sl fixed i keep on changing that and it liquidates my trade i only trade in btc futures', /Averaging ka rule/);
    const habits = await send('mujhe guide karo ke me sl theek se lagau and averaging na karu', /Actual fill alag ho sakta hai/);
    await habits.getByText(/Entry se pehle ek line likhiye/).waitFor();
    await habits.getByText(/Paper trade mein ek hi entry/).waitFor();
    if (/Averaging ka rule/.test(await habits.innerText())) throw new Error('The habit follow-up replayed the previous answer.');
    if (/liquidation distance/i.test(await habits.innerText())) throw new Error('The habit follow-up incorrectly entered panic triage.');
  });
  return { mobile, desktop, authenticatedApi: true, verified: ['panic', 'lot follow-up', 'copy', 'Charts focus and reopen', 'comparison', 'new chat isolation', 'compound reply', 'habits follow-up'] };
}
