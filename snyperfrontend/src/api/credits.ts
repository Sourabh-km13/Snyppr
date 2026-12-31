import { authenticatedRequest, useAuthStore } from '../state/useAuthStore';
import { browserSessionId } from './session-identity';

export type GlobalCredits = {
  available: number;
  plan: string;
  includedCredits: number;
  validity: '7_days' | 'monthly';
  includedExpiresAt: string | null;
  trialExpiresAt: string | null;
  findSetupCost: number;
  copilotReplyCost: number;
  consultationCost: number;
  rechargeAvailable: boolean;
};

export const creditsQueryKey = (userId: string, sessionId: string) => ['credits', userId, sessionId] as const;

export function getCredits(signal?: AbortSignal) {
  const { currentUser, accessToken } = useAuthStore.getState();
  const owner = currentUser?.id;
  const session = browserSessionId(accessToken, owner);
  const sameSession = (token: string | null) => Boolean(session && browserSessionId(token, owner) === session);
  return authenticatedRequest<GlobalCredits>('/users/credits', { signal }, token => {
    const auth = useAuthStore.getState();
    return auth.currentUser?.id === owner && sameSession(auth.accessToken) && sameSession(token);
  }).catch(error => {
    if (!sameSession(useAuthStore.getState().accessToken)) throw new Error('Your sign-in changed. Refresh to see your credits.');
    throw error;
  });
}
