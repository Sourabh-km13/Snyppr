import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Bell, Bookmark, CalendarDays, CandlestickChart, ChartNoAxesCombined, CreditCard, FileText, House, LifeBuoy, MessagesSquare, Newspaper, Search, Settings2, UserRound, UsersRound, X } from 'lucide-react';
import { useUIStore } from '../../state/useUIStore';
import { Button } from '@/components/workspace-ui/button';
import { quickSearchPages, searchPages } from './searchPages';

const icons = {
  '/': House, '/dashboard': CandlestickChart, '/performance': ChartNoAxesCombined,
  '/ai-copilot': MessagesSquare, '/watchlist': Bookmark, '/calendar': CalendarDays,
  '/news': Newspaper, '/traders': UsersRound, '/subscriptions': CreditCard,
  '/profile': UserRound, '/settings': Settings2, '/notifications': Bell, '/contact': LifeBuoy,
};

export function GlobalSearchModal() {
  const open = useUIStore(state => state.globalSearchOpen);
  const setOpen = useUIStore(state => state.setGlobalSearchOpen);
  const [query, setQuery] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const resultList = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const navigate = useNavigate();
  const q = query.trim();
  const suggestions = q.length < 2;
  const matches = suggestions ? quickSearchPages() : searchPages(q);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      el.showModal();
      input.current?.focus({ preventScroll: true });
    } else if (!open && el.open) el.close();
    if (!open) return;
    // The chart SDK also listens for Escape. A top-layer dialog owns that
    // keystroke while it is open, including when a search result has focus.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !el.open) return;
      event.preventDefault(); event.stopPropagation();
      el.close(); setOpen(false); setQuery('');
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [open, setOpen]);

  function close() {
    dialog.current?.close();
    setOpen(false);
    setQuery('');
  }
  function select(path: string) {
    close();
    void navigate(path);
  }
  function focusResult(index: number) {
    const links = resultList.current?.querySelectorAll<HTMLAnchorElement>('a');
    if (!links?.length) return;
    if (index < 0) input.current?.focus();
    else links[Math.min(index, links.length - 1)]?.focus();
  }

  return <dialog ref={dialog} className="workspace-search-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close(); }} onClose={() => { setOpen(false); setQuery(''); if (returnFocus.current?.isConnected && returnFocus.current.getClientRects().length) returnFocus.current.focus({ preventScroll: true }); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="workspace-search-content">
      <header className="workspace-dialog-heading">
        <div><h2 id={titleId}>Search workspace</h2><p>Jump to a page or tool.</p></div>
        <Button type="button" variant="ghost" size="icon" className="workspace-dialog-close" aria-label="Close workspace search" onClick={close}><X size={19} strokeWidth={1.8} aria-hidden="true" /></Button>
      </header>
      <div className="workspace-search-field">
        <Search size={19} strokeWidth={1.8} aria-hidden="true" />
        <label className="sr-only" htmlFor={titleId + '-input'}>Search pages</label>
        <input id={titleId + '-input'} ref={input} type="search" name="workspace-search" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search pages" onKeyDown={event => {
          if (event.key === 'ArrowDown' && matches.length) { event.preventDefault(); focusResult(0); }
          if (event.key === 'Enter' && matches[0] && !suggestions) { event.preventDefault(); select(matches[0].path); }
        }} />
        {query && <Button variant="ghost" size="icon" type="button" aria-label="Clear search" className="workspace-search-clear" onClick={() => { setQuery(''); input.current?.focus(); }}><X size={16} aria-hidden="true" /></Button>}
      </div>
      <div className="workspace-search-results" ref={resultList}>
        <div className="workspace-search-results-heading"><span>{suggestions ? 'Quick access' : 'Pages'}</span>{!suggestions && <span role="status">{matches.length} {matches.length === 1 ? 'result' : 'results'}</span>}</div>
        {q.length === 1 && <p className="workspace-search-hint">Type one more character to filter pages.</p>}
        {matches.map((page, index) => {
          const Icon = icons[page.path as keyof typeof icons] ?? FileText;
          return <Link key={page.path} to={page.path} className="workspace-search-result" onClick={event => {
            if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) close();
          }} onKeyDown={event => {
            if (event.key === 'ArrowDown') { event.preventDefault(); focusResult(index + 1); }
            if (event.key === 'ArrowUp') { event.preventDefault(); focusResult(index - 1); }
          }}><Icon size={19} strokeWidth={1.7} aria-hidden="true" /><span>{page.label}</span><ArrowUpRight size={16} strokeWidth={1.7} aria-hidden="true" /></Link>;
        })}
        {!matches.length && <div className="workspace-search-empty" role="status"><strong>No pages found</strong><p>Try a different name or keyword.</p><Button variant="ghost" type="button" onClick={() => { setQuery(''); input.current?.focus(); }}>Clear search</Button></div>}
      </div>
      <footer className="workspace-search-footer"><span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>Enter</kbd> Open</span><span><kbd>Esc</kbd> Close</span></footer>
    </div>
  </dialog>;
}
