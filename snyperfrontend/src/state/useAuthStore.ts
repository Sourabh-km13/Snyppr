import { create } from 'zustand';
import { ApiError, post, request } from '../api/http';
import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';

interface Account {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  role: 'USER' | 'ADMIN';
  plan: 'FREE' | 'STANDARD' | 'PREMIUM';
  adminAccess?: boolean;
  developmentAdmin?: boolean;
}

type AdminChallenge = { id: string } & (
  { kind: 'enroll'; options: PublicKeyCredentialCreationOptionsJSON } |
  { kind: 'authenticate'; options: PublicKeyCredentialRequestOptionsJSON }
);

type CurrentUser = Omit<Account, 'fullName' | 'plan'> & {
  name: string;
  subscriptionTier: Account['plan'];
  avatar?: string;
};

interface AuthState {
  currentUser: CurrentUser | null;
  accessToken: string | null;
  restoring: boolean;
  restoreError: string | null;
  isLoading: boolean;
  authError: string | null;
  login: (email: string, password: string, enrollmentCode?: string) => Promise<CurrentUser>;
  logout: (all?: boolean) => Promise<void>;
  clearError: () => void;
}

let refreshing: Promise<string> | undefined;
let restoring: Promise<void> | undefined;
let signingOut: Promise<void> | undefined;

export const useAuthStore = create<AuthState>((set) => ({
  currentUser: null, accessToken: null, restoring: true, restoreError: null, isLoading: false, authError: null,
  login: async (email, password, enrollmentCode) => {
    await restoring;
    set({ isLoading: true, authError: null });
    try {
      const result = await post<{ accessToken: string } | { adminChallenge: AdminChallenge }>('/auth/signin', { email, password, enrollmentCode });
      let accessToken: string;
      if ('adminChallenge' in result) {
        const { adminChallenge: challenge } = result;
        const { startAuthentication, startRegistration } = await import('@simplewebauthn/browser');
        const response = challenge.kind === 'enroll'
          ? await startRegistration({ optionsJSON: challenge.options })
          : await startAuthentication({ optionsJSON: challenge.options });
        ({ accessToken } = await post<{ accessToken: string }>('/auth/signin/admin', { challengeId: challenge.id, response }));
      } else {
        ({ accessToken } = result);
      }
      set({ accessToken, restoreError: null });
      return await loadAccount();
    } catch (error) {
      set({ authError: (error as Error).message });
      throw error;
    } finally {
      set({ isLoading: false });
    }
  },
  logout: (all = false) => {
    if (signingOut) return signingOut;
    const init = { method: 'POST' };
    const path = all ? '/auth/logout-all' : '/auth/logout';
    signingOut = (async () => {
      const token = (await refreshing?.catch((error: unknown) => {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        return null;
      })) ?? useAuthStore.getState().accessToken;
      try {
        await request(path, init, token ?? undefined);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        try {
          await request(path, init, await refresh());
        } catch (retryError) {
          if (!(retryError instanceof ApiError) || retryError.status !== 401) throw retryError;
        }
      }
      set({ currentUser: null, accessToken: null, authError: null });
    })().finally(() => { signingOut = undefined; });
    return signingOut;
  },
  clearError: () => set({ authError: null }),
}));

function refresh(validate?: (token: string) => void) {
  const previous = useAuthStore.getState().accessToken;
  refreshing ??= post<{ accessToken: string }>('/auth/refresh').then(({ accessToken }) => {
    validate?.(accessToken);
    useAuthStore.setState({ accessToken });
    return accessToken;
  }).catch((error) => {
    if (error instanceof ApiError && error.status === 401
      && (!validate || previous === useAuthStore.getState().accessToken)) {
      useAuthStore.setState({ currentUser: null, accessToken: null });
    }
    throw error;
  }).finally(() => { refreshing = undefined; });
  return refreshing;
}

export async function authenticatedRequest<T>(path: string, init?: RequestInit, acceptsToken?: (token: string) => boolean): Promise<T> {
  const token = useAuthStore.getState().accessToken;
  if (signingOut) throw new Error('Signing out.');
  function checkScope(accessToken: string) {
    if (!acceptsToken) return;
    init?.signal?.throwIfAborted();
    if (signingOut || !acceptsToken(accessToken)) throw new Error('Your sign-in changed. Open Telegram settings again.');
  }
  async function send(accessToken: string) {
    checkScope(accessToken);
    const result = await request<T>(path, init, accessToken);
    checkScope(accessToken);
    return result;
  }
  try {
    return await send(token ?? await refresh(acceptsToken ? checkScope : undefined));
  } catch (error) {
    if (!token || signingOut || !(error instanceof ApiError) || error.status !== 401) throw error;
    const latest = useAuthStore.getState().accessToken;
    if (!latest) throw error;
    if (acceptsToken) checkScope(latest);
    return send(latest !== token ? latest : await refresh(acceptsToken ? checkScope : undefined));
  }
}

export async function loadAccount() {
  const { fullName, plan, ...account } = await authenticatedRequest<Account>('/users/me');
  const currentUser = { ...account, name: fullName, subscriptionTier: plan };
  if (!signingOut && useAuthStore.getState().accessToken) useAuthStore.setState({ currentUser });
  return currentUser;
}

export async function completeSignup(input: { fullName: string; phone: string; password: string }) {
  await restoring;
  const { accessToken } = await post<{ id: string; accessToken: string; expiresIn: number }>('/auth/complete-signup', input);
  useAuthStore.setState({ accessToken, currentUser: null, authError: null });
  await restoreSession();
}

export function restoreSession() {
  if (restoring) return restoring;
  useAuthStore.setState({ restoring: true, restoreError: null });
  restoring = loadAccount().then(() => undefined).catch((error: Error) => {
    if (!(error instanceof ApiError) || error.status !== 401) useAuthStore.setState({ restoreError: error.message });
  }).finally(() => {
    useAuthStore.setState({ restoring: false });
    restoring = undefined;
  });
  return restoring;
}
