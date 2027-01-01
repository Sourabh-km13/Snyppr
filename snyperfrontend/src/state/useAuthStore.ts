import { create } from 'zustand';
import { ApiError, post, request } from '../api/http';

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
  login: (email: string, password: string) => Promise<CurrentUser>;
  logout: (all?: boolean) => Promise<void>;
  clearError: () => void;
}

let refreshing: Promise<string> | undefined;
let restoring: Promise<void> | undefined;
let signingOut: Promise<void> | undefined;
const sessionRestoreTimeoutMs = 10_000;

export const useAuthStore = create<AuthState>((set) => ({
  currentUser: null, accessToken: null, restoring: true, restoreError: null, isLoading: false, authError: null,
  login: async (email, password) => {
    await restoring;
    set({ isLoading: true, authError: null });
    try {
      const { accessToken } = await post<{ accessToken: string }>('/auth/signin', { email, password });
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

function refresh(validate?: (token: string) => void, signal?: AbortSignal) {
  const previous = useAuthStore.getState().accessToken;
  refreshing ??= request<{ accessToken: string }>('/auth/refresh', { method: 'POST', signal }).then(({ accessToken }) => {
    if (typeof accessToken !== 'string' || !accessToken) throw new Error('The session response was unavailable. Try again.');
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

export async function authenticatedRequest<T>(path: string, init?: RequestInit, acceptsToken?: (token: string) => boolean, refreshSignal?: AbortSignal): Promise<T> {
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
    return await send(token ?? await refresh(acceptsToken ? checkScope : undefined, refreshSignal));
  } catch (error) {
    if (!token || signingOut || !(error instanceof ApiError) || error.status !== 401) throw error;
    const latest = useAuthStore.getState().accessToken;
    if (!latest) throw error;
    if (acceptsToken) checkScope(latest);
    return send(latest !== token ? latest : await refresh(acceptsToken ? checkScope : undefined, refreshSignal));
  }
}

export async function loadAccount(signal?: AbortSignal) {
  const { fullName, plan, ...account } = await authenticatedRequest<Account>('/users/me', { signal }, undefined, signal);
  if (typeof account.id !== 'string' || !account.id || typeof account.email !== 'string' || !account.email) {
    throw new Error('The account response was unavailable. Try again.');
  }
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

export function clearSessionAfterPasswordReset(email: string) {
  if (useAuthStore.getState().currentUser?.email === email) {
    useAuthStore.setState({ currentUser: null, accessToken: null, authError: null, restoreError: null });
  }
}

export function restoreSession() {
  if (restoring) return restoring;
  useAuthStore.setState({ restoring: true, restoreError: null });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), sessionRestoreTimeoutMs);
  restoring = loadAccount(controller.signal).then(() => undefined).catch((error: Error) => {
    if (controller.signal.aborted) {
      useAuthStore.setState({ restoreError: 'Checking your session took too long. Please try again.' });
    } else if (!(error instanceof ApiError) || error.status !== 401) {
      useAuthStore.setState({ restoreError: 'We couldn’t check your session. Please try again.' });
    }
  }).finally(() => {
    clearTimeout(timeout);
    useAuthStore.setState({ restoring: false });
    restoring = undefined;
  });
  return restoring;
}
