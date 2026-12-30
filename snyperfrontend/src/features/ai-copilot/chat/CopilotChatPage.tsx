import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useBeforeUnload, useBlocker, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { useReducedMotion } from '../../../hooks/use-reduced-motion';
import { ArrowDown, ArrowUp, Calculator, ChevronDown, Copy, Ellipsis, Menu, PanelLeftClose, Plus, Square } from 'lucide-react';
import { cancelCopilotTurn, checkCopilotSupport, createCopilotChat, deleteCopilotChat, getCopilotChat, getCopilotChats, previewCopilotCarryover,
  getCopilotCredits, renameCopilotChat, reportCopilotReply, sendCopilotTurn, watchCopilotTurn, type Carryover, type CopilotTurn } from '../../../api/copilot';
import { Button } from '../../../components/workspace-ui/button';
import { DialogHeading, WorkspaceDialog } from '../../../components/workspace-ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../../components/workspace-ui/dropdown-menu';
import { CopilotDeleteDialog } from '../onboarding/CopilotProfileView';
import { CopilotMarkdown } from './CopilotMarkdown';
import { CopilotReplyBlocks, copyableReply } from './CopilotReplyBlocks';
import { CopilotAvatar } from './CopilotAvatar';
import { CopilotCalculators } from './CopilotUtilities';
import { useCopilotReplyCue, useCopilotReplyPlayback } from './useCopilotReplyPlayback';
import { marketDisplayCopy } from './copilot-display';
import './copilot-chat.css';

const prompts = ['Help me stick to my stop', 'Analyze BTC on the 4h chart', 'Help me size a trade'];
const dateLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const messageTime = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const creditsNumber = new Intl.NumberFormat();
const historyLabels = ['Today', 'Yesterday', 'Previous 7 days', 'Older'];
type ConversationMessage = Awaited<ReturnType<typeof getCopilotChat>>['messages'][number];
const statusCopy = {
  waiting: 'Thinking…', reasoning: 'Thinking it through…', compacting: 'Summarising earlier messages…',
  searching: 'Checking my notes…', using: 'Running the numbers…', working: 'Writing your reply…',
  retrying: 'Retrying…', reviewing: 'Reviewing your reply…',
} satisfies Record<CopilotTurn['phase'], string>;

function CurrentReply({ message, reveal, queryKey, disabled, onChoice, onSkip, onRichReplyReady, renderActions }: {
  message: ConversationMessage; reveal: boolean; queryKey: string[]; disabled: boolean; onChoice: (text: string) => void;
  onSkip: () => void; onRichReplyReady: (reply: HTMLElement) => void; renderActions: (showFull?: () => void) => ReactNode;
}) {
  const content = marketDisplayCopy(message.content);
  const playback = useCopilotReplyPlayback(content, reveal);
  const article = useRef<HTMLElement>(null);
  const settled = useRef(false);
  useLayoutEffect(() => {
    if (!reveal || playback.playing || settled.current || !article.current?.querySelector('.copilot-reply-blocks')) return;
    settled.current = true;
    onRichReplyReady(article.current);
  }, [onRichReplyReady, playback.playing, reveal]);
  return <>
    <article ref={article} className="copilot-message-assistant" aria-label="Anchor reply" aria-busy={playback.playing || undefined}>
      <span className="sr-only"><time dateTime={message.createdAt}>{messageTime.format(new Date(message.createdAt))}</time></span>
      <CopilotMarkdown content={content} headingLevel={2} visibleCount={playback.visibleCount} fadeFrom={playback.fadeFrom} />
      {!playback.playing && <CopilotReplyBlocks presentation={message.presentation} queryKey={queryKey} messageId={message.id}
        reveal={reveal} disabled={disabled} onChoice={onChoice} />}
    </article>
    {renderActions(playback.playing ? () => { onSkip(); playback.finish(); } : undefined)}
    {reveal && <span className="sr-only" role="status">{!playback.playing && 'New reply available.'}</span>}
  </>;
}

function groupedHistory(chats: Awaited<ReturnType<typeof getCopilotChats>>) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const week = new Date(today);
  week.setDate(today.getDate() - 7);
  const groups = historyLabels.map(label => ({ label, items: [] as typeof chats }));
  for (const chat of chats) {
    const updated = new Date(chat.updatedAt);
    const index = updated >= today ? 0 : updated >= yesterday ? 1 : updated >= week ? 2 : 3;
    groups[index]!.items.push(chat);
  }
  return groups.filter(group => group.items.length);
}

export function CopilotChatPage({ queryKey }: { queryKey: string[] }) {
  const [params, setParams] = useSearchParams();
  const chatId = params.get('chat');
  const client = useQueryClient();
  const listKey = [...queryKey, 'chats'];
  const list = useQuery({ queryKey: listKey, queryFn: ({ signal }) => getCopilotChats(signal), retry: false, gcTime: 0 });
  const wallet = useQuery({ queryKey: [...queryKey, 'credits'], queryFn: ({ signal }) => getCopilotCredits(signal), gcTime: 0 });
  const [pendingCarry, setPendingCarry] = useState<{ from: string; revision: string }>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(true);
  const [walletSlot, setWalletSlot] = useState<HTMLElement | null>(null);
  const [utility, setUtility] = useState<'wallet' | 'calculators'>();
  const [rowAction, setRowAction] = useState<{ id: string; title: string; action: 'rename' | 'delete' }>();
  const [rowBusy, setRowBusy] = useState(false);
  const [rowError, setRowError] = useState('');
  const layout = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  const identity = useRef({ id: chatId, key: 0 });
  if (identity.current.id !== chatId) identity.current = { id: chatId, key: identity.current.key + 1 };
  const pageKey = identity.current.key;
  useEffect(() => {
    mounted.current = true;
    setWalletSlot(document.getElementById('workspace-copilot-wallet'));
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    const shell = layout.current?.closest<HTMLElement>('.copilot-shell');
    if (!viewport || !shell) return;
    function update() {
      const editing = document.activeElement?.matches('.copilot-composer textarea');
      if (editing && viewport!.scale === 1 && viewport!.height < window.innerHeight) {
        shell!.style.setProperty('--copilot-viewport-height', Math.floor(viewport!.height) + 'px');
      } else {
        shell!.style.removeProperty('--copilot-viewport-height');
      }
    }
    viewport.addEventListener('resize', update);
    return () => {
      viewport.removeEventListener('resize', update);
      shell.style.removeProperty('--copilot-viewport-height');
    };
  }, []);

  async function newChat(carry?: { from: string; revision: string }) {
    setHistoryOpen(false);
    setPendingCarry(carry);
    if (chatId) setParams({ view: 'chat' });
  }

  const walletTrigger = <Button variant="ghost" className="copilot-credit-chip" data-low={wallet.data && wallet.data.available <= 10 ? '' : undefined} aria-label={wallet.data
    ? creditsNumber.format(wallet.data.available) + ' Co-pilot credits. Open wallet' : 'Open Co-pilot wallet'}
    onClick={() => { setUtility('wallet'); void wallet.refetch(); }}>
    {wallet.data ? <><strong>{creditsNumber.format(wallet.data.available)}</strong> credits</> : 'Credits'}
    <ChevronDown aria-hidden="true" />
  </Button>;

  const history = () => <>
      <header><Button variant="ghost" onClick={() => void newChat()}><Plus aria-hidden="true" /> New chat</Button></header>
      <div className="copilot-history-list">
        {list.isPending ? <p role="status">Loading history…</p> : list.isError ? <Button variant="outline" onClick={() => void list.refetch()}>Reload history</Button>
        : list.data.length === 0 ? <p>No conversations yet.</p> : <nav aria-label="Your chats">{groupedHistory(list.data).map(group => <div key={group.label}>
          <p className="copilot-history-label">{group.label}</p><ul>{group.items.map(chat => <li key={chat.id} className="copilot-history-row" data-active={chat.id === chatId}>
          <Link to={`?view=chat&chat=${chat.id}`} aria-current={chat.id === chatId ? 'page' : undefined} onClick={() => setHistoryOpen(false)} title={chat.title}>
            <span>{chat.title}</span><time className="sr-only" dateTime={chat.updatedAt}>{dateLabel.format(new Date(chat.updatedAt))}</time>
          </Link>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="copilot-history-menu" aria-label={`Options for ${chat.title}`}><Ellipsis aria-hidden="true" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent className="workspace-menu copilot-menu" align="end">
              <DropdownMenuItem onSelect={() => { setHistoryOpen(false); setRowError(''); setRowAction({ ...chat, action: 'rename' }); }}>Rename…</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { setHistoryOpen(false); setRowAction({ ...chat, action: 'delete' }); }}>Delete…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </li>)}</ul></div>)}</nav>}
      </div>
      <div className="copilot-utilities">
        <Button variant="ghost" type="button" onClick={() => { setHistoryOpen(false); setUtility('calculators'); }}><Calculator aria-hidden="true" />Calculators</Button>
      </div>
  </>;

  const panelControls = <>
    <Button variant="ghost" size="icon" className="copilot-rail-toggle" aria-label={railOpen ? 'Collapse conversations' : 'Expand conversations'}
      aria-expanded={railOpen} onClick={() => setRailOpen(value => !value)}>
      {railOpen ? <PanelLeftClose aria-hidden="true" /> : <Menu aria-hidden="true" />}
    </Button>
    <Button variant="ghost" size="icon" className="copilot-drawer-toggle" aria-label="Open conversations"
      aria-expanded={historyOpen} onClick={() => setHistoryOpen(true)}><Menu aria-hidden="true" /></Button>
    {!walletSlot && walletTrigger}
  </>;

  return <div className="copilot-chat-layout" data-rail-open={railOpen} ref={layout}>
    <link rel="preload" as="font" type="font/woff2" href="/fonts/copilot/newsreader-latin-normal.woff2" crossOrigin="anonymous" />
    {walletSlot && createPortal(walletTrigger, walletSlot)}
    {railOpen && <aside className="copilot-history" aria-label="Conversation history">{history()}</aside>}
    <Conversation key={identity.current.key} chatId={chatId} queryKey={queryKey} newChat={newChat} panelControls={panelControls}
      pendingCarry={chatId ? undefined : pendingCarry} creditRemaining={wallet.data?.available} openWallet={() => { setUtility('wallet'); void wallet.refetch(); }} onStarted={id => {
      if (!mounted.current || identity.current.key !== pageKey) return;
      identity.current.id = id;
      setPendingCarry(undefined);
      setParams({ view: 'chat', chat: id }, { replace: true });
      void client.invalidateQueries({ queryKey: listKey });
    }} onDeleted={() => {
      setParams({ view: 'chat' }, { replace: true }); void client.invalidateQueries({ queryKey: listKey });
    }} />
    <WorkspaceDialog open={rowAction?.action === 'rename'} busy={rowBusy} onOpenChange={open => { if (!open) setRowAction(undefined); }} className="copilot-dialog">
      <DialogHeading title="Rename conversation" busy={rowBusy} />
      <form className="copilot-chat-dialog-form" onSubmit={async event => {
        event.preventDefault();
        if (!rowAction?.title.trim()) { setRowError('Enter a conversation name.'); return; }
        setRowBusy(true); setRowError('');
        try { await renameCopilotChat(rowAction.id, rowAction.title.trim()); void client.invalidateQueries({ queryKey }); setRowAction(undefined); }
        catch (cause) { setRowError(cause instanceof Error ? cause.message : 'Could not rename the chat.'); }
        finally { setRowBusy(false); }
      }}>
        <label htmlFor="history-chat-name">Conversation name</label>
        <input id="history-chat-name" name="title" autoComplete="off" maxLength={80} data-dialog-initial="preferred" value={rowAction?.title ?? ''}
          onChange={event => setRowAction(current => current && { ...current, title: event.target.value })} />
        {rowError && <p className="copilot-error" role="status">{rowError}</p>}
        <div className="copilot-dialog-actions"><Button type="submit" loading={rowBusy}>Save name</Button></div>
      </form>
    </WorkspaceDialog>
    <CopilotDeleteDialog open={rowAction?.action === 'delete'} onOpenChange={open => { if (!open) setRowAction(undefined); }} title="Delete this conversation?"
      description="This removes the chat and its saved messages." remove={async () => {
        if (!rowAction) return;
        await deleteCopilotChat(rowAction.id);
        if (rowAction.id === chatId) setParams({ view: 'chat' }, { replace: true });
        void client.invalidateQueries({ queryKey: listKey });
      }} />
    <WorkspaceDialog open={historyOpen} onOpenChange={setHistoryOpen} placement="left" className="copilot-dialog copilot-history-drawer">
      <DialogHeading title="Conversations" />
      <div className="copilot-history-drawer-body">{history()}</div>
    </WorkspaceDialog>
    <WorkspaceDialog open={utility !== undefined} onOpenChange={open => { if (!open) setUtility(undefined); }} className="copilot-dialog copilot-utility-dialog">
      {utility === 'calculators' ? <CopilotCalculators />
        : <><DialogHeading title="Co-pilot credits" description="A completed coaching reply uses one credit." />
          <div className="copilot-credit-details">
            {wallet.data && <p><strong>{creditsNumber.format(wallet.data.available)}</strong> credits available</p>}
            {wallet.data?.includedExpiresAt && <p>Monthly credits reset on {new Date(wallet.data.includedExpiresAt).toLocaleDateString(undefined, { timeZone: 'UTC', dateStyle: 'medium' })} UTC.</p>}
            <p>Online recharge is currently unavailable. During the pilot, credits can be granted by an administrator.</p>
            {wallet.isError && <Button variant="outline" onClick={() => void wallet.refetch()}>Reload balance</Button>}
          </div></>}
    </WorkspaceDialog>
  </div>;
}

const emptyConversation: Awaited<ReturnType<typeof getCopilotChat>> = {
  id: '', title: 'New chat', turns: 0, tokens: 0, nearLimit: false, locked: false, activeTurnId: null, messages: [],
};

function Conversation({ chatId, queryKey, newChat, panelControls, onStarted, onDeleted, creditRemaining, openWallet, pendingCarry }: {
  chatId: string | null; queryKey: string[]; newChat: (carry?: { from: string; revision: string }) => Promise<void>;
  panelControls: ReactNode; onStarted: (id: string) => void; onDeleted: () => void;
  creditRemaining?: number; openWallet: () => void;
  pendingCarry?: { from: string; revision: string };
}) {
  const client = useQueryClient();
  const detailKey = [...queryKey, 'chat', chatId];
  const detail = useQuery({ queryKey: detailKey, queryFn: ({ signal }) => getCopilotChat(chatId!, signal), enabled: Boolean(chatId), retry: false, gcTime: 0 });
  const [draft, setDraft] = useState('');
  const [queued, setQueued] = useState<string>();
  const [latest, setLatest] = useState<CopilotTurn>();
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [notice, setNotice] = useState('');
  const [feedback, setFeedback] = useState('');
  const [careNotice, setCareNotice] = useState(false);
  const [error, setError] = useState('');
  const [reconnect, setReconnect] = useState(0);
  const [rename, setRename] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [removing, setRemoving] = useState(false);
  const [carry, setCarry] = useState<Carryover>();
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [report, setReport] = useState<string>();
  const [copied, setCopied] = useState<string>();
  const [jumpVisible, setJumpVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const [optimistic, setOptimistic] = useState<{ text: string; count: number }>();
  const newChatId = useRef<string | undefined>(undefined);
  const requestInFlight = useRef(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const lane = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const programmaticTop = useRef<number | null>(null);
  const pendingRequest = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const chat = detail.data ?? emptyConversation;
  const loaded = !chatId || Boolean(detail.data) || Boolean(optimistic);
  const activeTurn = queued ?? (latest && latest.id === chat.activeTurnId && !['working', 'queued'].includes(latest.state)
    ? undefined : chat.activeTurnId ?? undefined);
  const phase = activeTurn && latest?.id === activeTurn ? latest.phase : 'waiting';
  const replyCue = useCopilotReplyCue(latest?.reply ? marketDisplayCopy(latest.reply) : undefined, latest?.replyId ?? undefined);
  const reducedMotion = useReducedMotion();
  const messages = [...chat.messages];
  if (optimistic && messages.length <= optimistic.count) messages.push({ id: 'pending-message', role: 'user', content: optimistic.text, createdAt: new Date().toISOString() });
  if (latest?.replyId && latest.reply && !messages.some(message => message.id === latest.replyId)) {
    messages.push({ id: latest.replyId, role: 'assistant', content: latest.reply, createdAt: latest.updatedAt, presentation: latest.presentation });
  }
  const empty = messages.length === 0 && !activeTurn && !sending && !notice;
  const lastMessage = messages.at(-1);
  const currentReply = lastMessage?.role === 'assistant' && !notice ? lastMessage : undefined;
  const priorMessages = currentReply ? messages.slice(0, -1) : messages;
  const working = Boolean(activeTurn || sending);
  const orbPhase = replyCue.settling ? 'working' : activeTurn ? phase : sending ? pendingCarry ? 'carrying' : 'waiting' : 'idle';
  const blocked = useBlocker(({ currentLocation, nextLocation }) => Boolean(draft.trim()) && !sending
    && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));

  useBeforeUnload(event => {
    if (!draft.trim() || sending) return;
    event.preventDefault(); event.returnValue = '';
  });

  useLayoutEffect(() => {
    const node = transcript.current;
    const content = lane.current;
    if (!node || !content) return;
    const followContent = () => {
      if (!follow.current) return;
      const target = node.scrollHeight - node.clientHeight;
      if (Math.abs(target - node.scrollTop) > 1) {
        node.scrollTop = target;
        programmaticTop.current = node.scrollTop;
      }
    };
    const observer = new ResizeObserver(followContent);
    observer.observe(node);
    observer.observe(content);
    followContent();
    return () => observer.disconnect();
  }, [loaded]);

  useEffect(() => {
    if (optimistic && chat.messages.length > optimistic.count) setOptimistic(undefined);
  }, [chat.messages.length, optimistic]);

  useLayoutEffect(() => {
    const node = composer.current;
    if (!node || CSS.supports('field-sizing', 'content')) return;
    node.style.height = 'auto';
    node.style.height = node.scrollHeight + 'px';
  }, [draft, chat?.locked, loaded]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(undefined), 2_000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!activeTurn) return;
    const controller = new AbortController();
    void watchCopilotTurn(activeTurn, controller.signal, result => {
      setLatest(result);
      if (result.state === 'queued' || result.state === 'working') return;
      setQueued(undefined);
      void client.invalidateQueries({ queryKey: [...queryKey, 'chat', result.chatId] });
      void client.invalidateQueries({ queryKey: [...queryKey, 'chats'] });
      void client.invalidateQueries({ queryKey: ['copilot', ...queryKey.slice(1), 'credits'] });
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Reconnect to check your reply.');
    });
    return () => controller.abort();
  }, [activeTurn, chatId, client, reconnect, queryKey[1], queryKey[2]]);

  async function send(event?: FormEvent, retryOf?: string, suggestedPrompt?: string) {
    event?.preventDefault();
    const text = (suggestedPrompt ?? draft).trim();
    if (requestInFlight.current || sending || activeTurn || chat?.locked) return;
    if (!retryOf && !text) { setError('Enter a message to continue.'); composer.current?.focus(); return; }
    if (new TextEncoder().encode(text).length > 2_000) { setError('Shorten this message to continue.'); composer.current?.focus(); return; }
    requestInFlight.current = true;
    setSending(true); setError(''); setNotice(''); setFeedback(''); setCareNotice(false); setLatest(undefined);
    if (!retryOf) setOptimistic({ text, count: chat.messages.length });
    follow.current = true;
    setJumpVisible(false);
    try {
      if (!retryOf && (!chatId || creditRemaining === 0)) {
        const scopedChatId = chatId ?? newChatId.current;
        const { notice: support, chatId: supportChatId } = await checkCopilotSupport(text, scopedChatId, !scopedChatId && !pendingCarry);
        if (supportChatId) newChatId.current = supportChatId;
        if (support) {
          setNotice(support.text); setCareNotice(support.severity === 'care'); setOptimistic(undefined); setDraft(''); return;
        }
        if (creditRemaining === 0) { setOptimistic(undefined); setError('Your available credits have been used. You can still ask for urgent support.'); return; }
      }
      const fingerprint = retryOf ? `retry:${retryOf}` : `send:${text}`;
      if (pendingRequest.current?.fingerprint !== fingerprint) pendingRequest.current = { fingerprint, key: crypto.randomUUID() };
      const requestKey = pendingRequest.current.key;
      const id = chatId ?? newChatId.current ?? (await createCopilotChat(pendingCarry)).id;
      newChatId.current = id;
      const result = await sendCopilotTurn(id, retryOf ? { requestKey, retryOf } : { requestKey, text });
      pendingRequest.current = undefined;
      if ('type' in result) { setNotice(result.text); setCareNotice(result.severity === 'care'); setOptimistic(undefined); }
      else {
        follow.current = true;
        setJumpVisible(false);
        setQueued(result.turnId);
        if (!chatId) onStarted(id);
        void client.invalidateQueries({ queryKey: [...queryKey, 'chat', id] });
        void client.invalidateQueries({ queryKey: [...queryKey, 'chats'] });
        void client.invalidateQueries({ queryKey: [...queryKey, 'credits'] });
      }
      if (!retryOf && !suggestedPrompt) setDraft('');
    } catch (cause) {
      setOptimistic(undefined);
      setError(cause instanceof Error ? cause.message : 'Could not send the message.');
    } finally { requestInFlight.current = false; setSending(false); }
  }

  async function stop() {
    if (!activeTurn || stopping) return;
    setStopping(true);
    try { await cancelCopilotTurn(activeTurn); setReconnect(value => value + 1); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not stop the reply.'); }
    finally { setStopping(false); }
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (!chatId || !renameValue.trim()) { setDialogError('Enter a conversation name.'); return; }
    setDialogBusy(true); setDialogError('');
    try {
      await renameCopilotChat(chatId, renameValue.trim());
      void client.invalidateQueries({ queryKey }); setRename(false);
    } catch (cause) { setDialogError(cause instanceof Error ? cause.message : 'Could not rename the chat.'); }
    finally { setDialogBusy(false); }
  }

  async function showCarryover() {
    if (!chatId) return;
    setError('');
    try { setCarry(await previewCopilotCarryover(chatId)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not prepare a summary.'); }
  }

  function startRename() {
    if (!chatId) return;
    setRenameValue(chat.title);
    setDialogError('');
    setRename(true);
  }

  const header = <header className="copilot-thread-head">
      <div className="copilot-thread-identity">
        {panelControls}
        <div className="copilot-thread-title">
          <h1>{chatId && detail.data ? <button type="button" onClick={startRename} title="Rename conversation">{chat.title}</button> : 'Anchor'}</h1>
        </div>
      </div>
      {chatId && detail.data && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label="Conversation options"><Ellipsis aria-hidden="true" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="workspace-menu copilot-menu">
          <DropdownMenuItem onSelect={startRename}>Rename…</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setRemoving(true)}>Delete…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
    </header>;

  if (!loaded) return <section className="copilot-thread">{header}
    <div className="copilot-empty-body">{detail.isError
      ? <><p role="status">This conversation couldn’t load.</p><Button onClick={() => void detail.refetch()}>Try again</Button></>
      : <p role="status">Loading conversation…</p>}</div>
  </section>;

  function showFullReply() {
    follow.current = false;
    transcript.current?.focus({ preventScroll: true });
    replyCue.finish();
    requestAnimationFrame(() => {
      const node = transcript.current;
      if (!node) return;
      follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
      setJumpVisible(!follow.current);
    });
  }

  function showRichReplyFromStart(reply: HTMLElement) {
    const node = transcript.current;
    if (!node || !follow.current) return;
    const visible = node.getBoundingClientRect();
    const content = reply.getBoundingClientRect();
    const top = Math.max(0, node.scrollTop + content.top - visible.top - 12);
    if (content.height < visible.height || node.scrollHeight - node.clientHeight - top < 48) return;
    follow.current = false;
    node.scrollTop = top;
    programmaticTop.current = node.scrollTop;
    setJumpVisible(true);
  }

  async function copyMessage(message: ConversationMessage) {
    try {
      await navigator.clipboard.writeText(copyableReply(message.content, message.presentation));
      setCopied(message.id);
    } catch { setFeedback('Copy failed. You can still select and copy the reply.'); }
  }

  const replyActions = (message: ConversationMessage, showFull?: () => void) => <div className="copilot-reply-actions">
    <Button variant="ghost" type="button" aria-label={showFull ? undefined : `Copy reply at ${messageTime.format(new Date(message.createdAt))}`}
      onClick={showFull ?? (() => void copyMessage(message))}>{showFull ? 'Show full reply' : <><Copy aria-hidden="true" />Copy</>}</Button>
    {!showFull && <>
      <Button variant="ghost" type="button" aria-label={`Report reply at ${messageTime.format(new Date(message.createdAt))}`}
        onClick={() => { setDialogError(''); setReport(message.id); }}>Report…</Button>
      {copied === message.id && <span role="status">Copied</span>}
    </>}
  </div>;

  return <section className="copilot-thread" data-empty={empty} aria-label="Co-pilot conversation" onKeyDown={event => {
    if (event.key === 'Escape' && activeTurn && event.target === composer.current) { event.preventDefault(); void stop(); }
  }}>
    {header}
    <div className="copilot-thread-body">
    <div className="copilot-transcript-wrap">
      <div className="copilot-transcript" role="log" aria-label="Conversation" aria-live="off" ref={transcript}
        tabIndex={messages.length ? 0 : undefined} onWheel={event => {
          if (event.deltaY < 0) { follow.current = false; setJumpVisible(true); }
        }} onScroll={event => {
          const node = event.currentTarget;
          if (programmaticTop.current !== null && Math.abs(node.scrollTop - programmaticTop.current) < 2) return;
          programmaticTop.current = null;
          follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
          setJumpVisible(!follow.current);
        }}>
        <div className="copilot-lane" ref={lane}>
        {priorMessages.length > 0 && <ol className="copilot-messages">{priorMessages.map(message => {
          const isAssistant = message.role === 'assistant';
          const time = messageTime.format(new Date(message.createdAt));
          return <li key={message.id} className={`copilot-message-${message.role}`}>
            <span className="sr-only">{isAssistant ? 'Anchor' : 'You'}, <time dateTime={message.createdAt}>{time}</time></span>
            {isAssistant ? <CopilotMarkdown content={marketDisplayCopy(message.content)} headingLevel={2} />
              : <p className="copilot-user-bubble" title={time}>{message.content}</p>}
            {isAssistant && <CopilotReplyBlocks presentation={message.presentation} queryKey={queryKey} messageId={message.id}
              disabled={working || chat.locked} onChoice={text => void send(undefined, undefined, text)} />}
            {isAssistant && replyActions(message)}
          </li>;
        })}</ol>}
        <div className="copilot-anchor-reply" data-empty={empty} data-has-reply={Boolean(currentReply)}>
          <motion.div className="copilot-orb-position" layout={!reducedMotion && !replyCue.settling} transition={{ layout: { duration: .35, ease: [.23, 1, .32, 1] } }}>
            <CopilotAvatar phase={orbPhase} size={empty ? 112 : 40} focused={empty && focused} streamingRate={replyCue.settling ? replyCue.rate : 0} />
          </motion.div>
          {empty ? <h2>What’s on your mind about your trading?</h2> : <div className="copilot-current-content">
            {currentReply && <CurrentReply key={currentReply.id} message={currentReply} reveal={latest?.replyId === currentReply.id && latest.state === 'replied'}
              queryKey={queryKey} disabled={working || chat.locked} onChoice={text => void send(undefined, undefined, text)} onSkip={showFullReply}
              onRichReplyReady={showRichReplyFromStart}
              renderActions={finish => replyActions(currentReply, finish)} />}
            {notice && <p className="copilot-notice" role="status">{notice}</p>}
            {working && <span key={orbPhase} className="copilot-anchor-status" role="status">{orbPhase === 'carrying' ? 'Carrying key points forward…' : statusCopy[orbPhase as CopilotTurn['phase']]}</span>}
          </div>}
        </div>
        </div>
      </div>
    </div>
      {!empty && <div className="copilot-jump-slot">{jumpVisible && <Button type="button" size="icon" className="copilot-jump-latest" variant="outline" aria-label="Jump to latest" title="Jump to latest" onClick={() => {
        follow.current = true;
        setJumpVisible(false);
        if (transcript.current) {
          transcript.current.focus({ preventScroll: true });
          transcript.current.scrollTop = transcript.current.scrollHeight;
          programmaticTop.current = transcript.current.scrollTop;
        }
      }}><ArrowDown aria-hidden="true" /></Button>}</div>}
    {chat.nearLimit && <div className="copilot-thread-banner" role="status">
      <p>{chat.locked ? 'This conversation has reached its limit.' : 'This conversation is getting long.'}</p>
      <Button type="button" variant="outline" onClick={() => void showCarryover()}>Start a new chat…</Button>
    </div>}
    {creditRemaining === 0 && !careNotice && latest?.state !== 'care' && !working && <div className="copilot-thread-banner copilot-credit-warning">
      <p>No credits remaining. Urgent support is still available.</p><Button variant="outline" onClick={openWallet}>View credits</Button>
    </div>}
    <div className="copilot-reply-status" role="status">{!working && (latest?.state === 'failed' ? 'The reply couldn’t be completed.'
        : latest?.state === 'stopped' ? 'Reply stopped.' : feedback)}</div>
    {error && <div className="copilot-reply-status"><p className="copilot-error" role="status">{error}</p>
      {activeTurn && <Button variant="outline" onClick={() => { setError(''); setReconnect(value => value + 1); }}>Reconnect</Button>}</div>}
    {!activeTurn && (latest?.state === 'failed' || latest?.state === 'stopped') && !chat.locked && <div className="copilot-reply-status">
      <Button variant="outline" loading={sending} onClick={() => void send(undefined, latest.id)}>Retry reply</Button>
    </div>}
    {!chat.locked && <motion.form layout={!reducedMotion && !replyCue.settling} transition={{ layout: { duration: .35, ease: [.23, 1, .32, 1] } }} className="copilot-composer" onSubmit={send} noValidate>
      <textarea aria-label="Message Anchor" name="message" autoComplete="off" ref={composer} value={draft} maxLength={2000} rows={1}
        placeholder="Message Anchor" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && (!event.shiftKey || event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }} />
      {activeTurn ? <Button type="button" size="icon" variant="outline" loading={stopping} aria-label="Stop reply" title="Stop reply"
        onClick={() => void stop()}><Square aria-hidden="true" /></Button>
        : <Button type="submit" size="icon" loading={sending} aria-label="Send" title="Send · 1 credit per completed reply"><ArrowUp aria-hidden="true" /></Button>}
    </motion.form>}
    {empty && <div className="copilot-starters" aria-label="Suggested prompts">
      {prompts.map(prompt => <Button variant="outline" key={prompt} onClick={() => { setDraft(prompt); composer.current?.focus(); }}>{prompt}</Button>)}
    </div>}
    {!chat.locked && <p className="copilot-composer-note">Anchor is an AI mentor. Trading education, not financial advice.</p>}
    </div>
    <CopilotDeleteDialog open={removing} onOpenChange={setRemoving} title="Delete this conversation?"
      description="This removes the chat and its saved messages." remove={async () => { if (chatId) { await deleteCopilotChat(chatId); onDeleted(); } }} />
    <WorkspaceDialog open={Boolean(report)} busy={dialogBusy} onOpenChange={open => { if (!open) setReport(undefined); }} className="copilot-dialog">
      <DialogHeading title="Share this reply for review?" busy={dialogBusy}
        description="Authorized staff can read the excerpt below for seven days." />
      <blockquote className="copilot-carryover">{Array.from(chat.messages.find(message => message.id === report)?.content ?? '').slice(0, 1000).join('')}</blockquote>
      {dialogError && <p className="copilot-error" role="status">{dialogError}</p>}
      <div className="copilot-dialog-actions">
        <Button variant="outline" disabled={dialogBusy} onClick={() => setReport(undefined)}>Cancel</Button>
        <Button loading={dialogBusy} onClick={async () => {
          if (!report) return;
          setDialogBusy(true); setDialogError('');
          try { await reportCopilotReply(report); setReport(undefined); setFeedback('Reply shared for review.'); }
          catch (cause) { setDialogError(cause instanceof Error ? cause.message : 'The report could not be saved.'); }
          finally { setDialogBusy(false); }
        }}>Share reply</Button>
      </div>
    </WorkspaceDialog>
    <WorkspaceDialog open={rename} onOpenChange={setRename} busy={dialogBusy} className="copilot-dialog">
      <DialogHeading title="Rename conversation" busy={dialogBusy} />
      <form className="copilot-chat-dialog-form" onSubmit={saveName}>
        <label htmlFor="copilot-chat-name">Conversation name</label><input id="copilot-chat-name" name="title" maxLength={80}
          autoComplete="off" data-dialog-initial="preferred" value={renameValue} onChange={event => setRenameValue(event.target.value)} />
        {dialogError && <p role="status" className="copilot-error">{dialogError}</p>}
        <div className="copilot-dialog-actions"><Button type="submit" loading={dialogBusy}>Save name</Button></div>
      </form>
    </WorkspaceDialog>
    <WorkspaceDialog open={carry !== undefined} onOpenChange={open => { if (!open) setCarry(undefined); }} className="copilot-dialog">
      <DialogHeading title="Start a new conversation" description="Choose whether to bring a short summary from this chat." />
      {carry?.summary && <div className="copilot-carryover"><CopilotMarkdown content={carry.summary} /></div>}
      <div className="copilot-dialog-actions">
        <Button variant="outline" type="button" onClick={() => { setCarry(undefined); void newChat(); }}>Start fresh</Button>
        {carry?.summary && chatId && <Button type="button" onClick={() => { setCarry(undefined); void newChat({ from: chatId, revision: carry.revision }); }}>Bring this summary</Button>}
      </div>
    </WorkspaceDialog>
    <WorkspaceDialog open={blocked.state === 'blocked'} onOpenChange={open => { if (!open) blocked.reset?.(); }} className="copilot-dialog">
      <DialogHeading title="Leave this message?" description="Your unsent text will be lost if you leave." />
      <div className="copilot-dialog-actions"><Button variant="outline" onClick={() => blocked.reset?.()}>Keep writing</Button>
        <Button variant="destructive" onClick={() => blocked.proceed?.()}>Discard message</Button></div>
    </WorkspaceDialog>
  </section>;
}
