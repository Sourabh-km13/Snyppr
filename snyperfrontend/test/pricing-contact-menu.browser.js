async (page, { origin = 'http://127.0.0.1:5173' } = {}) => {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const email = 'account@example.test';
  let signedIn = false;
  let failContact = true;
  const supportRequests = [];
  const apiPattern = origin + '/api/v1/**';
  await page.route(apiPattern, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/contact/requests') && signedIn) {
      if (route.request().method() === 'POST') {
        const payload = route.request().postDataJSON();
        check(!('name' in payload) && !('email' in payload), 'Signed-in Support leaves identity to the server');
        const { subject, message, category } = payload;
        const now = new Date().toISOString();
        supportRequests.unshift({ id: 'support-request-id', subject, message, category, createdAt: now, sentAt: now });
        return route.fulfill({ status: 202, json: { id: 'support-request-id' } });
      }
      return route.fulfill({ json: { items: supportRequests, hasMore: false } });
    }
    if (path.endsWith('/contact')) {
      if (failContact) {
        failContact = false;
        return route.fulfill({ status: 502, json: { error: { message: 'Could not confirm that your message was sent.' } } });
      }
      return route.fulfill({ status: 202, json: { id: 'contact-test-id' } });
    }
    if (path.endsWith('/auth/refresh') && signedIn) return route.fulfill({ json: { accessToken: 'browser-test-session' } });
    if (path.endsWith('/users/me') && signedIn) {
      return route.fulfill({ json: { id: 'browser-test-user', email, fullName: 'Browser Test', phone: '+919876543210', role: 'USER', plan: 'FREE' } });
    }
    if (path.endsWith('/auth/logout')) {
      signedIn = false;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/consultations/notifications')) {
      return route.fulfill({ json: { items: [], unreadCount: 2, hasMore: false } });
    }
    return route.fulfill({ status: 401, json: { error: { code: 'INVALID_SESSION', message: 'Sign in to continue.' } } });
  });

  async function checkWidth(locator) {
    await locator.waitFor();
    check(await locator.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth + 1 && element.scrollWidth <= element.clientWidth + 1;
    }), 'Content fits the viewport');
  }

  try {
    for (const [width, height] of [[1440, 900], [820, 1180], [390, 844]]) {
      await page.setViewportSize({ width, height });
      for (const theme of ['dark', 'light']) {
        for (const reducedMotion of ['no-preference', 'reduce']) {
          signedIn = false;
          await page.emulateMedia({ reducedMotion });
          await page.goto('about:blank');
          await page.goto(origin + '/#pricing', { waitUntil: 'domcontentloaded' });
          await checkWidth(page.locator('.plan-comparison'));
          if (await page.locator('html').getAttribute('data-theme') !== 'neo-' + theme) {
            await page.getByRole('button', { name: 'Switch to ' + theme + ' mode' }).first().click();
          }
          await page.waitForFunction(theme => document.documentElement.dataset.theme === 'neo-' + theme, theme);
          const launcher = page.locator('.landing-chat__launcher');
          await launcher.waitFor();
          const style = await launcher.evaluate(element => ({
            mark: element.querySelector('.landing-chat__mark').getBoundingClientRect().width,
            animation: getComputedStyle(element, '::before').animationName,
          }));
          check(style.mark >= 32, 'The launcher mark is larger');
          check(style.animation === (reducedMotion === 'reduce' ? 'none' : 'landing-chat-glow'), 'Glow respects reduced motion');
          await launcher.press('Enter');
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => document.activeElement?.classList.contains('landing-chat__launcher'));

          await page.getByRole('link', { name: 'Buy Now for Edge' }).press('Enter');
          await page.waitForURL(origin + '/contact-us?plan=edge');
          await page.getByRole('heading', { name: 'Contact us', level: 1 }).waitFor();
          await checkWidth(page.locator('main form'));
          await page.getByRole('button', { name: 'Topic, Plans and subscriptions', exact: true }).waitFor();
          check(await page.getByLabel('Subject').inputValue() === 'Question about Edge', 'Selected plan is prefilled');
          check(await page.getByText(/Email Support|VIP Priority Desk/).count() === 0, 'Duplicate contact channels are removed');
          if (width === 390 && theme === 'light' && reducedMotion === 'reduce') {
            await page.getByRole('button', { name: 'Send message' }).press('Enter');
            check(await page.getByLabel('Full name').evaluate(input => input.validity.valueMissing && input === document.activeElement), 'Required fields receive focus on invalid submit');
            await page.getByLabel('Full name').fill('Preview Tester');
            await page.getByLabel('Email address').fill('preview@example.test');
            await page.getByLabel('Message', { exact: true }).fill('Where can I view the subscription details?');
            await page.getByRole('button', { name: 'Send message' }).press('Enter');
            await page.getByRole('alert').filter({ hasText: 'Could not confirm' }).waitFor();
            check(await page.getByLabel('Message', { exact: true }).inputValue() === 'Where can I view the subscription details?', 'Failed send preserves the draft');
            await page.getByRole('button', { name: 'Send message' }).press('Enter');
            await page.getByRole('status').filter({ hasText: 'Message sent to support.' }).waitFor();
            await page.getByRole('link', { name: 'Browse frequently asked questions' }).click();
            await page.waitForURL(origin + '/#help');
            await page.waitForFunction(() => {
              const heading = document.querySelector('#help h2')?.getBoundingClientRect();
              return heading && heading.top >= 0 && heading.bottom <= innerHeight;
            });
            await page.locator('#help').getByRole('link', { name: 'Contact us' }).press('Enter');
            await page.waitForURL(origin + '/#contact');
            const inlineForm = page.locator('#contact form');
            await checkWidth(inlineForm);
            await inlineForm.getByLabel('Name', { exact: true }).fill('Preview Tester');
            await inlineForm.getByLabel('Email', { exact: true }).fill('preview@example.test');
            await inlineForm.getByLabel('Contact Number').fill('9876543210');
            await inlineForm.getByLabel('Subject').fill('Landing page inquiry');
            await inlineForm.getByLabel('Question', { exact: true }).fill('I have a question for the support team.');
            const sending = page.waitForRequest(origin + '/api/v1/contact');
            await inlineForm.getByRole('button', { name: 'Send Question' }).press('Enter');
            check((await sending).postDataJSON().message.endsWith('Contact number: 9876543210'), 'The number is included in the support message');
            await page.locator('#contact').getByRole('status').filter({ hasText: 'Message sent!' }).waitFor();
          }

          signedIn = true;
          await page.goto(origin + '/profile', { waitUntil: 'domcontentloaded' });
          const account = page.getByRole('button', { name: 'Account menu' });
          await account.press('Enter');
          const items = page.getByRole('menuitem');
          check((await items.allTextContents()).map(text => text.trim()).join('|') === 'Notifications2 unread|Settings|Support|Upgrade your plan|Sign out', 'Customer account actions are ordered');
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Account menu');
          await account.press('Enter');
          await page.getByRole('menuitem', { name: 'Settings' }).press('Enter');
          const sections = page.getByRole('navigation', { name: 'Account sections' });
          for (const section of ['Profile', 'Telegram', 'Security']) await sections.getByRole('link', { name: section }).waitFor();
          const canvasColor = () => page.locator('.trading-workspace').evaluate(element => getComputedStyle(element).backgroundColor);
          const expectedCanvas = theme === 'dark' ? 'rgb(1, 1, 1)' : 'rgb(245, 245, 243)';
          check(await canvasColor() === expectedCanvas, 'Settings uses the account canvas');
          await sections.getByRole('link', { name: 'Security' }).press('Enter');
          await page.getByRole('heading', { name: 'Security' }).waitFor();
          check(await canvasColor() === expectedCanvas, 'Security uses the account canvas');
          await account.press('Enter');
          await page.getByRole('menuitem', { name: /Notifications/ }).press('Enter');
          await page.waitForURL(origin + '/notifications');
          await page.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
          check(await canvasColor() === expectedCanvas, 'Notifications matches the Settings canvas');
          await page.getByRole('button', { name: 'Unread (2)', exact: true }).press('Enter');
          await page.getByRole('heading', { name: 'No unread notifications' }).waitFor();
          await account.click();
          await page.getByRole('menuitem', { name: 'Support' }).click();
          await page.waitForURL(origin + '/contact');
          await checkWidth(page.locator('.support-hub'));
          check(await canvasColor() === expectedCanvas, 'Support matches the Settings canvas');
          check(await page.getByRole('link', { name: /Account settings/ }).getAttribute('href') === '/profile', 'Quick help has direct links');
          const newRequest = page.getByRole('button', { name: 'New request', exact: true });
          await newRequest.press('Enter');
          const composer = page.getByRole('dialog', { name: 'New support request' });
          await checkWidth(composer);
          const expectedPanel = theme === 'dark' ? 'rgb(10, 10, 10)' : 'rgb(255, 255, 255)';
          check(await composer.evaluate(element => getComputedStyle(element).backgroundColor) === expectedPanel, 'The composer uses the matching panel color');
          check(await composer.getByLabel('Email address').count() === 0, 'The composer does not render an email input');
          check(await composer.getByLabel('Full name').count() === 0, 'The composer does not render a name input');
          check(await page.getByText(/@tradebeast\.io/).count() === 0, 'Legacy emails are absent');
          const topic = composer.getByRole('button', { name: 'Topic, General inquiry', exact: true });
          const topicMenu = page.getByRole('menu', { name: 'Topic options' });
          await topic.press('ArrowDown');
          await checkWidth(topicMenu);
          await topicMenu.getByRole('menuitemradio', { name: 'General inquiry', checked: true }).waitFor();
          await page.keyboard.press('Escape');
          await topicMenu.waitFor({ state: 'hidden' });
          await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Topic, General inquiry');
          if (width === 390 && theme === 'light' && reducedMotion === 'reduce') {
            await topic.click();
            await topicMenu.getByRole('menuitemradio', { name: 'Technical issue', exact: true }).click();
            await composer.getByText('Include the page you were on, what you expected, and what happened.').waitFor();
            await composer.getByLabel('Subject').fill('Contact history');
            await composer.getByLabel('Message', { exact: true }).fill('Test that the contact history updates.');
          }
          await page.keyboard.press('Escape');
          await composer.waitFor({ state: 'hidden' });
          await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'New request');
          if (width === 390 && theme === 'light' && reducedMotion === 'reduce') {
            await newRequest.press('Enter');
            check(await composer.getByLabel('Subject').inputValue() === 'Contact history', 'Closing preserves the draft');
            await composer.getByRole('button', { name: 'Topic, Technical issue', exact: true }).waitFor();
            const [request] = await Promise.all([
              page.waitForRequest(req => req.url() === origin + '/api/v1/contact/requests' && req.method() === 'POST'),
              composer.getByRole('button', { name: 'Send request' }).click(),
            ]);
            check(request.postDataJSON().category === 'TECHNICAL', 'The selected topic is sent in the request');
            await composer.waitFor({ state: 'hidden' });
            const receipt = page.getByRole('button', { name: /Contact history.*Sent/ });
            await receipt.press('Space');
            await page.getByText('Test that the contact history updates.').waitFor();
            await receipt.press('Enter');
            check(await receipt.getAttribute('aria-expanded') === 'false', 'History can be expanded and collapsed by keyboard');
            await page.reload();
            await receipt.waitFor();
          }
          await account.click();
          await page.getByRole('menuitem', { name: 'Upgrade your plan' }).click();
          await page.waitForURL(origin + '/#pricing');
          await page.getByRole('link', { name: 'View current plan' }).waitFor();
        }
      }
    }
    await page.goto(origin + '/contact?plan=elite', { waitUntil: 'domcontentloaded' });
    const composer = page.getByRole('dialog', { name: 'New support request' });
    await composer.getByRole('button', { name: 'Topic, Plans and subscriptions', exact: true }).waitFor();
    check(await composer.getByLabel('Subject').inputValue() === 'Question about Elite', 'Paid plan is prefilled');
    await page.goto(origin + '/contact?dept=dev', { waitUntil: 'domcontentloaded' });
    await composer.getByRole('button', { name: 'Topic, Technical issue', exact: true }).press('Enter');
    await page.getByRole('menuitemradio', { name: 'Developer team and API feeds', exact: true }).waitFor();
    await page.goto(origin + '/profile', { waitUntil: 'domcontentloaded' });
    const account = page.getByRole('button', { name: 'Account menu' });
    await account.click();
    await page.getByRole('menuitem', { name: /Notifications/ }).click();
    await page.waitForURL(origin + '/notifications');
    await page.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
    await account.click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await page.waitForURL(origin + '/login');
    return 'Pricing, launcher, contact and account actions passed across themes, viewports and motion preferences';
  } finally {
    await page.unroute(apiPattern);
  }
}
