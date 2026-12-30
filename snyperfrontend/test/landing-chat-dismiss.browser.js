async (page, { origin = 'http://127.0.0.1:5173' } = {}) => {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const launcher = page.getByRole('button', { name: /Ask Snyperr, open chat/ });
  const chat = page.getByRole('region', { name: 'Ask Snyperr', exact: true });
  const input = chat.getByRole('textbox', { name: 'Your question' });

  await page.goto(origin);
  for (const [width, height] of [[1440, 900], [820, 1180], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const theme of ['neo-dark', 'neo-light']) {
      await page.evaluate(theme => localStorage.setItem('snyprr_theme', theme), theme);
      await page.emulateMedia({ reducedMotion: theme === 'neo-light' ? 'reduce' : 'no-preference' });
      await page.reload();
      await launcher.click();
      await chat.getByRole('button', { name: /What is Snyperr/ }).click();
      await chat.getByRole('button', { name: 'Copy reply' }).waitFor();
      await input.fill('A draft to keep');
      await input.click();
      check(await chat.isVisible(), 'Clicking inside keeps the chat open');

      if (width === 1440) {
        const outside = page.getByRole('button', { name: /Switch to .* mode/ }).first();
        await outside.click();
        check(await page.locator('html').getAttribute('data-theme') !== theme, 'The outside control still activates');
        check(await outside.evaluate(button => button === document.activeElement), 'The outside control keeps focus');
      } else {
        await page.mouse.click(2, 2);
      }
      await launcher.waitFor();
      check(!await chat.isVisible(), 'An outside click minimizes the chat');
      await launcher.click();
      check(await input.inputValue() === 'A draft to keep', 'The draft survives dismissal');
      await chat.getByRole('button', { name: 'Copy reply' }).waitFor();
      await chat.getByRole('button', { name: 'Reset chat' }).click();
      await input.press('Escape');
      await launcher.waitFor();
      check(await launcher.evaluate(button => button === document.activeElement), 'Escape returns focus to the launcher');
    }
  }
  return 'Verified outside dismissal, preserved conversation and draft, and keyboard focus';
}
