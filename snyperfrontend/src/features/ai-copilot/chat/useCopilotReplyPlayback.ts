import { useEffect, useMemo, useState } from 'react';
import { useReducedMotion } from '../../../hooks/use-reduced-motion';
import { copilotReplySteps } from './copilot-reply-timing';

export function useCopilotReplyCue(reply: string | undefined, messageId: string | undefined) {
  const reducedMotion = useReducedMotion();
  const [settled, setSettled] = useState<string>();
  const rate = reply ? Math.min(960, Math.max(70, reply.length / 1.5)) : 0;
  const settling = Boolean(reply && messageId && !reducedMotion && settled !== messageId);

  useEffect(() => {
    if (!reply || !messageId || !settling) return;
    const finish = () => setSettled(messageId);
    if (document.hidden) { finish(); return; }
    const timer = window.setTimeout(finish, reply.length / rate * 1000);
    const onVisibility = () => { if (document.hidden) finish(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [messageId, rate, reply, settling]);

  return { rate, settling, finish: () => setSettled(messageId) };
}

export function useCopilotReplyPlayback(reply: string, reveal: boolean) {
  const reducedMotion = useReducedMotion();
  const steps = useMemo(() => reveal ? copilotReplySteps(reply) : [], [reply, reveal]);
  const [step, setStep] = useState(0);
  const [skipped, setSkipped] = useState(false);
  const playing = reveal && !skipped && !reducedMotion && step < steps.length - 1;

  useEffect(() => {
    if (steps.length < 2 || skipped) return;
    if (reducedMotion || document.hidden) {
      setSkipped(true);
      return;
    }

    let index = 0;
    let timer: number;
    const advance = () => {
      const next = steps[++index]!;
      setStep(index);
      if (index < steps.length - 1) timer = window.setTimeout(advance, next.delayAfter);
    };
    const finishInBackground = () => {
      if (document.hidden) setSkipped(true);
    };
    timer = window.setTimeout(advance, steps[0]!.delayAfter);
    document.addEventListener('visibilitychange', finishInBackground);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', finishInBackground);
    };
  }, [reducedMotion, skipped, steps]);

  return {
    playing,
    visibleCount: playing ? steps[step]?.end : undefined,
    fadeFrom: playing ? steps[step - 1]?.end ?? 0 : undefined,
    finish: () => setSkipped(true),
  };
}
