async page => {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const origin = 'http://127.0.0.1:5173';
  const updatedAt = '2026-12-28T12:00:00Z';
  const history = Array.from({ length: 48 }, (_, index) => ({
    id: `saved-${index}`, title: `Saved conversation ${index + 1}`, updatedAt,
  }));
  const newChat = { id: 'new-chat', title: 'New conversation', updatedAt };
  const userId = 'scroll-fixture-user';
  const accessToken = `fixture.${Buffer.from(JSON.stringify({ sub: userId, sid: 'scroll-fixture' })).toString('base64url')}.fixture`;
  const conversation = (chat, messages) => ({
    ...chat, turns: 1, tokens: 100, nearLimit: false, locked: false, activeTurnId: null, messages,
  });
  const message = (id, role, content) => ({ id, role, content, createdAt: updatedAt });
  const savedMessages = Array.from({ length: 12 }, (_, index) => [
    message(`saved-prompt-${index}`, 'user', `Review my trading notes for session ${index + 1}`),
    message(`saved-reply-${index}`, 'assistant', `Session ${index + 1} review. Write down the reason for each change to your trading plan.`),
  ]).flat();
  const newPrompt = 'Help me review my trading plan';
  const newReply = 'Start with your written rules.';
  const responses = {
    'POST /auth/refresh': { accessToken },
    'GET /users/me': { id: userId, fullName: 'Scroll Fixture', email: 'scroll@example.test', plan: 'PREMIUM', adminAccess: false },
    'GET /copilot/bootstrap': { chatEnabled: true, plan: 'PREMIUM', monthlyIncludedCredits: 50, onboardingStatus: 'complete', chatAccess: 'available' },
    'GET /copilot/credits': { available: 50, includedExpiresAt: null, rechargeAvailable: false },
    'GET /copilot/chats': history,
    'GET /copilot/chats/saved-0': conversation(history[0], savedMessages),
    'POST /copilot/support/check': { notice: null },
    'POST /copilot/chats': newChat,
    'POST /copilot/chats/new-chat/turns': { turnId: 'new-turn' },
    'GET /copilot/chats/new-chat': conversation(newChat, [
      message('new-prompt', 'user', newPrompt), message('new-reply', 'assistant', newReply),
    ]),
    'GET /copilot/turns/new-turn': {
      id: 'new-turn', chatId: newChat.id, state: 'replied', phase: 'reviewing', eventVersion: 1,
      reason: null, reply: newReply, replyId: 'new-reply', updatedAt,
    },
  };

  const context = await page.context().browser().newContext();
  try {
    const app = await context.newPage();
    await app.route(origin + '/api/v1/**', route => {
      const request = route.request();
      const path = new URL(request.url()).pathname.slice('/api/v1'.length);
      const response = responses[`${request.method()} ${path}`];
      return route.fulfill(response ? { json: response } : { status: 404, json: {} });
    });

    async function checkWorkspace(state) {
      const metrics = await app.evaluate(() => {
        const root = document.scrollingElement;
        const composer = document.querySelector('.copilot-composer').getBoundingClientRect();
        const navigation = document.querySelector('.workspace-topbar-nav');
        const bottomEdge = getComputedStyle(navigation).position === 'fixed' ? navigation.getBoundingClientRect().top : innerHeight;
        return { overflow: root.scrollHeight - root.clientHeight, scrollTop: root.scrollTop,
          composerVisible: composer.top >= 0 && composer.bottom <= bottomEdge + 1 };
      });
      check(metrics.overflow <= 1 && metrics.scrollTop === 0, `${state}: document scrolled or overflowed (${JSON.stringify(metrics)})`);
      check(metrics.composerVisible, `${state}: composer left the visible workspace`);
    }

    const results = [];
    for (const [width, height] of [[1536, 776], [1440, 900], [820, 1180], [390, 844], [2560, 1440]]) {
      const shortHistory = width === 1536;
      responses['GET /copilot/chats'] = shortHistory ? history.slice(0, 4) : history;
      await app.setViewportSize({ width, height });
      for (const theme of ['dark', 'light']) {
        const reducedMotion = theme === 'light' ? 'reduce' : 'no-preference';
        const label = `${width}×${height} ${theme}`;
        await app.emulateMedia({ reducedMotion });
        await app.goto(origin + '/ai-copilot');
        const composer = app.getByRole('textbox', { name: 'Message Anchor' });
        await composer.waitFor();
        if (await app.locator('html').getAttribute('data-theme') !== `neo-${theme}`) {
          await app.getByRole('button', { name: `Use ${theme} theme` }).click();
        }
        if (width < 900) await app.getByRole('button', { name: 'Open conversations' }).click();
        const firstChat = app.getByRole('link', { name: /^Saved conversation 1\b/ });
        await firstChat.waitFor();
        if (!shortHistory) {
          const lastChat = app.getByRole('link', { name: /^Saved conversation 48\b/ });
          const scroller = await app.locator('.copilot-history-list:visible').elementHandle();
          await lastChat.focus();
          await app.waitForFunction(element => element.scrollTop > 0, scroller);
          if (width >= 900) await checkWorkspace(`${label} after scrolling history`);
        }
        await firstChat.click();
        await app.getByText('Session 12 review.', { exact: false }).waitFor({ state: 'attached' });
        await checkWorkspace(`${label} saved chat`);

        const transcript = app.getByRole('log', { name: 'Conversation' });
        await app.waitForFunction(() => document.querySelector('.copilot-transcript').scrollTop > 0);
        const before = await transcript.evaluate(element => element.scrollTop);
        await transcript.press('PageUp');
        await app.waitForFunction(top => document.querySelector('.copilot-transcript').scrollTop < top, before);
        check(await transcript.evaluate(element => element.matches(':focus-visible')), `${label}: transcript lost keyboard focus`);
        await checkWorkspace(`${label} after scrolling the transcript`);

        await app.goBack();
        await app.getByRole('heading', { name: 'Anchor', exact: true }).waitFor();
        await composer.fill(newPrompt);
        await composer.press('Enter');
        await app.waitForURL(url => url.searchParams.get('chat') === newChat.id);
        await app.getByText(newReply, { exact: true }).waitFor();
        await checkWorkspace(`${label} new chat`);
        results.push({ width, height, theme, reducedMotion });
      }
    }
    return results;
  } finally {
    await context.close();
  }
}
