export const copilotSetupPath = '/ai-copilot/setup';
export const setupReturnKey = 'snypper:setup-return';

const skipKey = (userId: string) => `snypper:copilot-skipped:${userId}`;

export function postLoginDestination(user: { id: string; adminAccess?: boolean }, requestedPage?: string) {
  if (user.adminAccess) return '/admin';
  if (requestedPage) return requestedPage;
  try {
    if (sessionStorage.getItem(setupReturnKey) || localStorage.getItem(skipKey(user.id))) return '/dashboard';
  } catch { /* The authenticated setup route still offers an exit. */ }
  return copilotSetupPath;
}

export function skipCopilotSetup(userId: string) {
  try { localStorage.setItem(skipKey(userId), '1'); } catch { /* Continue to the workspace. */ }
}
