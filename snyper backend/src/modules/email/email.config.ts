export function readEmailDelivery(env: NodeJS.ProcessEnv, emailFrom: string):
  { provider: 'gmail'; appPassword: string } | { provider: 'resend'; apiKey: string } {
  const provider = env.AUTH_EMAIL_PROVIDER?.trim() || 'resend';
  if (provider === 'gmail') {
    if (!/@gmail\.com$/i.test(emailFrom)) throw new Error('AUTH_EMAIL_FROM must be a Gmail address for Gmail delivery');
    const appPassword = (env.GOOGLE_APP_PASSWORD ?? env.Google_app_password)?.replace(/\s/g, '');
    if (!appPassword || appPassword.length !== 16) {
      throw new Error('GOOGLE_APP_PASSWORD must be a 16-character Google App Password');
    }
    return { provider, appPassword };
  }
  if (provider !== 'resend') throw new Error('AUTH_EMAIL_PROVIDER must be resend or gmail');
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) throw new Error('RESEND_API_KEY is required');
  return { provider, apiKey };
}
