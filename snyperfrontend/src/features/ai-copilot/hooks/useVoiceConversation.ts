import { useEffect, useRef, useState } from 'react';

export type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';


export function useVoiceConversation({ onAIResponse }: { onAIResponse: (sample: string) => Promise<string> }) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [subtitle, setSubtitle] = useState('');
  const [isMuted, setMuted] = useState(false);
  const [isSpeakerOn, setSpeakerOn] = useState(true);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const interaction = useRef(0);

  const stopListening = () => {
    interaction.current += 1;
    clearTimeout(timer.current);
    setVoiceState('idle');
    setSubtitle('');
  };

  useEffect(() => () => {
    interaction.current += 1;
    clearTimeout(timer.current);
  }, []);

  const startListening = () => {
    if (isMuted) return;
    clearTimeout(timer.current);
    const current = ++interaction.current;
    setVoiceState('listening');
    setSubtitle('Playing a sample voice interaction…');
    timer.current = setTimeout(async () => {
      setVoiceState('thinking');
      const reply = await onAIResponse('Show me a sample market overview.');
      if (current !== interaction.current) return;
      setVoiceState('speaking');
      setSubtitle(reply);
      timer.current = setTimeout(stopListening, 3500);
    }, 1100);
  };

  return {
    voiceState, amplitude: voiceState === 'listening' || voiceState === 'speaking' ? 0.35 : 0, subtitle,
    isMuted, isSpeakerOn, errorMessage: null, isSupported: true,
    wakeWordEnabled, isWakeWordListening: false, wakeWordDetectedText: null,
    startListening, stopListening,
    toggleMute: () => { setMuted(!isMuted); if (!isMuted) stopListening(); },
    toggleSpeaker: () => setSpeakerOn(!isSpeakerOn),
    toggleWakeWord: () => setWakeWordEnabled(!wakeWordEnabled),
    endConversation: stopListening, retryPermission: startListening,
  };
}
