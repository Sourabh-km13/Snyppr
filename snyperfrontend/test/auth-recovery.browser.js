async (page, { origin = 'http://127.0.0.1:5173' } = {}) => {
  const email = 'recovery-browser@example.test';
  const unregisteredEmail = 'unregistered-recovery-browser@example.test';
  const accountNotFound = 'No account exists for this email. Check the address or create an account.';
  let signedIn = false;
  let verified = false;
  let account = { role: 'USER', plan: 'FREE', adminAccess: false };
  const apiPattern = origin + '/api/v1/**';

  async function authFixture(route) {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/signin') {
      signedIn = true;
      await route.fulfill({ json: { accessToken: 'browser-test-session' } });
    } else if (path === '/api/v1/auth/refresh') {
      await route.fulfill(signedIn
        ? { json: { accessToken: 'browser-test-session' } }
        : { status: 401, json: { error: { code: 'INVALID_SESSION', message: 'Sign in to continue.' } } });
    } else if (path === '/api/v1/auth/logout-all') {
      signedIn = false;
      await route.fulfill({ status: 204 });
    } else if (path === '/api/v1/auth/signup') {
      if (route.request().postDataJSON().email === email) {
        await route.fulfill({
          status: 409,
          json: { error: { code: 'ACCOUNT_ALREADY_EXISTS', message: 'An account already exists for this email. Sign in or use Forgot password.' } },
        });
      } else {
        await route.fulfill({ status: 202, json: { message: 'If the address is eligible, a verification code will be sent.' } });
      }
    } else if (path === '/api/v1/users/me' && signedIn) {
      await route.fulfill({ json: { id: 'browser-test-user', email, fullName: 'Browser Test', phone: '+919876543210', ...account } });
    } else if (path === '/api/v1/auth/forgot-password') {
      if (route.request().postDataJSON().email === unregisteredEmail) {
        await route.fulfill({ status: 404, json: { error: { code: 'ACCOUNT_NOT_FOUND', message: accountNotFound } } });
      } else {
        await route.fulfill({ status: 202, json: { message: 'Request received.' } });
      }
    } else if (path === '/api/v1/auth/forgot-password/verify') {
      verified = true;
      await route.fulfill({ status: 204 });
    } else if (path === '/api/v1/auth/forgot-password/complete' && verified) {
      signedIn = false;
      await route.fulfill({ status: 204 });
    } else {
      await route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Not found.' } } });
    }
  }

  async function verifyNoRecoveryLink() {
    if (await page.getByRole('link', { name: /forgot password|reset password/i }).count()) {
      throw new Error('A password recovery shortcut is visible outside sign-in.');
    }
  }

  async function signIn() {
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
    await page.getByLabel('Email Address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('Original Browser Password 1');
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.waitForURL('**/ai-copilot/setup');
  }

  await page.route(apiPattern, authFixture);
  try {
    await page.goto(origin + '/signup');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Send verification code' }).click();
    await page.getByRole('alert').filter({ hasText: 'An account already exists for this email.' }).waitFor();
    await page.getByRole('heading', { name: 'Create your account' }).waitFor();
    await page.getByRole('link', { name: 'Sign in', exact: true }).waitFor();
    await verifyNoRecoveryLink();
    await page.getByLabel('Email address').fill('new-signup-browser@example.test');
    await page.getByRole('button', { name: 'Send verification code' }).click();
    await page.getByRole('heading', { name: 'Signup request received' }).waitFor();
    await page.getByText('Codes are sent only for new accounts.', { exact: false }).waitFor();
    await page.getByRole('link', { name: 'Sign in', exact: true }).waitFor();
    await verifyNoRecoveryLink();
    if (await page.getByRole('heading', { name: 'Verification code sent', exact: true }).count()) {
      throw new Error('The public signup acknowledgement was presented as a confirmed send.');
    }

    await page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await page.getByRole('link', { name: 'Forgot password?', exact: true }).press('Enter');
    await page.waitForURL('**/login/forgot-password');
    await page.getByRole('heading', { name: 'Forgot your password?' }).waitFor();
    const recoveryEmail = page.getByLabel('Email address');
    await recoveryEmail.fill(unregisteredEmail);
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByRole('alert').filter({ hasText: accountNotFound }).waitFor();
    await page.getByRole('heading', { name: 'Forgot your password?' }).waitFor();
    if (await recoveryEmail.inputValue() !== unregisteredEmail || await page.getByLabel('Verification code').count()) {
      throw new Error('An unregistered address should stay on the recovery email form.');
    }
    await recoveryEmail.fill(email);
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByLabel('Verification code').waitFor();
    await page.getByRole('alert').filter({ hasText: accountNotFound }).waitFor({ state: 'hidden' });

    await page.getByLabel('Verification code').fill('012345');
    if (await page.getByLabel('New password', { exact: true }).count()) {
      throw new Error('The password field appeared before code verification.');
    }
    await page.getByRole('button', { name: 'Verify code' }).click();
    await page.getByLabel('New password', { exact: true }).fill('Replacement Browser Password 2');
    await page.getByLabel('Confirm new password').fill('Replacement Browser Password 2');
    await page.getByRole('button', { name: 'Update password' }).click();
    await page.waitForURL('**/login');
    await page.getByRole('status').filter({ hasText: 'Password updated. Sign in with your new password.' }).waitFor();

    await page.goto(origin + '/forgot-password');
    await page.waitForURL('**/login');
    await signIn();
    await page.goto(origin + '/dashboard');

    await page.getByRole('link', { name: 'AI Copilot', exact: true }).click();
    const menuButton = page.getByRole('button', { name: 'Account menu' });
    await menuButton.focus();
    await menuButton.press('Enter');
    const menu = page.getByRole('menu');
    await menu.getByRole('menuitem', { name: 'Notifications' }).waitFor();
    if (await menu.getByRole('menuitem', { name: 'Trading profile' }).count()) {
      throw new Error('The account menu still contains the Trading profile shortcut.');
    }
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Account menu' }).click();
    await menu.getByRole('menuitem', { name: /Your account/ }).click();
    await page.getByRole('link', { name: 'Security', exact: true }).click();
    await page.getByRole('heading', { name: 'Security' }).waitFor();
    await verifyNoRecoveryLink();

    for (account of [
      { role: 'USER', plan: 'STANDARD', adminAccess: false },
      { role: 'USER', plan: 'PREMIUM', adminAccess: false },
      { role: 'ADMIN', plan: 'FREE', adminAccess: true },
    ]) {
      await page.goto(origin + '/settings');
      await page.getByRole('heading', { name: 'Security' }).waitFor();
      await verifyNoRecoveryLink();
      await page.getByRole('button', { name: 'Sign out all devices' }).waitFor();
    }
    await page.goto(origin + '/login/forgot-password');
    await page.waitForURL('**/admin');
    await page.goto(origin + '/settings');
    await page.getByRole('button', { name: 'Sign out all devices' }).press('Enter');
    await page.waitForURL('**/login');
    await page.getByRole('link', { name: 'Forgot password?', exact: true }).waitFor();
  } finally {
    await page.unroute(apiPattern, authFixture);
  }
};
