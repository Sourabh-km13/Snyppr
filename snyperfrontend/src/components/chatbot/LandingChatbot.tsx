import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowRight, ChevronDown, MessageCircle, RotateCcw, Send } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../state/useAuthStore';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import {
  CHATBOT_ACCOUNT_GUIDANCE,
  CHATBOT_BRAND,
  CHATBOT_CLARIFICATIONS,
  CHATBOT_FALLBACK,
  CHATBOT_KNOWLEDGE,
  CHATBOT_LINKS,
  CHATBOT_UNSUPPORTED,
  CHATBOT_WELCOME,
  type ChatbotIntentId,
  type ChatbotLinkId,
} from './landingChatbot.knowledge';
import { CHATBOT_INPUT_LIMIT, matchLandingChatbot, selectChatbotSuggestion, type ChatbotMatch } from './landingChatbot.matcher';

const MAX_TURNS = 20;
const CHAT_NAME = `${CHATBOT_BRAND} chat`;
const BUTTON_MOTION = 'motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:active:scale-100';
const FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)]';

interface ChatTurn {
  id: number;
  prompt: string | null;
  match: ChatbotMatch;
}

function replyFor(match: ChatbotMatch) {
  const replies = [
    ...match.intents?.map(id => CHATBOT_KNOWLEDGE[id]) ?? [],
    ...match.declines?.flatMap(({ reason, selfService }) => selfService
      ? [CHATBOT_UNSUPPORTED[reason], CHATBOT_KNOWLEDGE[CHATBOT_ACCOUNT_GUIDANCE[selfService]]]
      : [CHATBOT_UNSUPPORTED[reason]]) ?? [],
  ];
  if (!replies.length && !match.clarification) replies.push(CHATBOT_FALLBACK);

  const text = [...new Set(replies.map(reply => reply.text))];
  if (match.clarification) text.push(CHATBOT_CLARIFICATIONS[match.clarification.prompt]);
  const links = new Set<ChatbotLinkId>(replies.flatMap(reply => reply.links ?? []));
  if (match.resetCodeConfirmed && match.intents?.includes('reset_code_entry')) links.add('reset_form');

  const suggestions = match.clarification
    ? match.clarification.options ?? []
    : [...new Set(replies.flatMap(reply => reply.suggestions ?? []))].slice(0, 3);
  return { text, links: [...links], suggestions };
}

function focusChat(heading: HTMLHeadingElement | null, input: HTMLInputElement | null) {
  const smallOrTouch = window.matchMedia('(max-width: 639px), (pointer: coarse)').matches;
  (smallOrTouch ? heading : input)?.focus({ preventScroll: true });
}

export function LandingChatbot() {
  const identity = useAuthStore(state => {
    const visitor = state.currentUser ? `account:${state.currentUser.id}` : 'guest';
    return state.isLoading ? `signing-in:${visitor}` : visitor;
  });

  // Remount before a different identity can render the earlier session's chat.
  return <ChatbotSession key={identity} />;
}

function ChatbotSession() {
  const panelId = useId();
  const titleId = useId();
  const privacyId = useId();
  const widgetRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [wasReset, setWasReset] = useState(false);
  const lastTurn = turns.at(-1);
  const latestReply = lastTurn ? replyFor(lastTurn.match) : undefined;

  useEffect(() => {
    if (open) focusChat(headingRef.current, inputRef.current);
  }, [open]);

  useEffect(() => {
    const transcript = transcriptRef.current;
    if (open && transcript) transcript.scrollTop = transcript.scrollHeight;
  }, [open, turns]);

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

  function minimize() {
    setOpen(false);
    launcherRef.current?.focus({ preventScroll: true });
  }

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
    const visiblePrompt = match.omitVisitorMessage ? null : prompt;
    setWasReset(false);
    setTurns(previous => [
      ...previous.slice(1 - MAX_TURNS),
      { id: (previous.at(-1)?.id ?? 0) + 1, prompt: visiblePrompt, match },
    ]);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = draft.trim();
    if (!prompt) return;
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
    setTurns([]);
    setWasReset(true);
    focusChat(headingRef.current, inputRef.current);
  }

  return (
    <div
      ref={widgetRef}
      onKeyDown={onWidgetKeyDown}
      className="pointer-events-none fixed inset-x-3 z-50 flex flex-col-reverse items-end gap-2 sm:left-auto sm:right-6"
      style={{ bottom: 'calc(max(0.75rem, env(safe-area-inset-bottom)) + var(--chat-viewport-offset, 0px))' }}
    >
      <button
        ref={launcherRef}
        type="button"
        aria-label={`${open ? 'Minimize' : 'Open'} ${CHAT_NAME}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={open ? minimize : () => setOpen(true)}
        className={`pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--brand-primary)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-primary)] shadow-lg shadow-[var(--brand-glow)] hover:bg-[var(--bg-surface-elevated)] ${FOCUS_RING}`}
      >
        {open ? <ChevronDown aria-hidden="true" size={18} /> : <MessageCircle aria-hidden="true" size={18} />}
        {CHAT_NAME}
      </button>

      <section
        id={panelId}
        aria-labelledby={titleId}
        hidden={!open}
        className={`pointer-events-auto w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xl sm:w-96 ${open ? 'flex' : 'hidden'}`}
        style={{ height: 'min(35rem, calc(var(--chat-viewport-height, 100dvh) - 4.75rem))' }}
      >
        <header className="flex shrink-0 items-center justify-between gap-1 border-b border-[var(--border-subtle)] px-3 py-1">
          <h2 ref={headingRef} id={titleId} tabIndex={-1} className={`min-w-0 text-base font-semibold ${FOCUS_RING}`}>
            {CHAT_NAME}
          </h2>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="Reset chat"
              title="Reset chat"
              disabled={!draft && turns.length === 0}
              onClick={reset}
              className={`grid size-11 place-items-center rounded-lg hover:bg-[var(--bg-secondary)] disabled:opacity-40 ${FOCUS_RING}`}
            >
              <RotateCcw aria-hidden="true" size={18} />
            </button>
            <button
              type="button"
              aria-label="Minimize chat"
              title="Minimize chat"
              onClick={minimize}
              className={`grid size-11 place-items-center rounded-lg hover:bg-[var(--bg-secondary)] ${FOCUS_RING}`}
            >
              <ChevronDown aria-hidden="true" size={20} />
            </button>
          </div>
        </header>

        <div
          ref={transcriptRef}
          tabIndex={0}
          role="region"
          aria-label="Chat conversation"
          className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 ${FOCUS_RING} focus-visible:-outline-offset-2`}
        >
          {turns.length === 0 && (
            <p className="max-w-[90%] rounded-2xl bg-[var(--bg-secondary)] px-3 py-2.5 text-sm">
              {CHATBOT_WELCOME.text}
            </p>
          )}
          {turns.length > 0 && (
            <ol className="space-y-3">
              {turns.map(turn => {
                const reply = replyFor(turn.match);
                return (
                  <li key={turn.id} className="flex flex-col gap-2 text-sm">
                    {turn.prompt !== null && (
                      <p className="max-w-[90%] self-end rounded-2xl border border-[var(--border-glass)] bg-[var(--brand-glow)] px-3 py-2.5 [overflow-wrap:anywhere]">
                        <span className="sr-only">You: </span>
                        {turn.prompt}
                      </p>
                    )}
                    <div className="max-w-[90%] self-start rounded-2xl bg-[var(--bg-secondary)] px-3 py-2.5 [overflow-wrap:anywhere]">
                      <span className="sr-only">{CHATBOT_BRAND}: </span>
                      {reply.text.map(line => <p key={line} className="mb-1 last:mb-0">{line}</p>)}
                      {reply.links.map(id => (
                        <Link
                          key={id}
                          to={CHATBOT_LINKS[id].to}
                          className={`mt-1 inline-flex min-h-8 items-center gap-1.5 rounded font-semibold underline underline-offset-2 ${FOCUS_RING}`}
                        >
                          {CHATBOT_LINKS[id].label}
                          <ArrowRight aria-hidden="true" size={14} />
                        </Link>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          <div role="group" aria-label="Suggested questions" className="mt-3 flex flex-wrap gap-1.5">
              {(latestReply?.suggestions ?? CHATBOT_WELCOME.suggestions ?? []).map(intent => (
              <Button
                key={intent}
                type="button"
                variant="secondary"
                size="sm"
                className={`min-h-10 max-w-full text-left ${BUTTON_MOTION}`}
                onClick={() => selectSuggestion(intent)}
              >
                {(lastTurn?.match.clarification && CHATBOT_KNOWLEDGE[intent].choice) || CHATBOT_KNOWLEDGE[intent].question}
              </Button>
            ))}
          </div>
        </div>

        <div role="status" className="sr-only">
          {wasReset ? 'Conversation cleared.' : lastTurn && latestReply && <span key={lastTurn.id}>{latestReply.text.join(' ')}</span>}
        </div>

        <form onSubmit={submit} className="shrink-0 space-y-1.5 border-t border-[var(--border-subtle)] px-3 py-2">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Input
                ref={inputRef}
                label="Your question"
                aria-describedby={privacyId}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={CHATBOT_INPUT_LIMIT}
                value={draft}
                onChange={event => setDraft(event.target.value.slice(0, CHATBOT_INPUT_LIMIT))}
                className={`min-h-11 ${BUTTON_MOTION}`}
              />
            </div>
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              className={`min-h-11 ${BUTTON_MOTION}`}
              disabled={!draft.trim()}
              rightIcon={<Send aria-hidden="true" size={15} />}
            >
              Send
            </Button>
          </div>
          <p id={privacyId} className="text-xs text-[var(--text-secondary)]">
            Messages stay in this chat. Leave out passwords, codes and personal details.
          </p>
        </form>
      </section>
    </div>
  );
}
