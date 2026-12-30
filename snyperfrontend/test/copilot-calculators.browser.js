async (page, options = {}) => {
  const { access } = await import('node:fs/promises');
  const { resolve } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const backend = 'snyper backend/src/modules/copilot/copilot-calculators.ts';
  const calculatorPath = await access(backend).then(() => resolve(backend), () => resolve('..', backend));
  const { calculate } = await import(pathToFileURL(calculatorPath).href);
  const origin = options.origin ?? 'http://127.0.0.1:5173';
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const cases = [
    ['drawdown', 'Drawdown recovery', '33.33%'], ['reward_risk', 'Reward-to-risk', '2×'],
    ['fee_pnl', 'Profit or loss after fees', '23.58'], ['break_even', 'Break-even after fees', '100.2 per unit'],
    ['size', 'Position size', '1.85 units'], ['expectancy', 'Average result per trade', '-2'],
    ['partial_exit', 'Partial exit', '14.59'], ['dca', 'Compare adding to a position', '250.25'],
    ['session', 'Trading session and loss limit', '20'], ['exposure', 'Leverage and exposure', '300'],
    ['funding', 'Futures funding', '-0.3'], ['liquidation', 'Liquidation estimate', '80.4 per unit'],
  ];
  const at = '2026-12-01T12:00:00Z';
  const user = { id: 'calculator-fixture', fullName: 'Calculator Fixture', email: 'calc@example.test', plan: 'PREMIUM', adminAccess: false };
  const accessToken = `fixture.${Buffer.from(JSON.stringify({ sub: user.id, sid: user.id })).toString('base64url')}.fixture`;
  const chats = cases.map(([id, title]) => ({ id, title, updatedAt: at }));
  const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 960 }, locale: 'en-US', timezoneId: 'Asia/Kolkata' });
  try {
    const app = await context.newPage();
    const requests = [];
    await app.route(origin + '/api/v1/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname.slice('/api/v1'.length);
      const syncResponses = {
        '/auth/refresh': { accessToken }, '/users/me': user,
        '/copilot/bootstrap': { chatEnabled: true, plan: 'PREMIUM', monthlyIncludedCredits: 50, onboardingStatus: 'complete', chatAccess: 'available' },
        '/copilot/credits': { available: 50, includedExpiresAt: null, rechargeAvailable: false }, '/copilot/chats': chats,
      };
      if (Object.hasOwn(syncResponses, path)) return route.fulfill({ json: syncResponses[path] });
      if (path.startsWith('/copilot/calculators/')) {
        const id = path.split('/').at(-1);
        const inputs = request.postDataJSON();
        requests.push({ id, inputs });
        return route.fulfill({ json: calculate(id, inputs) });
      }
      const chat = chats.find(chat => path === `/copilot/chats/${chat.id}`);
      if (chat) return route.fulfill({ json: { ...chat, turns: 1, tokens: 100, nearLimit: false, locked: false,
        activeTurnId: null, messages: [
          { id: 'prompt', role: 'user', content: `Open ${chat.title}`, createdAt: at },
          { id: 'reply', role: 'assistant', content: 'Explore with your own numbers.', createdAt: at, presentation: { version: 1, blocks: [
            { kind: 'calculator', title: chat.title, calculator: chat.id,
              ...(chat.id === 'expectancy' ? { expectancyInputs: { winPct: 60, averageWin: 20, averageLoss: 30, roundTripCost: 2 } } : {}),
              ...(chat.id === 'funding' ? { inputs: { notional: 1000, side: 'short', changePct: -4, fundingPct: 0.01 } } : {}) },
          ] } },
        ] } });
      if (path.endsWith('/turns')) throw new Error('A calculator started a chat turn');
      return route.fulfill({ status: 404, json: {} });
    });

    await app.goto(`${origin}/ai-copilot?chat=drawdown`);
    const open = app.getByRole('button', { name: 'Calculators', exact: true });
    await open.click();
    const dialog = app.getByRole('dialog', { name: 'Trading calculators' });
    const picker = dialog.getByLabel('Choose a calculator');
    for (const [id, title, expected] of cases) {
      await picker.selectOption(id);
      const form = dialog.getByRole('form', { name: title, exact: true });
      await form.getByRole('button', { name: 'Try an example' }).click();
      await form.getByRole('button', { name: 'Calculate', exact: true }).click();
      await form.getByText(expected, { exact: true }).waitFor();
      check(requests.at(-1).id === id, `Incorrect calculator endpoint for ${id}`);
      if (id === 'session') {
        check(requests.at(-1).inputs.start === '2026-01-15T03:30:00.000Z', 'Local session time did not preserve the expected instant');
        await form.getByRole('button', { name: 'Enter UTC offsets' }).click();
        check(await form.getByRole('textbox', { name: 'Session start' }).inputValue() === '2026-01-15T03:30:00.000Z', 'Offset mode lost the start time');
      }
      if (options.directory && ['size', 'session', 'fee_pnl'].includes(id)) {
        await dialog.screenshot({ path: `${options.directory}/calculator-dialog-${id}.png`, scale: 'css' });
      }
    }
    await dialog.getByRole('button', { name: 'Close dialog' }).click();
    await dialog.waitFor({ state: 'hidden' });

    for (const [id, title] of cases) {
      await app.goto(`${origin}/ai-copilot?chat=${id}`);
      const inline = app.locator('[data-kind=calculator]').getByRole('form', { name: title, exact: true });
      await inline.waitFor();
      if (id === 'expectancy') check(await inline.getByRole('textbox', { name: 'Average win', exact: true }).inputValue() === '20',
        'Saved expectancy values should remain prefilled');
      if (id === 'funding') {
        check(await inline.getByRole('textbox', { name: 'Full position value', exact: true }).inputValue() === '1000', 'A reported monetary amount was lost');
        check(await inline.getByRole('combobox', { name: 'Direction', exact: true }).inputValue() === 'short', 'A reported position direction was lost');
        check(await inline.getByRole('textbox', { name: 'Price change', exact: true }).inputValue() === '-4', 'A reported signed percentage was lost');
      }
    }
    const matrix = [];
    for (const [width, height] of [[390, 844], [820, 1180], [1440, 960], [2560, 1440]]) {
      await app.setViewportSize({ width, height });
      for (const theme of ['dark', 'light']) {
        await app.emulateMedia({ reducedMotion: theme === 'light' ? 'reduce' : 'no-preference' });
        await app.goto(`${origin}/ai-copilot?chat=drawdown`);
        if (await app.locator('html').getAttribute('data-theme') !== `neo-${theme}`) {
          await app.getByRole('button', { name: `Use ${theme} theme` }).click();
        }
        const form = app.locator('[data-kind=calculator]').getByRole('form', { name: 'Drawdown recovery' });
        const field = form.getByRole('textbox', { name: 'Drawdown (%)' });
        await form.getByRole('button', { name: 'Calculate', exact: true }).click();
        check(await field.evaluate(input => input === document.activeElement && input.getAttribute('aria-invalid') === 'true'), 'Invalid field lost focus or its error state');
        await field.fill('40');
        await form.getByRole('button', { name: 'Try an example' }).click();
        check(await field.inputValue() === '25', 'The example did not fill the drawdown');
        await form.getByRole('button', { name: 'Restore my inputs' }).click();
        check(await field.inputValue() === '40', 'Restoring inputs lost the original drawdown');
        await field.press('Enter');
        await form.getByText('66.67%', { exact: true }).waitFor();
        const details = form.getByText('View full numbers');
        await details.click();
        await form.getByText('66.66666666666667%', { exact: true }).waitFor();
        await details.press('Enter');
        const bounds = await field.boundingBox();
        check(bounds.height >= 44, 'Small touch target');
        check(await form.evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'Calculator overflows its container');
        if (options.directory && width <= 1440) {
          if (width === 390) {
            await form.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await app.screenshot({ path: `${options.directory}/calculator-${width}-${theme}.png`, scale: 'css' });
          } else await form.screenshot({ path: `${options.directory}/calculator-${width}-${theme}.png`, scale: 'css' });
        }
        matrix.push({ width, theme });
      }
    }
    return { calculators: cases.length, matrix, arithmeticRequests: requests.length };
  } finally {
    await context.close();
  }
}
