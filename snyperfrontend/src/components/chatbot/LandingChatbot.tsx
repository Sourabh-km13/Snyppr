import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, Check, ChevronDown, Copy, RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../state/useAuthStore';
import { replyFor } from './landingChatbot.reply';
import {
  CHATBOT_BRAND,
  CHATBOT_KNOWLEDGE,
  CHATBOT_LINKS,
  CHATBOT_WELCOME,
  type ChatbotIntentId,
} from './landingChatbot.knowledge';
import { CHATBOT_INPUT_LIMIT, matchLandingChatbot, selectChatbotSuggestion } from './landingChatbot.matcher';
import { createChatbotPlayback } from './landingChatbot.playback';
import { discardOtherChatIdentity, loadChatSession, MAX_CHAT_TURNS, saveChatSession, type ChatSession } from './landingChatbot.session';
import './landing-chatbot.css';

const CHAT_NAME = `Ask ${CHATBOT_BRAND}`;
const STARTERS: Partial<Record<ChatbotIntentId, { label: string; detail: string }>> = {
  about: { label: 'What is Snyperr?', detail: 'What it does and who it’s for' },
  features: { label: 'What can Snyperr do?', detail: 'Charts, news, calendar, alerts and more' },
  plans: { label: 'Compare plans', detail: 'Free, Standard, and Premium' },
};

type PendingReply = ReturnType<typeof createChatbotPlayback> & { startsAt: number };

function chatIdentity(state: ReturnType<typeof useAuthStore.getState>) {
  if (state.restoring || state.isLoading) return null;
  return state.currentUser ? `account:${state.currentUser.id}` : 'guest';
}

// Wipe a previous identity's chat even if auth changes while the landing page is unmounted.
const stopWatchingIdentity = useAuthStore.subscribe((state, previous) => {
  const identity = chatIdentity(state);
  if (identity && identity !== chatIdentity(previous)) discardOtherChatIdentity(identity);
});
import.meta.hot?.dispose(stopWatchingIdentity);
const initialIdentity = chatIdentity(useAuthStore.getState());
if (initialIdentity) discardOtherChatIdentity(initialIdentity);

function focusChat(heading: HTMLHeadingElement | null, input: HTMLInputElement | null) {
  const smallOrTouch = window.matchMedia('(max-width: 639px), (pointer: coarse)').matches;
  (smallOrTouch ? heading : input)?.focus({ preventScroll: true });
}

function CopyReplyButton({ paragraphs }: { paragraphs: readonly string[] }) {
  const [feedback, setFeedback] = useState<'Copied' | 'Copy unavailable' | null>(null);

  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(null), 2200);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(paragraphs.join('\n\n'));
      setFeedback('Copied');
    } catch {
      setFeedback('Copy unavailable');
    }
  }

  return (
    <>
      <button type="button" className="landing-chat__copy" aria-label="Copy reply" title="Copy reply" data-state={feedback ?? undefined} onClick={() => void copy()}>
        {feedback === 'Copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        {feedback && <span aria-hidden="true">{feedback}</span>}
      </button>
      <span className="sr-only" role="status">{feedback}</span>
    </>
  );
}

export function LandingChatbot() {
  const identity = useAuthStore(chatIdentity);
  return identity ? <ChatbotSession key={identity} identity={identity} /> : null;
}

function ChatbotSession({ identity }: { identity: string }) {
  const panelId = useId();
  const titleId = useId();
  const questionId = useId();
  const privacyId = useId();
  const startersId = useId();
  const widgetRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const latestTurnRef = useRef<HTMLLIElement>(null);
  const focusOnOpen = useRef(false);
  const restoreLauncherFocus = useRef(false);
  const followReply = useRef(true);
  const revealFromStart = useRef(false);
  const [canJump, setCanJump] = useState(false);
  const [session, setSession] = useState(() => loadChatSession(identity));
  const { open, turns } = session;
  const [animateOpen, setAnimateOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [pendingReply, setPendingReply] = useState<PendingReply | null>(null);
  const [visibleReply, setVisibleReply] = useState('');
  const replies = useMemo(() => turns.map(turn => replyFor(turn.match)), [turns]);
  const lastTurn = turns.at(-1);
  const isReplying = pendingReply !== null;
  // Follow-ups stay on screen after every reply so the next question is one tap away.
  const latestSuggestions = replies.at(-1)?.suggestions;
  const followUps = latestSuggestions?.length ? latestSuggestions : CHATBOT_WELCOME.suggestions ?? [];

  function updateSession(next: ChatSession) {
    saveChatSession(next);
    setSession(next);
  }

  useLayoutEffect(() => {
    if (open && focusOnOpen.current) {
      focusOnOpen.current = false;
      focusChat(headingRef.current, inputRef.current);
    } else if (!open && restoreLauncherFocus.current) {
      restoreLauncherFocus.current = false;
      launcherRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

  useLayoutEffect(() => {
    const transcript = transcriptRef.current;
    if (!open || !transcript) return;
    const latestTurn = latestTurnRef.current;
    if (revealFromStart.current && latestTurn) {
      revealFromStart.current = false;
      const padding = Number.parseFloat(window.getComputedStyle(transcript).paddingBlockStart);
      transcript.scrollTop = latestTurn.offsetTop - padding;
    } else if (followReply.current) {
      transcript.scrollTop = lastTurn ? transcript.scrollHeight : 0;
    }
  }, [open, lastTurn?.id, visibleReply, isReplying]);

  useEffect(() => {
    if (!pendingReply || !open) return;

    const { text, startsAt, reveal } = pendingReply;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let previous = '';

    function complete() {
      setPendingReply(null);
      setVisibleReply('');
      setAnnouncement(text);
    }

    function renderFrame(now: number) {
      const prefix = reveal(Math.max(0, now - startsAt));
      if (prefix === text) {
        complete();
        return;
      }
      if (prefix !== previous) {
        previous = prefix;
        setVisibleReply(prefix);
      }
      frame = window.requestAnimationFrame(renderFrame);
    }

    if (motion.matches) {
      complete();
      return;
    }
    const wait = Math.max(0, startsAt - performance.now());
    const timer = window.setTimeout(() => renderFrame(performance.now()), wait);
    function onMotionChange(event: MediaQueryListEvent) {
      if (event.matches) complete();
    }
    motion.addEventListener('change', onMotionChange);

    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      motion.removeEventListener('change', onMotionChange);
    };
  }, [open, pendingReply]);

  useEffect(() => {
    const widget = widgetRef.current;
    const viewport = window.visualViewport;
    if (!open || !widget || !viewport) return;

    // On-screen keyboards can shrink the visual viewport without resizing the page.
    const updateViewport = () => {
      const bottomOffset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      widget.style.setProperty('--chat-viewport-height', `${viewport.height}px`);
      widget.style.setProperty('--chat-viewport-offset', `${bottomOffset}px`);
    };

    updateViewport();
    viewport.addEventListener('resize', updateViewport);
    viewport.addEventListener('scroll', updateViewport);
    return () => {
      viewport.removeEventListener('resize', updateViewport);
      viewport.removeEventListener('scroll', updateViewport);
      widget.style.removeProperty('--chat-viewport-height');
      widget.style.removeProperty('--chat-viewport-offset');
    };
  }, [open]);

  function minimize(restoreFocus = true) {
    restoreLauncherFocus.current = restoreFocus;
    updateSession({ ...session, open: false });
  }

  const minimizeFromOutside = useEffectEvent(() => minimize(false));

  useEffect(() => {
    if (!open) return;
    const widget = widgetRef.current;
    if (!widget) return;

    const onDocumentClick = (event: MouseEvent) => {
      if (!event.composedPath().includes(widget)) minimizeFromOutside();
    };

    document.addEventListener('click', onDocumentClick, true);
    return () => document.removeEventListener('click', onDocumentClick, true);
  }, [open]);

  function onWidgetKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (open && event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      minimize();
    }
  }

  function append(prompt: string, suggestion?: ChatbotIntentId) {
    const match = suggestion
      ? selectChatbotSuggestion(suggestion)
      : matchLandingChatbot(prompt, lastTurn?.match.context);
    const text = replyFor(match).text.join('\n\n');
    const instant = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    followReply.current = true;
    revealFromStart.current = instant;
    setCanJump(false);
    setVisibleReply('');
    const playback = instant ? null : createChatbotPlayback(text);
    setPendingReply(playback && { ...playback, startsAt: performance.now() + playback.delay });
    setAnnouncement(instant ? text : `${CHATBOT_BRAND} is typing.`);
    updateSession({ ...session, turns: [
      ...turns.slice(1 - MAX_CHAT_TURNS),
      { id: (lastTurn?.id ?? 0) + 1, prompt: match.omitVisitorMessage ? null : prompt, match },
    ] });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = draft.trim();
    if (!prompt || isReplying) return;
    append(prompt);
    setDraft('');
    inputRef.current?.focus({ preventScroll: true });
  }

  function selectSuggestion(intent: ChatbotIntentId) {
    append(CHATBOT_KNOWLEDGE[intent].question, intent);
    focusChat(headingRef.current, inputRef.current);
  }

  function reset() {
    setDraft('');
    setPendingReply(null);
    setVisibleReply('');
    setAnnouncement('Conversation cleared.');
    followReply.current = true;
    revealFromStart.current = false;
    setCanJump(false);
    updateSession({ ...session, turns: [] });
    focusChat(headingRef.current, inputRef.current);
  }

  function trackScroll() {
    const transcript = transcriptRef.current;
    if (!open || !transcript || !lastTurn) return;
    const nearEnd = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight <= 24;
    followReply.current = nearEnd;
    setCanJump(!nearEnd);
  }

  function jumpToLatest() {
    const transcript = transcriptRef.current;
    if (!transcript) return;
    followReply.current = true;
    setCanJump(false);
    transcript.scrollTop = transcript.scrollHeight;
    transcript.focus({ preventScroll: true });
  }

  return (
    <div ref={widgetRef} onKeyDown={onWidgetKeyDown} className="landing-chat">
      <button
        ref={launcherRef}
        type="button"
        aria-label={`Ask ${CHATBOT_BRAND}, open chat`}
        aria-expanded={open}
        aria-controls={panelId}
        hidden={open}
        onClick={() => {
          focusOnOpen.current = true;
          setAnimateOpen(true);
          updateSession({ ...session, open: true });
        }}
        className="landing-chat__launcher"
      >
        <span className="landing-chat__launcher-mark" aria-hidden="true"><span className="landing-chat__mark" /></span>
        <span className="landing-chat__launcher-label" aria-hidden="true"><span>{CHAT_NAME}</span></span>
      </button>

      <section
        id={panelId}
        aria-labelledby={titleId}
        hidden={!open}
        data-animate={animateOpen}
        className="landing-chat__panel"
      >
        <header className="landing-chat__header">
          <div className="landing-chat__identity">
            <span className="landing-chat__mark" aria-hidden="true" />
            <div>
              <h2 ref={headingRef} id={titleId} tabIndex={-1}>{CHAT_NAME}</h2>
              <p>Automated answers about the product</p>
            </div>
          </div>
          <div className="landing-chat__tools">
            <button
              type="button"
              aria-label="Reset chat"
              title="Reset chat"
              disabled={!draft && turns.length === 0}
              onClick={reset}
              className="landing-chat__tool"
            >
              <RotateCcw aria-hidden="true" size={18} />
            </button>
            <button
              type="button"
              aria-label="Minimize chat"
              title="Minimize chat"
              onClick={() => minimize()}
              className="landing-chat__tool"
            >
              <ChevronDown aria-hidden="true" size={20} />
            </button>
          </div>
        </header>

        <div className="landing-chat__body">
          <div
            ref={transcriptRef}
            tabIndex={0}
            role="region"
            aria-label="Chat conversation"
            onScroll={trackScroll}
            className="landing-chat__transcript"
          >
            {turns.length === 0 ? (
              <div className="landing-chat__start">
                <div className="landing-chat__welcome">
                  <span className="landing-chat__mark" aria-hidden="true" />
                  <h3>Get to know {CHATBOT_BRAND}</h3>
                  <p>{CHATBOT_WELCOME.text}</p>
                </div>
                <div role="group" aria-labelledby={startersId} className="landing-chat__starters">
                  <p id={startersId} className="landing-chat__starters-label">Suggested questions</p>
                  {CHATBOT_WELCOME.suggestions?.map(intent => {
                    const starter = STARTERS[intent];
                    return (
                      <button key={intent} type="button" onClick={() => selectSuggestion(intent)}>
                        <span className="landing-chat__starter-text">
                          <strong>{starter?.label ?? CHATBOT_KNOWLEDGE[intent].question}</strong>
                          {starter && <span>{starter.detail}</span>}
                        </span>
                        <ArrowRight size={16} aria-hidden="true" className="landing-chat__starter-arrow" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <ol role="list" className="landing-chat__turns">
                {turns.map((turn, index) => {
                  const reply = replies[index];
                  const writing = turn === lastTurn && isReplying;
                  const paragraphs = writing ? visibleReply.split('\n\n') : reply.text;
                  return (
                    <li key={turn.id} ref={turn === lastTurn ? latestTurnRef : undefined} className="landing-chat__turn">
                      {turn.prompt !== null && (
                        <p className="landing-chat__prompt">
                          <span className="sr-only">You: </span>
                          {turn.prompt}
                        </p>
                      )}
                      <div className="landing-chat__answer" aria-hidden={writing || undefined}>
                        <span className="landing-chat__rail" aria-hidden="true"><span className="landing-chat__mark" /></span>
                        <div className="landing-chat__answer-body">
                          <span className="sr-only">{CHATBOT_BRAND}: </span>
                          {writing && !visibleReply ? (
                            <p className="landing-chat__typing">
                              <span className="landing-chat__dots" aria-hidden="true"><i /><i /><i /></span>
                              <span>Typing</span>
                            </p>
                          ) : (
                            <div className="landing-chat__reply-text" data-writing={writing}>
                              {paragraphs.map((line, index) => <p key={index}>{line}</p>)}
                            </div>
                          )}
                          {!writing && (
                            <div className="landing-chat__actions">
                              {reply.links.map(id => (
                                <Link key={id} to={CHATBOT_LINKS[id].to}>
                                  {CHATBOT_LINKS[id].label}
                                  <ArrowRight aria-hidden="true" size={16} />
                                </Link>
                              ))}
                              <CopyReplyButton paragraphs={reply.text} />
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
          {canJump && (
            <button type="button" className="landing-chat__jump" onClick={jumpToLatest}>
              <ArrowDown size={16} aria-hidden="true" /> Latest reply
            </button>
          )}
        </div>

        {lastTurn && (
          <div key={lastTurn.id} role="group" aria-label="Suggested follow-ups" className="landing-chat__chips">
            {followUps.map(intent => {
              const topic = CHATBOT_KNOWLEDGE[intent];
              const label = topic.choice ?? topic.question;
              return (
                <button key={intent} type="button" title={label} disabled={isReplying} onClick={() => selectSuggestion(intent)}>
                  {label}
                </button>
              );
            })}
          </div>
        )}

        <div role="status" className="sr-only">{announcement}</div>

        <form onSubmit={submit} className="landing-chat__composer">
          <label htmlFor={questionId} className="sr-only">Your question</label>
          <div className="landing-chat__field">
            <input
              ref={inputRef}
              id={questionId}
              placeholder="Ask about Snyperr…"
              aria-describedby={privacyId}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={CHATBOT_INPUT_LIMIT}
              value={draft}
              onChange={event => setDraft(event.target.value.slice(0, CHATBOT_INPUT_LIMIT))}
            />
            <button type="submit" aria-label="Send" title="Send" disabled={!draft.trim() || isReplying} className="landing-chat__send">
              <ArrowUp aria-hidden="true" size={18} strokeWidth={2.25} />
            </button>
          </div>
          <p id={privacyId} className="landing-chat__privacy">
            Saved in this tab. Leave out passwords, codes and personal details.
          </p>
        </form>
      </section>
    </div>
  );
}
