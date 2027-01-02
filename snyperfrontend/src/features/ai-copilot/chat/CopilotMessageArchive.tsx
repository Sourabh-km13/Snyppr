import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { getCopilotChat } from '../../../api/copilot';
import { Button } from '../../../components/workspace-ui/button';
import { DialogHeading, WorkspaceDialog } from '../../../components/workspace-ui/dialog';
import { CopilotMarkdown } from './CopilotMarkdown';
import { CopilotReplyBlocks } from './CopilotReplyBlocks';
import { marketDisplayCopy } from './copilot-display';

export const historyCursorParam = 'before';
const messageDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function CopilotMessageArchive({ chatId, queryKey, returnFocus }: {
  chatId: string; queryKey: string[]; returnFocus: RefObject<HTMLAnchorElement | null>;
}) {
  const [params, setParams] = useSearchParams();
  const cursor = params.get(historyCursorParam);
  const page = useQuery({ queryKey: [...queryKey, 'chat', chatId, 'archive', cursor], enabled: Boolean(cursor), retry: false, gcTime: 0,
    queryFn: ({ signal }) => getCopilotChat(chatId, signal, cursor ?? undefined) });
  const history = useRef<HTMLDivElement>(null);
  const latest = new URLSearchParams(params);
  latest.delete(historyCursorParam);
  const older = new URLSearchParams(latest);
  if (page.data?.olderCursor) older.set(historyCursorParam, page.data.olderCursor);

  useLayoutEffect(() => {
    if (history.current) history.current.scrollTop = 0;
  }, [cursor]);

  return <WorkspaceDialog open={Boolean(cursor)} returnFocus={returnFocus} className="copilot-dialog copilot-message-archive"
    onOpenChange={open => { if (!open) setParams(latest, { replace: true, preventScrollReset: true }); }}>
    <DialogHeading key={cursor} title="Earlier messages" focusOnMount />
    <div className="copilot-archive-scroll" ref={history} role="region" aria-label="Archived messages" tabIndex={0}
      aria-busy={page.isPending} data-page-cursor={cursor}>
      {page.isPending ? <p role="status">Loading earlier messages…</p>
        : page.isError ? <div role="status"><p>These messages couldn’t load.</p><Button variant="outline" onClick={() => void page.refetch()}>Try again</Button></div>
          : page.data.messages.length === 0 ? <p role="status">You’ve reached the start of the conversation.</p>
            : <ol className="copilot-archive-messages">{page.data.messages.map(message => <li key={message.id}>
              <p className="copilot-archive-message-meta">{message.role === 'assistant' ? 'Anchor' : 'You'} · <time dateTime={message.createdAt}>{messageDate.format(new Date(message.createdAt))}</time></p>
              {message.role === 'assistant' ? <>
                <CopilotMarkdown content={marketDisplayCopy(message.content)} headingLevel={3} />
                <CopilotReplyBlocks presentation={message.presentation} queryKey={queryKey} messageId={message.id} archived />
              </> : <p className="copilot-archive-user-text">{message.content}</p>}
            </li>)}</ol>}
    </div>
    <nav className="copilot-archive-navigation" aria-label="Conversation history pages">
      <Button asChild variant="outline"><Link to={`?${latest}`} replace preventScrollReset>Latest messages</Link></Button>
      {page.data?.olderCursor && <Button asChild variant="outline"><Link to={`?${older}`} preventScrollReset>Older messages</Link></Button>}
    </nav>
  </WorkspaceDialog>;
}
