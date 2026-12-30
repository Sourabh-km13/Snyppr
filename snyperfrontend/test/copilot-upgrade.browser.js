async page => {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const results = [];
  for (const [width, height] of [[1440, 900], [820, 1180], [390, 844], [2560, 1440]]) {
    await page.setViewportSize({ width, height });
    for (const theme of ['dark', 'light']) {
      await page.emulateMedia({ reducedMotion: width < 900 ? 'reduce' : 'no-preference' });
      await page.evaluate(theme => {
        if (document.documentElement.dataset.theme !== 'neo-' + theme) {
          document.querySelector(`button[aria-label="Use ${theme} theme"]`)?.click();
        }
      }, theme);
      await page.waitForFunction(theme => document.documentElement.dataset.theme === 'neo-' + theme, theme);
      const form = page.locator('[data-kind=calculator] form').filter({ has: page.getByRole('textbox', { name: 'Drawdown (%)' }) });
      const field = form.getByRole('textbox', { name: 'Drawdown (%)' });
      await field.fill('');
      await form.getByRole('button', { name: 'Calculate', exact: true }).click();
      check(await field.evaluate(input => input === document.activeElement && input.getAttribute('aria-invalid') === 'true'),
        'Invalid field receives keyboard focus');
      await field.fill('40');
      await field.press('Enter');
      await form.getByText(/66[.,]67%/).waitFor();
      await form.getByText('View full numbers').click();
      await form.getByText(/66[.,]66666666666667%/).waitFor();
      await form.getByText('View full numbers').press('Enter');
      const measurements = await field.evaluate(input => ({
        fieldHeight: input.getBoundingClientRect().height,
        documentWidth: document.documentElement.scrollWidth,
      }));
      check(measurements.fieldHeight >= 44, 'Calculator hit target is at least 44 pixels');
      check(measurements.documentWidth <= width + 1, 'No horizontal page overflow');
      results.push({ width, theme });
    }
  }
  return results;
}
