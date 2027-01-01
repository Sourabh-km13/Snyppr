async (page, { origin = 'http://127.0.0.1:5173' } = {}) => {
  const email = 'recovery-browser@example.test';
  const unregisteredEmail = 'unregistered-recovery-browser@example.test';
  const accountNotFound = 'No account exists for this email. Check the address or create an account.';
  let signedIn = false;
  let verified = false;
  let resetCodeRequests = 0;
  let resetVerified = false;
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
    } else if (path === '/api/v1/auth/reset-password' && signedIn) {
      if (route.request().postData() || route.request().headers().authorization !== 'Bearer browser-test-session') {
        throw new Error('Signed-in reset must use the session and omit the email body.');
      }
      resetCodeRequests++;
      resetVerified = false;
      await route.fulfill(resetCodeRequests === 2
        ? { status: 429, json: { error: { message: 'Wait before requesting another code.' } } }
        : { status: 204 });
    } else if (path === '/api/v1/auth/reset-password/verify' && signedIn) {
      const payload = route.request().postDataJSON();
      if (Object.keys(payload).length !== 1) throw new Error('Verification should submit only the code.');
      resetVerified = payload.code === '654321';
      await route.fulfill(resetVerified
        ? { status: 204 }
        : { status: 400, json: { error: { code: 'OTP_INVALID', message: 'This code is invalid.' } } });
    } else if (path === '/api/v1/auth/reset-password/complete' && signedIn && resetVerified) {
      const payload = route.request().postDataJSON();
      if (Object.keys(payload).length !== 1 || payload.newPassword !== 'Settings Browser Password 3') {
        throw new Error('Completion should submit only the chosen password.');
      }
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

  async function verifyPasswordVisibility(form) {
    const password = form.getByLabel('New password', { exact: true });
    const confirmation = form.getByLabel('Confirm new password', { exact: true });
    async function checkTypes(expectedPassword, expectedConfirmation) {
      if (await password.getAttribute('type') !== expectedPassword || await confirmation.getAttribute('type') !== expectedConfirmation) {
        throw new Error('Password visibility controls should affect only their own fields.');
      }
    }
    await checkTypes('password', 'password');
    await form.getByRole('button', { name: 'Show new password' }).press('Space');
    await checkTypes('text', 'password');
    const hidePassword = form.getByRole('button', { name: 'Hide new password' });
    if (!await hidePassword.evaluate(button => button === document.activeElement && button.matches(':focus-visible'))) {
      throw new Error('The password visibility button lost keyboard focus.');
    }
    await form.getByRole('button', { name: 'Show password confirmation' }).press('Enter');
    await checkTypes('text', 'text');
    await hidePassword.press('Space');
    await checkTypes('password', 'text');
    await form.getByRole('button', { name: 'Hide password confirmation' }).press('Enter');
    await checkTypes('password', 'password');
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
    await verifyPasswordVisibility(page);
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
    await menu.getByRole('menuitem', { name: 'Settings' }).click();
    await page.getByRole('link', { name: 'Security', exact: true }).click();
    await page.getByRole('heading', { name: 'Security' }).waitFor();
    await verifyNoRecoveryLink();
    const resetButton = page.getByRole('button', { name: 'Reset password', exact: true });
    await resetButton.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Reset password' });
    await dialog.getByText(email, { exact: true }).waitFor();
    const code = dialog.getByLabel('Verification code');
    await code.waitFor();
    if (await dialog.getByLabel('Email address').count() || resetCodeRequests !== 1) {
      throw new Error('The reset should start with a code sent to the signed-in email.');
    }
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(button => button === document.activeElement, await resetButton.elementHandle());
    await resetButton.press('Enter');
    await dialog.getByRole('alert').filter({ hasText: 'Wait before requesting another code.' }).waitFor();
    await dialog.getByRole('button', { name: 'Request another code' }).click();
    await dialog.getByRole('status').filter({ hasText: 'A new code was sent.' }).waitFor();
    await code.fill('000000');
    await dialog.getByRole('button', { name: 'Verify code' }).click();
    await dialog.getByRole('alert').filter({ hasText: 'This code is invalid.' }).waitFor();
    await code.fill('654321');
    await code.press('Enter');
    await dialog.getByLabel('New password', { exact: true }).fill('Settings Browser Password 3');
    await dialog.getByLabel('Confirm new password').fill('Settings Browser Password 3');
    await verifyPasswordVisibility(dialog);
    await dialog.getByRole('button', { name: 'Update password' }).click();
    await page.waitForURL('**/login');
    await page.getByText('Password updated. Sign in with your new password.', { exact: true }).first().waitFor();
    await page.goto(origin + '/settings');
    await page.waitForURL('**/login');
    await signIn();

    for (account of [
      { role: 'USER', plan: 'STANDARD', adminAccess: false },
      { role: 'USER', plan: 'PREMIUM', adminAccess: false },
      { role: 'ADMIN', plan: 'FREE', adminAccess: true },
    ]) {
      await page.goto(origin + '/settings');
      await page.getByRole('heading', { name: 'Security' }).waitFor();
      await verifyNoRecoveryLink();
      await page.getByRole('button', { name: 'Sign out all devices' }).waitFor();
      if (account.role === 'USER') await resetButton.waitFor();
      else if (await resetButton.count()) throw new Error('Managed administrators cannot use email password reset.');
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
