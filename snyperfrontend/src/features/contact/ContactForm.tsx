import { useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import { DialogHeading, WorkspaceDialog } from '@/components/workspace-ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/workspace-ui/dropdown-menu';
import { Input } from '../../components/ui/Input';
import { submitContactMessage } from './contact-api';

export const contactTopics = {
  GENERAL: 'General inquiry',
  SUBSCRIPTION: 'Plans and subscriptions',
  TECHNICAL: 'Technical issue',
  PARTNERSHIP: 'Partnership or business',
  VERIFICATION: 'Trader verification',
  FEEDBACK: 'Feature request or feedback',
  DEV_TEAM: 'Developer team and API feeds',
};

type Topic = keyof typeof contactTopics;
type Source = 'public' | 'in-app' | 'developer';
const fieldClass = 'min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-base)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)]';
const labelClass = 'text-xs font-medium tracking-wide text-[var(--text-secondary)]';
const topicHints: Partial<Record<Topic, string>> = {
  TECHNICAL: 'Include the page you were on, what you expected, and what happened.',
  DEV_TEAM: 'Include the affected API or chart, along with the steps to see the issue.',
  SUBSCRIPTION: 'Include the plan you’re asking about and what you’d like to know.',
};

interface ContactFormProps {
  source: Source;
  name?: string;
  email?: string;
  category?: Topic;
  subject?: string;
  dialog?: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    returnFocus: RefObject<HTMLButtonElement | null>;
  };
  sendMessage?: typeof submitContactMessage;
  onSent?: () => void;
}

export function ContactForm({ source, name = '', email = '', category = 'GENERAL', subject = '', dialog, sendMessage = submitContactMessage, onSent }: ContactFormProps) {
  const topicId = useId();
  const messageId = useId();
  const nameId = useId();
  const details = useRef<HTMLDetailsElement>(null);
  const [draft, setDraft] = useState({ name, email, category, subject, message: '' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  function update<Key extends keyof typeof draft>(key: Key, value: typeof draft[Key]) {
    setDraft(current => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const payload = {
      name: draft.name.trim(), email: draft.email.trim(), category: draft.category,
      subject: draft.subject.trim(), message: draft.message.trim(), source,
    };
    if (!payload.name || !payload.subject || payload.message.length < 10) {
      setError('Enter your name, a subject and a message of at least 10 characters.');
      return;
    }

    setSubmitting(true);
    setError('');
    setSent(false);
    try {
      await sendMessage(payload);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not send your message. Please try again.');
      return;
    } finally {
      setSubmitting(false);
    }

    setDraft({ name, email, category, subject, message: '' });
    if (dialog) dialog.onOpenChange(false);
    else setSent(true);
    onSent?.();
  }

  const identityFields = <>
    <Input id={nameId} name="name" label="Full name" autoComplete="name" maxLength={100} value={draft.name}
      onChange={event => update('name', event.target.value)} required className="min-h-11" />
    <Input name="email" label="Email address" autoComplete="email" type="email" maxLength={254} value={draft.email}
      onChange={event => update('email', event.target.value)} required className="min-h-11" />
  </>;
  const messageHint = dialog ? topicHints[draft.category] : undefined;
  const requestFields = <>
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={topicId} className={labelClass}>Topic</label>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button id={topicId} type="button" variant="outline" disabled={submitting}
            aria-label={`Topic, ${contactTopics[draft.category]}`}
            className={fieldClass + ' h-auto justify-between whitespace-normal text-left font-normal'}>
            <span>{contactTopics[draft.category]}</span>
            <ChevronDown aria-hidden="true" className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent aria-label="Topic options" className={dialog ? 'z-[130]' : undefined} collisionPadding={12}>
          <DropdownMenuRadioGroup value={draft.category} onValueChange={value => update('category', value as Topic)}>
            {Object.entries(contactTopics).map(([value, label]) =>
              (value !== 'DEV_TEAM' || source === 'developer') &&
              <DropdownMenuRadioItem key={value} value={value} className="min-h-9 pointer-coarse:min-h-11">{label}</DropdownMenuRadioItem>
            )}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <Input name="subject" label="Subject" value={draft.subject} onChange={event => update('subject', event.target.value)}
      maxLength={150} placeholder={dialog ? 'Summarize your request' : undefined} required className="min-h-11" />
    <div className={dialog ? 'flex flex-col gap-1.5' : 'flex flex-col gap-1.5 sm:col-span-2'}>
      <label htmlFor={messageId} className={labelClass}>Message</label>
      {messageHint && <p id={messageId + '-topic'} className="text-xs text-muted-foreground">{messageHint}</p>}
      <textarea id={messageId} name="message" rows={dialog ? 4 : 5} required minLength={10} maxLength={4000}
        value={draft.message} onChange={event => update('message', event.target.value)}
        aria-describedby={[messageHint && messageId + '-topic', messageId + '-hint'].filter(Boolean).join(' ')}
        className={fieldClass + ' min-h-32 resize-y'} />
      <p id={messageId + '-hint'} className="text-xs text-[var(--text-secondary)]">Use at least 10 characters.</p>
    </div>
  </>;
  const submitError = error && <p role="alert" className="mt-4 text-sm text-[var(--color-danger)]">{error}</p>;

  if (dialog) {
    return (
      <WorkspaceDialog open={dialog.open} onOpenChange={dialog.onOpenChange} returnFocus={dialog.returnFocus}
        busy={submitting} className="support-dialog">
        <DialogHeading title="New support request" description="Support can reply to the email address you provide." busy={submitting} />
        <form onSubmit={handleSubmit} className="support-dialog-form">
          <fieldset disabled={submitting} className="support-dialog-fields">
            <legend className="sr-only">Your request</legend>
            {requestFields}
            <details className="support-dialog-contact" ref={details}
              onInvalid={() => { if (details.current) details.current.open = true; }}>
              <summary><span>Contact details <small>{draft.email}</small></span><ChevronDown size={16} aria-hidden="true" /></summary>
              <div className="support-dialog-identity">{identityFields}</div>
            </details>
          </fieldset>
          {submitError}
          <div className="support-dialog-actions">
            <Button type="button" variant="ghost" disabled={submitting} onClick={() => dialog.onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={submitting} loadingText="Sending request…">Send request <ArrowRight aria-hidden="true" /></Button>
          </div>
        </form>
      </WorkspaceDialog>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-[1.25rem] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 sm:p-8 [&_input]:border-[var(--border-strong)] [&_input]:bg-[var(--bg-base)]">
      <fieldset disabled={submitting} className="grid min-w-0 gap-5 sm:grid-cols-2">
        <legend className="sr-only">Your message</legend>
        {identityFields}
        {requestFields}
      </fieldset>
      <div className="mt-6 flex flex-col gap-4 border-t border-[var(--border-subtle)] pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[var(--text-secondary)]">Support can reply to the email address you provide.</p>
        <Button type="submit" loading={submitting} loadingText="Sending…" className="min-h-11 gap-3 rounded-[.625rem] px-4">
          Send message <ArrowRight aria-hidden="true" />
        </Button>
      </div>
      <p role="status" className={sent ? 'mt-4 text-sm font-medium text-[var(--color-success)]' : 'sr-only'}>
        {sent ? 'Message sent to support.' : ''}
      </p>
      {submitError}
    </form>
  );
}
