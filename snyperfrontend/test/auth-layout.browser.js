async page => {
  function check(condition, message) {
    if (!condition) throw new Error(message);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('http://127.0.0.1:5173/login');
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor();

  const terrain = page.locator('.auth-terrain');
  const artwork = await terrain.boundingBox();
  check(artwork?.x === 0 && artwork.y === 0 && artwork.width === 720 && artwork.height === 900,
    'Artwork should fill the left half of the desktop viewport');
  const canvas = terrain.locator('canvas[data-visible="true"]');
  await canvas.waitFor();
  await canvas.evaluate(element => { element.dataset.testCanvas = 'initial'; });
  await page.getByRole('link', { name: 'Create account' }).click();
  await page.getByRole('heading', { name: 'Create your account' }).waitFor();
  check(await canvas.getAttribute('data-test-canvas') === 'initial', 'Canvas remounted on signup');

  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByRole('heading', { name: 'Forgot your password?' }).waitFor();
  check(await canvas.getAttribute('data-test-canvas') === 'initial', 'Canvas remounted on password recovery');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await terrain.locator('canvas').waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.querySelector('.auth-terrain img')?.naturalWidth > 0);
  check(await page.locator('.auth-form').evaluate(form => getComputedStyle(form).animationName) === 'none',
    'Form transition ran with reduced motion');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  check(await terrain.locator('canvas').count() === 0, 'Narrow screen created a WebGL canvas');
  check(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), 'Auth form overflows on mobile');
};
