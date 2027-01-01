async page => {
  function check(condition, message) {
    if (!condition) throw new Error(message);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('http://127.0.0.1:5173/login');
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor();

  const visual = page.locator('.auth-visual');
  const portraits = visual.locator('.auth-portraits');
  const artwork = await visual.boundingBox();
  const formPanel = await page.locator('.auth-panel').boundingBox();
  check(artwork?.x === 0 && artwork.y === 0 && artwork.width === 720 && artwork.height === 900 &&
    formPanel?.x === 720 && formPanel.width === 720,
    'The desktop auth layout should split the viewport evenly between artwork and form');
  check(await portraits.locator('img').evaluateAll(async images => {
    await Promise.all(images.map(image => image.decode()));
    return images.length === 2 && images.every(image => {
      const bounds = image.getBoundingClientRect();
      const styles = getComputedStyle(image);
      return bounds.top === 0 && bounds.bottom === innerHeight && styles.objectFit === 'cover' && !styles.filter.includes('blur');
    });
  }), 'Both sharp portraits should run from the top to the bottom of the desktop visual');
  await portraits.evaluate(element => { element.dataset.testPortraits = 'initial'; });
  await page.getByRole('link', { name: 'Create account' }).click();
  await page.getByRole('heading', { name: 'Create your account' }).waitFor();
  check(await portraits.getAttribute('data-test-portraits') === 'initial', 'Portraits remounted on signup');

  await page.setViewportSize({ width: 390, height: 844 });
  check(await portraits.evaluate(element => {
    const styles = getComputedStyle(element);
    return styles.position === 'absolute' && styles.zIndex === '-1' && Number(styles.opacity) < 0.25 && styles.pointerEvents === 'none';
  }), 'Narrow signup should use the faded artwork behind the form');
  check(await visual.locator('.auth-visual-copy').evaluate(copy => {
    const heading = document.querySelector('.auth-form h1');
    return heading && copy.getBoundingClientRect().bottom <= heading.getBoundingClientRect().top;
  }), 'Narrow signup should place the tagline above the form');
  check(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), 'Auth form overflows on mobile');
  await page.getByRole('textbox', { name: 'Email address' }).fill('layout@example.test');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByRole('heading', { name: 'Forgot your password?' }).waitFor();
  check(await portraits.getAttribute('data-test-portraits') === 'initial', 'Forgot password should keep the same portraits mounted');
  check(await page.locator('.auth-terrain').count() === 0, 'Forgot password should use the portrait layout');
  await page.setViewportSize({ width: 834, height: 1112 });
  check((await page.locator('.auth-panel').boundingBox())?.width === 417, 'Tablet recovery should use the split portrait layout');
  await page.setViewportSize({ width: 390, height: 844 });
  check(await portraits.evaluate(element => Number(getComputedStyle(element).opacity) < 0.25), 'Recovery portraits should fade behind the mobile form');
  check(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), 'Recovery form overflows on mobile');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('link', { name: 'Back to Sign In' }).click();
  await page.getByRole('link', { name: 'Create account' }).click();
  const signupRequest = '**/api/v1/auth/signup';
  await page.route(signupRequest, route => route.fulfill({ status: 202, json: { message: 'Request received.' } }));
  try {
    await page.getByLabel('Email address').fill('layout@example.test');
    await page.getByRole('button', { name: 'Send verification code' }).click();
    await page.getByRole('heading', { name: 'Signup request received' }).waitFor();
  } finally {
    await page.unroute(signupRequest);
  }
  const terrain = page.locator('.auth-terrain');
  await terrain.locator('canvas[data-visible="true"]').waitFor();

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
