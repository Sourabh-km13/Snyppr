import { useEffect, useState } from 'react';
import { useReducedMotion } from '../../../hooks/use-reduced-motion';

export function useCopilotReplyPlayback(reply: string | undefined, messageId: string | undefined) {
  const reducedMotion = useReducedMotion();
  const [progress, setProgress] = useState<{ text: string; messageId: string }>();
  const [skipped, setSkipped] = useState<string>();
  const rate = reply ? Math.min(960, Math.max(70, reply.length / 1.5)) : 0;
  const playing = Boolean(reply && messageId && !reducedMotion && skipped !== messageId
    && (progress?.messageId !== messageId || progress.text.length < reply.length));

  useEffect(() => {
    if (!reply || !messageId || reducedMotion || skipped === messageId) return;
    const words = [...reply.matchAll(/\S+\s*/gu)];
    let index = 0;
    let shown = 0;
    let previous = performance.now();
    let budget = 0;
    let frame: number;
    const step = (now: number) => {
      budget += Math.min(50, now - previous) * rate / 1000;
      previous = now;
      const before = shown;
      while (index < words.length) {
        const word = words[index]!;
        const end = word.index + word[0].length;
        if (end - before > budget) break;
        shown = end;
        index++;
      }
      if (index >= words.length) shown = reply.length;
      if (shown > before) {
        budget -= shown - before;
        setProgress({ messageId, text: reply.slice(0, shown) });
      }
      if (shown < reply.length) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [messageId, rate, reducedMotion, reply, skipped]);

  return {
    playing,
    rate,
    text: playing ? (progress?.messageId === messageId ? progress?.text ?? '' : '') : reply,
    finish: () => setSkipped(messageId),
  };
}
