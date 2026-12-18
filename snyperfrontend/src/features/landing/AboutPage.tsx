import { Link } from 'react-router-dom';
import { ArrowLeft, TrendingUp, ShieldCheck, Users, BarChart2, Zap, Globe } from 'lucide-react';
import { FlowingCarousel } from '../../components/motion/FlowingCarousel';
import { EditorialHeading } from '../../components/motion/EditorialHeading';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { Logo } from '../../components/ui/Logo';
import SEO from '../../components/seo/SEO';
import './lower-home.css';
import './about-page.css';

const values = [
  { icon: ShieldCheck, title: 'Transparent Publishing', desc: 'Every setup is published with full entry zone, exit zone, and rationale. Outcomes are declared publicly and tracked historically.' },
  { icon: TrendingUp, title: 'Historical Track Record', desc: 'Published setup outcomes are logged publicly. Historical figures are available for review — not guarantees of future performance.' },
  { icon: Users, title: 'Community Driven', desc: 'Thousands of members use our platform for market education. We build for them — constantly iterating based on user feedback.' },
  { icon: Zap, title: 'Execution-Free', desc: 'Snyprr.ai is purely analysis and market education. No brokerage, no trade execution — structured setups for study only.' },
  { icon: BarChart2, title: 'Data Integrity', desc: 'Market data and chart feeds are sourced from recognised providers. We do not manipulate or selectively publish outcomes.' },
  { icon: Globe, title: 'Global Access', desc: 'Crypto, forex, and commodities across time zones. Built for the global retail market-education community.' },
];

const figures = [
  { label: 'Published Setups', value: '1,200+' },
  { label: 'Historical Win Rate*', value: '76.4%' },
  { label: 'Active Members', value: '2,500+' },
  { label: 'Avg Desk R/R*', value: '1 : 2.8' },
];

export default function AboutPage() {
  return <div className="about-page">
    <SEO title="About Us" description="Learn about Snyprr.ai — our mission to bring transparent, data-driven market analysis to retail traders. Published desk setups, historical track records, and AI-powered intelligence." canonical="/about" />
    <header className="about-nav">
      <div className="about-nav-inner">
        <Link to="/" aria-label="Snyppr home"><Logo className="h-8 object-contain" /></Link>
        <nav aria-label="About page navigation">
          <ThemeToggle />
          <Link className="about-back" to="/"><ArrowLeft size={16} aria-hidden />Back to Home</Link>
          <Link className="about-button about-button-primary" to="/signup">Sign Up Free</Link>
        </nav>
      </div>
    </header>
    <main className="about-main">
      <section className="about-section about-hero">
        <p className="about-label">Our Story</p>
        <EditorialHeading as="h1" className="about-title" lines={['Built by traders,', 'for traders.']} />
        <p className="about-hero-copy">Snyprr.ai was born out of frustration with noise — signals buried in Telegram groups, unverifiable calls,
          and unaccountable sources. We built the platform we wished existed: analyst desk setups published with
          defined zones, transparent historical outcomes, and no execution pressure.</p>
      </section>

      <section className="about-section about-mission">
        <div>
          <p className="about-label">Our purpose</p>
          <EditorialHeading lines={['Our Mission']} />
        </div>
        <div className="about-mission-copy">
          <p>To make structured market analysis and chart education accessible to retail traders worldwide
            — regardless of experience level, capital size, or time zone.</p>
          <p>We don't execute trades. We don't manage money. We publish analyst desk setups, track outcomes
            transparently, and make that historical record available for study.</p>
          <div className="about-actions">
            <Link className="about-button about-button-primary" to="/signup">Start Free Trial</Link>
            <Link className="about-link" to="/contact-us">Contact Us <span aria-hidden>↗</span></Link>
          </div>
        </div>
        <dl className="about-figures">
          {figures.map(figure => <div key={figure.label}><dt>{figure.label}</dt><dd>{figure.value}</dd></div>)}
        </dl>
        <p className="about-figure-note">*Historical figures based on published desk setups. Past performance is not indicative of future results.</p>
      </section>

      <section className="about-section about-values">
        <div className="about-section-heading">
          <p className="about-label">What We Stand For</p>
          <EditorialHeading lines={['Our Core Values']} />
        </div>
        <FlowingCarousel label="core values" speed={40} gap={20} inertia={.9} showControls={false}>
          {values.map(({ icon: Icon, title, desc }, index) => <article className="about-value" key={title}>
            <div className="about-value-top"><Icon size={24} aria-hidden /><span>{String(index + 1).padStart(2, '0')}</span></div>
            <div><h3>{title}</h3><p>{desc}</p></div>
          </article>)}
        </FlowingCarousel>
      </section>

      <section className="about-section about-cta">
        <div><EditorialHeading lines={['Ready to join us?']} />
          <p>Start your free trial. See the Subscriptions page for current trial terms. No credit card required.</p></div>
        <div className="about-actions">
          <Link className="about-button about-button-primary" to="/signup">Start Free Trial</Link>
          <Link className="about-link" to="/contact-us">Get in Touch <span aria-hidden>↗</span></Link>
        </div>
      </section>
    </main>
  </div>;
}
