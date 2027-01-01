import { create } from 'zustand';
import { ApiError, request } from '../api/http';
import { browserSessionIdentity } from '../api/session-identity';
import { broadcastSessionChange, sessionDeadline, subscribeToSessionChanges, withSessionCookieLock } from './session-coordinator';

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
  generation: number;
  sessionNotice: string | null;
  restoring: boolean;
  restoreFailed: boolean;
  isLoading: boolean;
  authError: string | null;
  login: (email: string, password: string) => Promise<CurrentUser>;
  logout: (all?: boolean) => Promise<void>;
  clearError: () => void;
}

let scope = new AbortController();
let refreshing: { generation: number; promise: Promise<string> } | undefined;
let restoring: { generation: number; promise: Promise<void> } | undefined;
let signingOut: Promise<void> | undefined;
const sessionRestoreTimeoutMs = 10_000;
const terminalCodes = new Set(['SESSION_REVOKED', 'SESSION_EXPIRED', 'ACCOUNT_DISABLED', 'INVALID_REFRESH_TOKEN']);

export const useAuthStore = create<AuthState>((set) => ({
  currentUser: null, accessToken: null, generation: 0, sessionNotice: null, restoring: true,
  restoreFailed: false, isLoading: false, authError: null,
  login: async (email, password) => {
    await restoring?.promise;
    set({ isLoading: true, authError: null });
    try {
      await replaceSession('/auth/signin', { email, password });
      return await loadAccount();
    } catch (error) {
      set({ authError: (error as Error).message, restoring: false });
      throw error;
    } finally {
      set({ isLoading: false });
    }
  },
  logout: (all = false) => {
    if (signingOut) return signingOut;
    const { accessToken, generation } = useAuthStore.getState();
    const path = all ? '/auth/logout-all' : '/auth/logout';
    signingOut = (async () => {
      const send = (token: string) => withSessionCookieLock(async () => {
        assertGeneration(generation);
        await request(path, { method: 'POST', signal: sessionDeadline(15_000) }, token);
        assertGeneration(generation);
        changeGeneration();
        broadcastSessionChange('signout');
      });
      try {
        if (!accessToken) {
          changeGeneration();
          return;
        }
        try {
          await send(accessToken);
        } catch (error) {
          if (!canRefresh(error)) throw error;
          await send(await refresh(generation));
        }
      } catch (error) {
        handleSessionError(error, generation);
        if (!(error instanceof ApiError) || (error.code !== 'INVALID_SESSION' && !terminalCodes.has(error.code))) throw error;
        if (useAuthStore.getState().generation === generation) changeGeneration();
      }
    })().finally(() => { signingOut = undefined; });
    return signingOut;
  },
  clearError: () => set({ authError: null }),
}));

function changeGeneration(accessToken: string | null = null, sessionNotice: string | null = null) {
  scope.abort();
  scope = new AbortController();
  useAuthStore.setState(state => ({ generation: state.generation + 1, accessToken, currentUser: null, authError: null,
    restoreFailed: false, restoring: Boolean(accessToken), sessionNotice }));
}

function assertGeneration(generation: number) {
  if (generation !== useAuthStore.getState().generation) throw new DOMException('Your sign-in changed.', 'AbortError');
}

export function browserSessionSignals(...callers: (AbortSignal | null | undefined)[]) {
  const signals = [scope.signal, ...callers.filter((signal): signal is AbortSignal => Boolean(signal))];
  if (typeof AbortSignal.any === 'function') return { signal: AbortSignal.any(signals), release: () => undefined };
  const controller = new AbortController();
  const listeners = signals.map(signal => {
    const abort = () => controller.abort(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    return [signal, abort] as const;
  });
  return { signal: controller.signal, release: () => {
    for (const [signal, abort] of listeners) signal.removeEventListener('abort', abort);
  } };
}

function canRefresh(error: unknown) {
  return error instanceof ApiError && error.status === 401
    && (error.code === 'ACCESS_TOKEN_EXPIRED' || error.code === 'INVALID_SESSION');
}

export function handleSessionError(error: unknown, generation: number) {
  if (!(error instanceof ApiError) || generation !== useAuthStore.getState().generation) return;
  if (error.status === 401 && terminalCodes.has(error.code)) {
    const signedIn = Boolean(useAuthStore.getState().currentUser || useAuthStore.getState().accessToken);
    changeGeneration(null, signedIn || error.code !== 'INVALID_REFRESH_TOKEN' ? error.message : null);
  } else if (error.code === 'SESSION_CHANGED') {
    changeGeneration();
    void restoreSession();
  }
}

function readAccessToken(response: { accessToken: string }) {
  if (typeof response?.accessToken !== 'string' || !response.accessToken) {
    throw new Error('The session response was unavailable. Try again.');
  }
  return response.accessToken;
}

function refresh(generation: number) {
  assertGeneration(generation);
  if (refreshing?.generation === generation) return refreshing.promise;
  const expected = browserSessionIdentity(useAuthStore.getState().accessToken);
  const promise = withSessionCookieLock(async () => {
    assertGeneration(generation);
    const headers = new Headers({ 'X-Snyper-Refresh-Attempt': crypto.randomUUID() });
    if (expected) headers.set('X-Snyper-Expected-Session', expected.sessionId);
    const send = async () => readAccessToken(await request<{ accessToken: string }>('/auth/refresh', {
      method: 'POST', headers, signal: sessionDeadline(5_000),
    }));
    let token: string;
    try {
      token = await send();
    } catch (error) {
      const collision = error instanceof ApiError && error.code === 'REFRESH_ALREADY_ROTATED';
      const retryable = !(error instanceof ApiError) || error.status >= 500 || error.status === 200;
      if (!collision && !retryable) throw error;
      if (collision) await new Promise(resolve => setTimeout(resolve, 300));
      assertGeneration(generation);
      token = await send();
    }
    assertGeneration(generation);
    if (expected) {
      const received = browserSessionIdentity(token);
      if (expected.sessionId !== received?.sessionId || expected.userId !== received.userId) {
        throw new ApiError(409, 'SESSION_CHANGED', 'Your sign-in changed.', 0);
      }
    }
    useAuthStore.setState({ accessToken: token });
    return token;
  }).catch(error => {
    if (canRefresh(error) && generation === useAuthStore.getState().generation) {
      const state = useAuthStore.getState();
      changeGeneration(null, state.currentUser ? 'Your session ended. Sign in again.' : null);
    } else handleSessionError(error, generation);
    throw error;
  }).finally(() => {
    if (refreshing?.promise === promise) refreshing = undefined;
  });
  refreshing = { generation, promise };
  return promise;
}

async function waitForRefresh(generation: number, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const pending = refresh(generation);
  if (!signal) return pending;
  return new Promise<string>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    void pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export async function authenticatedRequest<T>(path: string, init?: RequestInit, acceptsToken?: (token: string) => boolean,
  refreshSignal?: AbortSignal): Promise<T> {
  const { accessToken, generation } = useAuthStore.getState();
  if (signingOut) throw new Error('Signing out.');
  const { signal, release } = browserSessionSignals(init?.signal, refreshSignal);
  const cookieMutation = path === '/auth/reset-password/complete';
  function checkScope(token: string) {
    assertGeneration(generation);
    signal.throwIfAborted();
    if (signingOut || (acceptsToken && !acceptsToken(token))) throw new DOMException('Your sign-in changed.', 'AbortError');
  }
  async function send(token: string) {
    const run = async () => {
      checkScope(token);
      const headers = new Headers(init?.headers);
      const identity = browserSessionIdentity(token);
      if (cookieMutation && identity) headers.set('X-Snyper-Expected-Session', identity.sessionId);
      const result = await request<T>(path, { ...init, headers, signal }, token);
      checkScope(token);
      if (cookieMutation) {
        changeGeneration(null, 'Password updated. Sign in with your new password.');
        broadcastSessionChange('signout');
      }
      return result;
    };
    return cookieMutation ? withSessionCookieLock(run) : run();
  }
  try {
    if (!accessToken) throw new ApiError(401, 'INVALID_SESSION', 'Sign in to continue.', 0);
    try {
      return await send(accessToken);
    } catch (error) {
      if (signingOut || !canRefresh(error)) throw error;
      checkScope(accessToken);
      const latest = useAuthStore.getState().accessToken;
      if (!latest) throw error;
      return await send(latest === accessToken ? await waitForRefresh(generation, signal) : latest);
    }
  } catch (error) {
    handleSessionError(error, generation);
    throw error;
  } finally {
    release();
  }
}

export async function loadAccount(signal?: AbortSignal) {
  const { generation } = useAuthStore.getState();
  if (!useAuthStore.getState().accessToken) await waitForRefresh(generation, signal);
  assertGeneration(generation);
  const { fullName, plan, ...account } = await authenticatedRequest<Account>('/users/me', { signal });
  assertGeneration(generation);
  const tokenIdentity = browserSessionIdentity(useAuthStore.getState().accessToken);
  if (typeof account.id !== 'string' || !account.id || typeof account.email !== 'string' || !account.email
    || (tokenIdentity && tokenIdentity.userId !== account.id)) {
    throw new Error('The account response was unavailable. Try again.');
  }
  const currentUser = { ...account, name: fullName, subscriptionTier: plan };
  useAuthStore.setState({ currentUser, restoring: false, restoreFailed: false });
  return currentUser;
}

function replaceSession(path: string, input: object) {
  return withSessionCookieLock(async () => {
    const accessToken = readAccessToken(await request<{ accessToken: string }>(path, {
      method: 'POST', body: JSON.stringify(input), signal: sessionDeadline(15_000),
    }));
    changeGeneration(accessToken);
    broadcastSessionChange('signin');
  });
}

export async function completeSignup(input: { fullName: string; phone: string; password: string }) {
  await restoring?.promise;
  await replaceSession('/auth/complete-signup', input);
  await restoreSession();
}
export function clearSessionAfterPasswordReset(email: string) {
  if (useAuthStore.getState().currentUser?.email === email) {
    changeGeneration(null, 'Password updated. Sign in with your new password.');
    broadcastSessionChange('signout');
  }
}

export function restoreSession() {
  const { generation } = useAuthStore.getState();
  if (restoring?.generation === generation) return restoring.promise;
  useAuthStore.setState({ restoring: true, restoreFailed: false });
  const signal = sessionDeadline(sessionRestoreTimeoutMs);
  const promise = loadAccount(signal).then(() => undefined).catch((error: unknown) => {
    if (generation !== useAuthStore.getState().generation) return;
    if (signal.aborted || !(error instanceof ApiError) || error.status !== 401) {
      useAuthStore.setState({ restoreFailed: true });
    }
  }).finally(() => {
    if (generation === useAuthStore.getState().generation) useAuthStore.setState({ restoring: false });
    if (restoring?.promise === promise) restoring = undefined;
  });
  restoring = { generation, promise };
  return promise;
}

export function startBrowserSessionLifecycle() {
  let lastCheck = performance.now();
  let checking = false;
  const removeListener = subscribeToSessionChanges(kind => {
    // Re-read the shared cookie in lock order. A delayed broadcast must not
    // sign out a tab that has already switched to a newer browser session.
    changeGeneration(null, kind === 'signout' ? useAuthStore.getState().sessionNotice : null);
    void restoreSession();
  });
  const foreground = () => {
    if (document.visibilityState !== 'visible' || checking || performance.now() - lastCheck < 30_000
      || !useAuthStore.getState().currentUser) return;
    lastCheck = performance.now();
    checking = true;
    void loadAccount().catch(() => {
      // The central handler handles terminal errors. A failed foreground
      // probe leaves the workspace available for the next interaction.
    }).finally(() => { checking = false; });
  };
  document.addEventListener('visibilitychange', foreground);
  window.addEventListener('focus', foreground);
  void restoreSession();
  return () => {
    removeListener();
    document.removeEventListener('visibilitychange', foreground);
    window.removeEventListener('focus', foreground);
  };
}
