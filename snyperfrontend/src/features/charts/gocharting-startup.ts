/** The vendor's onReady can precede registration of the chart's internal store.
 * Give the same widget a chance to settle before requesting a fresh instance. */
export function createChartStartup({ initialize, onFailure, readyTimeout = 18_000, settleTimeout = 6_000, pollInterval = 50 }: {
  initialize: () => void;
  onFailure: (message: string) => void;
  readyTimeout?: number;
  settleTimeout?: number;
  pollInterval?: number;
}) {
  let stopped = false, signalled = false;
  let lastError = '';
  let probeTimer: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  const stop = () => { stopped = true; clearTimeout(probeTimer); clearTimeout(deadline); };
  const reportError = (cause: unknown) => {
    if (!stopped) lastError = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : 'GoCharting reported an error.';
  };
  const fail = () => {
    if (stopped) return;
    stop();
    onFailure(lastError || 'GoCharting did not finish initializing.');
  };
  const probe = () => {
    if (stopped) return;
    try { initialize(); stop(); }
    catch (cause) {
      reportError(cause);
      probeTimer = setTimeout(probe, pollInterval);
    }
  };
  deadline = setTimeout(fail, readyTimeout);

  return {
    onReady() {
      if (stopped || signalled) return;
      signalled = true;
      clearTimeout(deadline);
      deadline = setTimeout(fail, settleTimeout);
      // A macrotask allows the SDK's own render and queued initialization to run.
      probeTimer = setTimeout(probe, 0);
    },
    reportError,
    dispose: stop,
  };
}

export const MAX_GOCHARTING_ATTEMPTS = 3;

export function afterChartStartupFailure(state: { attempt: number; error: string }, message: string) {
  if (state.error) return state;
  return state.attempt + 1 < MAX_GOCHARTING_ATTEMPTS
    ? { attempt: state.attempt + 1, error: '' }
    : { ...state, error: message.trim() || 'GoCharting could not start.' };
}
