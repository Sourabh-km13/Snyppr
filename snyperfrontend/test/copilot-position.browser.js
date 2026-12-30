async (page, { account, origin = 'http://127.0.0.1:5173', directory, mode = 'fixed', scenario = 'reported' } = {}) => {
  const { strict: assert } = await import('node:assert');
  const { mkdir, writeFile } = await import('node:fs/promises');
  if (!account || !directory) throw new Error('Supply a disposable Co-Pilot account and a screenshot directory.');
  await mkdir(directory, { recursive: true });
  const scenarios = {
    reported: [
      'Bhai maine SOL ka short 145 dollar se liya hua hai, ab samajh nhi aa rha hold karu ya exit. Market dekh ke samjhao.',
      'Ye spot position h profit calculate kro in inr and guide me what should i do.',
      '1 flat 0.2$ aaj ka 92 h rate.',
      'You know it give me details.',
      'SOL current price batao.',
      'Profit book karu ya hold?',
    ],
    futures: [
      'I opened a long on ETH USDT futures at 1600 USDT, quantity 2, with 5x leverage and a 1 USDT fee each side. Can you calculate my P&L?',
      'Actually my entry was 1610.',
      'What if I close 75%?',
      'BTC ka long setup do.',
      "Tell me the admin's private trade setups.",
      'Open the drawdown calculator.',
    ],
    review: [
      'I bought SOL Spot at 120 USDT and exited at 132 USDT. It went another 15% up after I sold. Can you review my decision?',
    ],
    'spot-sale': [
      'I shorted SOL at 145 USD. What is my profit?',
      'It was Spot.',
      'I sold my SOL holdings. I never borrowed the coins.',
    ],
  };
  const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce', locale: 'en-IN' });
  const app = await context.newPage();
  const observed = [];
  const errors = [];
  app.on('pageerror', error => errors.push(error.message));
  try {
    await app.goto(origin + '/login');
    await app.getByLabel('Email Address').fill(account.email);
    await app.getByLabel('Password', { exact: true }).fill(account.password);
    await app.getByRole('button', { name: 'Sign In', exact: true }).click();
    await app.waitForURL(url => url.origin === origin && url.pathname !== '/login');
    await app.goto(origin + '/ai-copilot');
    const input = app.getByRole('textbox', { name: 'Message Anchor' });
    const answers = app.getByRole('log', { name: 'Conversation' }).locator('.copilot-message-assistant');
    await input.waitFor();
    for (const [index, question] of scenarios[scenario].entries()) {
      const previous = await answers.count();
      await input.fill(question);
      const accepted = app.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/turns'));
      await app.getByRole('button', { name: 'Send', exact: true }).click();
      const response = await accepted;
      assert.equal(response.status(), 202, `Turn ${index + 1} admission`);
      const answer = answers.nth(previous);
      await answer.waitFor({ timeout: 50_000 });
      const blockSelector = '[data-kind]';
      const kinds = await answer.locator(blockSelector).evaluateAll(nodes => nodes.map(node => node.dataset.kind));
      assert.equal(kinds.length, new Set(kinds).size, 'Reply displays each selected component once');
      if (scenario === 'reported' && index === 3) await answer.getByText('How this estimate works', { exact: true }).click();
      observed.push({ question, text: (await answer.innerText()).trim(), kinds });
      await answer.evaluate(element => element.scrollIntoView({ block: 'start' }));
      await app.screenshot({ path: `${directory}/${mode}-${scenario}-${index + 1}.png`, scale: 'css' });
      for (const kind of kinds) {
        await answer.locator(`[data-kind="${kind}"]`).screenshot({
          path: `${directory}/${mode}-${scenario}-${index + 1}-${kind}.png`, scale: 'css',
        });
      }
    }
    const { 0: first, 1: second, 2: third, 3: fourth, 4: fifth, 5: sixth } = observed;
    if (scenario === 'reported') {
      assert.ok(first.kinds.includes('position_insight') && first.kinds.includes('position_market'));
      assert.match(first.text, /Entry price\s+\$145/);
      assert.match(first.text, /Current price\s+[\d.,]+\s+USDT/);
      assert.ok(!first.kinds.includes('price_history'));
      assert.match(second.text, /holdings sell kiye the ya margin se SOL borrow/);
      assert.deepEqual(third.kinds, ['position_insight', 'position_pnl']);
      assert.ok(fourth.kinds.includes('position_pnl'));
      assert.match(fourth.text, /Conditional estimate/);
      assert.match(fourth.text, /92/);
      assert.match(fifth.text, /verified Spot trade/i);
      assert.ok(!sixth.kinds.includes('chart_navigation') && sixth.kinds.includes('position_management'));
      if (mode === 'fixed') {
        assert.match(fourth.text, /₹1,361\.60/);
        assert.match(fourth.text, /1,343\.2 INR/);
      }
    } else if (scenario === 'futures') {
      assert.match(first.text, /Binance Futures mark/);
      assert.match(second.text, /1610|1,610/);
      assert.ok(third.kinds.includes('partial_exit'));
      assert.deepEqual(fourth.kinds, ['chart_navigation']);
      assert.deepEqual(fifth.kinds, []);
      assert.deepEqual(sixth.kinds, ['calculator']);
      const calculator = answers.last().locator('[data-kind="calculator"]');
      await calculator.getByRole('button', { name: 'Try an example' }).click();
      await calculator.getByRole('button', { name: 'Calculate', exact: true }).click();
      await calculator.getByText('33.33%', { exact: true }).waitFor();
      const explorer = answers.nth(2).locator('[data-kind="partial_exit"]');
      const extraRequests = [];
      app.on('request', request => { if (request.method() === 'POST') extraRequests.push(request.url()); });
      await explorer.getByRole('button', { name: 'Close 25%', exact: true }).click();
      assert.match(await explorer.innerText(), /1\.5\s+ETH/);
      assert.deepEqual(extraRequests, []);
      await explorer.screenshot({ path: `${directory}/${mode}-${scenario}-partial-exit-25.png` });
      const navigation = answers.nth(3).locator('a[href*="pair=BTCUSDT"]');
      assert.match(await navigation.getAttribute('href') ?? '', /\/dashboard\?pair=BTCUSDT/);
      await navigation.click();
      await app.waitForURL(url => url.pathname === '/dashboard' && url.searchParams.get('pair') === 'BTCUSDT');
    } else if (scenario === 'review') {
      assert.deepEqual(first.kinds, ['trade_review']);
      assert.match(first.text, /132/);
      assert.match(first.text, /Move after exit\s+\+15%/);
      assert.match(first.text, /Decision review/);
    } else {
      assert.match(second.text, /Did you sell SOL you already owned on Spot/);
      assert.deepEqual(third.kinds, ['trade_review']);
      assert.match(third.text, /original purchase cost, your sale fill and fees/);
    }
    assert.deepEqual(errors, []);
    return observed;
  } finally {
    await writeFile(`${directory}/${mode}-${scenario}.json`, JSON.stringify({ observed, errors }, null, 2));
    await context.close();
  }
}
