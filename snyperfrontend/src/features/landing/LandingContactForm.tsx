import { useState, type FormEvent } from 'react';
import { Check, Send } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { contactFieldClass, contactFormClass } from '../contact/ContactForm';
import { submitContactMessage } from '../contact/contact-api';

const contactLine = '\n\nContact number: ';

export function LandingContactForm() {
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name')).trim();
    const email = String(fields.get('email')).trim();
    const phone = String(fields.get('phone')).trim();
    const subject = String(fields.get('subject')).trim();
    const question = String(fields.get('question')).trim();
    if (!name || !subject || question.length < 10) {
      setError('Enter your name, a subject and a question of at least 10 characters.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      await submitContactMessage({ name, email, subject, message: question + contactLine + phone, category: 'GENERAL', source: 'public' });
      setSubmitted(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not send your question. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div className="space-y-4 py-4 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-[var(--color-success-bg)] text-[var(--color-success)]">
          <Check className="size-7" aria-hidden="true" />
        </div>
        <p role="status" className="text-sm font-semibold">Message sent!</p>
        <Button type="button" variant="outline" onClick={() => setSubmitted(false)}>Ask Another Question</Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className={`${contactFormClass} space-y-4`}>
      <fieldset disabled={submitting} className="grid min-w-0 gap-4 sm:grid-cols-2 [&_input]:min-h-11">
        <legend className="sr-only">Your question</legend>
        <Input name="name" label="Name" autoComplete="name" placeholder="Your name" maxLength={100} required />
        <Input name="email" label="Email" type="email" autoComplete="email" placeholder="you@example.com" maxLength={254} required />
        <Input name="phone" label="Contact Number" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="10-digit mobile number"
          pattern="[0-9]{10}" title="Enter a 10-digit mobile number" maxLength={10} required />
        <Input name="subject" label="Subject" placeholder="Brief subject" maxLength={150} required />
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <label htmlFor="landing-question" className="text-xs font-medium text-[var(--text-secondary)]">Question</label>
          <textarea id="landing-question" name="question" rows={4} placeholder="Type your question here..." required
            minLength={10} maxLength={4000 - contactLine.length - 10}
            className={`${contactFieldClass} min-h-32 resize-y`} />
        </div>
      </fieldset>
      {error && <p role="alert" className="text-xs text-[var(--color-danger)]">{error}</p>}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" size="lg" isLoading={submitting} leftIcon={<Send className="size-4" aria-hidden="true" />}>
          Send Question
        </Button>
      </div>
    </form>
  );
}
