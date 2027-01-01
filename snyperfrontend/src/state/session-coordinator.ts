const key = 'snyppr:auth-change';
const lockName = 'snyppr:session-cookie';
type Change = { kind: 'signin' | 'signout'; id: string };
let channel: BroadcastChannel | undefined;
let localQueue = Promise.resolve();

export function sessionDeadline(ms: number) {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const deadline = new AbortController();
  setTimeout(() => deadline.abort(new DOMException('The session check timed out.', 'TimeoutError')), ms);
  return deadline.signal;
}

export function withSessionCookieLock<T>(operation: () => Promise<T>) {
  if (typeof navigator === 'undefined' || !navigator.locks) {
    const pending = localQueue.then(operation);
    localQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }
  return navigator.locks.request(lockName, { signal: sessionDeadline(20_000) }, operation);
}

function getChannel() {
  if (typeof BroadcastChannel !== 'undefined') channel ??= new BroadcastChannel(key);
  return channel;
}

export function broadcastSessionChange(kind: Change['kind']) {
  const change: Change = { kind, id: crypto.randomUUID() };
  const target = getChannel();
  if (target) target.postMessage(change);
  else {
    try {
      localStorage.setItem(key, JSON.stringify(change));
      localStorage.removeItem(key);
    } catch { /* Foreground validation remains available. */ }
  }
}

export function subscribeToSessionChanges(receive: (kind: Change['kind']) => void) {
  const target = getChannel();
  function consume(change: unknown) {
    if (typeof change !== 'object' || !change || !('kind' in change)) return;
    if (change.kind === 'signin' || change.kind === 'signout') receive(change.kind);
  }
  const onMessage = (event: MessageEvent<unknown>) => consume(event.data);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== key || !event.newValue) return;
    try { consume(JSON.parse(event.newValue)); } catch { /* Ignore unrelated storage data. */ }
  };
  target?.addEventListener('message', onMessage);
  window.addEventListener('storage', onStorage);
  return () => {
    target?.removeEventListener('message', onMessage);
    window.removeEventListener('storage', onStorage);
  };
}
