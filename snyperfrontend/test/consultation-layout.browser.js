async (page, { origin = 'http://127.0.0.1:5173' } = {}) => {
  const apiPattern = origin + '/api/v1/**';
  const mockApi = async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/refresh')) {
      return route.fulfill({ json: { accessToken: 'browser-test-session' } });
    }
    if (path.endsWith('/users/me')) {
      return route.fulfill({ json: {
        id: 'browser-test-user', email: 'account@example.test', fullName: 'Browser Test',
        phone: '+919876543210', role: 'USER', plan: 'PREMIUM',
      } });
    }
    if (path.endsWith('/consultations/notifications')) {
      return route.fulfill({ json: { items: [], unreadCount: 0, hasMore: false } });
    }
    if (path.endsWith('/consultations')) {
      return route.fulfill({ json: {
        items: [], page: 1, limit: 10, hasMore: false, active: null, eligible: true,
        timeZone: 'Asia/Kolkata', serverTime: null,
      } });
    }
    return route.fulfill({ status: 404, json: {} });
  };

  await page.route(apiPattern, mockApi);
  try {
    await page.goto(origin + '/consultations');
    const heading = page.getByRole('heading', { name: 'Make time for your questions' });
    await heading.waitFor();
    for (const [theme, cardColor] of [['dark', 'rgb(10, 10, 10)'], ['light', 'rgb(255, 255, 255)']]) {
      await page.evaluate(value => { document.documentElement.dataset.theme = 'neo-' + value; }, theme);
      for (const [width, height] of [[1440, 900], [1024, 768], [768, 1024], [390, 844], [320, 720]]) {
        await page.setViewportSize({ width, height });
        const valid = await page.locator('.consult-customer').evaluate((customer, color) => {
          const shell = customer.closest('.consultation-shell');
          const invitation = customer.querySelector('.consult-invitation');
          const history = customer.querySelector('.consult-history .consult-panel');
          const columnWidth = customer.getBoundingClientRect().width;
          const main = customer.parentElement;
          const mainStyle = getComputedStyle(main);
          const availableWidth = main.clientWidth - parseFloat(mainStyle.paddingLeft) - parseFloat(mainStyle.paddingRight);
          return !customer.querySelector('img')
            && getComputedStyle(shell).backgroundColor === 'rgb(0, 0, 0)'
            && columnWidth === Math.min(776, availableWidth)
            && [invitation, history].every(card =>
              card.getBoundingClientRect().width === columnWidth && getComputedStyle(card).backgroundColor === color)
            && document.documentElement.scrollWidth === innerWidth;
        }, cardColor);
        if (!valid) throw new Error(`Consultation layout differed at ${width}px in ${theme} mode`);
      }
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const topic = page.getByRole('textbox', { name: /what would you like to discuss/i });
    await topic.fill('Market research');
    await topic.press('Tab');
    if (!await page.getByRole('button', { name: 'Request consultation' }).evaluate(button => button === document.activeElement)) {
      throw new Error('The booking button should follow the topic field in the tab order');
    }
  } finally {
    await page.unroute(apiPattern, mockApi);
  }
};
