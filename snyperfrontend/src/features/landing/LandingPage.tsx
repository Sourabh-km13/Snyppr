import { Link, useNavigate } from 'react-router-dom';
import { lazy, Suspense, useRef, useState, useId } from 'react';
import { ArrowRight, Menu, X, Check, Send, AlertCircle, UserRound } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { GlassCard } from '../../components/ui/GlassCard';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { AnimatedTabs } from '@/components/motion/AnimatedTabs';
import { SettleArticle } from '@/components/motion/SettleArticle';
import { TestimonialsSection } from './TestimonialsSection';
import { magneticPointer, resetMagnet } from '@/lib/motion/magnetic-pointer';
import './lower-home.css';
import { submitContactMessage } from '../../preview/contact';

// The chat engine and its classifier load as a separate chunk alongside, not inside, the landing bundle.
const LandingChatbot = lazy(() => import('../../components/chatbot/LandingChatbot').then(module => ({ default: module.LandingChatbot })));
import { SignalLoom } from './loom/SignalLoom';
import { FeatureShowcase } from './showcase/FeatureShowcase';
import { LoomTicker } from './loom/LoomTicker';
import { useAuthStore } from '../../state/useAuthStore';
import { useUIStore } from '../../state/useUIStore';
import { Logo } from '../../components/ui/Logo';
import SEO from '../../components/seo/SEO';

function FAQRow({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="faq-row" data-open={open}>
      <h3><button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
        {question}<span className="faq-sign" aria-hidden="true" />
      </button></h3>
      <div id={id} className="faq-answer" aria-hidden={!open} inert={!open}>
        <div><p>{answer}</p></div>
      </div>
    </div>
  );
}

function PricingSection() {
  const navigate = useNavigate();
  const { currentUser, restoring } = useAuthStore();
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');

  // Define pricing tiers with Indian Rupee prices
  const pricingTiers = [
    {
      id: 'free_trial',
      name: '15-Day Free Trial',
      description: 'Try the full platform for 15 days at zero cost',
      badge: 'Free',
      isPopular: false,
      isFree: true,
      priceMonthly: 0,
      priceYearly: 0,
      features: [
        'Chart Analysis with Explanation',
        'Access to Copilot / AI Assistant',
        'Real-time Market Data',
        'Historical Setup Outcomes',
        'Community Access',
      ],
    },
    {
      id: 'standard',
      name: 'Standard',
      description: 'Perfect for individual traders learning market analysis',
      badge: null,
      isPopular: false,
      priceMonthly: 999,
      priceYearly: 10999,
      features: [
        'Chart Analysis with Explanation',
        'Access to Copilot / AI Assistant',
        'Real-time Market Data',
        'Historical Setup Outcomes',
        'Community Access',
      ],
    },
    {
      id: 'premium',
      name: 'Premium',
      description: 'Advanced features for serious traders',
      badge: 'Most Popular',
      isPopular: true,
      priceMonthly: 1499,
      priceYearly: 15999,
      features: [
        'Everything in Standard',
        '1-on-1 Educational Slot Booking',
        'Master Trader Sessions',
        '24/7 Priority Support',
        'Advanced AI Analytics',
        'Custom Alerts & Notifications',
        'Export & Download Reports',
      ],
    },
  ];

  return (
    <section id="pricing" className="home-section">
      <header className="section-heading">
        <div>
          <h2>Simple, transparent pricing.</h2>
          <p>Start with a 15-day free trial, full access, no credit card required.</p>
        </div>
        <AnimatedTabs<'monthly' | 'yearly'> kind="choice" variant="segmented" label="Billing cycle"
          value={billingCycle} onValueChange={setBillingCycle}
          items={[{ value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly', count: 'Save up to 11%' }]} />
      </header>
      <div className="plan-comparison">
        {pricingTiers.map((plan, order) => {
          const yearly = billingCycle === 'yearly';
          const price = yearly ? plan.priceYearly : plan.priceMonthly;
          const discount = plan.isFree ? 0 : Math.round(100 * (1 - plan.priceYearly / (12 * plan.priceMonthly)));
          return (
            <SettleArticle className="comparison-plan" order={order} key={plan.id}>
              <header>
                <h3>{plan.name}</h3>
                <p>{plan.description}</p>
                {plan.badge && <small>{plan.badge}</small>}
              </header>
              <div>
                <p><strong className="plan-price">₹{price.toLocaleString('en-IN')}</strong> {plan.isFree ? 'for 15 days' : yearly ? '/ year' : '/ month'}</p>
                <p className="plan-note">{plan.isFree ? 'No credit card required' : yearly ? 'Save ' + discount + '% · Billed annually' : '15-Day Free Trial (₹0 due today)'}</p>
              </div>
              <ul>{plan.features.map(feature => <li key={feature}><Check size={15} aria-hidden="true" />{feature}</li>)}</ul>
              <Button
                variant={plan.isPopular ? 'primary' : 'outline'}
                size="lg"
                className="w-full"
                disabled={restoring}
                rightIcon={<ArrowRight size={16} className="action-arrow" aria-hidden="true" />}
                onClick={() => navigate(currentUser?.role === 'ADMIN' ? '/dashboard' : currentUser ? '/subscriptions' : '/signup')}
              >
                {currentUser?.role === 'ADMIN' ? 'Open Dashboard' : plan.isFree
                  ? (currentUser ? 'Manage Subscription' : 'Start Free Trial')
                  : 'Buy Now'}
              </Button>
            </SettleArticle>
          );
        })}
      </div>

      <div className="mt-10 text-center max-w-2xl mx-auto">
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          All plans include full platform access during the trial period. Cancel anytime before trial ends — no charges.
          Prices shown in Indian Rupees (₹). For other currencies or enterprise plans, <Link to="/contact-us" className="text-[var(--brand-primary)] hover:underline font-medium">contact us</Link>.
        </p>
      </div>
    </section>
  );
}

// ── Inline query form for the Help Center section ────────────────────────────
function QueryForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !phone.trim() || !subject.trim() || !message.trim()) return;
    if (!/^\d{10}$/.test(phone)) { setError('Contact number must be exactly 10 digits.'); return; }
    setIsSubmitting(true);
    setError('');

    const result = await submitContactMessage({
      name, email, phone, category: 'GENERAL', subject, message,
      source: 'landing-help-center',
    });

    setIsSubmitting(false);

    if (result.success) {
      setSubmitted(true);
      setName(''); setEmail(''); setPhone(''); setSubject(''); setMessage('');
    } else {
      setError(result.error ?? 'Something went wrong. Please try again.');
    }
  };

  if (submitted) {
    return (
      <div className="text-center space-y-4 py-4">
        <div className="w-14 h-14 rounded-full bg-[var(--color-success-bg)] text-[var(--color-success)] flex items-center justify-center mx-auto">
          <Check className="w-7 h-7" />
        </div>
        <p className="text-sm font-semibold text-[var(--text-primary)]">Message sent!</p>
        <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
          Our support team has received your question and will respond to your email within 2 hours.
        </p>
        <Button variant="outline" size="sm" onClick={() => setSubmitted(false)}>
          Ask Another Question
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="help-name" className="text-xs font-medium text-[var(--text-secondary)]">Name <span className="text-[var(--color-danger)]">*</span></label>
          <input id="help-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            required
            className="w-full bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2.5 placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] transition-all"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="help-email" className="text-xs font-medium text-[var(--text-secondary)]">Email <span className="text-[var(--color-danger)]">*</span></label>
          <input id="help-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            required
            className="w-full bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2.5 placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] transition-all"
          />
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="help-phone" className="text-xs font-medium text-[var(--text-secondary)]">Contact Number <span className="text-[var(--color-danger)]">*</span></label>
          <input id="help-phone"
            type="tel"
            value={phone}
            onChange={(e) => { setPhone(e.target.value.replace(/\D/g, '')); setError(''); }}
            placeholder="10-digit mobile number"
            required
            maxLength={10}
            className={`w-full bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] border rounded-xl px-3.5 py-2.5 placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] transition-all ${phone.length > 0 && phone.length < 10 ? 'border-[var(--color-danger)]' : 'border-[var(--border-subtle)]'}`}
          />
          {phone.length > 0 && phone.length < 10 && (
            <p className="text-[10px] text-[var(--color-danger)]">{phone.length}/10 digits entered</p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="help-subject" className="text-xs font-medium text-[var(--text-secondary)]">Subject <span className="text-[var(--color-danger)]">*</span></label>
          <input id="help-subject"
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Brief subject"
            required
            className="w-full bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2.5 placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] transition-all"
          />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="help-message" className="text-xs font-medium text-[var(--text-secondary)]">Question</label>
        <textarea id="help-message"
          rows={4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Type your question here..."
          required
          minLength={1}
          className="w-full bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-xl p-3.5 placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] resize-none transition-all"
        />
        {message.length > 0 && message.length < 10 && (
          <p className="text-[10px] text-[var(--color-danger)]">Please enter at least 10 characters ({message.length}/10)</p>
        )}
      </div>
      {error && (
        <p className="text-xs text-[var(--color-danger)] flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          type="submit"
          variant="primary"
          size="md"
          isLoading={isSubmitting}
          leftIcon={<Send className="w-4 h-4" />}
          disabled={!name.trim() || !email.trim() || phone.length !== 10 || !subject.trim() || (message.length > 0 && message.length < 10)}
        >
          Send Question
        </Button>
      </div>
    </form>
  );
}

export default function LandingPage() {
  const navigate = useNavigate();
  const { theme } = useUIStore();
  const missionRef = useRef<HTMLElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const signedIn = useAuthStore(state => state.currentUser !== null);
  const restoring = useAuthStore(state => state.restoring);
  const showGuestActions = !restoring && !signedIn;

  return (
    <div className="min-h-screen bg-[var(--bg-base)] text-[var(--text-primary)] overflow-x-clip">
      <SEO
        canonical="/"
        title={undefined}
        description="Snyprr.ai — AI-powered market analysis. Explore AI setups, Copilot chat, crypto charts, market news and calendar events, and educational consultations."
      />
      {/* Ambient glows */}
      <div className="fixed top-[-180px] left-1/2 -translate-x-1/2 w-[800px] h-[600px] rounded-full bg-[var(--brand-primary)]/10 blur-[150px] pointer-events-none" />
      <div className="fixed bottom-[-150px] right-[-100px] w-[500px] h-[500px] rounded-full bg-[var(--brand-vivid)]/8 blur-[120px] pointer-events-none" />

      <div id="top" className="landing-loom">
        <header className="relative z-50 w-full py-3">
          <div className="flex items-center justify-between px-5 sm:px-8 md:px-12">

            {/* LEFT: Logo */}
            <Link to="/" className="flex items-center gap-2.5 flex-shrink-0">
              <Logo className="h-9 object-contain" />
            </Link>

            {/* CENTER: Plain text nav links — no pill, no background */}
            <nav aria-label="Main navigation" className="hidden md:flex items-center gap-1">
              {[
                { label: 'Home', href: '#top', isRoute: false },
                { label: 'About Us', href: '/about', isRoute: true },
                { label: 'Help', href: '#help', isRoute: false },
                { label: 'Pricing', href: '#pricing', isRoute: false },
              ].map((item) =>
                item.isRoute ? (
                  <Link
                    key={item.label}
                    to={item.href}
                    className="px-4 py-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors duration-200 rounded-lg hover:bg-white/10"
                  >
                    {item.label}
                  </Link>
                ) : (
                  <a
                    key={item.label}
                    href={item.href}
                    className="px-4 py-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors duration-200 rounded-lg hover:bg-white/10"
                  >
                    {item.label}
                  </a>
                )
              )}
            </nav>

            {/* Account and display controls */}
            <div className="flex items-center gap-2 flex-shrink-0">
              <ThemeToggle />
              {signedIn && (
                <Link to="/dashboard" aria-label="Open dashboard" className="motion-button inline-flex size-11 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--brand-glow)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <UserRound size={18} aria-hidden="true" />
                </Link>
              )}
              {showGuestActions && (
                <div className="hidden md:flex items-center gap-2">
                  <Link to="/login" className="px-4 py-2 rounded-full text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/10 transition-all duration-200">
                    Sign In
                  </Link>
                  <Link to="/signup"
                    className="px-4 py-2 rounded-full text-sm font-semibold text-white flex items-center gap-1.5 transition-all duration-200 hover:opacity-90"
                    style={{
                      background: 'linear-gradient(135deg, var(--brand-primary) 0%, var(--brand-vivid) 100%)',
                      boxShadow: '0 4px 18px -4px var(--brand-primary)',
                    }}
                  >
                    Sign Up <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}

              {/* Mobile hamburger */}
              <button
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="md:hidden p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/10 transition-all"
                aria-label="Toggle navigation"
                aria-expanded={mobileMenuOpen}
                aria-controls={mobileMenuOpen ? "landing-mobile-navigation" : undefined}
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Mobile dropdown */}
          {mobileMenuOpen && (
            <nav
              id="landing-mobile-navigation"
              aria-label="Main navigation"
              className="md:hidden mx-4 mt-2 rounded-2xl overflow-hidden"
              style={{
                background: theme === 'neo-light' ? 'rgba(255,255,255,0.95)' : 'rgba(14,12,22,0.95)',
                backdropFilter: 'blur(24px)',
                border: '1.5px solid var(--border-glass)',
              }}
            >
              <div className="p-3 space-y-1">
                {[
                  { label: 'Home', href: '#top' },
                  { label: 'About Us', href: '/about' },
                  { label: 'Help', href: '#help' },
                  { label: 'Pricing', href: '#pricing' },
                ].map((item) => (
                  <a key={item.label} href={item.href} onClick={() => setMobileMenuOpen(false)}
                    className="block px-4 py-2.5 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--brand-glow)] transition-colors">
                    {item.label}
                  </a>
                ))}
                {showGuestActions && (
                  <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-col gap-2">
                    <Link to="/login" className="block rounded-xl px-3 py-2 text-center text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                      Sign In
                    </Link>
                    <Link to="/signup" className="block rounded-xl bg-[var(--brand-primary)] px-3 py-2 text-center text-sm font-medium text-white">
                      Sign Up
                    </Link>
                  </div>
                )}
              </div>
            </nav>
          )}
        </header>

        <LoomTicker />
        <SignalLoom signedIn={signedIn} showGuestActions={showGuestActions} />
      </div>
      <FeatureShowcase missionRef={missionRef} />
      <div className="lower-home">
        <section id="about" className="home-section mission-section" ref={missionRef}>
          <p className="mission-label">Our mission</p>
          <h2 className="mission-title">
            <span className="mission-mask"><span>Empowering traders with</span></span>{' '}
            <span className="mission-mask"><span>transparent analysis.</span></span>
          </h2>
          <div className="mission-columns">
            <div className="space-y-5">
              <p className="text-base text-[var(--text-muted)] leading-relaxed">
                At Snyprr.ai, we believe market education should be transparent, structured, and accessible to everyone.
                We publish analyst desk setups with defined entry and exit zones, track historical outcomes openly,
                and provide the tools you need to study markets without execution pressure.
              </p>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                No hidden agendas. No execution services. Just pure market analysis for educational purposes.
              </p>
              <div className="mission-links">
                <Link className="home-link" to="/about">Learn more about us <ArrowRight size={16} /></Link>
                {showGuestActions && <Link className="home-link" to="/signup">Start free trial <ArrowRight size={16} /></Link>}
              </div>
            </div>
            <dl className="mission-values">
              <dt>Transparent Publishing</dt>
              <dd>Every setup published with full zones, rationale, and historical outcome tracking.</dd>
              <dt>Historical Track Record</dt>
              <dd>Public win rates and R:R ratios based on published desk setups — nothing hidden.</dd>
              <dt>Education Focused</dt>
              <dd>No trade execution, no fund management — purely structured market analysis.</dd>
            </dl>
          </div>
        </section>

        <section id="help" className="home-section">
          <header className="section-heading"><h2>Frequently asked questions.</h2></header>
          <div className="faq-list">
            {[
              { q: 'What is Snyprr.ai?', a: 'Snyprr.ai is a market analysis and chart education platform. Our in-house analyst desk publishes setups — including defined entry zones, exit zones, and rationale — which you can study and track for educational purposes. Nothing on Snyprr.ai constitutes financial advice.' },
              { q: 'Does Snyprr.ai execute trades?', a: 'No. Snyprr.ai does not execute trades, manage funds, or provide brokerage services. All execution decisions remain entirely yours. The platform is for study and educational tracking only.' },
              { q: 'How is a setup\'s history tracked?', a: 'Every setup is published with defined zones at the time of publication. Outcome declarations are made by our analyst desk and compared against market data. Historical track records reflect published setups only and do not guarantee future accuracy.' },
              { q: 'What markets are covered?', a: 'Currently Crypto (BTC, ETH, SOL, XRP) and Commodities (Gold, Silver). More instruments may be added as the platform grows.' },
              { q: 'Is there a free trial?', a: 'Yes — all plans include a free trial period. Full access during the trial, cancel anytime before it ends. See the Subscriptions page for current trial length.' },
              { q: 'Is the platform live?', a: 'Yes, the platform is live. We continue to expand features and instruments. Nothing published on Snyprr.ai should be treated as financial advice.' },
            ].map(faq => <FAQRow key={faq.q} question={faq.q} answer={faq.a} />)}
          </div>
          <div className="question-form">
            <header><h3>Still have a question?</h3>
              <p>Send us a message and our support team will get back to you within 2 hours.</p>
            </header>
            <QueryForm />
          </div>
        </section>
        <TestimonialsSection />
        <PricingSection />
      </div>

      {/* ── CTA ── */}
      {showGuestActions && <section className="px-6 py-20 text-center">
        <GlassCard className="max-w-2xl mx-auto py-12 px-8">
          <h2 className="text-3xl font-extrabold mb-3">Ready to study smarter?</h2>
          <p className="text-[var(--text-muted)] mb-8">Join members who study structured analyst setups and track historical outcomes transparently. For educational purposes only.</p>
          <div className="flex justify-center">
            <Button variant="primary" size="lg" onClick={() => navigate('/signup')} rightIcon={<ArrowRight className="w-5 h-5" />}>
              Create Free Account
            </Button>
          </div>
        </GlassCard>
      </section>}

      {/* ── Community & Socials ── */}
      <section id="community" className="px-6 py-16 max-w-6xl mx-auto scroll-mt-24">
        <div className="text-center max-w-2xl mx-auto mb-12 flex flex-col items-center gap-4">
          <span className="inline-flex items-center text-xs font-semibold px-3.5 py-1 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/30 uppercase tracking-wider">
            COMMUNITY & SOCIALS
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-[var(--text-primary)] tracking-tight">Follow Us Across Platforms</h2>
          <p className="text-sm text-[var(--text-muted)] max-w-xl">Connect with our official channels for market updates, daily chart breakdowns, educational content, and community discussions.</p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            { href: 'https://x.com/snyprrai?s=11', hover: 'hover:border-sky-500/50 hover:bg-sky-500/5', color: 'text-sky-400', name: 'Twitter / X', desc: 'Market updates, chart breakdowns, and educational content on crypto and commodities.', handle: 'Follow on Twitter / X', iconCls: 'bg-sky-500/10 text-sky-400 border-sky-500/20', svg: <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg> },
            { href: 'https://www.instagram.com/snyprr.ai?exln=MTBrY2Y2M2ZoMzZjOQ%3D%3D&utm_source=qr', hover: 'hover:border-pink-500/50 hover:bg-pink-500/5', color: 'text-pink-400', name: 'Instagram', desc: 'Visual chart breakdowns, educational trading carousels, and platform updates.', handle: 'Follow on Instagram', iconCls: 'bg-gradient-to-tr from-amber-500/20 via-pink-500/20 to-purple-500/20 text-pink-400 border-pink-500/20', svg: <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="20" x="2" y="2" rx="5" ry="5" /><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" /><line x1="17.5" x2="17.51" y1="6.5" y2="6.5" /></svg> },
            { href: 'https://www.facebook.com/share/1K5qrBYUnC/?mibextid=wwXIfr', hover: 'hover:border-blue-500/50 hover:bg-blue-500/5', color: 'text-blue-400', name: 'Facebook', desc: 'Official community group, educational discussions, and platform news.', handle: 'Join Community', iconCls: 'bg-blue-600/10 text-blue-400 border-blue-600/20', svg: <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" /></svg> },
          ].map((s) => (
            <a key={s.name} href={s.href} target="_blank" rel="noopener noreferrer" className="social-link group block"
              onPointerMove={magneticPointer} onPointerLeave={resetMagnet} onPointerCancel={resetMagnet}>
              <GlassCard className={`h-full p-6 rounded-2xl flex flex-col justify-between border border-[var(--border-subtle)] ${s.hover} transition-colors`}>
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className={`w-12 h-12 rounded-2xl ${s.iconCls} border flex items-center justify-center magnetic-icon`}>{s.svg}</div>
                  </div>
                  <div>
                    <h3 className={`text-base font-bold text-[var(--text-primary)] group-hover:${s.color} transition-colors`}>{s.name}</h3>
                    <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">{s.desc}</p>
                  </div>
                </div>
                <div className={`mt-5 pt-4 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs font-semibold ${s.color}`}>
                  <span className="motion-underline">{s.handle}</span>
                  <ArrowRight className="w-4 h-4 action-arrow" />
                </div>
              </GlassCard>
            </a>
          ))}
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="border-t border-[var(--border-subtle)] px-8 py-10 text-center text-xs text-[var(--text-muted)] space-y-6">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 max-w-6xl mx-auto pb-6 border-b border-[var(--border-subtle)]/60">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-[var(--text-primary)] tracking-wide">Snyprr.ai</span>
            <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">Official</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-[var(--text-secondary)] mr-1">Follow Us:</span>
            {[
              { href: 'https://x.com/snyprrai?s=11', label: 'Twitter', cls: 'hover:border-sky-500/50 hover:bg-sky-500/10 hover:text-sky-400', svg: <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg> },
              { href: 'https://www.instagram.com/snyprr.ai?exln=MTBrY2Y2M2ZoMzZjOQ%3D%3D&utm_source=qr', label: 'Instagram', cls: 'hover:border-pink-500/50 hover:bg-pink-500/10 hover:text-pink-400', svg: <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="20" x="2" y="2" rx="5" ry="5" /><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" /><line x1="17.5" x2="17.51" y1="6.5" y2="6.5" /></svg> },
              { href: 'https://www.facebook.com/share/1K5qrBYUnC/?mibextid=wwXIfr', label: 'Facebook', cls: 'hover:border-blue-500/50 hover:bg-blue-500/10 hover:text-blue-400', svg: <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" /></svg> },
            ].map((s) => (
              <a key={s.href} href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.label}
                className={`w-9 h-9 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] flex items-center justify-center transition-all ${s.cls}`}>
                {s.svg}
              </a>
            ))}
          </div>
        </div>
        <nav aria-label="Footer" className="footer-links flex flex-wrap items-center justify-center gap-6">
          <a href="#pricing" className="hover:text-[var(--text-primary)] transition-colors">Pricing</a>
          <Link to="/about" className="hover:text-[var(--text-primary)] transition-colors">About Us</Link>
          <Link to="/testimonials" className="hover:text-[var(--text-primary)] transition-colors">Testimonials</Link>
          <Link to="/contact-us" className="hover:text-[var(--text-primary)] transition-colors">Contact Us</Link>
          <Link to="/terms" className="hover:text-[var(--text-primary)] transition-colors">Terms &amp; Conditions</Link>
          <Link to="/privacy" className="hover:text-[var(--text-primary)] transition-colors">Privacy Policy</Link>
          <Link to="/risk-disclosure" className="hover:text-[var(--text-primary)] transition-colors">Risk Disclosure</Link>
          {showGuestActions && <>
            <Link to="/login" className="hover:text-[var(--text-primary)] transition-colors">Sign In</Link>
            <Link to="/signup" className="hover:text-[var(--text-primary)] transition-colors">Create Account</Link>
          </>}
        </nav>
        <p className="max-w-3xl mx-auto leading-relaxed text-[11px] text-[var(--text-muted)]">
          © {new Date().getFullYear()} Snyprr.ai. All rights reserved. Snyprr.ai provides market analysis setups for educational and informational purposes only.
          Nothing on this platform constitutes financial advice, investment advice, or a recommendation to buy or sell any financial instrument.
          Trading financial markets involves substantial risk of loss and may not be suitable for all users.
          Past performance of published setups does not guarantee future results.
        </p>
      </footer>

      <Suspense fallback={null}><LandingChatbot /></Suspense>
    </div>
  );
}
