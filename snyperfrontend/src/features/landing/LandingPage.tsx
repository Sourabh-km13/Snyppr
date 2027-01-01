import { Link, useLocation } from 'react-router-dom';
import { lazy, Suspense, useEffect, useRef, useState, useId, type ReactNode } from 'react';
import { ArrowRight, Menu, X, Check, UserRound } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { TestimonialsSection } from './TestimonialsSection';
import './lower-home.css';
import { explorerTrial, plans } from '../account/plans';

// The chat engine and its classifier load as a separate chunk alongside, not inside, the landing bundle.
const LandingChatbot = lazy(() => import('../../components/chatbot/LandingChatbot').then(module => ({ default: module.LandingChatbot })));
import { SignalLoom } from './loom/SignalLoom';
import { FeatureShowcase } from './showcase/FeatureShowcase';
import { LoomTicker } from './loom/LoomTicker';
import { restoreSession, useAuthStore } from '../../state/useAuthStore';
import { AppErrorScreen } from '../../app/errors/AppErrorScreen';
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
  const currentUser = useAuthStore(state => state.currentUser);

  return (
    <section id="pricing" className="home-section" aria-labelledby="pricing-title">
      <header className="section-heading">
        <div>
          <h2 id="pricing-title">Compare plans.</h2>
          <p>Start with one free seven-day Explorer trial. Compare monthly plans when you’re ready.</p>
        </div>
      </header>
      <div className="plan-comparison">
        {Object.entries(plans).map(([code, plan]) => {
          const trial = code === 'FREE';
          const current = currentUser?.subscriptionTier === code && !currentUser.adminAccess;
          const contactPath = currentUser && !currentUser.adminAccess ? '/contact' : '/contact-us';
          const action = currentUser?.adminAccess
            ? { to: '/admin', label: 'Open dashboard' }
            : current || (trial && currentUser)
              ? { to: '/profile', label: 'View current plan' }
              : trial
                ? { to: '/signup', label: 'Start free trial' }
                : { to: contactPath + '?plan=' + plan.name.toLowerCase(), label: 'Ask about ' + plan.name };
          return (
            <article className="comparison-plan" data-featured={code === 'STANDARD'} key={code}>
              <header>
                <h3>{plan.name}</h3>
                <p>{plan.description}</p>
              </header>
              <p className="plan-rate"><strong className="plan-price">{plan.price}</strong> <span>{plan.period}</span></p>
              <div className="plan-action">
                <Button asChild variant={code === 'STANDARD' ? 'default' : 'outline'} className="plan-button w-full">
                  <Link to={action.to}>
                    {action.label}<ArrowRight className="action-arrow" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
              <ul aria-label={plan.name + ' benefits'}>
                <li><Check size={16} aria-hidden="true" /><strong>{plan.credits}</strong></li>
                {plan.features.map(feature => <li key={feature}><Check size={16} aria-hidden="true" />{feature}</li>)}
              </ul>
            </article>
          );
        })}
      </div>
      <p className="pricing-note">Prices are in Indian rupees. Online checkout is currently unavailable.</p>
    </section>
  );
}

export default function LandingPage({ fallback }: { fallback: ReactNode }) {
  const restoring = useAuthStore(state => state.restoring);
  const restoreError = useAuthStore(state => state.restoreError);
  if (restoring) return fallback;
  if (restoreError) return <AppErrorScreen description={restoreError} onRetry={restoreSession} />;
  return <LandingContent />;
}

function LandingContent() {
  const { hash } = useLocation();
  const { theme } = useUIStore();
  const missionRef = useRef<HTMLElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const signedIn = useAuthStore(state => state.currentUser !== null);
  const admin = useAuthStore(state => state.currentUser?.adminAccess);
  const showGuestActions = !signedIn;

  useEffect(() => {
    if (hash === '#help' || hash === '#pricing') {
      document.getElementById(hash.slice(1))?.scrollIntoView();
    }
  }, [hash]);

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
                <Link to={admin ? '/admin' : '/dashboard'} aria-label="Open dashboard" className="motion-button inline-flex size-11 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--brand-glow)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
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
              { q: 'Is there a free trial?', a: explorerTrial },
            ].map(faq => <FAQRow key={faq.q} question={faq.q} answer={faq.a} />)}
          </div>
          <Link to="/contact-us" className="home-link mt-5">Contact us <ArrowRight size={16} aria-hidden="true" /></Link>
        </section>
        <TestimonialsSection />
        <PricingSection />
      </div>

      {/* ── Footer ── */}
      <footer id="community" className="border-t border-[var(--border-subtle)] px-8 py-10 text-center text-xs text-[var(--text-muted)] space-y-6">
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
