import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { Logo } from '../../components/ui/Logo';
import { getPlanInquirySubject } from '../account/plans';
import { ContactForm } from '../contact/ContactForm';

export default function PublicContactPage() {
  const [params] = useSearchParams();
  const subject = getPlanInquirySubject(params.get('plan'));

  return (
    <div className="min-h-screen bg-[var(--bg-base)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-subtle)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-3 sm:px-8">
          <Link to="/"><Logo className="h-8 w-auto object-contain" /></Link>
          <div className="flex items-center gap-1 sm:gap-2">
            <ThemeToggle />
            <Button asChild variant="ghost" className="min-h-11 gap-2">
              <Link to="/"><ArrowLeft aria-hidden="true" /> Home</Link>
            </Button>
            <Button asChild className="min-h-11 px-3">
              <Link to="/signup">Sign up</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl items-start gap-8 px-4 py-12 sm:px-8 md:py-20 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-14">
        <div>
          <h1 className="text-[clamp(2.5rem,5vw,4.25rem)] font-medium leading-[1.04] tracking-[-.055em]">Contact us</h1>
          <p className="mt-4 max-w-xs leading-relaxed text-[var(--text-secondary)]">Ask about a plan, report an issue, or share feedback about Snyprr.</p>
          <Link to="/#help" className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium underline decoration-[var(--brand-primary)] underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)]">
            Browse frequently asked questions <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <ContactForm key={subject} source="public" subject={subject} category={subject ? 'SUBSCRIPTION' : 'GENERAL'} />
      </main>
    </div>
  );
}
