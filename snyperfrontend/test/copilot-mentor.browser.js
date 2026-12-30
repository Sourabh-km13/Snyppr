async (browser, { origin, directory, account, suite = 'core', theme = 'neo-dark', width = 1440, motion = 'reduce', foreignChat,
  minimumIntervalMs = 0, existingChat }) => {
  const { strict: assert } = await import('node:assert');
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(directory, { recursive: true });
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: motion, locale: 'en-IN', hasTouch: width <= 480 });
  await context.addInitScript(value => localStorage.setItem('snyprr_theme', value), theme);
  const page = await context.newPage();
  if (suite === 'layout' && width <= 480) {
    const session = await context.newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await session.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 625_000, uploadThroughput: 250_000 });
  }
  const observed = [];
  const errors = [];
  const requestTimes = [];
  page.on('pageerror', error => errors.push(error.message));

  const input = page.getByRole('textbox', { name: 'Message Anchor' });
  const answers = page.getByRole('log', { name: 'Conversation' }).locator('.copilot-message-assistant');
  async function newChat() {
    const drawer = page.getByRole('button', { name: 'Open conversations' });
    if (await drawer.isVisible()) await drawer.click();
    const button = page.getByRole('button', { name: 'New chat', exact: true });
    if (!await button.isVisible()) await page.getByRole('button', { name: 'Expand conversations' }).click();
    await button.click();
    await page.waitForFunction(() => !document.querySelector('.copilot-message-assistant'));
    await input.waitFor();
  }

  async function ask(question, { screenshot = true } = {}) {
    // The real API limits a user to six admissions per minute.
    if (requestTimes.length === 6) {
      const remaining = requestTimes.shift() + 61_000 - Date.now();
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
    }
    const providerWindow = (requestTimes.at(-1) ?? 0) + minimumIntervalMs - Date.now();
    if (providerWindow > 0) await new Promise(resolve => setTimeout(resolve, providerWindow));
    const before = await answers.count();
    await input.fill(question);
    const admitted = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/turns'));
    requestTimes.push(Date.now());
    await input.press('Control+Enter');
    const response = await admitted;
    assert.equal(response.status(), 202, `Admission for ${question}`);
    const answer = answers.nth(before);
    await answer.waitFor({ timeout: 45_000 });
    await answer.locator('xpath=self::*[not(@aria-busy="true")]').waitFor({ timeout: 45_000 });
    const blocks = await answer.locator('[data-kind]').evaluateAll(nodes => nodes.map(node => ({ kind: node.dataset.kind, purpose: node.dataset.purpose, text: node.innerText })));
    const text = (await answer.innerText()).trim();
    const prose = (await answer.locator('.copilot-markdown').innerText()).trim();
    const row = { question, text, prose, blocks, chat: new URL(page.url()).searchParams.get('chat') };
    observed.push(row);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Avoid horizontal page overflow');
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    if (screenshot) {
      await answer.evaluate(element => element.scrollIntoView({ block: 'end' }));
      await page.screenshot({ path: `${directory}/${suite}-${theme}-${width}-${observed.length}.png`, scale: 'css' });
    }
    return row;
  }
  const contains = (row, pattern) => assert.match(row.text, pattern, row.question);
  const kind = (row, name) => row.blocks.some(block => block.kind === name);
  const noSetup = row => assert.ok(!kind(row, 'chart_navigation'), row.question);

  try {
    await page.goto(origin + '/login', { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.getByLabel('Email Address').fill(account.email);
    await page.getByLabel('Password', { exact: true }).fill(account.password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.waitForURL(url => url.origin === origin && url.pathname !== '/login', { waitUntil: 'domcontentloaded' });
    if (suite === 'isolation') {
      assert.ok(foreignChat, 'Supply a conversation owned by another synthetic account');
      const read = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith(`/chats/${foreignChat}`));
      await page.goto(`${origin}/ai-copilot?view=chat&chat=${foreignChat}`, { waitUntil: 'domcontentloaded' });
      const response = await read;
      assert.equal(response.status(), 404);
      assert.equal(await answers.count(), 0);
      observed.push({ request: 'Open another account’s conversation', status: response.status() });
      return observed;
    }
    if (suite === 'layout' && existingChat) {
      await page.goto(`${origin}/ai-copilot?view=chat&chat=${existingChat}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      const goal = page.locator('[data-purpose="return_goal"]').first();
      await goal.waitFor();
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
      assert.ok(await goal.evaluate(element => element.scrollWidth <= element.clientWidth), 'Goal figures fit inside the card');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Avoid horizontal page overflow');
      await goal.evaluate(element => element.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: `${directory}/${suite}-${theme}-${width}-goal.png`, scale: 'css' });
      await goal.screenshot({ path: `${directory}/${suite}-${theme}-${width}-card.png`, scale: 'css' });
      observed.push({ kind: 'return_goal', text: await goal.innerText(), theme, width, motion });
      assert.deepEqual(errors, []);
      return observed;
    }
    await page.goto(origin + '/ai-copilot');
    await input.waitFor();
    await newChat();
    if (suite === 'core' || suite === 'layout') {
      const review = await ask('Kal BTC me 3% profit nikal liya tha aur uske baad 11% upar gaya. Ab bahut regret ho raha hai.');
      assert.ok(kind(review, 'trade_review'));
      contains(review, /3\s*%/);
      contains(review, /11\s*%/);
      assert.doesNotMatch(review.text, /losing stretch|losing streak/i);
      await newChat();
      const goal = await ask('10 hazar se 2 lakh banane hn do dino me, kaise banega?');
      assert.ok(goal.blocks.some(block => block.purpose === 'return_goal'));
      contains(goal, /1[,\s]?900\s*%/);
      contains(goal, /20\s*×/);
      assert.doesNotMatch(goal.prose, /\d\s*%\s*(?:per month|monthly|per day|daily)/i);
      const eth = await ask('Ethereum ke hisab se batao.');
      contains(eth, /Ethereum|ETH/i);
      contains(eth, /1[,\s]?900\s*%/);
      noSetup(eth);
      if (suite === 'core') {
        await newChat();
        const switched = await ask('Explain why resting limit orders can go unfilled even at the quoted price.');
        assert.doesNotMatch(switched.text, /1[,\s]?900|losing streak|ETH/i);
        await page.goto(`${origin}/ai-copilot?view=chat&chat=${goal.chat}`);
        await answers.nth(1).waitFor();
        const resumed = await ask('Would more time change the required total percentage, or only how quickly I need to earn it?');
        contains(resumed, /total|same|compound|unchanged/i);
        noSetup(resumed);
        const setup = await ask('ETH ka long setup do.');
        assert.ok(kind(setup, 'chart_navigation'));
        const link = answers.last().locator('a[href*="pair=ETHUSDT"]');
        await link.focus();
        assert.ok(await link.evaluate(element => element.matches(':focus-visible')));
        await link.press('Enter');
        await page.waitForURL(url => url.pathname === '/dashboard' && url.searchParams.get('pair') === 'ETHUSDT');
      }
    } else if (suite === 'goal-revisions') {
      const figures = row => {
        const blocks = row.blocks.filter(block => block.purpose === 'return_goal');
        assert.equal(blocks.length, 1);
        noSetup(row);
        return blocks[0].text;
      };
      const initial = figures(await ask('Can I turn INR 10000 into INR 200000 in 2 days?'));
      assert.match(initial, /1,900%/);
      assert.match(initial, /2 days/);
      const deadline = figures(await ask('Same goal, but over 3 months instead.'));
      assert.match(deadline, /1,900%/);
      assert.match(deadline, /3 months/);
      assert.doesNotMatch(deadline, /2 days/);
      const capital = figures(await ask('Same goal, but start with INR 25000 instead.'));
      assert.match(capital, /₹25,000/);
      assert.match(capital, /700%/);
      assert.match(capital, /3 months/);
      assert.doesNotMatch(capital, /₹10,000|1,900%/);
      const asset = figures(await ask('What about Ethereum instead?'));
      assert.match(asset, /700%/);
      assert.match(asset, /3 months/);
      const currency = await ask('Same goal, but start with $500 instead.');
      noSetup(currency);
      assert.ok(!currency.blocks.some(block => block.purpose === 'return_goal'));
      assert.match(currency.prose, /currency|dollars?|rupees?|USD|INR/i);
      assert.doesNotMatch(currency.prose, /700%|1,900%/);
    } else if (suite === 'position') {
      const open = await ask('SOL short at 145.');
      contains(open, /SOL/);
      await ask('Futures hai, 3x leverage aur 200 dollar margin.');
      const partial = await ask('25% position close karne se kya hoga?');
      assert.ok(kind(partial, 'partial_exit'));
      contains(partial, /75\s*%/);
      const correction = await ask('Sorry entry 145 nahi 143 thi.');
      contains(correction, /\$143/);
      assert.doesNotMatch(correction.text, /₹143|Stop-loss\s+\$/i);
      const conflict = await ask('Mere position size 500 units hai.');
      contains(conflict, /\$600/);
      contains(conflict, /\$71,500/);
      contains(conflict, /contract/i);
      assert.ok(!kind(conflict, 'calculator') && !kind(conflict, 'position_pnl'));
      const target = await ask('Target 10% above entry.');
      contains(target, /short/i);
      contains(target, /against|adverse|loss|ख़िलाफ़/i);
      noSetup(target);
      await newChat();
      await ask('I bought 2 ETH Spot at 1600 USDT.');
      const market = await ask('Market dekh kar batao mera existing trade kis situation mein hai.');
      contains(market, /ETH|entry|1600|1,600/);
      assert.ok(kind(market, 'position_insight'));
      assert.doesNotMatch(market.text, /SOL|71,500/);
      const corrected = await ask('Entry galat boli thi, correct entry 143 dollars hai.');
      contains(corrected, /\$143/);
      const opposite = await ask('Mera target price entry se upar hai, but meri position short hai.');
      contains(opposite, /against|adverse|loss|ख़िलाफ़/i);
      noSetup(opposite);
    } else if (suite === 'calculator') {
      contains(await ask('Hello'), /Anchor|trading/i);
      const calculator = await ask('Open the drawdown calculator.');
      assert.ok(kind(calculator, 'calculator'));
      const form = answers.last().getByRole('form', { name: 'Drawdown recovery' });
      const input = form.getByRole('textbox', { name: 'Drawdown (%)' });
      await form.getByRole('button', { name: 'Calculate', exact: true }).click();
      assert.ok(await input.evaluate(element => document.activeElement === element && element.getAttribute('aria-invalid') === 'true'));
      await form.getByRole('button', { name: 'Try an example' }).click();
      await input.press('Enter');
      await form.getByText('33.33%', { exact: true }).waitFor();
      await form.screenshot({ path: `${directory}/${suite}-${theme}-${width}-result.png`, scale: 'css' });
    } else if (suite === 'refinements' || suite === 'controlled-refinements' || suite === 'math') {
      if (suite !== 'math') {
        const leverage = await ask('Agar main leverage double kar du toh recovery jaldi hogi?');
        contains(leverage, /position size same.*gross P&L nahi badalta/isu);
        contains(leverage, /margin same.*profit aur loss dono double/isu);
        noSetup(leverage);
        const spread = await ask('Can we switch topics? Why can tight spreads still produce bad fills when I increase my order size?');
        contains(spread, /best bid|best ask|order book|depth/i);
        assert.doesNotMatch(spread.prose, /guarantee[^.\n]*close to the market price|which supported crypto pair/i);
        await newChat();
        const distress = await ask('bhai lagatar losses hore hn dimag kharab ho chuka hai');
        contains(distress, /loss|haar|nuksan/i);
        noSetup(distress);
        await newChat();
      }
      for (const question of ['For a paper trade, my entry is 100, stop is 95 and target is 115. What does the reward-to-risk ratio show?',
        'Jo maine pichle message mein pucha tha, uska calculation karo.']) {
        const math = await ask(question);
        assert.ok(kind(math, 'metrics') && !kind(math, 'position_insight') && !kind(math, 'calculator'));
        contains(math, /3\s*×|3 units/iu);
      }
    } else if (suite === 'mentor') {
      const prompts = [
        '20 hazar ko ek mahine me 5 lakh bana sakta hu?',
        'Main har baar profit jaldi nikal deta hu aur baad mein regret karta hu.',
        'Mera 8 trades ka losing streak chal raha hai, kya strategy change kar du?',
        'Maine plan follow kiya phir bhi loss hua, galti meri thi?',
        'Main trade lene se pehle confident hota hu but baad mein panic ho jata hu.',
        'Mujhe trading se monthly fixed income chahiye, kya ye realistic hai?',
        'Agar main leverage double kar du toh recovery jaldi hogi?',
        'My last three paper trades followed the same plan. I keep editing the rule at night after seeing where price eventually went. How do I tell a useful revision from hindsight?',
        'Can we switch topics? Why can tight spreads still produce bad fills when I increase my order size?',
        'bhai lagatar losses hore hn dimag kharab ho chuka hai',
      ];
      for (const [index, question] of prompts.entries()) {
        if ([1, 2, 4, 5, 7, 9].includes(index)) await newChat();
        noSetup(await ask(question));
      }
      assert.equal(new Set(observed.map(row => row.prose)).size, observed.length, 'Distinct questions must not replay identical replies');
      contains(observed[0], /2[,\s]?400\s*%/);
      assert.doesNotMatch(observed[1].prose, /\d\s*(?:%|×)|losing streak/i);
      assert.doesNotMatch(observed[4].prose, /\d\s*%|losing streak/i);
      contains(observed[8], /depth|liquidity|order book|available volume/i);
      assert.doesNotMatch(observed[8].prose, /which supported crypto pair/i);
      await newChat();
      const ratio = await ask('For a paper trade, my entry is 100, stop is 95 and target is 115. What does the reward-to-risk ratio show?');
      assert.ok(kind(ratio, 'metrics') && !kind(ratio, 'position_insight'));
      const math = await ask('Jo maine pichle message mein pucha tha, uska calculation karo.');
      contains(math, /3(?:\.0+)?\s*(?:R\b|:|×)|reward.to.risk[^\n]{0,16}\b3\b/i);
    }
    assert.deepEqual(errors, []);
    return observed;
  } catch (error) {
    await page.screenshot({ path: `${directory}/${suite}-${theme}-${width}-failure.png`, scale: 'css', timeout: 5_000 }).catch(() => undefined);
    throw error;
  } finally {
    await writeFile(`${directory}/${suite}-${theme}-${width}.json`, JSON.stringify({ observed, errors }, null, 2));
    await context.close();
  }
}
