import { useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, CircleHelp, CreditCard, History, MessageSquare, MessagesSquare, Plus, ShieldCheck } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/workspace-ui/button';
import { notify } from '../../components/feedback/notify';
import { getSupportRequests, submitSupportRequest, type ContactPayload, type ContactReceipt } from './contact-api';
import { useAuthStore } from '../../state/useAuthStore';
import { getPlanInquirySubject } from '../account/plans';
import { ContactForm, contactTopics } from './ContactForm';
import './support.css';

const helpLinks = [
  { to: '/profile', icon: ShieldCheck, label: 'Account settings', description: 'Profile, Telegram and security' },
  { to: '/#pricing', icon: CreditCard, label: 'Plans and pricing', description: 'Compare access and credits' },
  { to: '/#help', icon: CircleHelp, label: 'Common questions', description: 'Get to know how Snyprr works' },
];

const topicLabels: Record<string, string> = contactTopics;
const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function RequestRow({ message, expanded, onToggle }: { message: ContactReceipt; expanded: boolean; onToggle: () => void }) {
  const detailsId = useId();
  return (
    <li className="support-request">
      <button type="button" className="support-request-trigger" onClick={onToggle} aria-expanded={expanded} aria-controls={detailsId}>
        <span className="support-request-icon"><MessageSquare size={18} strokeWidth={1.6} aria-hidden="true" /></span>
        <span className="support-request-label">
          <strong>{message.subject}</strong>
          <span>{topicLabels[message.category] ?? message.category}<span aria-hidden="true"> · </span><time dateTime={message.createdAt}>{dateFormat.format(new Date(message.createdAt))}</time></span>
        </span>
        <span className="support-request-status" data-status={message.sentAt ? 'NEW' : undefined}>{message.sentAt ? 'Sent' : 'Delivery unconfirmed'}</span>
        <ChevronDown className="support-request-chevron" size={16} aria-hidden="true" />
      </button>
      <div className="support-request-details" id={detailsId} hidden={!expanded}>
        <p>{message.message}</p>
      </div>
    </li>
  );
}

export default function ContactPage() {
  const currentUser = useAuthStore(state => state.currentUser);
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const isDevDept = searchParams.get('dept') === 'dev';
  const planSubject = getPlanInquirySubject(searchParams.get('plan'));
  const subject = isDevDept ? 'Developer Team / Technical Inquiry' : planSubject;
  const [composer, setComposer] = useState<{ subject: string; open: boolean }>();
  const composerOpen = composer?.subject === subject ? composer.open : Boolean(subject);
  const setComposerOpen = (open: boolean) => setComposer({ subject, open });
  const createButton = useRef<HTMLButtonElement>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const historyKey = ['contactReceipts', currentUser?.id];
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: [...historyKey, page],
    queryFn: ({ signal }) => getSupportRequests(page, signal),
    enabled: Boolean(currentUser),
  });
  const history = data?.items ?? [];

  async function sendRequest(payload: ContactPayload) {
    try {
      return await submitSupportRequest(payload);
    } finally {
      setPage(1);
      void queryClient.invalidateQueries({ queryKey: historyKey });
    }
  }

  function requestSent() {
    notify.success({ title: 'Request sent', description: 'Support can reply to the email address you provided.' });
  }

  return (
    <div className="support-hub">
      <header className="support-header">
        <h1>Support</h1>
        <p>Find answers and keep track of your requests.</p>
      </header>

      <div className="support-grid">
        <section className="support-compose" aria-labelledby="support-compose-title">
          <div>
            <h2 id="support-compose-title">{isDevDept ? 'Contact the developer team' : 'How can we help?'}</h2>
            <p>{isDevDept ? 'Tell us about an API, charting, or platform issue.' : 'Ask a question, report an issue, or share feedback about Snyprr.'}</p>
            <Button ref={createButton} type="button" className="support-new-request" onClick={() => setComposerOpen(true)}>
              <Plus aria-hidden="true" /> New request
            </Button>
          </div>
          <MessagesSquare className="support-compose-art" strokeWidth={1.2} aria-hidden="true" />
        </section>

        <aside className="support-resources" aria-labelledby="support-resources-title">
          <h2 id="support-resources-title">Quick help</h2>
          <ul className="support-links">
            {helpLinks.map(({ to, icon: Icon, label, description }) => (
              <li key={to}>
                <Link to={to}>
                  <Icon size={19} strokeWidth={1.6} aria-hidden="true" />
                  <span><strong>{label}</strong><small>{description}</small></span>
                  <ArrowUpRight className="support-link-arrow" size={15} strokeWidth={1.7} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </aside>

        <section className="support-history" aria-labelledby="support-history-title">
          <h2 id="support-history-title">Request history</h2>
          {isPending ? (
            <p className="support-history-state" role="status">Loading requests…</p>
          ) : isError ? (
            <div className="support-history-state">
              <p role="alert">Couldn’t load your requests.</p>
              <Button type="button" variant="outline" onClick={() => void refetch()}>Try again</Button>
            </div>
          ) : history.length === 0 ? (
            <div className="support-history-state">
              <History size={20} aria-hidden="true" />
              <p>No requests yet.</p>
            </div>
          ) : (
            <ul className="support-request-list">
              {history.map(message => (
                <RequestRow key={message.id} message={message} expanded={expandedId === message.id}
                  onToggle={() => setExpandedId(current => current === message.id ? null : message.id)} />
              ))}
            </ul>
          )}
          {(page > 1 || data?.hasMore) && (
            <nav className="mt-4 flex gap-2" aria-label="Request history pages">
              <Button type="button" variant="outline" disabled={page === 1 || isPending} onClick={() => setPage(page - 1)}>Newer</Button>
              <Button type="button" variant="outline" disabled={!data?.hasMore || isPending} onClick={() => setPage(page + 1)}>Older</Button>
            </nav>
          )}
        </section>
      </div>

      <ContactForm
        key={JSON.stringify([currentUser?.id, subject])}
        source={isDevDept ? 'developer' : 'in-app'}
        name={currentUser?.name}
        email={currentUser?.email}
        subject={subject}
        category={isDevDept ? 'TECHNICAL' : planSubject ? 'SUBSCRIPTION' : 'GENERAL'}
        dialog={{ open: composerOpen, onOpenChange: setComposerOpen, returnFocus: createButton }}
        sendMessage={sendRequest}
        onSent={requestSent}
      />
    </div>
  );
}
